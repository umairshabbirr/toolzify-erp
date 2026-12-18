import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ctxFor, freshDb } from './sqlite-shim.ts';
import * as catalog from '../server/services/catalog.ts';
import * as sales from '../server/services/sales.ts';
import * as rem from '../server/services/reminders.ts';

test('reminder stages follow 7/3/1 days, catch up on missed days, and show once', async () => {
  assert.equal(rem.stageFor(10, [7, 3, 1]), null);
  assert.equal(rem.stageFor(7, [7, 3, 1]), '7');
  assert.equal(rem.stageFor(5, [7, 3, 1]), '7');
  assert.equal(rem.stageFor(3, [7, 3, 1]), '3');
  assert.equal(rem.stageFor(2, [7, 3, 1]), '3');
  assert.equal(rem.stageFor(1, [7, 3, 1]), '1');
  assert.equal(rem.stageFor(0, [7, 3, 1]), 'today');
  assert.equal(rem.stageFor(-3, [7, 3, 1]), 'expired');
  assert.equal(rem.stageFor(-8, [7, 3, 1]), null);

  const db = freshDb() as any;
  const ctx = Object.assign(ctxFor(db, '2027-01-10'), { role: 'owner' });
  const ali = await catalog.createCustomer(ctx, { name: 'Ali' });
  const sub = await sales.createOpeningSubscription(ctx, { customer_id: ali.id, product_name: 'Netflix', expiry_date: '2027-01-13' });
  await sales.createOpeningSubscription(ctx, { customer_id: ali.id, product_name: 'Canva', expiry_date: '2027-02-20' });

  let due = await rem.dueReminders(ctx);
  assert.deepEqual(due.map((d: any) => [d.product_name, d.stage]), [['Netflix', '3']]);
  await rem.logReminder(ctx, { subscription_id: sub.id, stage: '3', message: 'Hi' });
  await rem.logReminder(ctx, { subscription_id: sub.id, stage: '3' }); // pressing twice is harmless
  assert.equal((await rem.dueReminders(ctx)).length, 0);
  assert.equal((await rem.listReminders(ctx)).length, 1);

  // Next day it is in the 1-day stage again.
  const tomorrow = Object.assign(ctxFor(db, '2027-01-12'), { role: 'owner' });
  due = await rem.dueReminders(tomorrow);
  assert.deepEqual(due.map((d: any) => d.stage), ['1']);
  await rem.logReminder(tomorrow, { subscription_id: sub.id, stage: '1', status: 'skipped' });
  assert.equal((await rem.dueReminders(tomorrow)).length, 0);
  await assert.rejects(rem.logReminder(tomorrow, { subscription_id: sub.id, stage: '5' }), /Unknown reminder stage/);

  // Nothing is ever marked renewed by a reminder.
  const s = (await sales.listSubscriptions(tomorrow, { customer_id: ali.id })).find((x: any) => x.id === sub.id);
  assert.equal(s.final_status, null);
});
