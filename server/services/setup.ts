// Accounts, categories, opening balances, settings.
import { all, audit, bad, date, int, notFound, one, oneOf, stmt, str, type Ctx } from '../db.ts';
import { accountBalances, buildEntry, buildReversal, getAccount, getSetting, systemAccount, type Book, type LineInput } from './ledger.ts';

const BOOKS = ['business', 'personal'] as const;
const SUBTYPES = ['cash', 'bank', 'wallet', 'exchange', 'other'] as const;
const EDITABLE_KINDS = ['money', 'expense', 'income'] as const;

export async function listAccounts(ctx: Ctx, includeArchived = false) {
  return accountBalances(ctx, { includeArchived });
}

export async function createAccount(ctx: Ctx, body: any) {
  const kind = oneOf(body.kind ?? 'money', 'Kind', EDITABLE_KINDS);
  const book = oneOf(body.book, 'Book', BOOKS);
  const name = str(body.name, 'Name', { required: true, max: 80 })!;
  const currency = kind === 'money' ? oneOf(body.currency ?? 'PKR', 'Currency', ['PKR', 'USD'] as const) : 'PKR';
  const subtype = kind === 'money' ? oneOf(body.subtype ?? 'other', 'Type', SUBTYPES) : null;
  const notes = str(body.notes, 'Notes');
  const dup = await one(ctx.db, 'SELECT id FROM accounts WHERE book = ? AND kind = ? AND name = ? COLLATE NOCASE', book, kind, name);
  if (dup) throw bad(`"${name}" already exists`);
  const id = await ctx.alloc('accounts');
  const row = { id, name, book, kind, subtype, currency, notes };
  await ctx.db.batch([
    stmt(ctx.db, 'INSERT INTO accounts (id, name, book, kind, subtype, currency, notes) VALUES (?, ?, ?, ?, ?, ?, ?)', id, name, book, kind, subtype, currency, notes),
    audit(ctx, 'create', 'account', id, null, row),
  ]);
  return row;
}

export async function updateAccount(ctx: Ctx, id: number, body: any) {
  const before = await getAccount(ctx, id);
  if (before.system_key && body.archived) throw bad('System accounts cannot be archived');
  const name = body.name !== undefined ? str(body.name, 'Name', { required: true, max: 80 })! : before.name;
  const notes = body.notes !== undefined ? str(body.notes, 'Notes') : (before as any).notes;
  let archived_at = before.archived_at;
  if (body.archived === true && !archived_at) {
    const bal = await one<{ b: number }>(ctx.db, 'SELECT COALESCE(SUM(amount),0) AS b FROM journal_lines WHERE account_id = ?', id);
    if (before.kind === 'money' && bal!.b !== 0) throw bad('Move the money out before archiving this account (balance is not zero)');
    archived_at = new Date().toISOString();
  }
  if (body.archived === false) archived_at = null;
  await ctx.db.batch([
    stmt(ctx.db, 'UPDATE accounts SET name = ?, notes = ?, archived_at = ? WHERE id = ?', name, notes, archived_at, id),
    audit(ctx, 'update', 'account', id, before, { name, notes, archived_at }),
  ]);
  return { ...before, name, notes, archived_at };
}

/** Opening balances for money accounts as of the go-live date. One entry per call, offset to
 *  the book's opening-balance equity. Correct a mistake by voiding the entry and entering again. */
export async function postOpeningBalances(ctx: Ctx, body: any) {
  const goLive = await getSetting(ctx, 'go_live_date');
  const d = body.date ? date(body.date, 'Date') : goLive;
  if (!Array.isArray(body.balances) || !body.balances.length) throw bad('Enter at least one balance');
  const byBook: Record<Book, LineInput[]> = { business: [], personal: [] };
  const sums: Record<Book, number> = { business: 0, personal: 0 };
  for (const b of body.balances) {
    const acc = await getAccount(ctx, int(b.account_id, 'Account'));
    if (acc.kind !== 'money') throw bad(`${acc.name} is not a money account`);
    const amount = int(b.amount, `Balance for ${acc.name}`);
    if (amount === 0) continue;
    const fx = acc.currency === 'USD' ? int(b.fx_rate, `Exchange rate for ${acc.name}`, { min: 1 }) : null;
    const pkr = acc.currency === 'USD' ? Math.round((amount * fx!) / 10000) : amount;
    byBook[acc.book].push({ account_id: acc.id, amount, fx_rate: fx, pkr_amount: acc.currency === 'USD' ? pkr : undefined });
    sums[acc.book] += pkr;
  }
  const lines: LineInput[] = [];
  for (const book of BOOKS) {
    if (!byBook[book].length) continue;
    const eq = await systemAccount(ctx, book === 'business' ? 'opening_business' : 'opening_personal');
    lines.push(...byBook[book], { account_id: eq.id, amount: -sums[book] });
  }
  if (!lines.length) throw bad('All balances are zero');
  const entry = await buildEntry(ctx, { date: d, type: 'opening', memo: str(body.memo, 'Note') ?? 'Opening balances', lines });
  await ctx.db.batch([...entry.stmts, audit(ctx, 'create', 'opening_balances', entry.id, null, body)]);
  return { entry_id: entry.id };
}

