// Sales, payments (receipts) and subscriptions.
// A sale only creates an amount owed. Money arrives only through a payment.
import { addDuration, all, audit, bad, date, daysBetween, int, notFound, one, stmt, str, type Ctx, type Stmt } from '../db.ts';
import { accountCount, assignmentOfSubscription, buildAssignment, pickAccounts } from './inventory.ts';
import { assertOperatingDate, buildEntry, buildReversal, getAccount, getSetting, nextNumber, pkrOf, systemAccount } from './ledger.ts';

const year = (d: string) => d.slice(0, 4);
const durationUnit = (u: unknown) => {
  if (u !== 'day' && u !== 'month' && u !== 'year') throw bad('Duration unit must be days, months or years');
  return u;
};
/** Expiry from an explicit date, or start + duration. */
function expiryFrom(body: any, start: string, fallback?: { value: number; unit: 'day' | 'month' | 'year' } | null): string {
  if (body.expiry_date) return date(body.expiry_date, 'Expiry date');
  if (body.duration_value) return addDuration(start, int(body.duration_value, 'Duration', { min: 1 }), durationUnit(body.duration_unit ?? 'month'));
  if (fallback) return addDuration(start, fallback.value, fallback.unit);
  throw bad('Enter a duration');
}

async function saleOutstanding(ctx: Ctx, saleId: number) {
  const s = await one<any>(ctx.db, 'SELECT * FROM sales WHERE id = ?', saleId);
  if (!s) throw notFound('Sale');
  const paid = await one<{ p: number }>(ctx.db, 'SELECT COALESCE(SUM(pkr_amount),0) AS p FROM payments WHERE sale_id = ? AND voided_at IS NULL', saleId);
  const r = await one<{ refunded: number; credited: number }>(
    ctx.db,
    "SELECT COALESCE(SUM(amount),0) AS refunded, COALESCE(SUM(credit_amount),0) AS credited FROM refunds WHERE sale_id = ? AND status = 'approved'",
    saleId,
  );
  // An approved refund first cancels what the customer still owed (credit); only the rest is paid back.
  return { sale: s, paid: paid!.p, refunded: r!.refunded, credited: r!.credited, outstanding: s.voided_at ? 0 : s.total - paid!.p - r!.credited };
}

interface PaymentInput {
  account_id: number;
  amount: number;
  fx_rate?: number | null;
  date: string;
  method_note?: string | null;
}

