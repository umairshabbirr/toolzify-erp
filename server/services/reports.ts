// Release 2: funds, USD rates, month lock, reports.
import { all, audit, bad, date, int, notFound, one, str, stmt, type Ctx } from '../db.ts';
import { accountBalances, assertNotLocked, assertOperatingDate, getSetting } from './ledger.ts';

import { percentTotalOk, splitPlan } from '../../shared/funds.ts';

const RATE_SCALE = 10000;

// ---------- Funds ----------

/** Next date (today or later) that falls on `day` of the month; short months use their last day. */
export function nextDue(today: string, day: number): string {
  const [y, m, d] = today.split('-').map(Number);
  const pick = (yy: number, mm: number) => {
    const last = new Date(Date.UTC(yy, mm, 0)).getUTCDate();
    return `${yy}-${String(mm).padStart(2, '0')}-${String(Math.min(day, last)).padStart(2, '0')}`;
  };
  const thisMonth = pick(y, m);
  if (Number(thisMonth.slice(8)) >= d) return thisMonth;
  return m === 12 ? pick(y + 1, 1) : pick(y, m + 1);
}

export async function fundSummary(ctx: Ctx) {
  const funds = await all<any>(
    ctx.db,
    `SELECT f.*,
       COALESCE((SELECT SUM(amount) FROM fund_allocations WHERE fund_id = f.id AND voided_at IS NULL), 0) AS allocated,
       COALESCE((SELECT SUM(l.pkr_amount) FROM journal_lines l JOIN accounts a ON a.id = l.account_id
                  WHERE l.fund_id = f.id AND a.kind = 'expense'), 0) AS spent
     FROM funds f ORDER BY f.archived_at IS NOT NULL, f.sort, f.id`,
  );
  for (const f of funds) {
    f.balance = f.allocated - f.spent;
    f.next_due = f.fixed_amount && f.due_day ? nextDue(ctx.today, f.due_day) : null;
    f.reserve_due = 0;
    f.reserve_sales = 0;
    if (f.per_sale_amount && f.per_sale_from) {
      // Per-sale reserve: every sale since it was switched on adds the amount; what was already put in is taken off.
      const n = (await one<{ n: number }>(ctx.db, 'SELECT COUNT(*) AS n FROM sales WHERE voided_at IS NULL AND is_opening = 0 AND date >= ?', f.per_sale_from))!.n;
      const put = (await one<{ t: number }>(ctx.db, 'SELECT COALESCE(SUM(amount), 0) AS t FROM fund_allocations WHERE fund_id = ? AND is_reserve = 1 AND voided_at IS NULL', f.id))!.t;
      f.reserve_sales = n;
      f.reserve_due = Math.max(0, n * f.per_sale_amount - put);
    }
  }
  const personal = (await accountBalances(ctx)).filter((a) => a.kind === 'money' && a.book === 'personal').reduce((t, a) => t + a.pkr_balance, 0);
  const inFunds = funds.reduce((t, f) => t + f.balance, 0);
  return { funds, personal_money: personal, in_funds: inFunds, unallocated: personal - inFunds };
}

