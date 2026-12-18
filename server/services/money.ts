// Transfers, expenses, income, owner withdrawals, and the dashboard.
import { all, audit, bad, date, int, one, str, type Ctx } from '../db.ts';
import { dueReminders } from './reminders.ts';
import { fundSummary } from './reports.ts';
import { accountBalances, assertOperatingDate, buildEntry, getAccount, pkrOf, systemAccount, type Account, type LineInput } from './ledger.ts';

async function moneyAccount(ctx: Ctx, id: unknown, label: string): Promise<Account> {
  const a = await getAccount(ctx, int(id, label));
  if (a.kind !== 'money') throw bad(`${label} must be a money account`);
  if (a.archived_at) throw bad(`${a.name} is archived`);
  return a;
}

/** Two sides of a move between money accounts, possibly in different currencies.
 *  amount_from leaves `from`; amount_to arrives in `to` (defaults to amount_from for the same currency).
 *  pkrOut / pkrIn are the PKR values leaving and arriving; any difference is a charge (same currency only). */
function movementLines(from: Account, to: Account, body: any): { out: LineInput; inn: LineInput; pkrOut: number; pkrIn: number } {
  const amountFrom = int(body.amount_from ?? body.amount, 'Amount sent', { min: 1 });
  const sameCurrency = from.currency === to.currency;
  const amountTo =
    body.amount_to !== undefined && body.amount_to !== null && body.amount_to !== ''
      ? int(body.amount_to, 'Amount received', { min: 1 })
      : sameCurrency
        ? amountFrom
        : int(undefined, 'Amount received');
  if (sameCurrency && amountTo > amountFrom) throw bad('Amount received cannot be more than amount sent');
  let pkrOut: number;
  let pkrIn: number;
  if (!sameCurrency) {
    // Exchange: the PKR side fixes the value of both sides.
    pkrOut = pkrIn = from.currency === 'PKR' ? amountFrom : amountTo;
  } else if (from.currency === 'PKR') {
    pkrOut = amountFrom;
    pkrIn = amountTo;
  } else {
    pkrOut = pkrOf(from, amountFrom, int(body.fx_rate, 'Exchange rate', { min: 1 }));
    pkrIn = Math.round((pkrOut * amountTo) / amountFrom);
  }
  return {
    out: { account_id: from.id, amount: -amountFrom, pkr_amount: from.currency === 'USD' ? -pkrOut : undefined },
    inn: { account_id: to.id, amount: amountTo, pkr_amount: to.currency === 'USD' ? pkrIn : undefined },
    pkrOut,
    pkrIn,
  };
}

async function feeCategory(ctx: Ctx, book: string): Promise<Account> {
  const a = await one<Account>(
    ctx.db,
    "SELECT * FROM accounts WHERE book = ? AND kind = 'expense' AND archived_at IS NULL AND system_key IS NULL ORDER BY (name LIKE '%fee%') DESC, (name LIKE 'Other%') DESC, id LIMIT 1",
    book,
  );
  if (!a) throw bad(`Add an expense category in the ${book} book to record transfer charges`);
  return a;
}

export async function transfer(ctx: Ctx, body: any) {
  const from = await moneyAccount(ctx, body.from_account_id, 'From account');
  const to = await moneyAccount(ctx, body.to_account_id, 'To account');
  if (from.id === to.id) throw bad('Pick two different accounts');
  if (from.book !== to.book) throw bad('Moving money between business and personal is an owner withdrawal or owner capital, not a transfer');
  const d = date(body.date ?? ctx.today, 'Date');
  await assertOperatingDate(ctx, d);
  const { out, inn, pkrOut, pkrIn } = movementLines(from, to, body);
  const lines: LineInput[] = [out, inn];
  if (pkrOut > pkrIn) lines.push({ account_id: (await feeCategory(ctx, from.book)).id, amount: pkrOut - pkrIn, memo: 'Transfer charge' });
  const exchange = from.currency !== to.currency;
  const memo = str(body.memo, 'Note', { max: 300 }) ?? `${exchange ? 'Exchange' : 'Transfer'} ${from.name} → ${to.name}`;
  const entry = await buildEntry(ctx, { date: d, type: exchange ? 'exchange' : 'transfer', memo, lines });
  await ctx.db.batch([...entry.stmts, audit(ctx, 'create', 'transfer', entry.id, null, body)]);
  return { entry_id: entry.id };
}

