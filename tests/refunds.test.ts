import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ctxFor, freshDb } from './sqlite-shim.ts';
import * as setup from '../server/services/setup.ts';
import * as catalog from '../server/services/catalog.ts';
import * as sales from '../server/services/sales.ts';
import * as reports from '../server/services/reports.ts';
import * as money from '../server/services/money.ts';
import * as refunds from '../server/services/refunds.ts';
import * as tm from '../server/services/testmode.ts';
import { all, one, type Ctx } from '../server/db.ts';

const rs = (n: number) => n * 100;

async function bootstrap(today = '2027-01-11') {
  const db = freshDb();
  const ctx = ctxFor(db, today);
  const ep = await setup.createAccount(ctx, { book: 'business', kind: 'money', name: 'Easypaisa', subtype: 'wallet' });
  const capcut = await catalog.createProduct(ctx, { name: 'CapCut Pro', type: 'subscription', duration_value: 30, duration_unit: 'day', default_price: rs(1000), warranty_days: 25 });
  const cust = await catalog.createCustomer(ctx, { name: 'Hamza' });
  return { db, ctx, ep, capcut, cust };
}
const balanced = async (ctx: Ctx) => {
  for (const r of await all<any>(ctx.db, 'SELECT a.book, SUM(l.pkr_amount) AS t FROM journal_lines l JOIN accounts a ON a.id = l.account_id GROUP BY a.book')) assert.equal(r.t, 0);
};
const bal = async (ctx: Ctx, id: number) => (await one<any>(ctx.db, 'SELECT COALESCE(SUM(amount),0) AS b FROM journal_lines WHERE account_id = ?', id))!.b as number;

test('warranty calculation: the CapCut example', () => {
  const q = refunds.warrantyQuote({ price: rs(1000), start: '2027-01-01', expiry: '2027-01-31', warrantyDays: 25, issueDate: '2027-01-11', basis: 'subscription' });
  assert.equal(q.period_days, 30);
  assert.equal(q.days_used, 10);
  assert.equal(q.warranty_days_left, 15);
  assert.equal(q.amount, rs(500));
  assert.equal(q.warranty_ends, '2027-01-26');
  const w = refunds.warrantyQuote({ price: rs(1000), start: '2027-01-01', expiry: '2027-01-31', warrantyDays: 25, issueDate: '2027-01-11', basis: 'warranty' });
  assert.equal(w.amount, rs(600));
  const late = refunds.warrantyQuote({ price: rs(1000), start: '2027-01-01', expiry: '2027-01-31', warrantyDays: 25, issueDate: '2027-01-28', basis: 'subscription' });
  assert.equal(late.eligible, false);
  assert.equal(late.amount, 0);
  // Rounded to whole rupees, never more than the price.
  assert.equal(refunds.warrantyQuote({ price: rs(450), start: '2027-01-01', expiry: '2027-02-01', warrantyDays: 31, issueDate: '2027-01-04', basis: 'subscription' }).amount, rs(406));
  assert.equal(refunds.warrantyQuote({ price: rs(450), start: '2027-01-01', expiry: '2027-01-31', warrantyDays: 60, issueDate: '2027-01-01', basis: 'subscription' }).amount, rs(450));
});

