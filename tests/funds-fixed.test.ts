import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ctxFor, freshDb } from './sqlite-shim.ts';
import * as setup from '../server/services/setup.ts';
import * as reports from '../server/services/reports.ts';
import { percentTotalOk, splitPlan } from '../shared/funds.ts';

const rs = (n: number) => n * 100;

test('splitPlan: fixed funds are topped up to target first, the rest goes by percentage', () => {
  const funds = [
    { id: 1, percent_bp: 4700 + 1000 + 1300 + 1500 - 1500, fixed_amount: null },
    { id: 2, percent_bp: 0, fixed_amount: rs(6000), balance: rs(1000) },
    { id: 3, percent_bp: 1500, fixed_amount: null },
  ];
  // 1: 70% · 3: 30% of what's left after Committee gets Rs 5,000.
  funds[0].percent_bp = 7000; funds[2].percent_bp = 3000;
  assert.deepEqual(splitPlan(rs(15000), funds), [{ fund_id: 1, amount: rs(7000) }, { fund_id: 2, amount: rs(5000) }, { fund_id: 3, amount: rs(3000) }]);
  // Less than the committee still needs: all of it goes to the committee.
  assert.deepEqual(splitPlan(rs(2000), funds), [{ fund_id: 2, amount: rs(2000) }]);
  // Committee already full: everything goes by percentage.
  const full = funds.map((f) => (f.id === 2 ? { ...f, balance: rs(6000) } : f));
  assert.deepEqual(splitPlan(rs(1000), full), [{ fund_id: 1, amount: rs(700) }, { fund_id: 3, amount: rs(300) }]);
});

test('a fund can be switched to a fixed amount; percentage funds must still add up to 100%', async () => {
  const db = freshDb() as any;
  const ctx = Object.assign(ctxFor(db, '2027-01-05'), { role: 'owner' });
  const np = await setup.createAccount(ctx, { book: 'personal', kind: 'money', name: 'Nayapay' });
  await setup.postOpeningBalances(ctx, { balances: [{ account_id: np.id, amount: rs(20000) }] });
  let s = await reports.fundSummary(ctx);
  const committee = s.funds.find((f: any) => f.name === 'Committee');
  // Committee (15%) becomes fixed Rs 6,000 → the other funds now add up to 85%: refused until fixed.
  await assert.rejects(reports.saveFunds(ctx, { funds: s.funds.map((f: any) => (f.id === committee.id ? { ...f, fixed_amount: rs(6000) } : f)) }), /percentage funds add up to 85%/);
  const others = s.funds.filter((f: any) => f.id !== committee.id);
  await reports.saveFunds(ctx, {
    funds: s.funds.map((f: any) => (f.id === committee.id ? { ...f, fixed_amount: rs(6000), percent_bp: 1500 } : f.name === 'Other Expenses' ? { ...f, percent_bp: f.percent_bp + 1500 } : f)),
  });
  s = await reports.fundSummary(ctx);
  assert.equal(s.funds.find((f: any) => f.id === committee.id).fixed_amount, rs(6000));
  assert.equal(s.funds.find((f: any) => f.id === committee.id).percent_bp, 0);
  assert.equal(others.length, 4);

  await reports.allocate(ctx, { amount: rs(16000) });
  s = await reports.fundSummary(ctx);
  assert.equal(s.funds.find((f: any) => f.id === committee.id).balance, rs(6000), 'Committee filled to Rs 6,000');
  assert.equal(s.funds.find((f: any) => f.name === 'Semester Fee').balance, rs(4700), '47% of the remaining Rs 10,000');
  // Next split: committee is full, so it gets nothing more.
  await reports.allocate(ctx, { amount: rs(4000) });
  s = await reports.fundSummary(ctx);
  assert.equal(s.funds.find((f: any) => f.id === committee.id).balance, rs(6000));
  assert.equal(s.unallocated, 0);
});