export async function expense(ctx: Ctx, body: any) {
  const acc = await moneyAccount(ctx, body.account_id, 'Paid from');
  const cat = await getAccount(ctx, int(body.category_id, 'Category'));
  if (cat.kind !== 'expense' || cat.system_key) throw bad('Pick an expense category');
  if (cat.book !== acc.book) throw bad(`${cat.name} is a ${cat.book} category but ${acc.name} is a ${acc.book} account`);
  const d = date(body.date ?? ctx.today, 'Date');
  await assertOperatingDate(ctx, d);
  const amount = int(body.amount, 'Amount', { min: 1 });
  const fx = acc.currency === 'USD' ? int(body.fx_rate, 'Exchange rate', { min: 1 }) : null;
  const pkr = pkrOf(acc, amount, fx);
  const fundId = body.fund_id ? int(body.fund_id, 'Fund') : null;
  if (fundId && acc.book !== 'personal') throw bad('Funds are only for personal spending');
  const memo = str(body.memo, 'Description', { required: true, max: 300 });
  const entry = await buildEntry(ctx, {
    date: d,
    type: 'expense',
    memo,
    lines: [
      { account_id: cat.id, amount: pkr, fund_id: fundId },
      { account_id: acc.id, amount: -amount, fx_rate: fx, pkr_amount: acc.currency === 'USD' ? -pkr : undefined, fund_id: fundId },
    ],
  });
  await ctx.db.batch([...entry.stmts, audit(ctx, 'create', 'expense', entry.id, null, body)]);
  return { entry_id: entry.id };
}

export async function income(ctx: Ctx, body: any) {
  // Non-sales money in (personal income, or a business refund from a supplier, etc.).
  const acc = await moneyAccount(ctx, body.account_id, 'Received in');
  const cat = await getAccount(ctx, int(body.category_id, 'Category'));
  if (!['income', 'expense'].includes(cat.kind) || cat.system_key) throw bad('Pick an income category (or the expense being refunded)');
  if (cat.book !== acc.book) throw bad(`${cat.name} and ${acc.name} are in different books`);
  const d = date(body.date ?? ctx.today, 'Date');
  await assertOperatingDate(ctx, d);
  const amount = int(body.amount, 'Amount', { min: 1 });
  const fx = acc.currency === 'USD' ? int(body.fx_rate, 'Exchange rate', { min: 1 }) : null;
  const pkr = pkrOf(acc, amount, fx);
  const entry = await buildEntry(ctx, {
    date: d,
    type: 'income',
    memo: str(body.memo, 'Description', { required: true, max: 300 }),
    lines: [
      { account_id: acc.id, amount, fx_rate: fx, pkr_amount: acc.currency === 'USD' ? pkr : undefined },
      { account_id: cat.id, amount: -pkr },
    ],
  });
  await ctx.db.batch([...entry.stmts, audit(ctx, 'create', 'income', entry.id, null, body)]);
  return { entry_id: entry.id };
}

/** Business → personal (withdrawal) or personal → business (capital).
 *  Withdrawal: equity in the business book, income in the personal book. Never a business expense. */
