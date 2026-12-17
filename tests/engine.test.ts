import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ctxFor, freshDb } from './sqlite-shim.ts';
import * as setup from '../server/services/setup.ts';
import * as catalog from '../server/services/catalog.ts';
import * as sales from '../server/services/sales.ts';
import * as money from '../server/services/money.ts';
import { all, one, type Ctx } from '../server/db.ts';

const rs = (n: number) => n * 100; // rupees → paisa

async function bootstrap(today = '2027-01-05') {
  const db = freshDb();
  const ctx = ctxFor(db, today);
  const easypaisa = await setup.createAccount(ctx, { book: 'business', kind: 'money', name: 'Easypaisa', subtype: 'wallet' });
  const bank = await setup.createAccount(ctx, { book: 'business', kind: 'money', name: 'Business bank', subtype: 'bank' });
  const binance = await setup.createAccount(ctx, { book: 'business', kind: 'money', name: 'Binance', subtype: 'exchange', currency: 'USD' });
  const personal = await setup.createAccount(ctx, { book: 'personal', kind: 'money', name: 'Personal wallet', subtype: 'wallet' });
  const cats = await all<any>(db, "SELECT id, name, book FROM accounts WHERE kind = 'expense' AND system_key IS NULL");
  const cat = (name: string) => cats.find((c) => c.name === name)!.id;
  const netflix = await catalog.createProduct(ctx, { name: 'Netflix', type: 'subscription', duration_value: 1, duration_unit: 'month', default_price: rs(450) });
  const esim = await catalog.createProduct(ctx, { name: 'eSIM China 15GB', type: 'one_time', default_price: rs(5700) });
  return { db, ctx, easypaisa, bank, binance, personal, cat, netflix, esim };
}

async function bookTotals(ctx: Ctx) {
  // Every book must always balance to zero across all accounts.
  return all<any>(ctx.db, 'SELECT a.book, SUM(l.pkr_amount) AS t FROM journal_lines l JOIN accounts a ON a.id = l.account_id GROUP BY a.book');
}
const bal = async (ctx: Ctx, accountId: number) =>
  (await one<any>(ctx.db, 'SELECT COALESCE(SUM(amount),0) AS b FROM journal_lines WHERE account_id = ?', accountId))!.b as number;

test('opening balances, customers and the SH sequence', async () => {
  const { ctx, easypaisa, personal } = await bootstrap();
  await setup.postOpeningBalances(ctx, { balances: [{ account_id: easypaisa.id, amount: rs(20000) }, { account_id: personal.id, amount: rs(5000) }] });
  assert.equal(await bal(ctx, easypaisa.id), rs(20000));
  assert.equal(await bal(ctx, personal.id), rs(5000));
  for (const r of await bookTotals(ctx)) assert.equal(r.t, 0);

  const a = await catalog.createCustomer(ctx, { name: 'Ayesha', phone: '0300 1566727' });
  assert.equal(a.code, 'SH203');
  assert.equal(a.phone, '923001566727');
  const old = await catalog.createCustomer(ctx, { name: 'Rida', code: 'SH01', phone: '03237888243' });
  assert.equal(old.code, 'SH01');
  const b = await catalog.createCustomer(ctx, { name: 'New person' });
  assert.equal(b.code, 'SH204');
  await assert.rejects(catalog.createCustomer(ctx, { name: 'Dup', code: 'SH203' }), /already used/);
  await assert.rejects(catalog.createCustomer(ctx, { name: 'Same number', code: 'SH1' }), /already used/);
  await assert.rejects(catalog.createCustomer(ctx, { name: 'Dup phone', phone: '03001566727' }), /already belongs/);
});

test('sale is not a payment; partial payments; no overpayment', async () => {
  const { ctx, easypaisa, netflix } = await bootstrap();
  const c = await catalog.createCustomer(ctx, { name: 'Bilal' });
  const sale = await sales.createSale(ctx, { customer_id: c.id, date: '2027-01-05', items: [{ product_id: netflix.id, unit_price: rs(450) }] });
  assert.equal(await bal(ctx, easypaisa.id), 0, 'a sale moves no money');
  let cust = await catalog.getCustomer(ctx, c.id);
  assert.equal(cust.balance, rs(450));

  await sales.recordPayment(ctx, sale.id, { account_id: easypaisa.id, amount: rs(200), date: '2027-01-05' });
  cust = await catalog.getCustomer(ctx, c.id);
  assert.equal(cust.balance, rs(250));
  assert.equal(await bal(ctx, easypaisa.id), rs(200));
  await assert.rejects(sales.recordPayment(ctx, sale.id, { account_id: easypaisa.id, amount: rs(300) }), /more than what is owed/);
  const p2 = await sales.recordPayment(ctx, sale.id, { account_id: easypaisa.id, amount: rs(250) });
  assert.match(p2.number, /^R-2027-0002$/);
  const list = await sales.listSales(ctx);
  assert.equal(list[0].payment_status, 'paid');

  const receipt = await sales.getReceipt(ctx, p2.id);
  assert.equal(receipt.remaining, 0);
  assert.equal(receipt.paid_to_date, rs(450));
  for (const r of await bookTotals(ctx)) assert.equal(r.t, 0);
});

