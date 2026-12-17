import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ctxFor, freshDb } from './sqlite-shim.ts';
import * as setup from '../server/services/setup.ts';
import * as catalog from '../server/services/catalog.ts';
import * as sales from '../server/services/sales.ts';
import * as money from '../server/services/money.ts';
import * as reports from '../server/services/reports.ts';
import { all } from '../server/db.ts';

const rs = (n: number) => n * 100;

async function boot(today = '2027-02-10') {
  const db = freshDb();
  const ctx = ctxFor(db, today);
  const ep = await setup.createAccount(ctx, { book: 'business', kind: 'money', name: 'Easypaisa' });
  const pw = await setup.createAccount(ctx, { book: 'personal', kind: 'money', name: 'Personal wallet' });
  const usd = await setup.createAccount(ctx, { book: 'business', kind: 'money', name: 'Binance', currency: 'USD' });
  const cats = await all<any>(db, "SELECT id, name FROM accounts WHERE kind = 'expense'");
  const cat = (n: string) => cats.find((c) => c.name === n)!.id;
  const funds = await setup.listFunds(ctx) as any[];
  return { db, ctx, ep, pw, usd, cat, funds };
}

test('funds: split by percent, spending reduces the fund, allocation is not spending', async () => {
  const { ctx, ep, pw, cat, funds } = await boot();
  await setup.postOpeningBalances(ctx, { balances: [{ account_id: ep.id, amount: rs(50000) }] });
  await money.ownerMove(ctx, { from_account_id: ep.id, to_account_id: pw.id, amount_from: rs(10000), date: '2027-02-01' }, 'withdrawal');
  let s = await reports.fundSummary(ctx);
  assert.equal(s.unallocated, rs(10000));

  await reports.allocate(ctx, { amount: rs(10000), date: '2027-02-01' });
  s = await reports.fundSummary(ctx);
  const semester = s.funds.find((f: any) => f.name === 'Semester Fee');
  assert.equal(semester.balance, rs(4700));
  assert.equal(s.unallocated, 0);
  assert.equal(s.funds.reduce((t: number, f: any) => t + f.balance, 0), rs(10000));
  // Allocation did not touch the books
  const pers = (await reports.personalSpending(ctx, { from: '2027-02-01', to: '2027-02-28' }));
  assert.equal(pers.total, 0);

  await money.expense(ctx, { account_id: pw.id, category_id: cat('Education'), amount: rs(3000), fund_id: semester.id, memo: 'Books', date: '2027-02-02' });
  s = await reports.fundSummary(ctx);
  assert.equal(s.funds.find((f: any) => f.id === semester.id).balance, rs(1700));
  assert.equal(s.unallocated, 0, 'spending from a fund lowers both the wallet and the fund');

  await assert.rejects(reports.allocate(ctx, { amount: rs(1) }), /not in a fund yet/);
  const emergency = funds.find((f) => f.name === 'Emergency Fund');
  await reports.allocate(ctx, { items: [{ fund_id: semester.id, amount: rs(500) }, { fund_id: emergency.id, amount: -rs(500) }] });
  s = await reports.fundSummary(ctx);
  assert.equal(s.funds.find((f: any) => f.id === semester.id).balance, rs(2200));
  await assert.rejects(reports.allocate(ctx, { items: [{ fund_id: emergency.id, amount: -rs(999999) }, { fund_id: semester.id, amount: rs(999999) }] }), /only has/);

  await assert.rejects(reports.saveFunds(ctx, { funds: s.funds.map((f: any) => ({ ...f, percent_bp: 1000 })) }), /100%/);
  const list = await reports.listAllocations(ctx);
  assert.equal(list.length, 2);
  await assert.rejects(reports.voidAllocation(ctx, list[1].batch_id, { reason: 'x' }), /already spent/);
  await reports.voidAllocation(ctx, list[0].batch_id, { reason: 'mistake' });
});

