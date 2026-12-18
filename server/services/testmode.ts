// Test mode: practice entries before go-live, and a one-step wipe of them.
// Kept: customers, products, money accounts, funds, inventory accounts, settings, users, the activity log,
// opening balances/receivables/subscriptions (dated on or after go-live, or carried-in subscriptions).
// Voided opening entries (and the entries that cancel them) are removed: together they add up to nothing.
import { AppError, all, audit, bad, one, stmt, type Ctx, type Stmt } from '../db.ts';
import { getSetting } from './ledger.ts';

export async function testModeStatus(ctx: Ctx) {
  const goLive = await getSetting(ctx, 'go_live_date');
  const on = (await getSetting(ctx, 'test_mode')) === '1';
  const active = on && !!goLive && ctx.today < goLive;
  const n = async (sql: string) => (await one<{ n: number }>(ctx.db, sql, goLive))!.n;
  const counts = goLive
    ? {
        sales: await n('SELECT COUNT(*) AS n FROM sales WHERE date < ?'),
        payments: await n('SELECT COUNT(*) AS n FROM payments WHERE date < ?'),
        entries: await n("SELECT COUNT(*) AS n FROM journal_entries WHERE (date < ? AND type NOT IN ('sale','payment','opening','purchase','supplier_payment')) OR (type = 'opening' AND voided_by IS NOT NULL AND ref_type IS NULL)"),
        fund_moves: await n('SELECT COUNT(*) AS n FROM fund_allocations WHERE date < ?'),
        refunds: await n('SELECT COUNT(*) AS n FROM refunds r JOIN sales s ON s.id = r.sale_id WHERE s.date < ?'),
        purchases: await n('SELECT COUNT(*) AS n FROM purchases WHERE date < ?'),
      }
    : { sales: 0, payments: 0, entries: 0, fund_moves: 0, refunds: 0, purchases: 0 };
  return { on, active, go_live_date: goLive, today: ctx.today, counts };
}

export async function setTestMode(ctx: Ctx, body: any) {
  if (ctx.role && ctx.role !== 'owner') throw new AppError(403, 'Only the owner can change test mode');
  const on = !!body?.on;
  const goLive = await getSetting(ctx, 'go_live_date');
  if (on && goLive && ctx.today >= goLive) throw bad('Test mode is only available before go-live');
  await ctx.db.batch([
    stmt(ctx.db, "INSERT INTO settings(key, value) VALUES ('test_mode', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", on ? '1' : '0'),
    audit(ctx, 'update', 'setting', null, null, { test_mode: on }),
  ]);
  return testModeStatus(ctx);
}

const CONFIRM = 'DELETE TEST DATA';