test('paid sale: warranty refund is reviewed, approved, paid back, ends the subscription, and can be voided', async () => {
  const { ctx, ep, capcut, cust } = await bootstrap();
  const sale = await sales.createSale(ctx, { customer_id: cust.id, date: '2027-01-01', items: [{ product_id: capcut.id }], payment: { account_id: ep.id, amount: rs(1000) } });
  const s0 = await sales.getSale(ctx, sale.id);
  assert.equal(s0.items[0].warranty_days, 25, 'warranty copied from the product');
  const itemId = s0.items[0].id;

  const q = await refunds.quote(ctx, { sale_item_id: itemId, issue_date: '2027-01-11' });
  assert.equal(q.warranty!.amount, rs(500));
  assert.equal(q.refundable, rs(1000));

  const r = await refunds.createRefund(ctx, { sale_item_id: itemId, issue_date: '2027-01-11', method: 'warranty', reason: 'Account logged out' });
  assert.equal(r.status, 'pending');
  assert.equal(await bal(ctx, ep.id), rs(1000), 'a pending refund moves no money');
  await assert.rejects(refunds.createRefund(ctx, { sale_item_id: itemId, issue_date: '2027-01-11', reason: 'again' }), /waiting for review/);
  await assert.rejects(refunds.approveRefund(ctx, r.id, {}), /Choose the account/);
  await assert.rejects(refunds.approveRefund(ctx, r.id, { account_id: ep.id, amount: rs(550) }), /differs/);
  const ok = await refunds.approveRefund(ctx, r.id, { account_id: ep.id });
  assert.equal(ok.cash_amount, rs(500));
  assert.equal(ok.credit_amount, 0);
  assert.equal(await bal(ctx, ep.id), rs(500));
  await balanced(ctx);

  const s1 = await sales.getSale(ctx, sale.id);
  assert.equal(s1.refunded, rs(500));
  assert.equal(s1.outstanding, 0);
  assert.equal(s1.subscriptions[0].final_status, 'cancelled');
  const subs = await sales.listSubscriptions(ctx, { customer_id: cust.id });
  assert.equal(subs[0].status, 'refunded');
  const cust1 = await catalog.getCustomer(ctx, cust.id);
  assert.equal(cust1.balance, 0);
  assert.equal(cust1.total_spent, rs(500));
  assert.equal(cust1.refunds.length, 1);

  const p = await reports.profitReport(ctx, { from: '2027-01-01', to: '2027-01-31' });
  assert.equal(p.gross_sales, rs(1000));
  assert.equal(p.refunds, rs(500));
  assert.equal(p.revenue, rs(500));
  assert.equal(p.refunds_paid_back, rs(500));
  const d = await money.dashboard(ctx);
  assert.equal(d.month_sales, rs(500));

  // Guards while the refund stands.
  await assert.rejects(sales.voidSale(ctx, sale.id, { reason: 'x' }), /payments first|refunds/);
  const pay = (await sales.getSale(ctx, sale.id)).payments[0];
  await assert.rejects(sales.voidPayment(ctx, pay.id, { reason: 'x' }), /Void that refund first/);

  await refunds.voidRefund(ctx, r.id, { reason: 'Account came back' });
  assert.equal(await bal(ctx, ep.id), rs(1000));
  const s2 = await sales.getSale(ctx, sale.id);
  assert.equal(s2.refunded, 0);
  assert.equal(s2.subscriptions[0].final_status, null, 'subscription runs again');
  await balanced(ctx);
  await assert.rejects(refunds.voidRefund(ctx, r.id, { reason: 'x' }), /Only an approved/);
});

test('unpaid or partly paid sale: the refund first cancels what is owed, then pays back the rest', async () => {
  const { ctx, ep, capcut, cust } = await bootstrap();
  const sale = await sales.createSale(ctx, { customer_id: cust.id, date: '2027-01-01', items: [{ product_id: capcut.id }], payment: { account_id: ep.id, amount: rs(300) } });
  const itemId = (await sales.getSale(ctx, sale.id)).items[0].id;
  // Owes 700, refund 500 → all as credit, no money moves.
  const r = await refunds.createRefund(ctx, { sale_item_id: itemId, issue_date: '2027-01-11', reason: 'Stopped working', approve: true });
  assert.equal(r.status, 'approved');
  assert.equal(r.credit_amount, rs(500));
  assert.equal(r.cash_amount, 0);
  assert.equal(await bal(ctx, ep.id), rs(300));
  let s = await sales.getSale(ctx, sale.id);
  assert.equal(s.outstanding, rs(200));
  assert.equal((await catalog.getCustomer(ctx, cust.id)).balance, rs(200));
  const aging = await reports.receivablesAging(ctx);
  assert.equal(aging.total, rs(200));
  await assert.rejects(sales.recordPayment(ctx, sale.id, { account_id: ep.id, amount: rs(300) }), /more than what is owed/);

  // A further full refund: 200 owed is cancelled, 300 paid back.
  const full = await refunds.createRefund(ctx, { sale_item_id: itemId, issue_date: '2027-01-11', method: 'full', reason: 'Refund the rest', approve: true, account_id: ep.id });
  assert.equal(full.amount, rs(500));
  assert.equal(full.credit_amount, rs(200));
  assert.equal(full.cash_amount, rs(300));
  assert.equal(await bal(ctx, ep.id), 0);
  s = await sales.getSale(ctx, sale.id);
  assert.equal(s.outstanding, 0);
  assert.equal(s.refunded, rs(1000));
  assert.equal((await sales.listSales(ctx)).find((x) => x.id === sale.id).payment_status, 'refunded');
  await assert.rejects(refunds.createRefund(ctx, { sale_item_id: itemId, method: 'custom', amount: rs(1), reason: 'x' }), /fully refunded/);
  await balanced(ctx);
});