export async function ownerMove(ctx: Ctx, body: any, direction: 'withdrawal' | 'capital') {
  const from = await moneyAccount(ctx, body.from_account_id, 'From account');
  const to = await moneyAccount(ctx, body.to_account_id, 'To account');
  const expectFrom = direction === 'withdrawal' ? 'business' : 'personal';
  if (from.book !== expectFrom || to.book === expectFrom) {
    throw bad(direction === 'withdrawal' ? 'Owner withdrawal goes from a business account to a personal account' : 'Owner capital goes from a personal account to a business account');
  }
  const d = date(body.date ?? ctx.today, 'Date');
  await assertOperatingDate(ctx, d);
  const { out, inn, pkrOut, pkrIn } = movementLines(from, to, body);
  const fee = pkrOut - pkrIn;
  const lines: LineInput[] = [out, inn];
  if (direction === 'withdrawal') {
    // Sender's book: the full amount leaves as a withdrawal. Receiver's book: what arrives is income;
    // any charge in between is a personal expense (the money was already the owner's).
    lines.push({ account_id: (await systemAccount(ctx, 'drawings')).id, amount: pkrOut });
    lines.push({ account_id: (await systemAccount(ctx, 'from_business')).id, amount: -pkrOut });
    if (fee > 0) lines.push({ account_id: (await feeCategory(ctx, 'personal')).id, amount: fee, memo: 'Transfer charge' });
  } else {
    lines.push({ account_id: (await systemAccount(ctx, 'to_business')).id, amount: pkrOut });
    lines.push({ account_id: (await systemAccount(ctx, 'capital')).id, amount: -pkrOut });
    if (fee > 0) lines.push({ account_id: (await feeCategory(ctx, 'business')).id, amount: fee, memo: 'Transfer charge' });
  }
  const memo = str(body.memo, 'Note', { max: 300 }) ?? (direction === 'withdrawal' ? 'Owner withdrawal' : 'Owner capital');
  const entry = await buildEntry(ctx, { date: d, type: direction === 'withdrawal' ? 'owner_withdrawal' : 'owner_capital', memo, lines });
  await ctx.db.batch([...entry.stmts, audit(ctx, 'create', `owner_${direction}`, entry.id, null, body)]);
  return { entry_id: entry.id };
}

