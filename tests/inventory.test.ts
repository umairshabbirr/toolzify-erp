import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ctxFor, freshDb } from './sqlite-shim.ts';
import * as catalog from '../server/services/catalog.ts';
import * as sales from '../server/services/sales.ts';
import * as inv from '../server/services/inventory.ts';
import { all } from '../server/db.ts';

const KEY = 'test-key-0123456789-abcdefghijklmnopqrstuvwxyz';
const at = (db: any, today: string) => Object.assign(ctxFor(db, today), { credKey: KEY, role: 'owner' });

test('account inventory: encrypted passwords, owner-only reveal, never logged', async () => {
  const db = freshDb() as any;
  const ctx = at(db, '2027-01-05');
  const p = await catalog.createProduct(ctx, { name: 'Netflix', type: 'subscription', duration_value: 1, duration_unit: 'month', default_price: 150000 });
  const a = await inv.createAccount(ctx, { product_id: p.id, login: 'nf1@mail.com', password: 'Sup3r-Secret!', purchase_cost: 300000, expiry_date: '2027-12-31' });
  assert.equal(a.code, 'ACC-0001');
  const raw = (await all<any>(db, 'SELECT password_enc FROM inventory_accounts'))[0].password_enc;
  assert.match(raw, /^v1:/);
  assert.ok(!raw.includes('Sup3r'), 'stored as ciphertext');
  assert.deepEqual(await inv.revealCredentials(ctx, a.id), { login: 'nf1@mail.com', password: 'Sup3r-Secret!' });
  const log = JSON.stringify(await all(db, 'SELECT * FROM audit_log'));
  assert.ok(!log.includes('Sup3r'), 'activity log never holds the password');
  assert.ok(log.includes('reveal_password'));
  await assert.rejects(inv.revealCredentials({ ...ctx, role: 'staff' }, a.id), /Only the owner/);
  await assert.rejects(inv.revealCredentials({ ...ctx, credKey: 'another-key-0123456789-abcdefghijklmnopq' }, a.id), /different key/);
  await assert.rejects(inv.createAccount({ ...ctx, credKey: undefined }, { product_id: p.id, login: 'x', password: 'y' }), /not set up/);
  // Without a password the key isn't needed.
  await inv.createAccount({ ...ctx, credKey: undefined }, { product_id: p.id, login: 'nf2@mail.com' });
  // Private products can't have multi-slot accounts.
  await assert.rejects(inv.createAccount(ctx, { product_id: p.id, login: 'z', slots: 3 }), /not a shared product/);
  // Editing without a new password keeps the old one.
  await inv.updateAccount(ctx, a.id, { notes: 'main' });
  assert.equal((await inv.revealCredentials(ctx, a.id)).password, 'Sup3r-Secret!');
});

test('shared account slots follow sales, renewals, voids and expiry', async () => {
  const db = freshDb() as any;
  const ctx = at(db, '2027-01-05');
  const gpt = await catalog.createProduct(ctx, { name: 'Shared GPT', type: 'subscription', duration_value: 1, duration_unit: 'month', default_price: 150000, shared_account: true, seats_per_account: 2, account_cost: 300000 });
  const acc = await inv.createAccount(ctx, { product_id: gpt.id, login: 'team@gpt.com', password: 'pw', purchase_cost: 300000 });
  assert.equal(acc.slots, 2, 'defaults to the product seats');
  const ali = await catalog.createCustomer(ctx, { name: 'Ali' });
  const sara = await catalog.createCustomer(ctx, { name: 'Sara' });
  const zain = await catalog.createCustomer(ctx, { name: 'Zain' });

  const s1 = await sales.createSale(ctx, { customer_id: ali.id, date: '2027-01-05', items: [{ product_id: gpt.id, inventory_account_id: acc.id, profile_name: 'Ali PC' }] });
  assert.equal(s1.accounts[0].slot_no, 1);
  const s2 = await sales.createSale(ctx, { customer_id: sara.id, date: '2027-01-05', items: [{ product_id: gpt.id, inventory_account_id: acc.id }] });
  assert.equal(s2.accounts[0].slot_no, 2);
  let [row] = await inv.listAccounts(ctx);
  assert.equal(row.status, 'assigned');
  assert.equal(row.recovered, 300000);
  assert.deepEqual(row.assignments.map((x: any) => x.customer_name), ['Ali', 'Sara']);
  assert.equal((await inv.availableFor(ctx, gpt.id)).length, 0);
  await assert.rejects(sales.createSale(ctx, { customer_id: zain.id, date: '2027-01-05', items: [{ product_id: gpt.id, inventory_account_id: acc.id }] }), /no free slot/);

  // Renewal keeps Ali on the same account and slot, without asking again.
  const ctx21 = at(db, '2027-01-21');
  const r = await sales.createSale(ctx21, { customer_id: ali.id, date: '2027-01-20', renew_from_subscription_id: s1.subscriptions[0].id, items: [{ product_id: gpt.id }] });
  assert.equal(r.accounts[0].slot_no, 1);
  assert.equal(r.accounts[0].profile_name, 'Ali PC');
  [row] = await inv.listAccounts(ctx21);
  assert.equal(row.used, 2);

  // Voiding Sara's sale frees slot 2; Zain gets it.
  await sales.voidSale(ctx21, s2.id, { reason: 'test' });
  [row] = await inv.listAccounts(ctx21);
  assert.equal(row.free, 1);
  const s3 = await sales.createSale(ctx21, { customer_id: zain.id, date: '2027-01-21', items: [{ product_id: gpt.id, inventory_account_id: acc.id }] });
  assert.equal(s3.accounts[0].slot_no, 2);

  // After everything expires, the slots are free again with no writes.
  const later = at(db, '2027-06-01');
  [row] = await inv.listAccounts(later);
  assert.equal(row.used, 0);
  assert.equal(row.status, 'available');

  // Customer profile and history show the account.
  const c = await catalog.getCustomer(ctx21, ali.id);
  assert.equal(c.accounts[0].account_code, acc.code);
  assert.ok(c.sales.some((x: any) => x.account_codes === acc.code));

  // Manual release.
  const live = (await inv.listAccounts(ctx21))[0].assignments[0];
  await inv.releaseAssignment(ctx21, live.id, { reason: 'Left early' });
  assert.equal((await inv.listAccounts(ctx21))[0].used, 1);
});