async function buildPayment(ctx: Ctx, saleId: number, customerId: number, outstanding: number, p: PaymentInput) {
  const acc = await getAccount(ctx, p.account_id);
  if (acc.kind !== 'money' || acc.book !== 'business') throw bad('Customer payments go into a business money account');
  if (acc.archived_at) throw bad(`${acc.name} is archived`);
  const amount = int(p.amount, 'Payment amount', { min: 1 });
  const fx = acc.currency === 'USD' ? int(p.fx_rate, 'Exchange rate', { min: 1 }) : null;
  const pkr = pkrOf(acc, amount, fx);
  if (pkr > outstanding) throw bad(`Payment (Rs ${pkr / 100}) is more than what is owed (Rs ${outstanding / 100})`);
  const d = date(p.date, 'Payment date');
  await assertOperatingDate(ctx, d);
  const ar = await systemAccount(ctx, 'ar');
  const num = await nextNumber(ctx, 'payment');
  const number = `R-${year(d)}-${String(num.value).padStart(4, '0')}`;
  const id = await ctx.alloc('payments');
  const entry = await buildEntry(ctx, {
    date: d,
    type: 'payment',
    memo: `Payment ${number}`,
    ref_type: 'payment',
    ref_id: id,
    lines: [
      { account_id: acc.id, amount, fx_rate: fx, pkr_amount: acc.currency === 'USD' ? pkr : undefined, customer_id: customerId },
      { account_id: ar.id, amount: -pkr, customer_id: customerId },
    ],
  });
  const method_note = str(p.method_note, 'Payment note', { max: 200 });
  const stmts: Stmt[] = [
    num.stmt,
    ...entry.stmts,
    stmt(
      ctx.db,
      `INSERT INTO payments (id, number, customer_id, sale_id, account_id, date, amount, fx_rate, pkr_amount, method_note, journal_entry_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id, number, customerId, saleId, acc.id, d, amount, fx, pkr, method_note, entry.id,
    ),
  ];
  return { id, number, pkr, stmts };
}

export async function createSale(ctx: Ctx, body: any) {
  const customer = await one<any>(ctx.db, 'SELECT * FROM customers WHERE id = ?', int(body.customer_id, 'Customer'));
  if (!customer) throw notFound('Customer');
  const d = date(body.date ?? ctx.today, 'Sale date');
  await assertOperatingDate(ctx, d);
  if (!Array.isArray(body.items) || !body.items.length) throw bad('Add at least one product');

  // Renewals: one subscription (renew_from_subscription_id) or several at once (renew_from_subscription_ids,
  // e.g. "Renew all" on a group of screens). Each unit of the matching product renews one of them, in order.
  const renewIds: number[] = Array.isArray(body.renew_from_subscription_ids) && body.renew_from_subscription_ids.length
    ? body.renew_from_subscription_ids.map((x: any) => int(x, 'Renewal'))
    : body.renew_from_subscription_id ? [int(body.renew_from_subscription_id, 'Renewal')] : [];
  if (new Set(renewIds).size !== renewIds.length) throw bad('The same subscription is listed twice');
  if (renewIds.length > 100) throw bad('Renew 100 or fewer at once');
  const renewFroms: any[] = [];
  for (const rid of renewIds) {
    const r = await one<any>(ctx.db, 'SELECT * FROM subscriptions WHERE id = ?', rid);
    if (!r) throw notFound('Subscription to renew');
    if (r.final_status) throw bad(`That subscription is already ${r.final_status}`);
    if (r.customer_id !== customer.id) throw bad('Renewal must be for the same customer');
    renewFroms.push(r);
  }
  const renewQueue = renewFroms.slice(); // taken one per unit of the same product

  const saleId = await ctx.alloc('sales');
  const items: any[] = [];
  const subs: any[] = [];
  const assignStmts: Stmt[] = [];
  const assigned: any[] = [];
  const taken = new Map<number, Set<number>>();
  let subtotal = 0;
  // Accounts already given to a unit in this sale, per product: each unit of a product gets its own account.
  const usedInSale = new Map<number, Set<number>>();
  for (const [i, it] of body.items.entries()) {
    const product = it.product_id ? await one<any>(ctx.db, 'SELECT * FROM products WHERE id = ?', int(it.product_id, 'Product')) : null;
    if (it.product_id && !product) throw notFound('Product');
    if (product?.archived_at) throw bad(`${product.name} is archived`);
    const description = str(it.description, 'Item description', { max: 200 }) ?? product?.name;
    if (!description) throw bad(`Item ${i + 1} needs a product or description`);
    const qty = int(it.qty ?? 1, 'Quantity', { min: 1 });
    if (qty > 100) throw bad('Quantity must be 100 or fewer');
    const unit_price = int(it.unit_price ?? product?.default_price, 'Price', { min: 0 });
    subtotal += qty * unit_price;
    // Warranty: typed on the sale item, else the product's default. Blank/null = no warranty.
    const wRaw = it.warranty_days;
    const warranty_days = wRaw === undefined ? (product?.warranty_days ?? null) : wRaw === null || wRaw === '' ? null : int(wRaw, 'Warranty days', { min: 0 });
    if (warranty_days !== null && warranty_days > 3660) throw bad('Warranty must be 3660 days or fewer');

    // A subscription sold with Qty N is N separate subscriptions (one per account/slot), each its own sale line,
    // so every unit has its own expiry, slot, renewal and refund. Other products keep one line with the quantity.
    const isSub = product?.type === 'subscription';
    const units = isSub ? qty : 1;
    const lineQty = isSub ? 1 : qty;

    // Account choice per unit: an id, 'auto' (next free account), 'keep' (renewal: same as before) or null (none).
    const norm = (v: any) => (v === 'auto' || v === 'keep' ? v : v === null || v === '' || v === undefined ? null : int(v, 'Account'));
    // Which old subscription each unit renews (if any), and the screen it held.
    const renewOf: (any | null)[] = Array.from({ length: units }, () => {
      if (!product) return null;
      const j = renewQueue.findIndex((r) => r.product_id === product.id);
      return j < 0 ? null : renewQueue.splice(j, 1)[0];
    });
    const prevs: (any | null)[] = [];
    for (const r of renewOf) prevs.push(r ? await assignmentOfSubscription(ctx, r.id) : null);
    const prev = prevs.find(Boolean) ?? null; // 'keep' on a unit with no screen of its own uses this account
    let specs: any[];
    if (Array.isArray(it.accounts)) specs = Array.from({ length: units }, (_, k) => norm(k < it.accounts.length ? it.accounts[k] : 'auto'));
    else if (it.inventory_account_id !== undefined) {
      const first = norm(it.inventory_account_id);
      specs = Array.from({ length: units }, (_, k) => (k === 0 ? first : first === null ? null : 'auto'));
    } else specs = Array.from({ length: units }, (_, k) => (prevs[k] ? 'keep' : null));
    const profiles: any[] = Array.isArray(it.profile_names) ? it.profile_names : [it.profile_name];
    if (specs.some((x) => x !== null) && !product) throw bad('Pick a product before choosing an account');
    if (product && specs.some((x) => x === 'auto') && (await accountCount(ctx, product.id)) === 0) {
      specs = specs.map((x) => (x === 'auto' ? null : x)); // nothing in inventory for this product: no slot to give
    }
    if (product && !usedInSale.has(product.id)) usedInSale.set(product.id, new Set());
    const used = product ? usedInSale.get(product.id)! : new Set<number>();

    const unitRows: { itemId: number; subId: number | null; renewal: any | null }[] = [];
    for (let k = 0; k < units; k++) {
      const itemId = await ctx.alloc('sale_items');
      items.push({ id: itemId, product_id: product?.id ?? null, description, qty: lineQty, unit_price, line_total: lineQty * unit_price, warranty_days });
      let subId: number | null = null;
      const renewal = renewOf[k];
      if (isSub) {
        let start = it.start_date ? date(it.start_date, 'Start date') : d;
        if (renewal && !it.start_date) {
          // Renewal continues from the old expiry; if it already lapsed, from the sale date.
          const nextDay = addDuration(renewal.expiry_date, 1, 'day');
          start = nextDay > d ? nextDay : d;
        }
        // Expiry = start + duration (as chosen on the sale, else the product's). A typed expiry date still wins.
        const expiry = it.expiry_date
          ? date(it.expiry_date, 'Expiry date')
          : it.duration_value
            ? addDuration(start, int(it.duration_value, 'Duration', { min: 1 }), durationUnit(it.duration_unit))
            : addDuration(start, product.duration_value, product.duration_unit);
        if (expiry < start) throw bad('Expiry is before start');
        subId = await ctx.alloc('subscriptions');
        subs.push({
          id: subId,
          sale_item_id: itemId,
          product_id: product.id,
          product_name: product.name,
          start_date: start,
          expiry_date: expiry,
          price: lineQty * unit_price,
          account_note: str(Array.isArray(it.account_notes) ? it.account_notes[k] : it.account_note, 'Account / screen', { max: 120 }),
          renewal,
        });
      }
      unitRows.push({ itemId, subId, renewal });
    }

    // Chosen accounts first (so they're reserved), then the automatic ones from what is left.
    const assignOne = async (k: number, accountId: number, replaces: any) => {
      const a = await buildAssignment(
        ctx,
        { accountId, productId: product.id, customerId: customer.id, subscriptionId: unitRows[k].subId, saleItemId: unitRows[k].itemId, profileName: profiles[k] ?? (specs[k] === 'keep' ? (prevs[k] ?? (k === 0 ? prev : null))?.profile_name : undefined), replaces },
        taken,
      );
      used.add(accountId);
      assignStmts.push(...a.stmts);
      assigned.push(a.row);
    };
    for (let k = 0; k < units; k++) {
      let spec = specs[k];
      if (spec === 'keep') {
        const own = prevs[k] ?? prev;
        if (!own) { specs[k] = 'auto'; continue; }
        spec = own.account_id;
      }
      if (typeof spec !== 'number') continue;
      const p = prevs[k];
      await assignOne(k, spec, p && p.account_id === spec ? { subscriptionId: renewOf[k].id, slot: p.slot_no } : null);
    }
    const autoUnits = specs.map((x, k) => (x === 'auto' ? k : -1)).filter((k) => k >= 0);
    if (autoUnits.length) {
      const picked = await pickAccounts(ctx, { productId: product.id, productName: product.name, customerId: customer.id, n: autoUnits.length, exclude: used }, taken);
      for (const [j, k] of autoUnits.entries()) await assignOne(k, picked[j], null);
    }
  }
  const discount = int(body.discount ?? 0, 'Discount', { min: 0 });
  if (discount > subtotal) throw bad('Discount is more than the total');
  const total = subtotal - discount;

  const num = await nextNumber(ctx, 'sale');
  const number = `S-${year(d)}-${String(num.value).padStart(4, '0')}`;
  const ar = await systemAccount(ctx, 'ar');
  const rev = await systemAccount(ctx, 'sales');
  const stmts: Stmt[] = [
    num.stmt,
    stmt(
      ctx.db,
      'INSERT INTO sales (id, number, customer_id, date, subtotal, discount, total, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      saleId, number, customer.id, d, subtotal, discount, total, str(body.notes, 'Notes', { max: 1000 }),
    ),
  ];
  for (const it of items) {
    stmts.push(stmt(ctx.db, 'INSERT INTO sale_items (id, sale_id, product_id, description, qty, unit_price, line_total, warranty_days) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', it.id, saleId, it.product_id, it.description, it.qty, it.unit_price, it.line_total, it.warranty_days));
  }
  let entryId: number | null = null;
  if (total > 0) {
    const entry = await buildEntry(ctx, {
      date: d,
      type: 'sale',
      memo: `Sale ${number}`,
      ref_type: 'sale',
      ref_id: saleId,
      lines: [
        { account_id: ar.id, amount: total, customer_id: customer.id },
        { account_id: rev.id, amount: -total, customer_id: customer.id },
      ],
    });
    entryId = entry.id;
    stmts.push(...entry.stmts, stmt(ctx.db, 'UPDATE sales SET journal_entry_id = ? WHERE id = ?', entry.id, saleId));
  }
  for (const s of subs) {
    const isRenewal = !!s.renewal;
    stmts.push(
      stmt(
        ctx.db,
        `INSERT INTO subscriptions (id, customer_id, product_id, product_name, sale_id, sale_item_id, start_date, expiry_date, price, renewed_from_id, account_note)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        s.id, customer.id, s.product_id, s.product_name, saleId, s.sale_item_id, s.start_date, s.expiry_date, s.price, isRenewal ? s.renewal.id : null, s.account_note ?? (isRenewal ? s.renewal.account_note : null),
      ),
    );
    if (isRenewal) {
      stmts.push(stmt(ctx.db, "UPDATE subscriptions SET final_status = 'renewed', renewed_to_id = ? WHERE id = ? AND final_status IS NULL", s.id, s.renewal.id));
    }
  }
  if (renewQueue.length) {
    throw bad(renewFroms.length === 1 ? 'A renewal must include the same product' : `Qty must cover every screen being renewed (${renewQueue.length} left over)`);
  }
  stmts.push(...assignStmts); // after the subscriptions they point at

  let payment: { id: number; number: string } | null = null;
  if (body.payment && Number(body.payment.amount) > 0) {
    const p = await buildPayment(ctx, saleId, customer.id, total, { ...body.payment, date: body.payment.date ?? d });
    stmts.push(...p.stmts);
    payment = { id: p.id, number: p.number };
  }
  stmts.push(audit(ctx, 'create', 'sale', saleId, null, { number, customer_id: customer.id, date: d, items, discount, total, subscriptions: subs.map(({ renewal, ...s }) => ({ ...s, renewed_from_id: renewal?.id ?? null })), accounts: assigned, payment, renew_from: renewIds.length > 1 ? renewIds : renewIds[0] ?? null, entry_id: entryId }));
  await ctx.db.batch(stmts);
  return { id: saleId, number, total, payment, subscriptions: subs, accounts: assigned };
}