/** Wipe every transaction dated before go-live (and anything that only exists because of it). Owner only. */
export async function resetTestData(ctx: Ctx, body: any) {
  if (ctx.role && ctx.role !== 'owner') throw new AppError(403, 'Only the owner can delete test data');
  if (String(body?.confirm ?? '').trim().toUpperCase() !== CONFIRM) throw bad(`Type ${CONFIRM} to confirm`);
  const goLive = await getSetting(ctx, 'go_live_date');
  if (!goLive) throw bad('Set the go-live date first');
  const before = await testModeStatus(ctx);

  const ids = async (sql: string, ...a: unknown[]) => (await all<{ id: number }>(ctx.db, sql, ...a)).map((r) => r.id);
  const saleIds = await ids('SELECT id FROM sales WHERE date < ?', goLive);
  const inList = (xs: number[]) => (xs.length ? xs.join(',') : 'NULL'); // integers from our own DB
  const subIds = await ids(`SELECT id FROM subscriptions WHERE sale_id IN (${inList(saleIds)})`);
  const payIds = await ids(`SELECT id FROM payments WHERE date < ? OR sale_id IN (${inList(saleIds)})`, goLive);
  const itemIds = await ids(`SELECT id FROM sale_items WHERE sale_id IN (${inList(saleIds)})`);
  const refundIds = await ids(`SELECT id FROM refunds WHERE sale_id IN (${inList(saleIds)}) OR refund_date < ?`, goLive);
  const purchaseIds = await ids('SELECT id FROM purchases WHERE date < ?', goLive);
  const supPayIds = await ids(`SELECT id FROM supplier_payments WHERE date < ? OR purchase_id IN (${inList(purchaseIds)})`, goLive);
  let entryIds = await ids(
    `SELECT id FROM journal_entries WHERE (date < ? AND type <> 'opening') OR (type = 'opening' AND voided_by IS NOT NULL AND ref_type IS NULL) OR (ref_type = 'sale' AND ref_id IN (${inList(saleIds)})) OR (ref_type = 'payment' AND ref_id IN (${inList(payIds)})) OR (ref_type = 'refund' AND ref_id IN (${inList(refundIds)})) OR (ref_type = 'purchase' AND ref_id IN (${inList(purchaseIds)})) OR (ref_type = 'supplier_payment' AND ref_id IN (${inList(supPayIds)}))`,
    goLive,
  );
  // Voids of wiped entries go too, whatever their date.
  entryIds = [...new Set([...entryIds, ...(await ids(`SELECT id FROM journal_entries WHERE reversal_of IN (${inList(entryIds)})`))])];

  const s: Stmt[] = [
    // Subscriptions ended by a wiped refund run again (only matters for ones that are kept).
    stmt(ctx.db, `UPDATE subscriptions SET final_status = NULL, cancel_reason = NULL WHERE final_status = 'cancelled' AND id IN (SELECT subscription_id FROM refunds WHERE id IN (${inList(refundIds)}) AND status = 'approved' AND ended_subscription = 1)`),
    stmt(ctx.db, `UPDATE refunds SET journal_entry_id = NULL WHERE id IN (${inList(refundIds)})`),
    stmt(ctx.db, `DELETE FROM refunds WHERE id IN (${inList(refundIds)})`),
    stmt(ctx.db, `DELETE FROM account_assignments WHERE subscription_id IN (${inList(subIds)}) OR sale_item_id IN (${inList(itemIds)})`),
    // Carried-in subscriptions that were "renewed" by a test sale become open again.
    stmt(ctx.db, `UPDATE subscriptions SET final_status = NULL, renewed_to_id = NULL WHERE renewed_to_id IN (${inList(subIds)})`),
    stmt(ctx.db, `DELETE FROM reminders WHERE subscription_id IN (${inList(subIds)})`),
    stmt(ctx.db, `DELETE FROM subscriptions WHERE id IN (${inList(subIds)})`),
    stmt(ctx.db, `UPDATE sales SET journal_entry_id = NULL WHERE id IN (${inList(saleIds)})`),
    stmt(ctx.db, `DELETE FROM payments WHERE id IN (${inList(payIds)})`),
    stmt(ctx.db, `DELETE FROM sale_items WHERE id IN (${inList(itemIds)})`),
    stmt(ctx.db, `DELETE FROM sales WHERE id IN (${inList(saleIds)})`),
    stmt(ctx.db, `DELETE FROM supplier_payments WHERE id IN (${inList(supPayIds)})`),
    stmt(ctx.db, `DELETE FROM purchases WHERE id IN (${inList(purchaseIds)})`),
    stmt(ctx.db, `UPDATE journal_entries SET voided_by = NULL WHERE voided_by IN (${inList(entryIds)})`),
    stmt(ctx.db, `DELETE FROM journal_lines WHERE entry_id IN (${inList(entryIds)})`),
    stmt(ctx.db, `UPDATE journal_entries SET reversal_of = NULL WHERE id IN (${inList(entryIds)})`),
    stmt(ctx.db, `DELETE FROM journal_entries WHERE id IN (${inList(entryIds)})`),
    stmt(ctx.db, 'DELETE FROM fund_allocations WHERE date < ?', goLive),
    stmt(ctx.db, 'DELETE FROM fx_rates WHERE date < ?', goLive),
    // Start numbering again after whatever real (go-live) records remain.
    stmt(ctx.db, "UPDATE sequences SET next_value = COALESCE((SELECT MAX(CAST(SUBSTR(number, 8) AS INTEGER)) FROM sales), 0) + 1 WHERE name = 'sale'"),
    stmt(ctx.db, "UPDATE sequences SET next_value = COALESCE((SELECT MAX(CAST(SUBSTR(number, 8) AS INTEGER)) FROM payments), 0) + 1 WHERE name = 'payment'"),
    stmt(ctx.db, "UPDATE sequences SET next_value = COALESCE((SELECT MAX(CAST(SUBSTR(number, 9) AS INTEGER)) FROM refunds), 0) + 1 WHERE name = 'refund'"),
    stmt(ctx.db, "UPDATE sequences SET next_value = COALESCE((SELECT MAX(CAST(SUBSTR(number, 8) AS INTEGER)) FROM purchases), 0) + 1 WHERE name = 'purchase'"),
    stmt(ctx.db, "UPDATE sequences SET next_value = COALESCE((SELECT MAX(CAST(SUBSTR(number, 9) AS INTEGER)) FROM supplier_payments), 0) + 1 WHERE name = 'supplier_payment'"),
    audit(ctx, 'reset_test_data', 'system', null, before.counts, { before: goLive, sales: saleIds.length, payments: payIds.length, refunds: refundIds.length, purchases: purchaseIds.length, entries: entryIds.length }),
  ];
  await ctx.db.batch(s);
  return testModeStatus(ctx);
}

