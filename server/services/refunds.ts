// Warranty-based refunds.
// A refund is first a claim (pending) with a frozen calculation. You approve it (posting one journal entry)
// or reject it. Approving never moves money you did not choose: what the customer still owed is cancelled
// first (credit), and only the rest is paid back from the money account you pick.
import { addDuration, all, audit, bad, date, daysBetween, int, notFound, one, oneOf, stmt, str, type Ctx, type Stmt } from '../db.ts';
import { assertOperatingDate, buildEntry, buildReversal, getAccount, getSetting, nextNumber, systemAccount } from './ledger.ts';

export type Basis = 'subscription' | 'warranty';
export type Method = 'warranty' | 'full' | 'custom';

/** Rounded to whole rupees (amounts are paisa). */
const roundRupee = (paisa: number) => Math.round(paisa / 100) * 100;

export interface QuoteInput {
  price: number; // paisa paid for the item
  start: string; // warranty starts with the subscription (or the sale date for one-time items)
  expiry?: string | null; // subscription end; null for one-time items
  warrantyDays: number;
  issueDate: string; // the day it stopped working
  basis: Basis;
}

/**
 * The warranty calculation.
 *  days used      = issue date − start
 *  warranty left  = warranty days − days used (never below 0)
 *  refund         = price ÷ (subscription days, or warranty days) × warranty left, to the nearest rupee, never more than the price
 * Example: Rs 1,000 for 30 days, 25-day warranty, stopped after 10 days → 15 left → 1,000 ÷ 30 × 15 = Rs 500.
 */
export function warrantyQuote(q: QuoteInput) {
  const period_days = q.expiry ? Math.max(0, daysBetween(q.start, q.expiry)) : null;
  const days_used = Math.max(0, daysBetween(q.start, q.issueDate));
  const warranty_days_left = Math.max(0, q.warrantyDays - days_used);
  // Per-day value: the price spread over the subscription, unless there is no fixed period (one-time items).
  const basis: Basis = q.basis === 'subscription' && period_days ? 'subscription' : 'warranty';
  const divisor = basis === 'subscription' ? period_days! : q.warrantyDays;
  const per_day = divisor > 0 ? q.price / divisor : 0;
  const amount = divisor > 0 ? Math.min(q.price, roundRupee(per_day * warranty_days_left)) : 0;
  return {
    basis,
    period_days,
    warranty_days: q.warrantyDays,
    warranty_ends: addDuration(q.start, q.warrantyDays, 'day'),
    days_used,
    warranty_days_left,
    per_day: Math.round(per_day),
    divisor,
    eligible: warranty_days_left > 0,
    amount,
  };
}

/** Everything about one sale item that a refund needs, with what is still refundable. */
async function itemContext(ctx: Ctx, saleItemId: number) {
  const item = await one<any>(ctx.db, 'SELECT si.*, p.warranty_days AS product_warranty_days, p.type AS product_type FROM sale_items si LEFT JOIN products p ON p.id = si.product_id WHERE si.id = ?', saleItemId);
  if (!item) throw notFound('Sale item');
  const sale = await one<any>(ctx.db, 'SELECT * FROM sales WHERE id = ?', item.sale_id);
  if (!sale) throw notFound('Sale');
  const sub =
    (await one<any>(ctx.db, 'SELECT * FROM subscriptions WHERE sale_item_id = ?', saleItemId)) ??
    (item.product_id ? await one<any>(ctx.db, 'SELECT * FROM subscriptions WHERE sale_id = ? AND product_id = ? AND sale_item_id IS NULL ORDER BY id LIMIT 1', sale.id, item.product_id) : null);
  // The item's share of any sale discount comes off what can be refunded.
  const discountShare = sale.subtotal > 0 ? Math.round((sale.discount * item.line_total) / sale.subtotal) : 0;
  const price = Math.max(0, item.line_total - discountShare);
  const r = await one<{ item_refunded: number; sale_refunded: number; item_pending: number }>(
    ctx.db,
    `SELECT COALESCE(SUM(CASE WHEN sale_item_id = ? AND status = 'approved' THEN amount END),0) AS item_refunded,
            COALESCE(SUM(CASE WHEN status = 'approved' THEN amount END),0) AS sale_refunded,
            COUNT(CASE WHEN sale_item_id = ? AND status = 'pending' THEN 1 END) AS item_pending
       FROM refunds WHERE sale_id = ?`,
    saleItemId, saleItemId, sale.id,
  );
  const refundable = Math.max(0, Math.min(price - r!.item_refunded, sale.total - r!.sale_refunded));
  const warranty_days: number | null = item.warranty_days ?? item.product_warranty_days ?? null;
  return { item, sale, sub, price, refundable, item_refunded: r!.item_refunded, item_pending: r!.item_pending, warranty_days };
}

