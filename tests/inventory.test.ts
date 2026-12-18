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
  await assert.rejects(sales.createSale(ctx, { customer_id: zain.id, date: '2027-01-05', items: [{ product_id: gpt.id, inventory_account_id: acc.id }] }), /no free screen/);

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

test('Qty N: automatic picks different accounts; a chosen account can hold several screens', async () => {
  const db = freshDb() as any;
  const ctx = at(db, '2027-01-05');
  const nf = await catalog.createProduct(ctx, { name: 'Netflix', type: 'subscription', duration_value: 1, duration_unit: 'month', default_price: 100000, shared_account: true, seats_per_account: 4, account_cost: 300000 });
  const a1 = await inv.createAccount(ctx, { product_id: nf.id, login: 'a1@x.com' });
  const a2 = await inv.createAccount(ctx, { product_id: nf.id, login: 'a2@x.com' });
  const a3 = await inv.createAccount(ctx, { product_id: nf.id, login: 'a3@x.com' });
  const ali = await catalog.createCustomer(ctx, { name: 'Ali' });
  const sara = await catalog.createCustomer(ctx, { name: 'Sara' });

  // Qty 3, automatic: 3 lines, 3 subscriptions, 3 different accounts.
  const s = await sales.createSale(ctx, { customer_id: ali.id, date: '2027-01-05', items: [{ product_id: nf.id, qty: 3, unit_price: 100000, duration_value: 1, duration_unit: 'month', accounts: ['auto', 'auto', 'auto'], profile_names: ['P1', 'P2', 'P3'] }] });
  assert.equal(s.total, 300000);
  assert.equal(s.subscriptions.length, 3);
  assert.equal(new Set(s.accounts.map((x: any) => x.account_id)).size, 3);
  assert.deepEqual(s.accounts.map((x: any) => x.profile_name), ['P1', 'P2', 'P3']);
  const detail = await sales.getSale(ctx, s.id);
  assert.equal(detail.items.length, 3);
  assert.ok(detail.items.every((it: any) => it.qty === 1 && it.line_total === 100000 && it.account_code));
  assert.ok(s.subscriptions.every((x: any) => x.expiry_date === '2027-02-04'), 'qty does not stretch the duration');

  // A chosen account plus an automatic one: the auto pick skips the chosen one.
  const s2 = await sales.createSale(ctx, { customer_id: sara.id, date: '2027-01-05', items: [{ product_id: nf.id, qty: 2, unit_price: 100000, accounts: [a2.id, 'auto'] }] });
  const ids = s2.accounts.map((x: any) => x.account_id);
  assert.equal(ids[0], a2.id);
  assert.notEqual(ids[1], a2.id);

  // Several screens on one chosen account (Netflix: pick the account, type the screen names).
  const s4 = await sales.createSale(ctx, { customer_id: sara.id, date: '2027-01-05', items: [{ product_id: nf.id, qty: 2, accounts: [a1.id, a1.id], profile_names: ['S2', 'S3'] }] });
  assert.deepEqual(s4.accounts.map((x: any) => [x.account_id, x.profile_name]), [[a1.id, 'S2'], [a1.id, 'S3']]);
  // Screen names may repeat on an account (owner decision 2026-12-18; the form only warns past 2 uses).
  const dup = await sales.createSale(ctx, { customer_id: ali.id, date: '2027-01-05', items: [{ product_id: nf.id, qty: 2, accounts: [a3.id, a3.id], profile_names: ['S9', 'S9'] }] });
  assert.deepEqual(dup.accounts.map((x: any) => x.profile_name), ['S9', 'S9']);
  // More screens than the account has free is refused.
  await assert.rejects(sales.createSale(ctx, { customer_id: ali.id, date: '2027-01-05', items: [{ product_id: nf.id, qty: 2, accounts: [a1.id, a1.id] }] }), /no free screen/);
  // More units than accounts: refused before anything is saved.
  const before = (await all<any>(db, 'SELECT COUNT(*) AS n FROM sales'))[0].n;
  await assert.rejects(sales.createSale(ctx, { customer_id: sara.id, date: '2027-01-05', items: [{ product_id: nf.id, qty: 4, accounts: ['auto', 'auto', 'auto', 'auto'] }] }), /needs 4 different accounts.*only 2 accounts have/);
  assert.equal((await all<any>(db, 'SELECT COUNT(*) AS n FROM sales'))[0].n, before);
  // "No account" units are allowed.
  const s3 = await sales.createSale(ctx, { customer_id: sara.id, date: '2027-01-05', items: [{ product_id: nf.id, qty: 2, accounts: [null, null] }] });
  assert.equal(s3.accounts.length, 0);
  assert.equal(s3.subscriptions.length, 2);
  void a3;
});

test('renew all: one sale renews every screen of a group, each on its own screen and dates', async () => {
  const db = freshDb() as any;
  const ctx = at(db, '2027-01-05');
  const nf = await catalog.createProduct(ctx, { name: 'Group Netflix', type: 'subscription', duration_value: 1, duration_unit: 'month', default_price: 50000, shared_account: true, seats_per_account: 5 });
  const acc = await inv.createAccount(ctx, { product_id: nf.id, login: 'fam@nf.com', password: 'pw' });
  const ali = await catalog.createCustomer(ctx, { name: 'Ali' });
  const first = await sales.createSale(ctx, { customer_id: ali.id, date: '2027-01-05', items: [{ product_id: nf.id, qty: 3, accounts: [acc.id, acc.id, acc.id], profile_names: ['S1', 'S2', 'S3'] }] });
  const ids = first.subscriptions.map((s: any) => s.id);
  assert.equal(ids.length, 3);

  // Qty must cover every screen; nothing is half-renewed.
  await assert.rejects(sales.createSale(ctx, { customer_id: ali.id, date: '2027-01-05', renew_from_subscription_ids: ids, items: [{ product_id: nf.id, qty: 2, accounts: ['keep', 'keep'] }] }), /cover every screen/);
  await assert.rejects(sales.createSale(ctx, { customer_id: ali.id, renew_from_subscription_ids: [ids[0], ids[0]], items: [{ product_id: nf.id }] }), /listed twice/);

  const ctx2 = at(db, '2027-02-01');
  const r = await sales.createSale(ctx2, { customer_id: ali.id, date: '2027-02-01', renew_from_subscription_ids: ids, items: [{ product_id: nf.id, qty: 3, accounts: ['keep', 'keep', 'keep'] }] });
  assert.equal(r.subscriptions.length, 3);
  // Same renewal rule as a single renewal: starts the day after the old expiry.
  for (const s of r.subscriptions) assert.equal(s.start_date, '2027-02-05');
  assert.deepEqual(r.accounts.map((a: any) => [a.slot_no, a.profile_name]), first.accounts.map((a: any) => [a.slot_no, a.profile_name]));
  for (const [k, id] of ids.entries()) {
    const [old] = await all<any>(db, 'SELECT final_status, renewed_to_id FROM subscriptions WHERE id = ?', id);
    assert.equal(old.final_status, 'renewed');
    assert.equal(old.renewed_to_id, r.subscriptions[k].id);
  }
  const [row] = await inv.listAccounts(ctx2);
  assert.equal(row.used, 3, 'renewed screens replace the old ones, not add to them');

  // Voiding the bulk renewal puts all three back on the board.
  await sales.voidSale(ctx2, r.id, { reason: 'test' });
  for (const id of ids) assert.equal((await all<any>(db, 'SELECT final_status FROM subscriptions WHERE id = ?', id))[0].final_status, null);
});