/** What is ready for go-live, worked out from the data (nothing here changes anything). */
export async function goLiveChecklist(ctx: Ctx) {
  const goLive = await getSetting(ctx, 'go_live_date');
  const n = async (sql: string, ...a: unknown[]) => (await one<{ n: number }>(ctx.db, sql, ...a))!.n;
  const status = await testModeStatus(ctx);
  const testLeft = Object.values(status.counts).reduce((t, x) => t + x, 0);
  const moneyAccounts = await n("SELECT COUNT(*) AS n FROM accounts WHERE kind = 'money' AND archived_at IS NULL");
  const withOpening = await n(
    `SELECT COUNT(DISTINCT l.account_id) AS n FROM journal_lines l JOIN journal_entries e ON e.id = l.entry_id JOIN accounts a ON a.id = l.account_id
      WHERE e.type = 'opening' AND e.voided_by IS NULL AND a.kind = 'money'`,
  );
  return {
    go_live_date: goLive,
    today: ctx.today,
    items: [
      { key: 'accounts', label: 'Money accounts added', done: moneyAccounts > 0, detail: `${moneyAccounts} account${moneyAccounts === 1 ? '' : 's'}` },
      { key: 'products', label: 'Products and prices added', done: (await n('SELECT COUNT(*) AS n FROM products WHERE archived_at IS NULL')) > 0, detail: `${await n('SELECT COUNT(*) AS n FROM products WHERE archived_at IS NULL')} products` },
      { key: 'settings', label: 'WhatsApp number and reminder message set', done: !!(await getSetting(ctx, 'whatsapp_number')) && !!(await getSetting(ctx, 'reminder_template')) },
      { key: 'test_data', label: 'Test data deleted', done: testLeft === 0, detail: testLeft ? `${testLeft} test records left` : 'Clean' },
      { key: 'opening', label: 'Opening balance for every money account', done: moneyAccounts > 0 && withOpening >= moneyAccounts, detail: `${withOpening} of ${moneyAccounts} accounts` },
      { key: 'receivables', label: 'What customers owed before go-live', done: null, detail: `${await n("SELECT COUNT(*) AS n FROM sales WHERE is_opening = 1 AND voided_at IS NULL")} entered (skip if nobody owes)` },
      { key: 'payables', label: 'What you owed suppliers before go-live', done: null, detail: `${await n('SELECT COUNT(*) AS n FROM purchases WHERE is_opening = 1 AND voided_at IS NULL')} entered (skip if none)` },
      { key: 'subscriptions', label: 'Running subscriptions carried in', done: null, detail: `${await n('SELECT COUNT(*) AS n FROM subscriptions WHERE is_opening = 1 AND final_status IS NULL')} entered` },
      { key: 'inventory', label: 'Supplier accounts in Inventory', done: null, detail: `${await n('SELECT COUNT(*) AS n FROM inventory_accounts WHERE archived_at IS NULL')} accounts` },
    ],
  };
}