async function basisSetting(ctx: Ctx): Promise<Basis> {
  return (await getSetting(ctx, 'refund_basis')) === 'warranty' ? 'warranty' : 'subscription';
}

/** Works out a refund without saving anything (the review screen calls this as you type). */
export async function quote(ctx: Ctx, body: any) {
  const c = await itemContext(ctx, int(body.sale_item_id, 'Item'));
  const issueDate = date(body.issue_date ?? ctx.today, 'Date it stopped working');
  const start = c.sub?.start_date ?? c.sale.date;
  const calc = c.warranty_days
    ? warrantyQuote({ price: c.price, start, expiry: c.sub?.expiry_date ?? null, warrantyDays: c.warranty_days, issueDate, basis: await basisSetting(ctx) })
    : null;
  if (calc) calc.amount = Math.min(calc.amount, c.refundable);
  const paid = await one<{ p: number }>(ctx.db, 'SELECT COALESCE(SUM(pkr_amount),0) AS p FROM payments WHERE sale_id = ? AND voided_at IS NULL', c.sale.id);
  const credited = await one<{ c: number }>(ctx.db, "SELECT COALESCE(SUM(credit_amount),0) AS c FROM refunds WHERE sale_id = ? AND status = 'approved'", c.sale.id);
  return {
    sale_id: c.sale.id,
    sale_number: c.sale.number,
    sale_item_id: c.item.id,
    description: c.item.description,
    subscription: c.sub ? { id: c.sub.id, start_date: c.sub.start_date, expiry_date: c.sub.expiry_date, final_status: c.sub.final_status } : null,
    start_date: start,
    issue_date: issueDate,
    price: c.price,
    already_refunded: c.item_refunded,
    refundable: c.refundable,
    has_pending: c.item_pending > 0,
    outstanding: c.sale.voided_at ? 0 : c.sale.total - paid!.p - credited!.c,
    warranty: calc,
  };
}

/** Final amount for a claim, checked against the rules. */
function settleAmount(method: Method, body: any, q: Awaited<ReturnType<typeof quote>>) {
  let calculated = 0;
  let amount: number;
  if (method === 'warranty') {
    if (!q.warranty) throw bad('This item has no warranty. Use a full or custom refund instead');
    calculated = q.warranty.amount;
    amount = body.amount === undefined || body.amount === null || body.amount === '' ? calculated : int(body.amount, 'Refund amount', { min: 0 });
  } else if (method === 'full') {
    calculated = q.refundable;
    amount = q.refundable;
  } else {
    calculated = q.warranty?.amount ?? 0;
    amount = int(body.amount, 'Refund amount', { min: 1 });
  }
  if (amount <= 0) throw bad(method === 'warranty' && q.warranty && !q.warranty.eligible ? `The warranty ended on ${q.warranty.warranty_ends}, so nothing is due. Use a custom refund to refund anyway` : 'Refund amount must be more than 0');
  if (amount > q.refundable) throw bad(`At most Rs ${(q.refundable / 100).toLocaleString('en-PK')} can still be refunded for this item`);
  const note = str(body.adjustment_note, 'Adjustment note', { max: 300 });
  if (method === 'warranty' && amount !== calculated && !note) throw bad('Say why the amount differs from the calculated refund');
  return { calculated, amount, note };
}