test('month lock blocks entries in closed months, voids still work', async () => {
  const { ctx, ep, cat } = await boot();
  await setup.postOpeningBalances(ctx, { balances: [{ account_id: ep.id, amount: rs(1000) }] });
  const e = await money.expense(ctx, { account_id: ep.id, category_id: cat('Ads and marketing'), amount: rs(100), memo: 'Ads', date: '2027-01-20' });
  await assert.rejects(reports.setLock(ctx, { month: '2027-02' }), /after it has ended/);
  await reports.setLock(ctx, { month: '2027-01' });
  await assert.rejects(money.expense(ctx, { account_id: ep.id, category_id: cat('Ads and marketing'), amount: rs(1), memo: 'x', date: '2027-01-31' }), /closed/);
  await money.expense(ctx, { account_id: ep.id, category_id: cat('Ads and marketing'), amount: rs(1), memo: 'x', date: '2027-02-01' });
  await setup.voidEntryGeneric(ctx, e.entry_id, 'wrong');
  await assert.rejects(reports.setLock(ctx, { month: '' }), /Reason/);
  await reports.setLock(ctx, { month: '', reason: 'fix January' });
});

test('reports: profit excludes withdrawals; account flows; receivables aging; USD valuation', async () => {
  const { ctx, ep, pw, usd, cat } = await boot();
  await setup.postOpeningBalances(ctx, { balances: [{ account_id: ep.id, amount: rs(1000) }, { account_id: usd.id, amount: 10000, fx_rate: 2800000 }] });
  const c = await catalog.createCustomer(ctx, { name: 'Zara' });
  const p = await catalog.createProduct(ctx, { name: 'Canva', type: 'one_time', default_price: rs(500) });
  const s1 = await sales.createSale(ctx, { customer_id: c.id, date: '2027-01-02', items: [{ product_id: p.id, unit_price: rs(500) }] });
  await sales.recordPayment(ctx, s1.id, { account_id: ep.id, amount: rs(200), date: '2027-01-03' });
  await sales.createSale(ctx, { customer_id: c.id, date: '2027-02-08', items: [{ product_id: p.id, unit_price: rs(300) }] });
  await money.expense(ctx, { account_id: ep.id, category_id: cat('Software and domains'), amount: rs(50), memo: 'Domain', date: '2027-02-05' });
  await money.ownerMove(ctx, { from_account_id: ep.id, to_account_id: pw.id, amount_from: rs(100), date: '2027-02-06' }, 'withdrawal');

  const profit = await reports.profitReport(ctx, { from: '2027-02-01', to: '2027-02-28' });
  assert.equal(profit.revenue, rs(300));
  assert.equal(profit.expense_total, rs(50));
  assert.equal(profit.profit, rs(250));
  assert.equal(profit.owner_withdrawals, rs(100));

  const flows = await reports.accountFlows(ctx, { from: '2027-02-01', to: '2027-02-28' });
  const epRow: any = flows.accounts.find((a: any) => a.id === ep.id);
  assert.equal(epRow.opening, rs(1200));
  assert.equal(epRow.money_out, rs(150));
  assert.equal(epRow.closing, rs(1050));

  const aging = await reports.receivablesAging(ctx);
  assert.equal(aging.total, rs(600));
  assert.equal(aging.buckets.d31_60, rs(300));
  assert.equal(aging.buckets.d0_7, rs(300));

  await reports.addRate(ctx, { rate: 2900000, date: '2027-02-10' });
  const v = await reports.usdValuation(ctx);
  assert.equal(v.accounts[0].book_pkr, rs(28000));
  assert.equal(v.accounts[0].difference, rs(1000));
  await assert.rejects(reports.addRate(ctx, { rate: 29 }), /looks wrong/);

  const trend = await reports.monthlyTrend(ctx);
  assert.equal(trend.length, 12);
  assert.equal(trend.at(-1)!.sales, rs(300));
  assert.equal(trend.at(-2)!.received, rs(200));
});