test('custom refunds, discounts, rejections, per-sale warranty and items without a warranty', async () => {
  const { ctx, ep, capcut, cust } = await bootstrap();
  const other = await catalog.createProduct(ctx, { name: 'Canva', type: 'subscription', duration_value: 1, duration_unit: 'month', default_price: rs(500) });
  const sale = await sales.createSale(ctx, {
    customer_id: cust.id, date: '2027-01-01', discount: rs(150),
    items: [{ product_id: capcut.id, warranty_days: 10 }, { product_id: other.id }],
    payment: { account_id: ep.id, amount: rs(1350) },
  });
  const [cap, canva] = (await sales.getSale(ctx, sale.id)).items;
  assert.equal(cap.warranty_days, 10, 'warranty changed on the sale');
  assert.equal(canva.warranty_days, null);
  // Discount share: 150 × 1000/1500 = 100 → refundable price 900.
  const q = await refunds.quote(ctx, { sale_item_id: cap.id, issue_date: '2027-01-11' });
  assert.equal(q.price, rs(900));
  assert.equal(q.warranty!.eligible, false, '10-day warranty ended');
  await assert.rejects(refunds.createRefund(ctx, { sale_item_id: cap.id, issue_date: '2027-01-11', reason: 'late' }), /warranty ended/);
  await assert.rejects(refunds.createRefund(ctx, { sale_item_id: canva.id, reason: 'x' }), /no warranty/);
  await assert.rejects(refunds.createRefund(ctx, { sale_item_id: canva.id, method: 'custom', amount: rs(500), reason: 'x' }), /At most Rs 450/);
  const c = await refunds.createRefund(ctx, { sale_item_id: canva.id, method: 'custom', amount: rs(200), reason: 'Goodwill' });
  await refunds.rejectRefund(ctx, c.id, { reason: 'Customer withdrew the claim' });
  await assert.rejects(refunds.approveRefund(ctx, c.id, { account_id: ep.id }), /already rejected/);
  const list = await refunds.listRefunds(ctx);
  assert.equal(list.refunds[0].status, 'rejected');
  assert.equal(list.summary.refunded, 0);
  await assert.rejects(refunds.createRefund(ctx, { sale_item_id: cap.id, issue_date: '2026-12-31', method: 'custom', amount: rs(1), reason: 'x' }), /before the sale/);
  await balanced(ctx);
});

test('refund basis setting and test-mode wipe', async () => {
  const db = freshDb() as any;
  const ctx = Object.assign(ctxFor(db, '2026-12-20'), { role: 'owner' });
  const ep = await setup.createAccount(ctx, { book: 'business', kind: 'money', name: 'Easypaisa' });
  const p = await catalog.createProduct(ctx, { name: 'CapCut Pro', type: 'subscription', duration_value: 30, duration_unit: 'day', default_price: rs(1000), warranty_days: 25 });
  const c = await catalog.createCustomer(ctx, { name: 'Ali' });
  await setup.updateSettings(ctx, { refund_basis: 'warranty' });
  const sale = await sales.createSale(ctx, { customer_id: c.id, date: '2026-12-01', items: [{ product_id: p.id }], payment: { account_id: ep.id, amount: rs(1000) } });
  const itemId = (await sales.getSale(ctx, sale.id)).items[0].id;
  const r = await refunds.createRefund(ctx, { sale_item_id: itemId, issue_date: '2026-12-11', reason: 'Stopped', approve: true, account_id: ep.id });
  assert.equal(r.amount, rs(600));
  assert.equal((await tm.testModeStatus(ctx)).counts.refunds, 1);
  await tm.resetTestData(ctx, { confirm: 'DELETE TEST DATA' });
  for (const t of ['refunds', 'sales', 'journal_entries', 'journal_lines']) assert.equal((await all<any>(db, `SELECT COUNT(*) AS n FROM ${t}`))[0].n, 0, `${t} empty`);
  assert.equal((await one<any>(db, "SELECT next_value FROM sequences WHERE name = 'refund'")).next_value, 1);
});