/** Builds the approval: settlement split, journal entry, subscription end. */
async function buildApproval(ctx: Ctx, r: any, body: any): Promise<{ stmts: Stmt[]; after: any }> {
  const refundDate = date(body.refund_date ?? ctx.today, 'Refund date');
  await assertOperatingDate(ctx, refundDate);
  if (refundDate < r.sale_date) throw bad('The refund date is before the sale');
  const sale = await one<any>(ctx.db, 'SELECT * FROM sales WHERE id = ?', r.sale_id);
  if (!sale || sale.voided_at) throw bad('This sale is voided');
  const paid = await one<{ p: number }>(ctx.db, 'SELECT COALESCE(SUM(pkr_amount),0) AS p FROM payments WHERE sale_id = ? AND voided_at IS NULL', r.sale_id);
  const credited = await one<{ c: number }>(ctx.db, "SELECT COALESCE(SUM(credit_amount),0) AS c FROM refunds WHERE sale_id = ? AND status = 'approved'", r.sale_id);
  const outstanding = Math.max(0, sale.total - paid!.p - credited!.c);
  const credit = Math.min(r.amount, outstanding);
  const cash = r.amount - credit;

  const lines: any[] = [{ account_id: (await systemAccount(ctx, 'refunds')).id, amount: r.amount, customer_id: r.customer_id, memo: r.number }];
  if (credit > 0) lines.push({ account_id: (await systemAccount(ctx, 'ar')).id, amount: -credit, customer_id: r.customer_id });
  let accountId: number | null = null;
  if (cash > 0) {
    if (!body.account_id) throw bad(`Rs ${(cash / 100).toLocaleString('en-PK')} has to be paid back. Choose the account it is paid from`);
    const acc = await getAccount(ctx, int(body.account_id, 'Account'));
    if (acc.kind !== 'money' || acc.book !== 'business') throw bad('Refunds are paid from a business money account');
    if (acc.currency !== 'PKR') throw bad('Refunds are paid from a PKR account. Move USD to a PKR account first');
    if (acc.archived_at) throw bad(`${acc.name} is archived`);
    accountId = acc.id;
    lines.push({ account_id: acc.id, amount: -cash, customer_id: r.customer_id });
  }
  const entry = await buildEntry(ctx, { date: refundDate, type: 'refund', memo: `Refund ${r.number}`, ref_type: 'refund', ref_id: r.id, lines });

  const stmts: Stmt[] = [...entry.stmts];
  const endSub = body.end_subscription === undefined ? !!r.end_subscription : !!body.end_subscription;
  let ended = 0;
  if (endSub && r.subscription_id) {
    const sub = await one<any>(ctx.db, 'SELECT * FROM subscriptions WHERE id = ?', r.subscription_id);
    if (sub && !sub.final_status) {
      ended = 1;
      // Cancelling frees its inventory slot too (slots only count running subscriptions).
      stmts.push(stmt(ctx.db, "UPDATE subscriptions SET final_status = 'cancelled', cancel_reason = ? WHERE id = ? AND final_status IS NULL", `Refunded (${r.number}): ${r.reason}`, sub.id));
    }
  }
  const method_note = str(body.method_note, 'Reference', { max: 200 });
  const after = { status: 'approved', credit_amount: credit, cash_amount: cash, account_id: accountId, refund_date: refundDate, end_subscription: endSub ? 1 : 0, ended_subscription: ended, method_note, journal_entry_id: entry.id };
  stmts.push(
    stmt(
      ctx.db,
      `UPDATE refunds SET status = 'approved', credit_amount = ?, cash_amount = ?, account_id = ?, refund_date = ?, end_subscription = ?, ended_subscription = ?, method_note = ?,
              journal_entry_id = ?, decided_by = ?, decided_at = ? WHERE id = ? AND status = 'pending'`,
      credit, cash, accountId, refundDate, after.end_subscription, ended, method_note, entry.id, ctx.userName, new Date().toISOString(), r.id,
    ),
  );
  return { stmts, after };
}