test('sale with payment in one step, discount, one-time product', async () => {
  const { ctx, easypaisa, esim, netflix } = await bootstrap();
  const c = await catalog.createCustomer(ctx, { name: 'Noor' });
  const s = await sales.createSale(ctx, {
    customer_id: c.id,
    items: [{ product_id: esim.id }, { product_id: netflix.id, unit_price: rs(450) }],
    discount: rs(150),
    payment: { account_id: easypaisa.id, amount: rs(6000) },
  });
  assert.equal(s.total, rs(6000));
  assert.equal(s.subscriptions.length, 1, 'only the subscription product creates a subscription');
  assert.equal(s.subscriptions[0].expiry_date, '2027-02-05');
  assert.equal((await catalog.getCustomer(ctx, c.id)).balance, 0);
});

test('history dates are blocked', async () => {
  const { ctx, easypaisa, netflix } = await bootstrap('2027-01-02');
  const c = await catalog.createCustomer(ctx, { name: 'X' });
  await assert.rejects(sales.createSale(ctx, { customer_id: c.id, date: '2026-12-30', items: [{ product_id: netflix.id }] }), /history/);
  await assert.rejects(money.transfer(ctx, { from_account_id: easypaisa.id, to_account_id: easypaisa.id, amount: 1 }), /two different/);
});

test('transfers are not income or expense; fees are recorded', async () => {
  const { ctx, easypaisa, bank, cat } = await bootstrap();
  await setup.postOpeningBalances(ctx, { balances: [{ account_id: easypaisa.id, amount: rs(10000) }] });
  await money.transfer(ctx, { from_account_id: easypaisa.id, to_account_id: bank.id, amount_from: rs(5000), amount_to: rs(4990) });
  assert.equal(await bal(ctx, easypaisa.id), rs(5000));
  assert.equal(await bal(ctx, bank.id), rs(4990));
  assert.equal(await bal(ctx, cat('Bank and transfer fees')), rs(10));
  const d = await money.dashboard(ctx);
  assert.equal(d.business_money, rs(9990));
  assert.equal(d.month_sales, 0, 'a transfer is not a sale');
  for (const r of await bookTotals(ctx)) assert.equal(r.t, 0);
});

test('owner withdrawal is equity, not a business expense; books stay separate', async () => {
  const { ctx, easypaisa, personal, cat } = await bootstrap();
  await setup.postOpeningBalances(ctx, { balances: [{ account_id: easypaisa.id, amount: rs(10000) }] });
  await assert.rejects(money.transfer(ctx, { from_account_id: easypaisa.id, to_account_id: personal.id, amount: rs(100) }), /owner withdrawal/);
  await money.ownerMove(ctx, { from_account_id: easypaisa.id, to_account_id: personal.id, amount_from: rs(3000), amount_to: rs(2990) }, 'withdrawal');
  assert.equal(await bal(ctx, easypaisa.id), rs(7000));
  assert.equal(await bal(ctx, personal.id), rs(2990));
  const d = await money.dashboard(ctx);
  assert.equal(d.month_business_expenses, 0, 'withdrawal is not a business expense');
  assert.equal(d.month_owner_withdrawals, rs(3000));
  assert.equal(d.month_personal_expenses, rs(10), 'the charge is a personal cost');
  for (const r of await bookTotals(ctx)) assert.equal(r.t, 0);

  await money.expense(ctx, { account_id: personal.id, category_id: cat('Food'), amount: rs(500), memo: 'Lunch' });
  assert.equal(await bal(ctx, personal.id), rs(2490));
  await assert.rejects(money.expense(ctx, { account_id: easypaisa.id, category_id: cat('Food'), amount: rs(500), memo: 'x' }), /personal category/);
});