/** Money a customer already owed on the go-live date. No revenue: it is offset to opening balance. */
export async function createOpeningReceivable(ctx: Ctx, body: any) {
  const customer = await one<any>(ctx.db, 'SELECT * FROM customers WHERE id = ?', int(body.customer_id, 'Customer'));
  if (!customer) throw notFound('Customer');
  const amount = int(body.amount, 'Amount owed', { min: 1 });
  const d = await getSetting(ctx, 'go_live_date');
  const description = str(body.description, 'Description', { max: 200 }) ?? 'Balance owed before go-live';
  const saleId = await ctx.alloc('sales');
  const num = await nextNumber(ctx, 'sale');
  const number = `S-${year(d)}-${String(num.value).padStart(4, '0')}`;
  const ar = await systemAccount(ctx, 'ar');
  const ob = await systemAccount(ctx, 'opening_business');
  const entry = await buildEntry(ctx, {
    date: d,
    type: 'opening',
    memo: `Opening receivable ${customer.code}`,
    ref_type: 'sale',
    ref_id: saleId,
    lines: [
      { account_id: ar.id, amount, customer_id: customer.id },
      { account_id: ob.id, amount: -amount },
    ],
  });
  await ctx.db.batch([
    num.stmt,
    ...entry.stmts,
    stmt(ctx.db, 'INSERT INTO sales (id, number, customer_id, date, is_opening, subtotal, discount, total, notes, journal_entry_id) VALUES (?, ?, ?, ?, 1, ?, 0, ?, ?, ?)', saleId, number, customer.id, d, amount, amount, description, entry.id),
    stmt(ctx.db, 'INSERT INTO sale_items (id, sale_id, description, qty, unit_price, line_total) VALUES (?, ?, ?, 1, ?, ?)', await ctx.alloc('sale_items'), saleId, description, amount, amount),
    audit(ctx, 'create', 'opening_receivable', saleId, null, { customer_id: customer.id, amount, description }),
  ]);
  return { id: saleId, number };
}