/** Records a refund claim. With approve: true it is approved and posted in the same step. */
export async function createRefund(ctx: Ctx, body: any) {
  const method = oneOf(body.method ?? 'warranty', 'Refund type', ['warranty', 'full', 'custom'] as const);
  const q = await quote(ctx, body);
  const sale = await one<any>(ctx.db, 'SELECT * FROM sales WHERE id = ?', q.sale_id);
  if (sale.voided_at) throw bad('This sale is voided');
  if (sale.is_opening) throw bad('Opening balances carried in from before go-live cannot be refunded here');
  if (q.has_pending) throw bad('This item already has a refund waiting for review');
  if (q.refundable <= 0) throw bad('This item is already fully refunded');
  if (q.issue_date < sale.date) throw bad('The date it stopped working is before the sale');
  if (q.issue_date > addDuration(ctx.today, 1, 'day')) throw bad('The date it stopped working is in the future');
  const reason = str(body.reason, 'What went wrong', { required: true, max: 300 })!;
  const { calculated, amount, note } = settleAmount(method, body, q);

  const id = await ctx.alloc('refunds');
  const num = await nextNumber(ctx, 'refund');
  const number = `RF-${ctx.today.slice(0, 4)}-${String(num.value).padStart(4, '0')}`;
  const w = q.warranty;
  const row = {
    id, number, sale_id: q.sale_id, sale_item_id: q.sale_item_id, subscription_id: q.subscription?.id ?? null, customer_id: sale.customer_id,
    method, reason, issue_date: q.issue_date, basis: w?.basis ?? null, item_price: q.price, period_days: w?.period_days ?? null,
    warranty_days: w?.warranty_days ?? null, days_used: w?.days_used ?? null, warranty_days_left: w?.warranty_days_left ?? null,
    calculated_amount: calculated, amount, adjustment_note: note, end_subscription: body.end_subscription === false ? 0 : 1,
  };
  const stmts: Stmt[] = [
    num.stmt,
    stmt(
      ctx.db,
      `INSERT INTO refunds (id, number, sale_id, sale_item_id, subscription_id, customer_id, status, method, reason, issue_date, basis, item_price, period_days,
                            warranty_days, days_used, warranty_days_left, calculated_amount, amount, adjustment_note, end_subscription, created_by)
       VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id, number, row.sale_id, row.sale_item_id, row.subscription_id, row.customer_id, method, reason, row.issue_date, row.basis, row.item_price, row.period_days,
      row.warranty_days, row.days_used, row.warranty_days_left, calculated, amount, note, row.end_subscription, ctx.userName,
    ),
    audit(ctx, 'create', 'refund', id, null, row),
  ];
  let approved: any = null;
  if (body.approve) {
    const a = await buildApproval(ctx, { ...row, sale_date: sale.date }, body);
    stmts.push(...a.stmts, audit(ctx, 'approve', 'refund', id, null, a.after));
    approved = a.after;
  }
  await ctx.db.batch(stmts);
  return { ...row, status: approved ? 'approved' : 'pending', ...(approved ?? {}) };
}

async function getRow(ctx: Ctx, id: number) {
  const r = await one<any>(ctx.db, 'SELECT r.*, s.date AS sale_date FROM refunds r JOIN sales s ON s.id = r.sale_id WHERE r.id = ?', id);
  if (!r) throw notFound('Refund');
  return r;
}

/** Approve a pending claim. The amount can still be adjusted here (with a note). */
export async function approveRefund(ctx: Ctx, id: number, body: any) {
  const r = await getRow(ctx, id);
  if (r.status !== 'pending') throw bad(`This refund is already ${r.status}`);
  const stmts: Stmt[] = [];
  if (body.amount !== undefined && body.amount !== null && body.amount !== '' && int(body.amount, 'Refund amount', { min: 1 }) !== r.amount) {
    const amount = int(body.amount, 'Refund amount', { min: 1 });
    const q = await quote(ctx, { sale_item_id: r.sale_item_id, issue_date: r.issue_date });
    if (amount > q.refundable) throw bad(`At most Rs ${(q.refundable / 100).toLocaleString('en-PK')} can still be refunded for this item`);
    const note = str(body.adjustment_note, 'Adjustment note', { max: 300 });
    if (amount !== r.calculated_amount && !note) throw bad('Say why the amount differs from the calculated refund');
    stmts.push(stmt(ctx.db, 'UPDATE refunds SET amount = ?, adjustment_note = ? WHERE id = ?', amount, note, id));
    r.amount = amount;
    r.adjustment_note = note;
  }
  const a = await buildApproval(ctx, r, body);
  await ctx.db.batch([...stmts, ...a.stmts, audit(ctx, 'approve', 'refund', id, { status: r.status, amount: r.amount }, { ...a.after, amount: r.amount })]);
  return { id, number: r.number, ...a.after, amount: r.amount };
}

export async function rejectRefund(ctx: Ctx, id: number, body: any) {
  const r = await getRow(ctx, id);
  if (r.status !== 'pending') throw bad(`This refund is already ${r.status}`);
  const reason = str(body?.reason, 'Reason', { required: true, max: 300 });
  await ctx.db.batch([
    stmt(ctx.db, "UPDATE refunds SET status = 'rejected', reject_reason = ?, decided_by = ?, decided_at = ? WHERE id = ? AND status = 'pending'", reason, ctx.userName, new Date().toISOString(), id),
    audit(ctx, 'reject', 'refund', id, { status: r.status }, { status: 'rejected', reason }),
  ]);
  return { ok: true };
}

/** Undo an approved refund: reversing entry, and the subscription it ended is running again. */
export async function voidRefund(ctx: Ctx, id: number, body: any) {
  const r = await getRow(ctx, id);
  if (r.status !== 'approved') throw bad('Only an approved refund can be voided');
  const reason = str(body?.reason, 'Reason', { required: true, max: 300 })!;
  const rev = await buildReversal(ctx, r.journal_entry_id, `Void refund ${r.number}: ${reason}`);
  const stmts: Stmt[] = [...rev.stmts];
  if (r.ended_subscription && r.subscription_id) {
    stmts.push(stmt(ctx.db, "UPDATE subscriptions SET final_status = NULL, cancel_reason = NULL WHERE id = ? AND final_status = 'cancelled'", r.subscription_id));
  }
  stmts.push(
    stmt(ctx.db, "UPDATE refunds SET status = 'voided', voided_at = ?, void_reason = ? WHERE id = ?", new Date().toISOString(), reason, id),
    audit(ctx, 'void', 'refund', id, r, { reason, reversal_id: rev.id }),
  );
  await ctx.db.batch(stmts);
  return { ok: true };
}

export async function listRefunds(ctx: Ctx, opts: { status?: string; customer_id?: number; sale_id?: number } = {}) {
  const where = ['1=1'];
  const args: unknown[] = [];
  if (opts.status) (where.push('r.status = ?'), args.push(opts.status));
  if (opts.customer_id) (where.push('r.customer_id = ?'), args.push(opts.customer_id));
  if (opts.sale_id) (where.push('r.sale_id = ?'), args.push(opts.sale_id));
  const rows = await all<any>(
    ctx.db,
    `SELECT r.*, s.number AS sale_number, s.date AS sale_date, c.code AS customer_code, c.name AS customer_name, c.whatsapp, c.phone,
            si.description AS item_description, a.name AS account_name
       FROM refunds r JOIN sales s ON s.id = r.sale_id JOIN customers c ON c.id = r.customer_id JOIN sale_items si ON si.id = r.sale_item_id
       LEFT JOIN accounts a ON a.id = r.account_id
      WHERE ${where.join(' AND ')}
      ORDER BY CASE r.status WHEN 'pending' THEN 0 ELSE 1 END, COALESCE(r.refund_date, r.issue_date) DESC, r.id DESC LIMIT 1000`,
    ...args,
  );
  const summary = await one<any>(
    ctx.db,
    `SELECT COUNT(CASE WHEN status = 'pending' THEN 1 END) AS pending_count,
            COALESCE(SUM(CASE WHEN status = 'pending' THEN amount END),0) AS pending_amount,
            COALESCE(SUM(CASE WHEN status = 'approved' THEN amount END),0) AS refunded,
            COALESCE(SUM(CASE WHEN status = 'approved' THEN cash_amount END),0) AS paid_back,
            COALESCE(SUM(CASE WHEN status = 'approved' THEN credit_amount END),0) AS credited,
            COALESCE(SUM(CASE WHEN status = 'approved' AND substr(refund_date,1,7) = ? THEN amount END),0) AS this_month
       FROM refunds`,
    ctx.today.slice(0, 7),
  );
  return { refunds: rows, summary };
}
