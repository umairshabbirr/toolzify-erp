// End-to-end: a realistic first month after go-live, through every module, checking the ledger's
// invariants after each step (each book balances, receivables/payables match the documents,
// money moves only when money moves, profit = revenue − business costs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ctxFor, freshDb } from './sqlite-shim.ts';
import * as setup from '../server/services/setup.ts';
import * as catalog from '../server/services/catalog.ts';
import * as sales from '../server/services/sales.ts';
import * as money from '../server/services/money.ts';
import * as reports from '../server/services/reports.ts';
import * as refunds from '../server/services/refunds.ts';
import * as inv from '../server/services/inventory.ts';
import * as sup from '../server/services/suppliers.ts';
import * as tmode from '../server/services/testmode.ts';
import * as rem from '../server/services/reminders.ts';
import { accountBalances } from '../server/services/ledger.ts';
import { all, one, type Ctx } from '../server/db.ts';

const rs = (n: number) => n * 100;

async function check(ctx: Ctx) {
  for (const r of await all<any>(ctx.db, 'SELECT a.book, SUM(l.pkr_amount) AS t FROM journal_lines l JOIN accounts a ON a.id = l.account_id GROUP BY a.book')) assert.equal(r.t, 0, `${r.book} book balances`);
  const b = await accountBalances(ctx);
  const ar = b.find((a: any) => a.system_key === 'ar')!.pkr_balance;
  const owedByCustomers = (await catalog.listCustomers(ctx)).reduce((t: number, c: any) => t + (c.balance ?? 0), 0);
  assert.equal(ar, owedByCustomers, 'receivables = what customers owe');
  const ap = -b.find((a: any) => a.system_key === 'ap')!.pkr_balance;
  const owedToSuppliers = (await sup.listPurchases(ctx)).reduce((t: number, p: any) => t + p.due, 0);
  assert.equal(ap, owedToSuppliers, 'payables = what is owed on purchases');
  for (const e of await all<any>(ctx.db, 'SELECT * FROM journal_entries WHERE voided_by IS NOT NULL')) {
    const r = await one<any>(ctx.db, 'SELECT * FROM journal_entries WHERE id = ?', e.voided_by);
    assert.equal(r.reversal_of, e.id, 'every void has its reversing entry');
  }
}
const bal = async (ctx: Ctx, id: number) => (await one<any>(ctx.db, 'SELECT COALESCE(SUM(amount),0) AS b FROM journal_lines WHERE account_id = ?', id))!.b as number;