export async function recordPayment(ctx: Ctx, saleId: number, body: any) {
  const { sale, outstanding } = await saleOutstanding(ctx, saleId);
  if (sale.voided_at) throw bad('This sale is voided');
  if (outstanding <= 0) throw bad('This sale is already fully paid');
  const p = await buildPayment(ctx, saleId, sale.customer_id, outstanding, { ...body, date: body.date ?? ctx.today });
  await ctx.db.batch([...p.stmts, audit(ctx, 'create', 'payment', p.id, null, { sale_id: saleId, ...body, pkr_amount: p.pkr })]);
  return { id: p.id, number: p.number };
}

export async function voidPayment(ctx: Ctx, paymentId: number, body: any) {
  const p = await one<any>(ctx.db, 'SELECT * FROM payments WHERE id = ?', paymentId);
  if (!p) throw notFound('Payment');
  if (p.voided_at) throw bad('Payment is already voided');
  const paidOut = await one<{ n: number }>(ctx.db, "SELECT COUNT(*) AS n FROM refunds WHERE sale_id = ? AND status = 'approved' AND cash_amount > 0", p.sale_id);
  if (paidOut!.n > 0) throw bad('Money from this sale was refunded to the customer. Void that refund first, then the payment');
  const reason = str(body.reason, 'Reason', { required: true, max: 300 })!;
  const r = await buildReversal(ctx, p.journal_entry_id, `Void payment ${p.number}: ${reason}`);
  await ctx.db.batch([
    ...r.stmts,
    stmt(ctx.db, 'UPDATE payments SET voided_at = ?, void_reason = ? WHERE id = ?', new Date().toISOString(), reason, paymentId),
    audit(ctx, 'void', 'payment', paymentId, p, { reason, reversal_id: r.id }),
  ]);
  return { ok: true };
}