const SETTING_KEYS = ['business_name', 'whatsapp_number', 'receipt_footer', 'reminder_days', 'reminder_template', 'reminder_template_expired', 'go_live_date', 'refund_basis'] as const;

export async function getSettings(ctx: Ctx) {
  const rows = await all<{ key: string; value: string }>(ctx.db, 'SELECT key, value FROM settings');
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

export async function updateSettings(ctx: Ctx, body: any) {
  const before = await getSettings(ctx);
  const stmts = [];
  for (const [k, v] of Object.entries(body ?? {})) {
    if (!(SETTING_KEYS as readonly string[]).includes(k)) throw bad(`Unknown setting ${k}`);
    let value = typeof v === 'string' ? v.trim() : String(v ?? '');
    if (k === 'go_live_date') value = date(value, 'Go-live date');
    if (k === 'whatsapp_number' && value && !/^\d{10,15}$/.test(value)) throw bad('WhatsApp number must be digits with country code, e.g. 923001234567');
    if (k === 'reminder_days' && !/^\d+(,\d+)*$/.test(value)) throw bad('Reminder days must look like 7,3,1');
    if (k === 'refund_basis' && !['subscription', 'warranty'].includes(value)) throw bad('Refund basis must be subscription or warranty');
    stmts.push(stmt(ctx.db, 'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', k, value));
  }
  if (!stmts.length) return before;
  stmts.push(audit(ctx, 'update', 'settings', null, before, body));
  await ctx.db.batch(stmts);
  return getSettings(ctx);
}

export async function listFunds(ctx: Ctx) {
  return all(ctx.db, 'SELECT * FROM funds WHERE archived_at IS NULL ORDER BY sort, id');
}

export async function listAudit(ctx: Ctx, limit = 200) {
  return all(ctx.db, 'SELECT * FROM audit_log ORDER BY id DESC LIMIT ?', Math.min(limit, 1000));
}

export async function listEntries(ctx: Ctx, opts: { limit?: number; account_id?: number } = {}) {
  const where = opts.account_id ? 'WHERE e.id IN (SELECT entry_id FROM journal_lines WHERE account_id = ?)' : '';
  const args: unknown[] = opts.account_id ? [opts.account_id] : [];
  const entries = await all<any>(
    ctx.db,
    `SELECT e.*,
            CASE e.ref_type
              WHEN 'sale' THEN e.ref_id
              WHEN 'payment' THEN (SELECT sale_id FROM payments WHERE id = e.ref_id)
              WHEN 'refund' THEN (SELECT sale_id FROM refunds WHERE id = e.ref_id)
            END AS sale_id,
            CASE e.ref_type
              WHEN 'purchase' THEN e.ref_id
              WHEN 'supplier_payment' THEN (SELECT purchase_id FROM supplier_payments WHERE id = e.ref_id)
            END AS purchase_id,
            (SELECT memo FROM journal_entries o WHERE o.id = e.reversal_of) AS reversed_memo,
            (SELECT type FROM journal_entries o WHERE o.id = e.reversal_of) AS reversed_type
       FROM journal_entries e ${where} ORDER BY e.date DESC, e.id DESC LIMIT ?`,
    ...args,
    Math.min(opts.limit ?? 100, 500),
  );
  if (!entries.length) return [];
  const ids = entries.map((e) => e.id);
  const lines = await all<any>(
    ctx.db,
    `SELECT l.*, a.name AS account_name, a.kind AS account_kind, a.book, a.currency, c.name AS customer_name, su.name AS supplier_name
       FROM journal_lines l JOIN accounts a ON a.id = l.account_id LEFT JOIN customers c ON c.id = l.customer_id LEFT JOIN suppliers su ON su.id = l.supplier_id
      WHERE l.entry_id IN (${ids.map(() => '?').join(',')}) ORDER BY l.id`,
    ...ids,
  );
  for (const e of entries) e.lines = lines.filter((l) => l.entry_id === e.id);
  return entries;
}

export async function voidEntryGeneric(ctx: Ctx, id: number, reason: string | null) {
  const e = await one<any>(ctx.db, 'SELECT * FROM journal_entries WHERE id = ?', id);
  if (!e) throw notFound('Entry');
  if (['sale', 'payment', 'refund'].includes(e.type) || (e.type === 'opening' && e.ref_type === 'sale')) throw bad('Void sales, payments and refunds from the sale page, so the customer balance stays right');
  if (['purchase', 'supplier_payment'].includes(e.type) || e.ref_type === 'purchase') throw bad('Void purchases and supplier payments from the Suppliers page, so what you owe stays right');
  const r = await buildReversal(ctx, id, `Void: ${reason ?? e.memo ?? e.type}`);
  await ctx.db.batch([...r.stmts, audit(ctx, 'void', 'journal_entry', id, e, { reason, reversal_id: r.id })]);
  return { reversal_id: r.id };
}