test('USD: exchange PKR→USD and a USD expense keep exact PKR values', async () => {
  const { ctx, easypaisa, binance, cat } = await bootstrap();
  await setup.postOpeningBalances(ctx, { balances: [{ account_id: easypaisa.id, amount: rs(30000) }, { account_id: binance.id, amount: 1602, fx_rate: 2800000 }] });
  // $16.02 at Rs 280.00
  assert.equal((await one<any>(ctx.db, 'SELECT SUM(pkr_amount) AS p FROM journal_lines WHERE account_id = ?', binance.id)).p, 448560);
  await money.transfer(ctx, { from_account_id: easypaisa.id, to_account_id: binance.id, amount_from: rs(2850), amount_to: 1000 }); // $10 for Rs 2,850
  assert.equal(await bal(ctx, binance.id), 2602);
  await money.expense(ctx, { account_id: binance.id, category_id: cat('Supplier account costs'), amount: 1100, fx_rate: 2850000, memo: 'Lovable credits $11' });
  assert.equal(await bal(ctx, binance.id), 1502);
  assert.equal(await bal(ctx, cat('Supplier account costs')), rs(3135));
  for (const r of await bookTotals(ctx)) assert.equal(r.t, 0);
});

test('renewals: board, renew continues from old expiry, never auto-renewed', async () => {
  const { ctx, easypaisa, netflix } = await bootstrap('2027-01-20');
  const c = await catalog.createCustomer(ctx, { name: 'Raja', phone: '03216219949' });
  const opening = await sales.createOpeningSubscription(ctx, { customer_id: c.id, product_id: netflix.id, expiry_date: '2027-01-23', account_note: 'Netflix A / S3' });
  let board = await sales.renewalBoard(ctx);
  assert.equal(board.next3.length, 1);
  assert.equal(board.next3[0].status, 'expiring');

  const renew = await sales.createSale(ctx, {
    customer_id: c.id,
    renew_from_subscription_id: opening.id,
    items: [{ product_id: netflix.id, unit_price: rs(450) }],
    payment: { account_id: easypaisa.id, amount: rs(450) },
  });
  const newSub = renew.subscriptions[0];
  assert.equal(newSub.start_date, '2027-01-24');
  assert.equal(newSub.expiry_date, '2027-02-24');
  const old = await one<any>(ctx.db, 'SELECT * FROM subscriptions WHERE id = ?', opening.id);
  assert.equal(old.final_status, 'renewed');
  assert.equal(old.renewed_to_id, newSub.id);
  board = await sales.renewalBoard(ctx);
  assert.equal(board.next3.length, 0);
  await assert.rejects(
    sales.createSale(ctx, { customer_id: c.id, renew_from_subscription_id: opening.id, items: [{ product_id: netflix.id }] }),
    /already renewed/,
  );

  // An expired subscription stays expired until you act on it.
  const later = ctxFor(ctx.db, '2027-03-01');
  const subs = await sales.listSubscriptions(later, { status: 'open' });
  assert.equal(subs[0].status, 'expired');
});

test('voids reverse the money and undo the renewal link', async () => {
  const { ctx, easypaisa, netflix } = await bootstrap('2027-01-20');
  const c = await catalog.createCustomer(ctx, { name: 'Hamza' });
  const first = await sales.createOpeningSubscription(ctx, { customer_id: c.id, product_id: netflix.id, expiry_date: '2027-01-22' });
  const r = await sales.createSale(ctx, { customer_id: c.id, renew_from_subscription_id: first.id, items: [{ product_id: netflix.id }], payment: { account_id: easypaisa.id, amount: rs(450) } });
  await assert.rejects(sales.voidSale(ctx, r.id, { reason: 'mistake' }), /payments first/);
  await sales.voidPayment(ctx, r.payment!.id, { reason: 'refunded' });
  assert.equal(await bal(ctx, easypaisa.id), 0);
  await sales.voidSale(ctx, r.id, { reason: 'customer cancelled' });
  assert.equal((await catalog.getCustomer(ctx, c.id)).balance, 0);
  const back = await one<any>(ctx.db, 'SELECT final_status FROM subscriptions WHERE id = ?', first.id);
  assert.equal(back.final_status, null, 'the old subscription is due for renewal again');
  const audits = await one<any>(ctx.db, "SELECT COUNT(*) AS n FROM audit_log WHERE action = 'void'");
  assert.equal(audits.n, 2);
  for (const row of await bookTotals(ctx)) assert.equal(row.t, 0);
});

test('opening receivable is owed but not revenue', async () => {
  const { ctx, easypaisa } = await bootstrap();
  const c = await catalog.createCustomer(ctx, { name: 'Abdullah' });
  const o = await sales.createOpeningReceivable(ctx, { customer_id: c.id, amount: rs(2500), description: 'Unpaid Dec 2026 LinkedIn' });
  assert.equal((await catalog.getCustomer(ctx, c.id)).balance, rs(2500));
  const d = await money.dashboard(ctx);
  assert.equal(d.month_sales, 0);
  assert.equal(d.receivables, rs(2500));
  await sales.recordPayment(ctx, o.id, { account_id: easypaisa.id, amount: rs(2500) });
  assert.equal((await catalog.getCustomer(ctx, c.id)).balance, 0);
});
