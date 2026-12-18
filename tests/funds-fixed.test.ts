import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ctxFor, freshDb } from './sqlite-shim.ts';
import * as setup from '../server/services/setup.ts';
import * as reports from '../server/services/reports.ts';
import { splitPlan } from '../shared/funds.ts';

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