test('due day: next due date, priority order, and the dashboard reminder', async () => {
  assert.equal(reports.nextDue('2027-01-05', 10), '2027-01-10');
  assert.equal(reports.nextDue('2027-01-10', 10), '2027-01-10');
  assert.equal(reports.nextDue('2027-01-11', 10), '2027-02-10');
  assert.equal(reports.nextDue('2027-02-01', 31), '2027-02-28');
  assert.equal(reports.nextDue('2027-12-20', 10), '2028-01-10');

  const db = freshDb() as any;
  const ctx = Object.assign(ctxFor(db, '2027-01-05'), { role: 'owner' });
  const money = await import('../server/services/money.ts');
  const np = await setup.createAccount(ctx, { book: 'personal', kind: 'money', name: 'Nayapay' });
  await setup.postOpeningBalances(ctx, { balances: [{ account_id: np.id, amount: rs(30000) }] });
  const s = await reports.fundSummary(ctx);
  const by = (n: string) => s.funds.find((f: any) => f.name === n);
  // Semester Fee first (fixed 26,000 due on the 10th), then Committee (fixed 6,000), then the % funds.
  const order = [by('Semester Fee'), by('Committee'), by('Emergency Fund'), by('Shopping'), by('Other Expenses')];
  await reports.saveFunds(ctx, {
    funds: order.map((f: any) =>
      f.name === 'Semester Fee' ? { ...f, fixed_amount: rs(26000), due_day: 10 } : f.name === 'Committee' ? { ...f, fixed_amount: rs(6000) } : { ...f, percent_bp: f.name === 'Emergency Fund' ? 3000 : f.name === 'Shopping' ? 3000 : 4000 },
    ),
  });
  let d = await money.dashboard(ctx);
  assert.deepEqual(d.funds_due.map((f: any) => [f.name, f.due, f.short]), [['Semester Fee', '2027-01-10', rs(26000)]]);
  await reports.allocate(ctx, { amount: rs(30000) });
  const after = await reports.fundSummary(ctx);
  assert.equal(after.funds.find((f: any) => f.name === 'Semester Fee').balance, rs(26000), 'Semester Fee filled first');
  assert.equal(after.funds.find((f: any) => f.name === 'Committee').balance, rs(4000), 'Committee gets what is left');
  d = await money.dashboard(ctx);
  assert.equal(d.funds_due.length, 0);
});