export async function saveFunds(ctx: Ctx, body: any) {
  if (!Array.isArray(body?.funds) || !body.funds.length) throw bad('No funds given');
  const before = await all<any>(ctx.db, 'SELECT * FROM funds');
  const rows = body.funds.map((f: any, i: number) => ({
    id: f.id ? int(f.id, 'Fund') : null,
    name: str(f.name, 'Fund name', { required: true, max: 60 })!,
    fixed_amount: f.fixed_amount === null || f.fixed_amount === undefined || f.fixed_amount === '' ? null : int(f.fixed_amount, `Fixed amount for ${f.name}`, { min: 1 }),
    percent_bp: Math.min(int(f.percent_bp ?? 0, `Percent for ${f.name}`, { min: 0 }), 10000),
    due_day: f.due_day === null || f.due_day === undefined || f.due_day === '' ? null : int(f.due_day, `Due day for ${f.name}`, { min: 1 }),
    fill_share_bp: f.fill_share_bp === null || f.fill_share_bp === undefined || f.fill_share_bp === '' ? null : int(f.fill_share_bp, `Share for ${f.name}`, { min: 1 }),
    per_sale_amount: f.per_sale_amount === null || f.per_sale_amount === undefined || f.per_sale_amount === '' ? null : int(f.per_sale_amount, `Per-sale amount for ${f.name}`, { min: 1 }),
    archived: !!f.archived,
    sort: i,
  }));
  const names = rows.map((r: any) => r.name.toLowerCase());
  if (new Set(names).size !== names.length) throw bad('Two funds have the same name');
  for (const r of rows) {
    if (r.fixed_amount) r.percent_bp = 0; // a fixed fund has no percentage
    else Object.assign(r, { due_day: null, fill_share_bp: null, per_sale_amount: null }); // only target funds have these
    if (r.due_day !== null && r.due_day > 31) throw bad(`Due day for ${r.name} must be 1 to 31`);
    if (r.fill_share_bp !== null && r.fill_share_bp > 10000) throw bad(`Share for ${r.name} must be 100% or less`);
  }
  const pctRows = rows.filter((r: any) => !r.archived && !r.fixed_amount);
  const total = pctRows.reduce((t: number, r: any) => t + r.percent_bp, 0);
  const shares = rows.filter((r: any) => !r.archived && r.fixed_amount && r.fill_share_bp).map((r: any) => r.fill_share_bp);
  if (pctRows.length && !percentTotalOk(total, shares)) {
    const s = shares.reduce((t: number, b: number) => t + b, 0);
    throw bad(`The percentage funds add up to ${total / 100}%. They must add up to ${s > 0 && s < 10000 ? `${(10000 - s) / 100}% (with the target funds' ${s / 100}%) or ` : ''}100%`);
  }
  const summary = await fundSummary(ctx);
  const stmts = [];
  for (const r of rows) {
    if (r.id) {
      const old = before.find((b) => b.id === r.id);
      if (!old) throw notFound('Fund');
      const bal = summary.funds.find((f: any) => f.id === r.id)?.balance ?? 0;
      if (r.archived && !old.archived_at && bal !== 0) throw bad(`Move the money out of ${old.name} before archiving it`);
      const archived_at = r.archived ? old.archived_at ?? new Date().toISOString() : null;
      // The per-sale reserve counts sales from the day it is switched on (or its amount changes).
      const from = r.per_sale_amount ? (old.per_sale_amount === r.per_sale_amount && old.per_sale_from ? old.per_sale_from : ctx.today) : null;
      stmts.push(
        stmt(ctx.db, 'UPDATE funds SET name = ?, percent_bp = ?, fixed_amount = ?, due_day = ?, fill_share_bp = ?, per_sale_amount = ?, per_sale_from = ?, sort = ?, archived_at = ? WHERE id = ?',
          r.name, r.percent_bp, r.fixed_amount, r.due_day, r.fill_share_bp, r.per_sale_amount, from, r.sort, archived_at, r.id),
      );
    } else {
      stmts.push(
        stmt(ctx.db, 'INSERT INTO funds (id, name, percent_bp, fixed_amount, due_day, fill_share_bp, per_sale_amount, per_sale_from, sort) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
          await ctx.alloc('funds'), r.name, r.percent_bp, r.fixed_amount, r.due_day, r.fill_share_bp, r.per_sale_amount, r.per_sale_amount ? ctx.today : null, r.sort),
      );
    }
  }
  stmts.push(audit(ctx, 'update', 'funds', null, before, rows));
  await ctx.db.batch(stmts);
  return fundSummary(ctx);
}

/** Split an amount by the fund percentages; the rounding remainder goes to the biggest fund. */
export function splitByPercent(amount: number, funds: { id: number; percent_bp: number }[]) {
  const parts = funds.map((f) => ({ fund_id: f.id, amount: Math.floor((amount * f.percent_bp) / 10000) }));
  const rest = amount - parts.reduce((t, p) => t + p.amount, 0);
  if (rest && parts.length) {
    const big = funds.reduce((m, f, i) => (f.percent_bp > funds[m].percent_bp ? i : m), 0);
    parts[big].amount += rest;
  }
  return parts.filter((p) => p.amount !== 0);
}

/** Put money into funds (split by %, or chosen amounts), or move between funds (amounts summing to 0). */
export async function allocate(ctx: Ctx, body: any) {
  const d = date(body.date ?? ctx.today, 'Date');
  await assertOperatingDate(ctx, d); // same rule as every other entry: blocked before go-live unless test mode is on
  await assertNotLocked(ctx, d);
  const summary = await fundSummary(ctx);
  const active = summary.funds.filter((f: any) => !f.archived_at);
  let items: { fund_id: number; amount: number; reserve?: boolean }[];
  if (Array.isArray(body.items) && body.items.length) {
    items = body.items.map((it: any) => ({ fund_id: int(it.fund_id, 'Fund'), amount: int(it.amount, 'Amount') })).filter((it: any) => it.amount !== 0);
  } else {
    items = splitPlan(int(body.amount, 'Amount', { min: 1 }), active);
  }
  if (!items.length) throw bad('Nothing to allocate');
  for (const it of items) {
    const f = active.find((x: any) => x.id === it.fund_id);
    if (!f) throw bad('Pick an active fund');
    if (it.amount < 0 && f.balance + it.amount < 0) throw bad(`${f.name} only has Rs ${(f.balance / 100).toLocaleString('en-PK')}`);
  }
  const total = items.reduce((t, i) => t + i.amount, 0);
  if (total < 0) throw bad('Taking money out of funds must go into another fund');
  if (total > summary.unallocated) {
    throw bad(`Only Rs ${(Math.max(summary.unallocated, 0) / 100).toLocaleString('en-PK')} of your personal money is not in a fund yet`);
  }
  const note = str(body.note, 'Note', { max: 300 }) ?? (total === 0 ? 'Move between funds' : 'Split into funds');
  const ids: number[] = [];
  for (const _ of items) ids.push(await ctx.alloc('fund_allocations'));
  const batch = ids[0];
  const stmts = items.map((it, i) =>
    stmt(ctx.db, 'INSERT INTO fund_allocations (id, batch_id, date, fund_id, amount, note, created_by, is_reserve) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', ids[i], batch, d, it.fund_id, it.amount, note, ctx.user, it.reserve ? 1 : 0),
  );
  stmts.push(audit(ctx, 'create', 'fund_allocation', batch, null, { date: d, items, note }));
  await ctx.db.batch(stmts);
  return { batch_id: batch };
}

export async function listAllocations(ctx: Ctx) {
  const rows = await all<any>(
    ctx.db,
    'SELECT fa.*, f.name AS fund_name FROM fund_allocations fa JOIN funds f ON f.id = fa.fund_id ORDER BY fa.date DESC, fa.batch_id DESC, fa.id LIMIT 500',
  );
  const batches: any[] = [];
  for (const r of rows) {
    let b = batches.find((x) => x.batch_id === r.batch_id);
    if (!b) batches.push((b = { batch_id: r.batch_id, date: r.date, note: r.note, voided_at: r.voided_at, created_by: r.created_by, items: [] }));
    b.items.push({ fund_id: r.fund_id, fund_name: r.fund_name, amount: r.amount, reserve: !!r.is_reserve });
  }
  return batches;
}

export async function voidAllocation(ctx: Ctx, batchId: number, body: any) {
  const rows = await all<any>(ctx.db, 'SELECT * FROM fund_allocations WHERE batch_id = ?', batchId);
  if (!rows.length) throw notFound('Allocation');
  if (rows[0].voided_at) throw bad('Already voided');
  await assertNotLocked(ctx, rows[0].date);
  const summary = await fundSummary(ctx);
  for (const r of rows) {
    const f = summary.funds.find((x: any) => x.id === r.fund_id);
    if (r.amount > 0 && f.balance - r.amount < 0) throw bad(`${f.name} has already spent part of this money, so it can't be undone. Move money between funds instead`);
  }
  const reason = str(body?.reason, 'Reason', { required: true, max: 300 });
  await ctx.db.batch([
    stmt(ctx.db, 'UPDATE fund_allocations SET voided_at = ?, void_reason = ? WHERE batch_id = ?', new Date().toISOString(), reason, batchId),
    audit(ctx, 'void', 'fund_allocation', batchId, rows, { reason }),
  ]);
  return { ok: true };
}

// ---------- USD rates ----------

export async function listRates(ctx: Ctx) {
  return all(ctx.db, "SELECT * FROM fx_rates WHERE currency = 'USD' ORDER BY date DESC, id DESC LIMIT 100");
}

export async function latestRate(ctx: Ctx): Promise<{ date: string; rate: number } | null> {
  return one(ctx.db, "SELECT date, rate FROM fx_rates WHERE currency = 'USD' ORDER BY date DESC, id DESC LIMIT 1");
}

export async function addRate(ctx: Ctx, body: any) {
  const d = date(body.date ?? ctx.today, 'Date');
  const rate = int(body.rate, 'Rate', { min: 1 });
  if (rate < 50 * RATE_SCALE || rate > 2000 * RATE_SCALE) throw bad('That rate looks wrong. Enter PKR per 1 USD, e.g. 280.50');
  const id = await ctx.alloc('fx_rates');
  const source = str(body.source, 'Source', { max: 60 });
  await ctx.db.batch([
    stmt(ctx.db, 'INSERT INTO fx_rates (id, date, currency, rate, source, created_by) VALUES (?, ?, ?, ?, ?, ?)', id, d, 'USD', rate, source, ctx.user),
    audit(ctx, 'create', 'fx_rate', id, null, { date: d, rate, source }),
  ]);
  return { id };
}

/** USD accounts valued at the latest rate, next to their recorded (book) PKR value. Not posted to the books. */
export async function usdValuation(ctx: Ctx) {
  const latest = await latestRate(ctx);
  const accs = (await accountBalances(ctx)).filter((a) => a.kind === 'money' && a.currency === 'USD');
  const rows = accs.map((a) => {
    const now = latest ? Math.round((a.balance * latest.rate) / RATE_SCALE) : null;
    return { id: a.id, name: a.name, book: a.book, usd: a.balance, book_pkr: a.pkr_balance, value_now: now, difference: now === null ? null : now - a.pkr_balance };
  });
  return { latest, accounts: rows };
}

// ---------- Month lock ----------

const lastDay = (ym: string) => {
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};

export async function setLock(ctx: Ctx, body: any) {
  const before = await getSetting(ctx, 'locked_through');
  let value = '';
  if (body.month) {
    const ym = String(body.month);
    if (!/^\d{4}-\d{2}$/.test(ym)) throw bad('Month must look like 2027-01');
    if (ym >= ctx.today.slice(0, 7)) throw bad('You can only close a month after it has ended');
    value = lastDay(ym);
  }
  if (value < before) {
    const reason = str(body.reason, 'Reason for reopening', { required: true, max: 300 });
    body = { ...body, reason };
  }
  await ctx.db.batch([
    stmt(ctx.db, "INSERT INTO settings (key, value) VALUES ('locked_through', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", value),
    audit(ctx, value < before ? 'reopen' : 'close', 'month_lock', null, { locked_through: before }, { locked_through: value, reason: body.reason ?? null }),
  ]);
  return { locked_through: value };
}

// ---------- Reports ----------

function range(q: { from?: string; to?: string }, today: string) {
  const from = q.from ? date(q.from, 'From') : today.slice(0, 7) + '-01';
  const to = q.to ? date(q.to, 'To') : today;
  if (from > to) throw bad('"From" is after "To"');
  return { from, to };
}

/** Business profit for a period: revenue minus business expenses. Owner withdrawals are shown but are not costs. */
export async function profitReport(ctx: Ctx, q: { from?: string; to?: string }) {
  const { from, to } = range(q, ctx.today);
  const rows = await all<{ kind: string; system_key: string | null; name: string; total: number }>(
    ctx.db,
    `SELECT a.kind, a.system_key, a.name, COALESCE(SUM(l.pkr_amount),0) AS total
       FROM journal_lines l JOIN accounts a ON a.id = l.account_id JOIN journal_entries e ON e.id = l.entry_id
      WHERE a.book = 'business' AND a.kind IN ('revenue','expense','income','equity') AND e.date BETWEEN ? AND ?
      GROUP BY a.id ORDER BY a.kind, total DESC`,
    from, to,
  );
  const revenue = -rows.filter((r) => r.kind === 'revenue').reduce((t, r) => t + r.total, 0) || 0;
  // Refunds sit in a contra-revenue account, so revenue above is already net of them.
  const refunds = rows.find((r) => r.system_key === 'refunds')?.total ?? 0;
  const refundCash = await one<{ t: number; n: number }>(
    ctx.db,
    "SELECT COALESCE(SUM(cash_amount),0) AS t, COUNT(*) AS n FROM refunds WHERE status = 'approved' AND refund_date BETWEEN ? AND ?",
    from, to,
  );
  const otherIncome = -rows.filter((r) => r.kind === 'income').reduce((t, r) => t + r.total, 0) || 0;
  const expenses = rows.filter((r) => r.kind === 'expense' && r.total !== 0).map((r) => ({ name: r.name, total: r.total }));
  const expenseTotal = expenses.reduce((t, r) => t + r.total, 0);
  const withdrawals = rows.find((r) => r.system_key === 'drawings')?.total ?? 0;
  const capital = -(rows.find((r) => r.system_key === 'capital')?.total ?? 0);
  const received = await one<{ t: number }>(ctx.db, 'SELECT COALESCE(SUM(pkr_amount),0) AS t FROM payments WHERE voided_at IS NULL AND date BETWEEN ? AND ?', from, to);
  return {
    from, to,
    revenue, gross_sales: revenue + refunds, refunds, refunds_count: refundCash!.n, refunds_paid_back: refundCash!.t, other_income: otherIncome, expenses, expense_total: expenseTotal,
    profit: revenue + otherIncome - expenseTotal,
    cash_received: received!.t,
    owner_withdrawals: withdrawals, owner_capital: capital,
  };
}

/** Per money account: balance at the start, money in, money out, balance at the end (in the account's currency). */
export async function accountFlows(ctx: Ctx, q: { from?: string; to?: string }) {
  const { from, to } = range(q, ctx.today);
  return all(
    ctx.db,
    `SELECT a.id, a.name, a.book, a.currency,
        COALESCE(SUM(CASE WHEN e.date < ? THEN l.amount END),0) AS opening,
        COALESCE(SUM(CASE WHEN e.date BETWEEN ? AND ? AND l.amount > 0 THEN l.amount END),0) AS money_in,
        COALESCE(-SUM(CASE WHEN e.date BETWEEN ? AND ? AND l.amount < 0 THEN l.amount END),0) AS money_out,
        COALESCE(SUM(CASE WHEN e.date <= ? THEN l.amount END),0) AS closing
       FROM accounts a LEFT JOIN journal_lines l ON l.account_id = a.id LEFT JOIN journal_entries e ON e.id = l.entry_id
      WHERE a.kind = 'money' AND (a.archived_at IS NULL OR a.archived_at >= ?)
      GROUP BY a.id ORDER BY a.book, a.name`,
    from, from, to, from, to, to, from,
  ).then((rows) => ({ from, to, accounts: rows }));
}

/** Personal spending by category and by fund. */
export async function personalSpending(ctx: Ctx, q: { from?: string; to?: string }) {
  const { from, to } = range(q, ctx.today);
  const base = `FROM journal_lines l JOIN accounts a ON a.id = l.account_id JOIN journal_entries e ON e.id = l.entry_id
     WHERE a.book = 'personal' AND a.kind = 'expense' AND a.system_key IS NULL AND e.date BETWEEN ? AND ?`;
  const byCategory = await all(ctx.db, `SELECT a.name, SUM(l.pkr_amount) AS total ${base} GROUP BY a.id HAVING total != 0 ORDER BY total DESC`, from, to);
  const byFund = await all(
    ctx.db,
    `SELECT COALESCE(f.name, 'No fund') AS name, SUM(l.pkr_amount) AS total ${base.replace('WHERE', 'LEFT JOIN funds f ON f.id = l.fund_id WHERE')} GROUP BY l.fund_id HAVING total != 0 ORDER BY total DESC`,
    from, to,
  );
  const total = byCategory.reduce((t: number, r: any) => t + r.total, 0);
  const toBusiness = await one<{ t: number }>(
    ctx.db,
    `SELECT COALESCE(SUM(l.pkr_amount),0) AS t FROM journal_lines l JOIN accounts a ON a.id = l.account_id JOIN journal_entries e ON e.id = l.entry_id
      WHERE a.system_key = 'to_business' AND e.date BETWEEN ? AND ?`,
    from, to,
  );
  return { from, to, total, by_category: byCategory, by_fund: byFund, put_into_business: toBusiness!.t };
}

/** Who owes money, oldest unpaid sale first, in age buckets. */
export async function receivablesAging(ctx: Ctx) {
  const sales = await all<any>(
    ctx.db,
    `SELECT s.id, s.number, s.date, s.total, s.is_opening, c.id AS customer_id, c.code, c.name, c.whatsapp, c.phone,
            s.total - COALESCE((SELECT SUM(pkr_amount) FROM payments WHERE sale_id = s.id AND voided_at IS NULL),0)
                    - COALESCE((SELECT SUM(credit_amount) FROM refunds WHERE sale_id = s.id AND status = 'approved'),0) AS outstanding
       FROM sales s JOIN customers c ON c.id = s.customer_id
      WHERE s.voided_at IS NULL`,
  );
  const open = sales.filter((s) => s.outstanding > 0);
  const buckets = { d0_7: 0, d8_30: 0, d31_60: 0, d60_plus: 0 };
  const customers = new Map<number, any>();
  for (const s of open) {
    s.days = Math.round((Date.parse(ctx.today) - Date.parse(s.date)) / 86400000);
    const k = s.days <= 7 ? 'd0_7' : s.days <= 30 ? 'd8_30' : s.days <= 60 ? 'd31_60' : 'd60_plus';
    buckets[k] += s.outstanding;
    const c = customers.get(s.customer_id) ?? { customer_id: s.customer_id, code: s.code, name: s.name, whatsapp: s.whatsapp ?? s.phone, owed: 0, oldest_days: 0, sales: [] as any[] };
    c.owed += s.outstanding;
    c.oldest_days = Math.max(c.oldest_days, s.days);
    c.sales.push({ id: s.id, number: s.number, date: s.date, outstanding: s.outstanding, days: s.days });
    customers.set(s.customer_id, c);
  }
  const list = [...customers.values()].sort((a, b) => b.oldest_days - a.oldest_days || b.owed - a.owed);
  return { total: open.reduce((t, s) => t + s.outstanding, 0), buckets, customers: list };
}

/** Last 12 months at a glance. */
export async function monthlyTrend(ctx: Ctx) {
  const months: string[] = [];
  const [y, m] = ctx.today.slice(0, 7).split('-').map(Number);
  for (let i = 11; i >= 0; i--) {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    months.push(d.toISOString().slice(0, 7));
  }
  const rows = await all<{ ym: string; kind: string; book: string; system_key: string | null; total: number }>(
    ctx.db,
    `SELECT substr(e.date,1,7) AS ym, a.kind, a.book, a.system_key, SUM(l.pkr_amount) AS total
       FROM journal_lines l JOIN accounts a ON a.id = l.account_id JOIN journal_entries e ON e.id = l.entry_id
      WHERE e.date >= ? AND a.kind IN ('revenue','expense','income') GROUP BY ym, a.kind, a.book, a.system_key`,
    months[0] + '-01',
  );
  const received = await all<{ ym: string; t: number }>(ctx.db, 'SELECT substr(date,1,7) AS ym, SUM(pkr_amount) AS t FROM payments WHERE voided_at IS NULL AND date >= ? GROUP BY ym', months[0] + '-01');
  return months.map((ym) => {
    const r = rows.filter((x) => x.ym === ym);
    const sum = (f: (x: any) => boolean) => r.filter(f).reduce((t, x) => t + x.total, 0);
    const sales = -sum((x) => x.kind === 'revenue');
    const refunds = sum((x) => x.system_key === 'refunds');
    const bizExp = sum((x) => x.book === 'business' && x.kind === 'expense');
    const bizInc = -sum((x) => x.book === 'business' && x.kind === 'income');
    return {
      month: ym,
      sales,
      refunds,
      received: received.find((x) => x.ym === ym)?.t ?? 0,
      business_expenses: bizExp,
      profit: sales + bizInc - bizExp,
      personal_spending: sum((x) => x.book === 'personal' && x.kind === 'expense' && !x.system_key),
    };
  });
}