test('a first month after go-live, end to end', async () => {
  const db = freshDb() as any;
  const day = (d: string) => Object.assign(ctxFor(db, d), { role: 'owner', credKey: 'k'.repeat(40) });
  let ctx = day('2027-01-01');

  // Setup and opening position on go-live day.
  const ep = await setup.createAccount(ctx, { book: 'business', kind: 'money', name: 'Easypaisa', subtype: 'wallet' });
  const meezan = await setup.createAccount(ctx, { book: 'business', kind: 'money', name: 'Meezan', subtype: 'bank' });
  const nayapay = await setup.createAccount(ctx, { book: 'personal', kind: 'money', name: 'Nayapay S', subtype: 'wallet' });
  await setup.postOpeningBalances(ctx, { balances: [{ account_id: ep.id, amount: rs(20000) }, { account_id: nayapay.id, amount: rs(5000) }] });
  const netflix = await catalog.createProduct(ctx, { name: 'Netflix', type: 'subscription', duration_value: 1, duration_unit: 'month', default_price: rs(1200), warranty_days: 25 });
  await catalog.updateProduct(ctx, netflix.id, { shared_account: true, seats_per_account: 4 });
  const acc1 = await inv.createAccount(ctx, { product_id: netflix.id, login: 'a@x.com', password: 'pw', slots: 4 });
  const acc2 = await inv.createAccount(ctx, { product_id: netflix.id, login: 'b@x.com', password: 'pw', slots: 4 });
  const ali = await catalog.createCustomer(ctx, { name: 'Ali', whatsapp: '923001234567' });
  const sara = await catalog.createCustomer(ctx, { name: 'Sara' });
  await sales.createOpeningReceivable(ctx, { customer_id: sara.id, amount: rs(800) });
  const carried = await sales.createOpeningSubscription(ctx, { customer_id: sara.id, product_id: netflix.id, start_date: '2026-12-10', expiry_date: '2027-01-09', price: rs(1200) });
  const supplier = await sup.createSupplier(ctx, { name: 'Ahmed Accounts' });
  await sup.createOpeningPayable(ctx, { supplier_id: supplier.id, amount: rs(1500) });
  await check(ctx);
  const gl = await tmode.goLiveChecklist(ctx);
  assert.equal(gl.items.find((i: any) => i.key === 'opening')!.done, false, 'Meezan has no opening balance yet');
  assert.equal(gl.items.find((i: any) => i.key === 'test_data')!.done, true);
  // Opening entries are not profit.
  assert.equal((await reports.profitReport(ctx, { from: '2027-01-01', to: '2027-01-31' })).profit, 0);

  // Day 2: a sale of 2 Netflix units, part paid. Each unit gets its own account.
  ctx = day('2027-01-02');
  const s1 = await sales.createSale(ctx, { customer_id: ali.id, date: '2027-01-02', items: [{ product_id: netflix.id, qty: 2, accounts: ["auto", "auto"] }], payment: { account_id: ep.id, amount: rs(1000) } });
  const sale1 = await sales.getSale(ctx, s1.id);
  assert.equal(sale1.items.length, 2);
  assert.equal(sale1.outstanding, rs(1400));
  assert.equal(new Set(s1.accounts.map((a: any) => a.account_id)).size, 2);
  assert.equal(await bal(ctx, ep.id), rs(21000));
  await check(ctx);

  // Day 3: Ali pays the rest; you move money to the bank; buy an account on credit, pay part.
  ctx = day('2027-01-03');
  await sales.recordPayment(ctx, s1.id, { account_id: ep.id, amount: rs(1400) });
  await money.transfer(ctx, { from_account_id: ep.id, to_account_id: meezan.id, amount: rs(10000) });
  const p = await sup.createPurchase(ctx, { supplier_id: supplier.id, description: 'Netflix 4-screen', total: rs(3000), product_id: netflix.id, inventory_account_id: acc2.id, payment: { account_id: meezan.id, amount: rs(2000) } });
  await sup.paySupplier(ctx, (await sup.listPurchases(ctx, { status: 'unpaid' })).find((x: any) => x.is_opening)!.id, { account_id: ep.id, amount: rs(1500) });
  assert.equal(await bal(ctx, ep.id), rs(20000) + rs(2400) - rs(10000) - rs(1500));
  assert.equal(await bal(ctx, meezan.id), rs(8000));
  assert.equal((await sup.getSupplier(ctx, supplier.id)).owed, rs(1000));
  await check(ctx);

  // Day 5: renewal of the carried-in subscription (unpaid), reminders, business expense, owner withdrawal.
  ctx = day('2027-01-05');
  assert.ok((await rem.dueReminders(ctx)).some((r: any) => r.id === carried.id && r.stage === '7'));
  await rem.logReminder(ctx, { subscription_id: carried.id, stage: '7' });
  const s2 = await sales.createSale(ctx, { customer_id: sara.id, date: '2027-01-05', renew_from_subscription_id: carried.id, items: [{ product_id: netflix.id }], payment: { account_id: ep.id, amount: 0 } });
  assert.equal((await sales.getSale(ctx, s2.id)).outstanding, rs(1200));
  assert.equal((await rem.dueReminders(ctx)).some((r: any) => r.id === carried.id), false, 'renewed: no more reminders');
  await money.expense(ctx, { account_id: ep.id, category_id: (await all<any>(db, "SELECT id FROM accounts WHERE name = 'Software and domains'"))[0].id, amount: rs(500), memo: 'Domain' });
  await money.ownerMove(ctx, { from_account_id: ep.id, to_account_id: nayapay.id, amount: rs(3000) }, 'withdrawal');
  await check(ctx);

  // Day 11: one of Ali's units stops working → warranty refund paid back.
  ctx = day('2027-01-12');
  const r = await refunds.createRefund(ctx, { sale_item_id: sale1.items[0].id, issue_date: '2027-01-12', reason: 'Logged out', approve: true, account_id: ep.id });
  assert.equal(r.status, 'approved');
  assert.ok(r.cash_amount > 0);
  await check(ctx);

  // Personal funds: allocate, spend from a fund. Neither touches business profit.
  await reports.allocate(ctx, { amount: rs(3000) });
  await money.expense(ctx, { account_id: nayapay.id, category_id: (await all<any>(db, "SELECT id FROM accounts WHERE name = 'Education'"))[0].id, amount: rs(1000), memo: 'Books', fund_id: 1 });
  await check(ctx);

  // Profit for January = sales − refunds − business costs (withdrawal and personal spend excluded).
  const pr = await reports.profitReport(ctx, { from: '2027-01-01', to: '2027-01-31' });
  assert.equal(pr.revenue, rs(2400) + rs(1200) - r.amount);
  assert.equal(pr.expense_total, rs(3000) + rs(500));
  assert.equal(pr.profit, pr.revenue - pr.expense_total);
  assert.equal(pr.owner_withdrawals, rs(3000));

  // Close January in February; back-dated entries are refused, voids still work (dated today).
  ctx = day('2027-02-02');
  await reports.setLock(ctx, { month: '2027-01' });
  const dom = (await all<any>(db, "SELECT id FROM accounts WHERE name = 'Software and domains'"))[0].id;
  await assert.rejects(money.expense(ctx, { account_id: ep.id, category_id: dom, amount: 100, memo: 'x', date: '2027-01-20' }), /closed/);
  await sup.voidSupplierPayment(ctx, (await sup.listSupplierPayments(ctx, { purchase_id: p.id }))[0].id, { reason: 'Entered twice' });
  assert.equal((await sup.getSupplier(ctx, supplier.id)).owed, rs(3000));
  await check(ctx);

  // Nothing was deleted, and every change is in the activity log.
  assert.ok((await all<any>(db, 'SELECT COUNT(*) AS n FROM audit_log'))[0].n >= 20);
});
