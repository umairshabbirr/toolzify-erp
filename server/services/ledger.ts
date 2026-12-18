// The financial engine. Every money event becomes one balanced journal entry.
// Lines are signed: + debit, - credit. Each book (business / personal) must balance on its own
// in PKR, so money can only cross between books through owner withdrawal / owner capital.
import { addDuration, all, bad, notFound, one, stmt, type Ctx, type Stmt } from '../db.ts';

export type Book = 'business' | 'personal';

export interface Account {
  id: number;
  name: string;
  book: Book;
  kind: string;
  subtype: string | null;
  currency: 'PKR' | 'USD';
  system_key: string | null;
  archived_at: string | null;
}

export interface LineInput {
  account_id: number;
  amount: number; // signed, account currency, smallest unit
  fx_rate?: number | null; // PKR per 1 unit * 10000 (USD lines)
  pkr_amount?: number; // optional explicit PKR value (USD lines), used to keep entries exactly balanced
  customer_id?: number | null;
  supplier_id?: number | null;
  fund_id?: number | null;
  memo?: string | null;
}

export interface EntryInput {
  date: string;
  type: string;
  memo?: string | null;
  ref_type?: string | null;
  ref_id?: number | null;
  reversal_of?: number | null;
  lines: LineInput[];
}

export const RATE_SCALE = 10000;

export async function getAccount(ctx: Ctx, id: number): Promise<Account> {
  const a = await one<Account>(ctx.db, 'SELECT * FROM accounts WHERE id = ?', id);
  if (!a) throw notFound('Account');
  return a;
}

export async function systemAccount(ctx: Ctx, key: string): Promise<Account> {
  const a = await one<Account>(ctx.db, 'SELECT * FROM accounts WHERE system_key = ?', key);
  if (!a) throw new Error(`System account ${key} missing`);
  return a;
}

export function pkrOf(account: Account, amount: number, fxRate?: number | null): number {
  if (account.currency === 'PKR') return amount;
  if (!fxRate || fxRate <= 0) throw bad(`An exchange rate is needed for ${account.name} (USD)`);
  return Math.round((amount * fxRate) / RATE_SCALE);
}

/** Builds the statements for a balanced entry. Returns the new entry id and statements to batch. */
export async function buildEntry(ctx: Ctx, input: EntryInput, entryId?: number): Promise<{ id: number; stmts: Stmt[] }> {
  if (!input.lines.length) throw bad('Entry has no lines');
  await assertNotLocked(ctx, input.date);
  const id = entryId ?? (await ctx.alloc('journal_entries'));
  const totals: Record<string, number> = {};
  const stmts: Stmt[] = [
    stmt(
      ctx.db,
      `INSERT INTO journal_entries (id, date, type, memo, ref_type, ref_id, reversal_of, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      input.date,
      input.type,
      input.memo ?? null,
      input.ref_type ?? null,
      input.ref_id ?? null,
      input.reversal_of ?? null,
      ctx.user,
    ),
  ];
  for (const l of input.lines) {
    if (!Number.isInteger(l.amount)) throw bad('Amounts must be whole numbers of paisa/cents');
    if (l.amount === 0) continue;
    const acc = await getAccount(ctx, l.account_id);
    if (acc.archived_at && input.type !== 'reversal') throw bad(`${acc.name} is archived`);
    let pkr: number;
    let rate = l.fx_rate ?? null;
    if (acc.currency === 'PKR') {
      pkr = l.amount;
      rate = null;
    } else if (l.pkr_amount !== undefined) {
      pkr = l.pkr_amount;
      if (Math.sign(pkr) !== Math.sign(l.amount)) throw bad('PKR value and amount must have the same sign');
      rate = Math.round((Math.abs(pkr) * RATE_SCALE) / Math.abs(l.amount));
    } else {
      pkr = pkrOf(acc, l.amount, rate);
    }
    totals[acc.book] = (totals[acc.book] ?? 0) + pkr;
    stmts.push(
      stmt(
        ctx.db,
        `INSERT INTO journal_lines (id, entry_id, account_id, amount, fx_rate, pkr_amount, customer_id, supplier_id, fund_id, memo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        await ctx.alloc('journal_lines'),
        id,
        acc.id,
        l.amount,
        rate,
        pkr,
        l.customer_id ?? null,
        l.supplier_id ?? null,
        l.fund_id ?? null,
        l.memo ?? null,
      ),
    );
  }
  for (const [book, total] of Object.entries(totals)) {
    if (total !== 0) throw bad(`Entry does not balance in the ${book} book (off by ${total / 100} PKR)`);
  }
  if (stmts.length < 3) throw bad('Entry needs at least two non-zero lines');
  return { id, stmts };
}