export async function dashboard(ctx: Ctx) {
  const month = ctx.today.slice(0, 7);
  const balances = await accountBalances(ctx);
  const money = balances.filter((a) => a.kind === 'money');
  const sumBook = (book: string) => money.filter((a) => a.book === book).reduce((t, a) => t + a.pkr_balance, 0);
  const ar = balances.find((a) => a.system_key === 'ar');
  const monthSales = await one<{ total: number; n: number }>(
    ctx.db,
    "SELECT COALESCE(SUM(total),0) AS total, COUNT(*) AS n FROM sales WHERE voided_at IS NULL AND is_opening = 0 AND substr(date,1,7) = ?",
    month,
  );
  const monthRefunds = await one<{ total: number; n: number }>(
    ctx.db,
    "SELECT COALESCE(SUM(amount),0) AS total, COUNT(*) AS n FROM refunds WHERE status = 'approved' AND substr(refund_date,1,7) = ?",
    month,
  );
  const pendingRefunds = await one<{ n: number; total: number }>(ctx.db, "SELECT COUNT(*) AS n, COALESCE(SUM(amount),0) AS total FROM refunds WHERE status = 'pending'");
  const monthReceived = await one<{ total: number }>(ctx.db, 'SELECT COALESCE(SUM(pkr_amount),0) AS total FROM payments WHERE voided_at IS NULL AND substr(date,1,7) = ?', month);
  const monthExpenses = await all<{ book: string; total: number }>(
    ctx.db,
    `SELECT a.book, COALESCE(SUM(l.pkr_amount),0) AS total FROM journal_lines l JOIN accounts a ON a.id = l.account_id JOIN journal_entries e ON e.id = l.entry_id
      WHERE a.kind = 'expense' AND a.system_key IS NULL AND substr(e.date,1,7) = ? GROUP BY a.book`,
    month,
  );
  const monthDrawings = await one<{ total: number }>(
    ctx.db,
    "SELECT COALESCE(SUM(l.pkr_amount),0) AS total FROM journal_lines l JOIN accounts a ON a.id = l.account_id JOIN journal_entries e ON e.id = l.entry_id WHERE a.system_key = 'drawings' AND substr(e.date,1,7) = ?",
    month,
  );
  const businessExpenses = monthExpenses.find((r) => r.book === 'business')?.total ?? 0;
  const subs = await all<any>(ctx.db, 'SELECT expiry_date, final_status FROM subscriptions WHERE final_status IS NULL');
  let due7 = 0, overdue = 0, active = 0;
  for (const s of subs) {
    const days = Math.round((Date.parse(s.expiry_date) - Date.parse(ctx.today)) / 86400000);
    if (days < 0 && days >= -60) overdue++;
    else if (days >= 0) {
      active++;
      if (days <= 7) due7++;
    }
  }
  const unpaid = await one<{ n: number }>(
    ctx.db,
    `SELECT COUNT(*) AS n FROM sales s WHERE s.voided_at IS NULL AND s.total > COALESCE((SELECT SUM(pkr_amount) FROM payments WHERE sale_id = s.id AND voided_at IS NULL),0)
       + COALESCE((SELECT SUM(credit_amount) FROM refunds WHERE sale_id = s.id AND status = 'approved'),0)`,
  );
  const ap = balances.find((a) => a.system_key === 'ap');
  const unpaidPurchases = await one<{ n: number }>(
    ctx.db,
    'SELECT COUNT(*) AS n FROM purchases p WHERE p.voided_at IS NULL AND p.total > COALESCE((SELECT SUM(pkr_amount) FROM supplier_payments WHERE purchase_id = p.id AND voided_at IS NULL), 0)',
  );
  const in7 = new Date(Date.parse(ctx.today + 'T00:00:00Z') + 7 * 86400000).toISOString().slice(0, 10);
  const expiringAccounts = await one<{ n: number }>(
    ctx.db,
    'SELECT COUNT(*) AS n FROM inventory_accounts WHERE archived_at IS NULL AND expiry_date IS NOT NULL AND expiry_date >= ? AND expiry_date <= ?',
    ctx.today,
    in7,
  );
  return {
    today: ctx.today,
    month,
    payables: -(ap?.pkr_balance ?? 0),
    reminders_due: (await dueReminders(ctx)).length,
    // Fixed funds with a due day in the next 7 days that are not full yet (e.g. Semester Fee on the 10th).
    funds_due: (await fundSummary(ctx)).funds
      .filter((f: any) => !f.archived_at && f.next_due && f.balance < f.fixed_amount && (Date.parse(f.next_due) - Date.parse(ctx.today)) / 86400000 <= 7)
      .map((f: any) => ({ id: f.id, name: f.name, due: f.next_due, short: f.fixed_amount - Math.max(0, f.balance), target: f.fixed_amount })),
    unpaid_purchases: unpaidPurchases!.n,
    inventory_expiring_7: expiringAccounts!.n,
    accounts: money,
    business_money: sumBook('business'),
    personal_money: sumBook('personal'),
    receivables: ar?.pkr_balance ?? 0,
    unpaid_sales: unpaid!.n,
    month_sales: monthSales!.total - monthRefunds!.total, // net of refunds approved this month
    month_refunds: monthRefunds!.total,
    month_refunds_count: monthRefunds!.n,
    refunds_pending: pendingRefunds!.n,
    refunds_pending_amount: pendingRefunds!.total,
    month_sales_count: monthSales!.n,
    month_received: monthReceived!.total,
    month_business_expenses: businessExpenses,
    month_personal_expenses: monthExpenses.find((r) => r.book === 'personal')?.total ?? 0,
    month_owner_withdrawals: monthDrawings!.total,
    month_profit: monthSales!.total - monthRefunds!.total - businessExpenses,
    subscriptions_active: active,
    renewals_due_7: due7,
    renewals_overdue: overdue,
  };
}