test('splitByPercent puts the rounding remainder in the biggest fund', () => {
  const parts = reports.splitByPercent(101, [{ id: 1, percent_bp: 4700 }, { id: 2, percent_bp: 5300 }]);
  assert.deepEqual(parts, [{ fund_id: 1, amount: 47 }, { fund_id: 2, amount: 54 }]);
});

test('activity log records the person by name', async () => {
  const { makeCtx, one } = await import('../server/db.ts');
  const db = freshDb();
  const ctx = makeCtx(db, 'owner@test', '2027-02-10', 'Umair');
  await setup.createAccount(ctx, { book: 'business', kind: 'money', name: 'Easypaisa' });
  const row: any = await one(db, 'SELECT user_name, user_email FROM audit_log ORDER BY id DESC LIMIT 1');
  assert.equal(row.user_name, 'Umair');
});

test('customer import: keeps IDs as written, merges exact twins, flags clashes, continues numbering', async () => {
  const db = freshDb();
  const ctx = ctxFor(db, '2026-12-18');
  const rows = [
    { row: 2, code: 'SH01', name: 'Rida', phone: '3237888243', notes: 'Old ID C01' },
    { row: 3, code: 'SH 39', name: 'Hamza Aswad' },
    { row: 4, code: 'SH176', name: 'Abdullah Hashmi', phone: '3034045829' },
    { row: 5, code: 'SH176', name: 'abdullah hashmi', phone: '3034045829' },
    { row: 6, code: 'SH202', name: 'Eshal' },
  ];
  const preview: any = await catalog.importCustomers(ctx, { rows, dry_run: true });
  assert.deepEqual(preview.summary, { new: 4, skip: 1, error: 0 });
  assert.equal(preview.rows[0].code, 'SH01');
  assert.equal(preview.rows[1].code, 'SH39');
  assert.equal(preview.next_id_after, 'SH203');
  const clash: any = await catalog.importCustomers(ctx, { rows: [...rows, { row: 7, code: 'SH202', name: 'Someone else' }], dry_run: true });
  assert.equal(clash.summary.error, 2);
  await assert.rejects(catalog.importCustomers(ctx, { rows: [...rows, { row: 7, code: 'SH202', name: 'Someone else' }] }), /Nothing was saved/);
  await catalog.importCustomers(ctx, { rows });
  const again: any = await catalog.importCustomers(ctx, { rows, dry_run: true });
  assert.equal(again.summary.new, 0);
  const next = await catalog.createCustomer(ctx, { name: 'New person' });
  assert.equal(next.code, 'SH203');
  const r = (await catalog.listCustomers(ctx)) as any[];
  assert.equal(r.find((c) => c.code === 'SH01').phone, '923237888243');
});

test('shared-account cost recovery is opt-in per product', async () => {
  const db = freshDb();
  const ctx = ctxFor(db, '2027-01-05');
  const priv = await catalog.createProduct(ctx, { name: 'Netflix private', type: 'subscription', duration_value: 1, duration_unit: 'month', default_price: 150000 });
  assert.equal(priv.shared_account, 0);
  assert.equal(priv.seats_per_account, null);
  await assert.rejects(catalog.createProduct(ctx, { name: 'Shared GPT', type: 'subscription', duration_value: 1, duration_unit: 'month', shared_account: true }), /Customers per account/);
  const shared = await catalog.createProduct(ctx, { name: 'Shared GPT', type: 'subscription', duration_value: 1, duration_unit: 'month', shared_account: true, seats_per_account: 5, account_cost: 600000, default_cost: 50000 });
  assert.equal(shared.shared_account, 1);
  assert.equal(shared.default_cost, 0, 'shared products keep one cost: the account cost');
  assert.equal(shared.seats_per_account, 5);
  // Editing other fields keeps the setting; switching it off clears the numbers.
  const kept = await catalog.updateProduct(ctx, shared.id, { default_price: 140000 });
  assert.equal(kept.seats_per_account, 5);
  const off = await catalog.updateProduct(ctx, shared.id, { shared_account: false });
  assert.equal(off.shared_account, 0);
  assert.equal(off.account_cost, null);
});
