import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ctxFor, freshDb } from './sqlite-shim.ts';
import * as setup from '../server/services/setup.ts';
import * as catalog from '../server/services/catalog.ts';
import * as sales from '../server/services/sales.ts';
import * as money from '../server/services/money.ts';
import * as inv from '../server/services/inventory.ts';
import * as tm from '../server/services/testmode.ts';
import { all } from '../server/db.ts';

test('test mode: practice entries before go-live, then a clean wipe that keeps real setup', async () => {
  const db = freshDb() as any;
  const ctx = Object.assign(ctxFor(db, '2026-12-20'), { role: 'owner', credKey: 'k'.repeat(40) });
  const ep = await setup.createAccount(ctx, { book: 'business', kind: 'money', name: 'Easypaisa' });
  const p = await catalog.createProduct(ctx, { name: 'Netflix', type: 'subscription', duration_value: 1, duration_unit: 'month', default_price: 120000 });
  const acc = await inv.createAccount(ctx, { product_id: p.id, login: 'nf@x.com', password: 'pw' });
  const ali = await catalog.createCustomer(ctx, { name: 'Ali' });
  // A real carried-in subscription entered during testing must survive.
  const opening = await sales.createOpeningSubscription(ctx, { customer_id: ali.id, product_id: p.id, expiry_date: '2027-01-20' });

  assert.equal((await tm.testModeStatus(ctx)).active, true);
  const s = await sales.createSale(ctx, { customer_id: ali.id, date: '2026-12-20', items: [{ product_id: p.id, inventory_account_id: acc.id }], payment: { account_id: ep.id, amount: 50000 } });
  await sales.createSale(ctx, { customer_id: ali.id, date: '2026-12-20', renew_from_subscription_id: opening.id, items: [{ product_id: p.id }] });
  await money.expense(ctx, { account_id: ep.id, category_id: (await all<any>(db, "SELECT id FROM accounts WHERE kind = 'expense' AND book = 'business' LIMIT 1"))[0].id, amount: 10000, date: '2026-12-19', memo: 'Test spend' });
  assert.ok((await tm.testModeStatus(ctx)).counts.sales === 2);

  // Turning test mode off restores the block.
  await tm.setTestMode(ctx, { on: false });
  await assert.rejects(sales.createSale(ctx, { customer_id: ali.id, date: '2026-12-20', items: [{ product_id: p.id }] }), /history/);
  await tm.setTestMode(ctx, { on: true });

  await assert.rejects(tm.resetTestData(ctx, { confirm: 'yes' }), /DELETE TEST DATA/);
  await assert.rejects(tm.resetTestData({ ...ctx, role: 'staff' }, { confirm: 'DELETE TEST DATA' }), /Only the owner/);
  const after = await tm.resetTestData(ctx, { confirm: 'delete test data' });
  assert.deepEqual(after.counts, { sales: 0, payments: 0, entries: 0, fund_moves: 0, refunds: 0, purchases: 0 });
  for (const t of ['sales', 'sale_items', 'payments', 'journal_entries', 'journal_lines', 'account_assignments']) {
    assert.equal((await all<any>(db, `SELECT COUNT(*) AS n FROM ${t}`))[0].n, 0, `${t} empty`);
  }
  const subs = await all<any>(db, 'SELECT * FROM subscriptions');
  assert.equal(subs.length, 1, 'only the carried-in subscription is left');
  assert.equal(subs[0].final_status, null, 'and it is open again');
  assert.equal((await catalog.listCustomers(ctx)).length, 1);
  assert.equal((await inv.listAccounts(ctx))[0].status, 'available');
  // Numbering starts again.
  const again = await sales.createSale(ctx, { customer_id: ali.id, date: '2026-12-20', items: [{ product_id: p.id }] });
  assert.equal(again.number, 'S-2026-0001');

  // On go-live day the block comes back by itself.
  const live = Object.assign(ctxFor(db, '2027-01-01'), { role: 'owner' });
  assert.equal((await tm.testModeStatus(live)).active, false);
  await assert.rejects(sales.createSale(live, { customer_id: ali.id, date: '2026-12-31', items: [{ product_id: p.id }] }), /history/);
});

test('a month is always 30 days; expiry is worked out from start + duration on sales, running subscriptions and edits', async () => {
  const db = freshDb() as any;
  const ctx = Object.assign(ctxFor(db, '2026-12-18'), { role: 'owner' });
  const p = await catalog.createProduct(ctx, { name: 'Netflix', type: 'subscription', duration_value: 1, duration_unit: 'month', default_price: 120000 });
  const ali = await catalog.createCustomer(ctx, { name: 'Ali' });
  const s = await sales.createSale(ctx, { customer_id: ali.id, date: '2026-12-18', items: [{ product_id: p.id, start_date: '2026-12-18', duration_value: 1, duration_unit: 'month' }] });
  assert.equal(s.subscriptions[0].expiry_date, '2027-01-17');
  const s3 = await sales.createSale(ctx, { customer_id: ali.id, date: '2026-12-18', items: [{ product_id: p.id, start_date: '2026-12-01', duration_value: 3, duration_unit: 'month' }] });
  assert.equal(s3.subscriptions[0].expiry_date, '2027-03-01');
  const open = await sales.createOpeningSubscription(ctx, { customer_id: ali.id, product_id: p.id, start_date: '2026-11-30', duration_value: 3, duration_unit: 'month' });
  assert.equal(open.expiry_date, '2027-02-28', '3 months = 90 days');
  const edited = await sales.updateSubscription(ctx, open.id, { start_date: '2026-12-05', duration_value: 1, duration_unit: 'year' });
  assert.equal(edited.expiry_date, '2027-12-05');
});

test('delete test data also removes a voided opening balance and its cancelling entry, but keeps live ones', async () => {
  const db = freshDb() as any;
  const ctx = Object.assign(ctxFor(db, '2026-12-20'), { role: 'owner' });
  const ep = await setup.createAccount(ctx, { book: 'business', kind: 'money', name: 'Easypaisa' });
  const bad = await setup.postOpeningBalances(ctx, { balances: [{ account_id: ep.id, amount: 800000 }] });
  await setup.voidEntryGeneric(ctx, bad.entry_id, 'test data');
  const good = await setup.postOpeningBalances(ctx, { balances: [{ account_id: ep.id, amount: 500000 }] });
  assert.equal((await tm.testModeStatus(ctx)).counts.entries, 1);
  await tm.resetTestData(ctx, { confirm: 'DELETE TEST DATA' });
  const left = await all<any>(db, 'SELECT id, voided_by FROM journal_entries');
  assert.deepEqual(left.map((e) => e.id), [good.entry_id]);
  assert.equal(left[0].voided_by, null);
});

test('fund allocations follow test mode like every other entry', async () => {
  const db = freshDb() as any;
  const ctx = Object.assign(ctxFor(db, '2026-12-20'), { role: 'owner' });
  const reports = await import('../server/services/reports.ts');
  const np = await setup.createAccount(ctx, { book: 'personal', kind: 'money', name: 'Nayapay' });
  await setup.postOpeningBalances(ctx, { balances: [{ account_id: np.id, amount: 500000 }] });
  await reports.allocate(ctx, { amount: 100000, date: '2026-12-20' });
  assert.equal((await tm.testModeStatus(ctx)).counts.fund_moves > 0, true);
  await tm.setTestMode(ctx, { on: false });
  await assert.rejects(reports.allocate(ctx, { amount: 100000, date: '2026-12-20' }), /history/);
});