export async function voidSale(ctx: Ctx, saleId: number, body: any) {
  const { sale } = await saleOutstanding(ctx, saleId);
  if (sale.voided_at) throw bad('Sale is already voided');
  const live = await one<{ n: number }>(ctx.db, 'SELECT COUNT(*) AS n FROM payments WHERE sale_id = ? AND voided_at IS NULL', saleId);
  if (live!.n > 0) throw bad('Void its payments first (refund recorded), then void the sale');
  const open = await one<{ n: number }>(ctx.db, "SELECT COUNT(*) AS n FROM refunds WHERE sale_id = ? AND status IN ('pending','approved')", saleId);
  if (open!.n > 0) throw bad('This sale has refunds. Reject or void them first, then void the sale');
  const reason = str(body.reason, 'Reason', { required: true, max: 300 })!;
  const stmts: Stmt[] = [];
  if (sale.journal_entry_id) {
    const r = await buildReversal(ctx, sale.journal_entry_id, `Void sale ${sale.number}: ${reason}`);
    stmts.push(...r.stmts);
  }
  const subs = await all<any>(ctx.db, 'SELECT * FROM subscriptions WHERE sale_id = ?', saleId);
  for (const s of subs) {
    stmts.push(stmt(ctx.db, "UPDATE subscriptions SET final_status = 'cancelled', cancel_reason = ? WHERE id = ?", `Sale ${sale.number} voided`, s.id));
    if (s.renewed_from_id) {
      // Undo the renewal link so the earlier subscription shows up for renewal again.
      stmts.push(stmt(ctx.db, 'UPDATE subscriptions SET final_status = NULL, renewed_to_id = NULL WHERE id = ? AND renewed_to_id = ?', s.renewed_from_id, s.id));
    }
  }
  stmts.push(
    stmt(ctx.db, 'UPDATE sales SET voided_at = ?, void_reason = ? WHERE id = ?', new Date().toISOString(), reason, saleId),
    audit(ctx, 'void', 'sale', saleId, sale, { reason }),
  );
  await ctx.db.batch(stmts);
  return { ok: true };
}

