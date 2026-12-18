import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ctxFor, freshDb } from './sqlite-shim.ts';
import * as setup from '../server/services/setup.ts';
import * as sup from '../server/services/suppliers.ts';
import * as tm from '../server/services/testmode.ts';
import { accountBalances } from '../server/services/ledger.ts';
import { all } from '../server/db.ts';

const bal = async (ctx: any, key: string) => (await accountBalances(ctx)).find((a: any) => a.system_key === key || a.name === key)!.pkr_balance;

test('purchases: cost + payable; pay now, pay later, overpay refused, void order', async () => {
  const db = freshDb() as any;
  const ctx = Object.assign(ctxFor(db, '2027-01-05'), { role: 'owner' });
  const ep = await setup.createAccount(ctx, { book: 'business', kind: 'money', name: 'Easypaisa' });
  await setup.postOpeningBalances(ctx, { balances: [{ account_id: ep.id, amount: 1_000_000 }] });
  const s = await sup.createSupplier(ctx, { name: 'Ahmed Accounts' });
  await assert.rejects(sup.createSupplier(ctx, { name: 'ahmed accounts' }), /already exists/);

  // Bought on credit: cost is booked, nothing leaves Easypaisa.
  const p1 = await sup.createPurchase(ctx, { supplier_id: s.id, date: '2027-01-05', description: 'Netflix 4-screen', total: 300_000 });
  assert.equal(await bal(ctx, 'Easypaisa'), 1_000_000);
  assert.equal(await bal(ctx, 'ap'), -300_000);
  assert.equal(await bal(ctx, 'Supplier account costs'), 300_000);
  assert.equal((await sup.getSupplier(ctx, s.id)).owed, 300_000);

  // Paid upfront in full (blank amount).
  const p2 = await sup.createPurchase(ctx, { supplier_id: s.id, description: 'Canva team', total: 50_000, payment: { account_id: ep.id } });
  assert.ok(p2.payment);
  assert.equal(await bal(ctx, 'Easypaisa'), 950_000);
  // 0 = unpaid.
  const p3 = await sup.createPurchase(ctx, { supplier_id: s.id, description: 'Spotify', total: 10_000, payment: { account_id: ep.id, amount: 0 } });
  assert.equal(p3.payment, null);

  await assert.rejects(sup.paySupplier(ctx, p1.id, { account_id: ep.id, amount: 400_000 }), /more than what is owed/);
  const pay = await sup.paySupplier(ctx, p1.id, { account_id: ep.id, amount: 100_000 });
  assert.equal((await sup.getPurchase(ctx, p1.id)).due, 200_000);
  assert.equal((await sup.getSupplier(ctx, s.id)).owed, 210_000);
  assert.equal((await sup.listPurchases(ctx, { status: 'unpaid' })).length, 2);

  await assert.rejects(sup.voidPurchase(ctx, p1.id, { reason: 'x' }), /payments first/);
  await assert.rejects(setup.voidEntryGeneric(ctx, (await sup.getPurchase(ctx, p1.id)).journal_entry_id, 'x'), /Suppliers page/);
  await sup.voidSupplierPayment(ctx, pay.id, { reason: 'wrong' });
  await sup.voidPurchase(ctx, p1.id, { reason: 'cancelled' });
  assert.equal((await sup.getSupplier(ctx, s.id)).owed, 10_000);
  assert.equal(await bal(ctx, 'Easypaisa'), 950_000);

  // Owed from before go-live: no cost this year.
  await setup.updateSettings(ctx, { go_live_date: '2027-01-01' }).catch(() => {});
  const op = await sup.createOpeningPayable(ctx, { supplier_id: s.id, amount: 5_000 });
  assert.ok(op.number.startsWith('P-'));
  assert.equal((await sup.getSupplier(ctx, s.id)).owed, 15_000);
  assert.equal(await bal(ctx, 'Supplier account costs'), 60_000);
});

test('test-data wipe removes practice purchases and supplier payments', async () => {
  const db = freshDb() as any;
  const ctx = Object.assign(ctxFor(db, '2026-12-20'), { role: 'owner' });
  const ep = await setup.createAccount(ctx, { book: 'business', kind: 'money', name: 'Easypaisa' });
  const s = await sup.createSupplier(ctx, { name: 'X' });
  await sup.createPurchase(ctx, { supplier_id: s.id, date: '2026-12-20', description: 'Test', total: 1000, payment: { account_id: ep.id, amount: 500 } });
  assert.equal((await tm.testModeStatus(ctx)).counts.purchases, 1);
  await tm.resetTestData(ctx, { confirm: 'DELETE TEST DATA' });
  for (const t of ['purchases', 'supplier_payments', 'journal_entries']) assert.equal((await all<any>(db, `SELECT COUNT(*) AS n FROM ${t}`))[0].n, 0, t);
  assert.equal((await sup.listSuppliers(ctx)).length, 1);
});