test('Semester Fee plan: 60% of each split until Rs 26,000, plus Rs 200 set aside per sale', async () => {
  // Pure plan: 60% of what is left after fixed funds, never past the target.
  const plan = splitPlan(rs(10000), [
    { id: 1, percent_bp: 0, fixed_amount: rs(26000), fill_share_bp: 6000, balance: rs(20000), reserve_due: rs(400) },
    { id: 2, percent_bp: 0, fixed_amount: rs(6000), balance: 0 },
    { id: 3, percent_bp: 10000 },
  ]);
  // 400 reserve → Semester; 6,000 → Committee; of the 3,600 left, 60% = 2,160 → Semester (needs 5,600, ok); 1,440 → %.
  assert.deepEqual(plan, [
    { fund_id: 1, amount: rs(400), reserve: true },
    { fund_id: 1, amount: rs(2160) },
    { fund_id: 2, amount: rs(6000) },
    { fund_id: 3, amount: rs(1440) },
  ]);
  // Near the target the share is capped at what's missing, and the rest flows to the % funds.
  const capped = splitPlan(rs(10000), [{ id: 1, percent_bp: 0, fixed_amount: rs(26000), fill_share_bp: 6000, balance: rs(25000) }, { id: 3, percent_bp: 10000 }]);
  assert.deepEqual(capped, [{ fund_id: 1, amount: rs(1000) }, { fund_id: 3, amount: rs(9000) }]);

  const db = freshDb() as any;
  const ctx = Object.assign(ctxFor(db, '2027-01-05'), { role: 'owner' });
  const catalog = await import('../server/services/catalog.ts');
  const sales = await import('../server/services/sales.ts');
  const np = await setup.createAccount(ctx, { book: 'personal', kind: 'money', name: 'Nayapay' });
  await setup.postOpeningBalances(ctx, { balances: [{ account_id: np.id, amount: rs(50000) }] });
  let s = await reports.fundSummary(ctx);
  await reports.saveFunds(ctx, {
    funds: s.funds.map((f: any) =>
      f.name === 'Semester Fee' ? { ...f, fixed_amount: rs(26000), fill_share_bp: 6000, per_sale_amount: rs(200), due_day: 10 }
      : f.name === 'Committee' ? { ...f, fixed_amount: rs(6000) }
      : { ...f, percent_bp: f.name === 'Emergency Fund' ? 3000 : f.name === 'Shopping' ? 3000 : 4000 },
    ),
  });
  const ali = await catalog.createCustomer(ctx, { name: 'Ali' });
  for (let i = 0; i < 3; i++) await sales.createSale(ctx, { customer_id: ali.id, date: '2027-01-05', items: [{ description: 'Canva', unit_price: rs(500) }] });
  s = await reports.fundSummary(ctx);
  const sem = () => s.funds.find((f: any) => f.name === 'Semester Fee');
  assert.equal(sem().reserve_due, rs(600));
  assert.equal(sem().reserve_sales, 3);
  await reports.allocate(ctx, { amount: rs(10600) });
  s = await reports.fundSummary(ctx);
  // 600 reserve + Committee 6,000 + 60% of 4,000 = 2,400 → Semester has 3,000.
  assert.equal(sem().balance, rs(3000));
  assert.equal(sem().reserve_due, 0, 'reserve is used up');
  assert.equal(s.funds.find((f: any) => f.name === 'Committee').balance, rs(6000));
});

test('percentage funds may add up to 100% or to what the target funds leave (60% + 40%)', async () => {
  assert.equal(percentTotalOk(10000, []), true);
  assert.equal(percentTotalOk(4000, [6000]), true);
  assert.equal(percentTotalOk(10000, [6000]), true);
  assert.equal(percentTotalOk(4000, []), false);
  assert.equal(percentTotalOk(5000, [6000]), false);
  const db = await freshDb();
  const ctx = Object.assign(ctxFor(db, '2027-01-05'), { role: 'owner' });
  const np = await setup.createAccount(ctx, { book: 'personal', kind: 'money', name: 'Nayapay' });
  await setup.postOpeningBalances(ctx, { balances: [{ account_id: np.id, amount: rs(20000) }] });
  let s = await reports.fundSummary(ctx);
  const pct: Record<string, number> = { 'Emergency Fund': 1000, Shopping: 1000, 'Other Expenses': 2000 };
  await reports.saveFunds(ctx, {
    funds: s.funds.map((f: any) =>
      f.name === 'Semester Fee' ? { ...f, fixed_amount: rs(26000), fill_share_bp: 6000 }
      : f.name === 'Committee' ? { ...f, fixed_amount: rs(6000) }
      : { ...f, percent_bp: pct[f.name] ?? 0 }),
  });
  await reports.allocate(ctx, { amount: rs(16000) });
  s = await reports.fundSummary(ctx);
  const bal = (n: string) => s.funds.find((f: any) => f.name === n).balance;
  // Committee 6,000 first, then of the 10,000 left: Semester 60%, Emergency 10%, Shopping 10%, Other 20%.
  assert.equal(bal('Committee'), rs(6000));
  assert.equal(bal('Semester Fee'), rs(6000));
  assert.equal(bal('Emergency Fund'), rs(1000));
  assert.equal(bal('Shopping'), rs(1000));
  assert.equal(bal('Other Expenses'), rs(2000));
  await assert.rejects(() => reports.saveFunds(ctx, { funds: s.funds.map((f: any) => (f.name === 'Shopping' ? { ...f, percent_bp: 2000 } : f)) }), /must add up to 40%/);
});