export async function listSales(ctx: Ctx, opts: { from?: string; to?: string; status?: string; limit?: number } = {}) {
  const where = ['1=1'];
  const args: unknown[] = [];
  if (opts.from) (where.push('s.date >= ?'), args.push(opts.from));
  if (opts.to) (where.push('s.date <= ?'), args.push(opts.to));
  const rows = await all<any>(
    ctx.db,
    `SELECT s.*, c.code AS customer_code, c.name AS customer_name,
            (SELECT GROUP_CONCAT(description, ', ') FROM sale_items WHERE sale_id = s.id) AS items,
            COALESCE((SELECT SUM(pkr_amount) FROM payments WHERE sale_id = s.id AND voided_at IS NULL), 0) AS paid,
            COALESCE((SELECT SUM(amount) FROM refunds WHERE sale_id = s.id AND status = 'approved'), 0) AS refunded,
            COALESCE((SELECT SUM(credit_amount) FROM refunds WHERE sale_id = s.id AND status = 'approved'), 0) AS credited,
            (SELECT COUNT(*) FROM refunds WHERE sale_id = s.id AND status = 'pending') AS refunds_pending
       FROM sales s JOIN customers c ON c.id = s.customer_id
      WHERE ${where.join(' AND ')}
      ORDER BY s.date DESC, s.id DESC LIMIT ?`,
    ...args,
    Math.min(opts.limit ?? 200, 1000),
  );
  for (const r of rows) {
    r.outstanding = r.voided_at ? 0 : r.total - r.paid - r.credited;
    r.payment_status = r.voided_at
      ? 'void'
      : r.refunded > 0 && r.refunded >= r.total
        ? 'refunded'
        : r.outstanding <= 0
          ? 'paid'
          : r.paid > 0
            ? 'partly paid'
            : 'unpaid';
  }
  return opts.status ? rows.filter((r) => r.payment_status === opts.status) : rows;
}

export async function getSale(ctx: Ctx, id: number) {
  const { sale, paid, outstanding, refunded, credited } = await saleOutstanding(ctx, id);
  sale.paid = paid;
  sale.outstanding = outstanding;
  sale.refunded = refunded;
  sale.credited = credited;
  sale.customer = await one(ctx.db, 'SELECT * FROM customers WHERE id = ?', sale.customer_id);
  sale.items = await all(
    ctx.db,
    `SELECT si.*, i.code AS account_code, i.login AS account_login, a.slot_no, a.profile_name, a.account_id
       FROM sale_items si LEFT JOIN account_assignments a ON a.sale_item_id = si.id LEFT JOIN inventory_accounts i ON i.id = a.account_id
      WHERE si.sale_id = ? ORDER BY si.id`,
    id,
  );
  sale.payments = await all(ctx.db, 'SELECT p.*, a.name AS account_name, a.currency FROM payments p JOIN accounts a ON a.id = p.account_id WHERE sale_id = ? ORDER BY p.id', id);
  sale.subscriptions = await all(ctx.db, 'SELECT * FROM subscriptions WHERE sale_id = ?', id);
  sale.refunds = await all(
    ctx.db,
    `SELECT r.*, si.description AS item_description, a.name AS account_name, cu.name AS customer_name, cu.whatsapp, cu.phone
       FROM refunds r JOIN sale_items si ON si.id = r.sale_item_id JOIN customers cu ON cu.id = r.customer_id LEFT JOIN accounts a ON a.id = r.account_id
      WHERE r.sale_id = ? ORDER BY r.id DESC`,
    id,
  );
  return sale;
}