/** Builds a reversing entry for `entryId` and marks the original as voided. */
export async function buildReversal(ctx: Ctx, entryId: number, memo: string): Promise<{ id: number; stmts: Stmt[] }> {
  const entry = await one<{ id: number; voided_by: number | null; type: string; date: string }>(
    ctx.db,
    'SELECT id, voided_by, type, date FROM journal_entries WHERE id = ?',
    entryId,
  );
  if (!entry) throw notFound('Entry');
  if (entry.voided_by) throw bad('This entry is already voided');
  if (entry.type === 'reversal') throw bad('A reversal cannot be voided; record a new entry instead');
  const lines = await all<{ account_id: number; amount: number; fx_rate: number | null; pkr_amount: number; customer_id: number | null; supplier_id: number | null; fund_id: number | null }>(
    ctx.db,
    'SELECT account_id, amount, fx_rate, pkr_amount, customer_id, supplier_id, fund_id FROM journal_lines WHERE entry_id = ?',
    entryId,
  );
  const built = await buildEntry(ctx, {
    // Never dated before the original (e.g. fixing a 1 Jan opening balance in December).
    date: entry.date > ctx.today ? entry.date : ctx.today,
    type: 'reversal',
    memo,
    reversal_of: entryId,
    lines: lines.map((l) => ({ account_id: l.account_id, amount: -l.amount, pkr_amount: -l.pkr_amount, fx_rate: l.fx_rate, customer_id: l.customer_id, supplier_id: l.supplier_id, fund_id: l.fund_id })),
  });
  built.stmts.push(stmt(ctx.db, 'UPDATE journal_entries SET voided_by = ? WHERE id = ?', built.id, entryId));
  return built;
}

export async function accountBalances(ctx: Ctx, opts: { includeArchived?: boolean } = {}) {
  return all<Account & { balance: number; pkr_balance: number }>(
    ctx.db,
    `SELECT a.*, COALESCE(SUM(l.amount), 0) AS balance, COALESCE(SUM(l.pkr_amount), 0) AS pkr_balance
       FROM accounts a LEFT JOIN journal_lines l ON l.account_id = a.id
      ${opts.includeArchived ? '' : 'WHERE a.archived_at IS NULL'}
      GROUP BY a.id ORDER BY a.book, a.kind, a.name`,
  );
}

export async function getSetting(ctx: Ctx, key: string): Promise<string> {
  const r = await one<{ value: string }>(ctx.db, 'SELECT value FROM settings WHERE key = ?', key);
  return r?.value ?? '';
}

export async function nextNumber(ctx: Ctx, name: string): Promise<{ value: number; stmt: Stmt }> {
  const r = await one<{ next_value: number }>(ctx.db, 'SELECT next_value FROM sequences WHERE name = ?', name);
  if (!r) throw new Error(`Sequence ${name} missing`);
  return {
    value: r.next_value,
    // Numbers are UNIQUE in their tables, so a clash fails the whole batch instead of duplicating.
    stmt: stmt(ctx.db, 'UPDATE sequences SET next_value = next_value + 1 WHERE name = ? AND next_value = ?', name, r.next_value),
  };
}

export async function assertOperatingDate(ctx: Ctx, d: string) {
  const goLive = await getSetting(ctx, 'go_live_date');
  // Test mode (only until go-live): practice entries may use earlier dates. They are wiped by resetTestData.
  if (goLive && d < goLive && !(ctx.today < goLive && (await getSetting(ctx, 'test_mode')) === '1')) {
    throw bad(`Dates before ${goLive} are history and can't be recorded here`);
  }
  if (d > addDuration(ctx.today, 1, 'day')) throw bad('Date is in the future');
}

/** Closed months can't take new entries (voids of old entries are dated today, so they still work). */
export async function assertNotLocked(ctx: Ctx, d: string) {
  const locked = await getSetting(ctx, 'locked_through');
  if (locked && d <= locked) throw bad(`${d.slice(0, 7)} is closed. Entries must be dated after ${locked}`);
}