/** Everything a receipt shows, computed at the time of that payment. */
export async function getReceipt(ctx: Ctx, paymentId: number) {
  const p = await one<any>(ctx.db, 'SELECT p.*, a.name AS account_name, a.currency FROM payments p JOIN accounts a ON a.id = p.account_id WHERE p.id = ?', paymentId);
  if (!p) throw notFound('Receipt');
  const sale = await getSale(ctx, p.sale_id);
  const paidUpTo = await one<{ s: number }>(
    ctx.db,
    'SELECT COALESCE(SUM(pkr_amount),0) AS s FROM payments WHERE sale_id = ? AND voided_at IS NULL AND id <= ?',
    p.sale_id,
    p.id,
  );
  const settings = Object.fromEntries((await all<any>(ctx.db, 'SELECT key, value FROM settings')).map((r) => [r.key, r.value]));
  return {
    payment: p,
    sale: { number: sale.number, date: sale.date, items: sale.items, subtotal: sale.subtotal, discount: sale.discount, total: sale.total },
    customer: sale.customer,
    subscriptions: sale.subscriptions,
    paid_to_date: paidUpTo!.s,
    remaining: Math.max(0, sale.total - paidUpTo!.s - (sale.credited ?? 0)),
    business: { name: settings.business_name, whatsapp: settings.whatsapp_number, footer: settings.receipt_footer },
  };
}

// ---------------- Subscriptions ----------------

export type SubStatus = 'active' | 'expiring' | 'expired' | 'renewed' | 'cancelled' | 'refunded';

export function subStatus(s: { final_status: string | null; expiry_date: string; refund_number?: string | null }, today: string): { status: SubStatus; days_left: number } {
  const days_left = daysBetween(today, s.expiry_date);
  if (s.final_status === 'cancelled' && s.refund_number) return { status: 'refunded', days_left };
  if (s.final_status === 'renewed' || s.final_status === 'cancelled') return { status: s.final_status, days_left };
  if (days_left < 0) return { status: 'expired', days_left };
  if (days_left <= 7) return { status: 'expiring', days_left };
  return { status: 'active', days_left };
}

export async function listSubscriptions(ctx: Ctx, opts: { status?: string; customer_id?: number; within_days?: number } = {}) {
  const where = ['1=1'];
  const args: unknown[] = [];
  if (opts.customer_id) (where.push('s.customer_id = ?'), args.push(opts.customer_id));
  if (opts.status === 'open') where.push('s.final_status IS NULL');
  const rows = await all<any>(
    ctx.db,
    `SELECT s.*, c.code AS customer_code, c.name AS customer_name, c.whatsapp, c.phone,
            (SELECT COALESCE(SUM(p.pkr_amount),0) FROM payments p WHERE p.sale_id = s.sale_id AND p.voided_at IS NULL) AS sale_paid,
            (SELECT total FROM sales WHERE id = s.sale_id) AS sale_total,
            (SELECT i.code FROM account_assignments a JOIN inventory_accounts i ON i.id = a.account_id
              WHERE a.subscription_id = s.id AND a.released_at IS NULL ORDER BY a.id DESC LIMIT 1) AS inventory_code,
            (SELECT i.login FROM account_assignments a JOIN inventory_accounts i ON i.id = a.account_id
              WHERE a.subscription_id = s.id AND a.released_at IS NULL ORDER BY a.id DESC LIMIT 1) AS account_email,
            (SELECT a.profile_name FROM account_assignments a
              WHERE a.subscription_id = s.id AND a.released_at IS NULL ORDER BY a.id DESC LIMIT 1) AS profile_name,
            (SELECT r.number FROM refunds r WHERE r.subscription_id = s.id AND r.status = 'approved' AND r.ended_subscription = 1 ORDER BY r.id DESC LIMIT 1) AS refund_number
       FROM subscriptions s JOIN customers c ON c.id = s.customer_id
      WHERE ${where.join(' AND ')}
      ORDER BY s.expiry_date ASC LIMIT 2000`,
    ...args,
  );
  const out = rows.map((r) => ({ ...r, ...subStatus(r, ctx.today) }));
  return out.filter((r) => {
    if (opts.within_days !== undefined && r.days_left > opts.within_days) return false;
    if (opts.status && opts.status !== 'open' && r.status !== opts.status) return false;
    return true;
  });
}

/** Renewal board: open subscriptions grouped by how soon they expire. */
export async function renewalBoard(ctx: Ctx) {
  const open = await listSubscriptions(ctx, { status: 'open', within_days: 31 });
  const lapsedLimit = -60; // older lapses drop off the board (still visible in Subscriptions)
  const board = { overdue: [] as any[], today: [] as any[], next3: [] as any[], next7: [] as any[], later: [] as any[] };
  for (const s of open) {
    if (s.days_left < 0) {
      if (s.days_left >= lapsedLimit) board.overdue.push(s);
    } else if (s.days_left === 0) board.today.push(s);
    else if (s.days_left <= 3) board.next3.push(s);
    else if (s.days_left <= 7) board.next7.push(s);
    else board.later.push(s);
  }
  board.overdue.reverse();
  return board;
}

/** Subscriptions still running on go-live day, carried in for renewal tracking. No money involved. */
export async function createOpeningSubscription(ctx: Ctx, body: any) {
  const customer = await one<any>(ctx.db, 'SELECT * FROM customers WHERE id = ?', int(body.customer_id, 'Customer'));
  if (!customer) throw notFound('Customer');
  const product = body.product_id ? await one<any>(ctx.db, 'SELECT * FROM products WHERE id = ?', int(body.product_id, 'Product')) : null;
  const product_name = product?.name ?? str(body.product_name, 'Product', { required: true, max: 120 });
  const start = body.start_date ? date(body.start_date, 'Start date') : ctx.today;
  const expiry = expiryFrom(body, start, product?.duration_value ? { value: product.duration_value, unit: product.duration_unit } : null);
  const price = int(body.price ?? product?.default_price ?? 0, 'Renewal price', { min: 0 });
  const id = await ctx.alloc('subscriptions');
  const row: any = { id, customer_id: customer.id, product_id: product?.id ?? null, product_name, start_date: start, expiry_date: expiry, price, account_note: str(body.account_note, 'Account / screen', { max: 120 }), notes: str(body.notes, 'Notes', { max: 1000 }) };
  if (expiry < start) throw bad('Expiry is before start');
  const extra: Stmt[] = [];
  if (body.inventory_account_id) {
    if (!product) throw bad('Pick a product before choosing an account');
    const a = await buildAssignment(ctx, { accountId: Number(body.inventory_account_id), productId: product.id, customerId: customer.id, subscriptionId: id, saleItemId: null, profileName: body.profile_name }, new Map());
    extra.push(...a.stmts);
    row.account = a.row;
  }
  await ctx.db.batch([
    stmt(
      ctx.db,
      'INSERT INTO subscriptions (id, customer_id, product_id, product_name, start_date, expiry_date, price, is_opening, account_note, notes) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)',
      row.id, row.customer_id, row.product_id, row.product_name, row.start_date, row.expiry_date, row.price, row.account_note, row.notes,
    ),
    ...extra,
    audit(ctx, 'create', 'opening_subscription', id, null, row),
  ]);
  return row;
}

export async function updateSubscription(ctx: Ctx, id: number, body: any) {
  const before = await one<any>(ctx.db, 'SELECT * FROM subscriptions WHERE id = ?', id);
  if (!before) throw notFound('Subscription');
  const after: any = {
    start_date: body.start_date !== undefined ? date(body.start_date, 'Start date') : before.start_date,
    expiry_date: before.expiry_date,
    account_note: body.account_note !== undefined ? str(body.account_note, 'Account / screen', { max: 120 }) : before.account_note,
    notes: body.notes !== undefined ? str(body.notes, 'Notes', { max: 1000 }) : before.notes,
    price: body.price !== undefined ? int(body.price, 'Renewal price', { min: 0 }) : before.price,
    final_status: before.final_status,
    cancel_reason: before.cancel_reason,
  };
  if (body.expiry_date !== undefined) after.expiry_date = date(body.expiry_date, 'Expiry date');
  else if (body.duration_value) after.expiry_date = expiryFrom(body, after.start_date);
  if (body.cancel) {
    if (before.final_status) throw bad(`Already ${before.final_status}`);
    after.final_status = 'cancelled';
    after.cancel_reason = str(body.cancel_reason, 'Reason', { required: true, max: 300 });
  }
  if (body.reopen) {
    if (before.final_status !== 'cancelled') throw bad('Only a cancelled subscription can be reopened');
    after.final_status = null;
    after.cancel_reason = null;
  }
  if (after.expiry_date < after.start_date) throw bad('Expiry is before start');
  await ctx.db.batch([
    stmt(
      ctx.db,
      'UPDATE subscriptions SET expiry_date = ?, start_date = ?, account_note = ?, notes = ?, price = ?, final_status = ?, cancel_reason = ? WHERE id = ?',
      after.expiry_date, after.start_date, after.account_note, after.notes, after.price, after.final_status, after.cancel_reason, id,
    ),
    audit(ctx, 'update', 'subscription', id, before, after),
  ]);
  return { ...before, ...after };
}
