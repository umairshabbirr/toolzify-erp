// Account inventory: supplier accounts (private or shared), encrypted passwords, and slots.
// A slot is occupied while its assignment is not released and its subscription (if any) is still running,
// so expiry, cancellation, renewal and voided sales free slots without extra writes.
import { AppError, all, audit, bad, date, int, notFound, one, stmt, str, type Ctx, type Stmt } from '../db.ts';
import { nextNumber } from './ledger.ts';

// ---------------- Encryption (AES-256-GCM, key from the CREDENTIALS_KEY secret) ----------------

const enc = new TextEncoder();
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function keyOf(ctx: Ctx): Promise<CryptoKey> {
  if (!ctx.credKey || ctx.credKey.length < 32) throw new AppError(503, 'Password storage is not set up yet');
  const raw = await crypto.subtle.digest('SHA-256', enc.encode(`toolzify-credentials-v1:${ctx.credKey}`));
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export async function encryptSecret(ctx: Ctx, accountId: number, plain: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(`acct:${accountId}`) }, await keyOf(ctx), enc.encode(plain)),
  );
  return `v1:${b64(iv)}:${b64(ct)}`;
}

export async function decryptSecret(ctx: Ctx, accountId: number, stored: string): Promise<string> {
  const [v, iv, ct] = stored.split(':');
  if (v !== 'v1' || !iv || !ct) throw bad('Stored password is unreadable');
  try {
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv), additionalData: enc.encode(`acct:${accountId}`) }, await keyOf(ctx), unb64(ct));
    return new TextDecoder().decode(pt);
  } catch (e) {
    if (e instanceof AppError) throw e;
    throw new AppError(500, 'This password was saved with a different key and cannot be read');
  }
}

// ---------------- Occupancy ----------------

/** SQL condition: assignment `a` currently holds its slot (subscription `s` LEFT JOINed). */
const LIVE = `a.released_at IS NULL AND (a.subscription_id IS NULL OR (s.final_status IS NULL AND s.expiry_date >= ?))`;

export async function liveAssignments(ctx: Ctx, accountIds: number[]) {
  if (!accountIds.length) return [];
  return all<any>(
    ctx.db,
    `SELECT a.*, c.code AS customer_code, c.name AS customer_name, s.expiry_date, s.product_name
       FROM account_assignments a
       JOIN customers c ON c.id = a.customer_id
       LEFT JOIN subscriptions s ON s.id = a.subscription_id
      WHERE ${LIVE} AND a.account_id IN (${accountIds.map(() => '?').join(',')})
      ORDER BY a.slot_no`,
    ctx.today,
    ...accountIds,
  );
}

function statusOf(acc: any, used: number, today: string): 'available' | 'assigned' | 'expired' {
  if (acc.expiry_date && acc.expiry_date < today) return 'expired';
  return used >= acc.slots ? 'assigned' : 'available';
}

// ---------------- Accounts ----------------

export async function listAccounts(ctx: Ctx, opts: { product_id?: number; archived?: boolean } = {}) {
  const rows = await all<any>(
    ctx.db,
    `SELECT i.id, i.code, i.product_id, p.name AS product_name, p.shared_account, i.login, i.password_enc IS NOT NULL AS has_password,
            i.purchase_date, i.purchase_cost, i.expiry_date, i.slots, i.notes, i.archived_at, i.created_at,
            COALESCE((SELECT SUM(si.line_total) FROM account_assignments a JOIN sale_items si ON si.id = a.sale_item_id
                       JOIN sales sa ON sa.id = si.sale_id WHERE a.account_id = i.id AND sa.voided_at IS NULL), 0) AS recovered
       FROM inventory_accounts i JOIN products p ON p.id = i.product_id
      WHERE ${opts.archived ? '1=1' : 'i.archived_at IS NULL'} ${opts.product_id ? 'AND i.product_id = ?' : ''}
      ORDER BY p.name, i.code`,
    ...(opts.product_id ? [opts.product_id] : []),
  );
  const live = await liveAssignments(ctx, rows.map((r) => r.id));
  for (const r of rows) {
    r.has_password = !!r.has_password;
    r.assignments = live.filter((a) => a.account_id === r.id);
    r.used = r.assignments.length;
    r.free = Math.max(0, r.slots - r.used);
    r.status = statusOf(r, r.used, ctx.today);
  }
  return rows;
}

/** Accounts a new sale of this product can go on: not archived, not expired, at least one free slot. */
export async function availableFor(ctx: Ctx, productId: number, customerId?: number) {
  const list = await listAccounts(ctx, { product_id: productId });
  return list
    .filter((a) => a.status === 'available' || (customerId && a.assignments.some((x: any) => x.customer_id === customerId)))
    .map(({ notes, ...a }) => a);
}

function accountFields(body: any, before?: any) {
  const pick = (k: string) => (body[k] !== undefined ? body[k] : before?.[k]);
  const f = {
    login: str(pick('login'), 'Email / username', { required: true, max: 200 })!,
    purchase_date: pick('purchase_date') ? date(pick('purchase_date'), 'Purchase date') : null,
    purchase_cost: pick('purchase_cost') === null || pick('purchase_cost') === undefined || pick('purchase_cost') === '' ? null : int(pick('purchase_cost'), 'Purchase cost', { min: 0 }),
    expiry_date: pick('expiry_date') ? date(pick('expiry_date'), 'Expiry date') : null,
    slots: int(pick('slots') ?? 1, 'Slots', { min: 1 }),
    notes: str(pick('notes'), 'Notes', { max: 1000 }),
  };
  if (f.slots > 100) throw bad('Slots must be 100 or fewer');
  if (f.purchase_date && f.expiry_date && f.expiry_date < f.purchase_date) throw bad('Expiry is before the purchase date');
  return f;
}

export async function createAccount(ctx: Ctx, body: any) {
  const product = await one<any>(ctx.db, 'SELECT * FROM products WHERE id = ?', int(body.product_id, 'Product'));
  if (!product) throw notFound('Product');
  const f = accountFields({ slots: product.shared_account ? product.seats_per_account ?? 1 : 1, ...body });
  if (!product.shared_account && f.slots > 1) throw bad(`${product.name} is not a shared product. Turn on "Shared account" for it first`);
  const id = await ctx.alloc('inventory_accounts');
  const password = typeof body.password === 'string' && body.password !== '' ? body.password : null;
  if (password && password.length > 500) throw bad('Password is too long');
  const password_enc = password ? await encryptSecret(ctx, id, password) : null;
  const num = await nextNumber(ctx, 'inventory_account');
  const code = `ACC-${String(num.value).padStart(4, '0')}`;
  await ctx.db.batch([
    num.stmt,
    stmt(
      ctx.db,
      'INSERT INTO inventory_accounts (id, code, product_id, login, password_enc, purchase_date, purchase_cost, expiry_date, slots, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      id, code, product.id, f.login, password_enc, f.purchase_date, f.purchase_cost, f.expiry_date, f.slots, f.notes,
    ),
    // The activity log never contains the password, only whether one was saved.
    audit(ctx, 'create', 'inventory_account', id, null, { code, product_id: product.id, ...f, password: password ? 'saved' : 'none' }),
  ]);
  return { id, code, product_id: product.id, ...f, has_password: !!password_enc };
}

export async function updateAccount(ctx: Ctx, id: number, body: any) {
  const before = await one<any>(ctx.db, 'SELECT i.*, p.shared_account FROM inventory_accounts i JOIN products p ON p.id = i.product_id WHERE i.id = ?', id);
  if (!before) throw notFound('Account');
  const f = accountFields(body, before);
  if (!before.shared_account && f.slots > 1) throw bad('This product is not shared, so the account has one slot');
  const live = await liveAssignments(ctx, [id]);
  const highest = Math.max(0, ...live.map((a) => a.slot_no));
  if (f.slots < highest) throw bad(`Slot ${highest} is in use. Free it before reducing slots to ${f.slots}`);
  let password_enc = before.password_enc;
  let pwChange = 'unchanged';
  if (body.clear_password) { password_enc = null; pwChange = 'removed'; }
  else if (typeof body.password === 'string' && body.password !== '') {
    if (body.password.length > 500) throw bad('Password is too long');
    password_enc = await encryptSecret(ctx, id, body.password);
    pwChange = 'changed';
  }
  const archived_at = body.archived === true ? before.archived_at ?? new Date().toISOString() : body.archived === false ? null : before.archived_at;
  if (archived_at && !before.archived_at && live.length) throw bad('Free its slots before archiving this account');
  const { password_enc: _a, shared_account: _b, ...beforeSafe } = before;
  await ctx.db.batch([
    stmt(
      ctx.db,
      'UPDATE inventory_accounts SET login = ?, password_enc = ?, purchase_date = ?, purchase_cost = ?, expiry_date = ?, slots = ?, notes = ?, archived_at = ? WHERE id = ?',
      f.login, password_enc, f.purchase_date, f.purchase_cost, f.expiry_date, f.slots, f.notes, archived_at, id,
    ),
    audit(ctx, 'update', 'inventory_account', id, beforeSafe, { ...f, archived_at, password: pwChange }),
  ]);
  return { id, ...f, archived_at, has_password: !!password_enc };
}

/** Owner only. Every reveal is written to the activity log (never the password itself). */
export async function revealCredentials(ctx: Ctx, id: number) {
  if (ctx.role && ctx.role !== 'owner') throw new AppError(403, 'Only the owner can view account passwords');
  const acc = await one<any>(ctx.db, 'SELECT id, code, login, password_enc FROM inventory_accounts WHERE id = ?', id);
  if (!acc) throw notFound('Account');
  const password = acc.password_enc ? await decryptSecret(ctx, acc.id, acc.password_enc) : null;
  await ctx.db.batch([audit(ctx, 'reveal_password', 'inventory_account', id, null, { code: acc.code })]);
  return { login: acc.login, password };
}

export async function releaseAssignment(ctx: Ctx, assignmentId: number, body: any) {
  const a = await one<any>(ctx.db, 'SELECT * FROM account_assignments WHERE id = ?', assignmentId);
  if (!a) throw notFound('Slot');
  if (a.released_at) throw bad('This slot is already free');
  const reason = str(body?.reason, 'Reason', { max: 200 }) ?? 'Freed by hand';
  await ctx.db.batch([
    stmt(ctx.db, 'UPDATE account_assignments SET released_at = ?, release_reason = ? WHERE id = ?', new Date().toISOString(), reason, assignmentId),
    audit(ctx, 'release', 'account_slot', assignmentId, a, { reason }),
  ]);
  return { ok: true };
}

/** A customer's accounts: what they use now, plus past ones. */
export async function customerAccounts(ctx: Ctx, customerId: number) {
  const rows = await all<any>(
    ctx.db,
    `SELECT a.*, i.code AS account_code, i.product_id, i.login, i.password_enc IS NOT NULL AS has_password, i.slots, p.name AS product_name,
            s.expiry_date, s.final_status, sa.number AS sale_number,
            (${LIVE}) AS live
       FROM account_assignments a
       JOIN inventory_accounts i ON i.id = a.account_id
       JOIN products p ON p.id = i.product_id
       LEFT JOIN subscriptions s ON s.id = a.subscription_id
       LEFT JOIN sale_items si ON si.id = a.sale_item_id
       LEFT JOIN sales sa ON sa.id = si.sale_id
      WHERE a.customer_id = ?
      ORDER BY live DESC, a.assigned_at DESC, a.id DESC`,
    ctx.today,
    customerId,
  );
  return rows.map((r) => ({ ...r, live: !!r.live, has_password: !!r.has_password }));
}

// ---------------- Assigning (used by sales and opening subscriptions) ----------------

/**
 * Build the insert for putting a customer on an account. Reuses `preferSlot` (a renewal's old slot) when free,
 * otherwise the lowest free slot. `taken` tracks slots claimed earlier in the same request.
 */
// Screen names reserved earlier in the same request, per account.
const namesTaken = new WeakMap<object, Map<number, Set<string>>>();

export async function buildAssignment(
  ctx: Ctx,
  o: { accountId: number; productId: number | null; customerId: number; subscriptionId: number | null; saleItemId: number | null; profileName?: unknown; replaces?: { subscriptionId: number; slot: number } | null },
  taken: Map<number, Set<number>>,
): Promise<{ stmts: Stmt[]; row: any }> {
  const acc = await one<any>(ctx.db, 'SELECT * FROM inventory_accounts WHERE id = ?', int(o.accountId, 'Account'));
  if (!acc || acc.archived_at) throw notFound('Account');
  if (o.productId && acc.product_id !== o.productId) throw bad(`${acc.code} belongs to a different product`);
  if (acc.expiry_date && acc.expiry_date < ctx.today) throw bad(`${acc.code} has expired`);
  const live = await liveAssignments(ctx, [acc.id]);
  const used = new Set<number>([...live.map((a) => a.slot_no), ...(taken.get(acc.id) ?? [])]);
  const profile_name = str(o.profileName, 'Screen name', { max: 60 });
  if (profile_name) {
    // A screen name can only be in use once on an account (a renewal may keep its own).
    const key = profile_name.toLowerCase();
    const clash = live.find((a) => (a.profile_name ?? '').toLowerCase() === key && a.subscription_id !== o.replaces?.subscriptionId);
    if (clash) throw bad(`Screen ${profile_name} on ${acc.code} is already used by ${clash.customer_name}. Pick another screen name.`);
    if (!namesTaken.has(taken)) namesTaken.set(taken, new Map());
    const names = namesTaken.get(taken)!;
    if (!names.has(acc.id)) names.set(acc.id, new Set());
    if (names.get(acc.id)!.has(key)) throw bad(`Screen ${profile_name} is entered twice for ${acc.code}`);
    names.get(acc.id)!.add(key);
  }
  // A renewal's old subscription stops holding the slot in this same request, so its slot may be reused.
  let slot: number | null = null;
  const prefer = o.replaces?.slot;
  if (prefer && prefer <= acc.slots && !taken.get(acc.id)?.has(prefer)) {
    const holder = live.find((a) => a.slot_no === prefer);
    if (!holder || holder.subscription_id === o.replaces!.subscriptionId) slot = prefer;
  }
  if (slot === null) for (let n = 1; n <= acc.slots; n++) if (!used.has(n)) { slot = n; break; }
  if (slot === null) throw bad(`${acc.code} (${acc.login}) has no free screen left`);
  if (!taken.has(acc.id)) taken.set(acc.id, new Set());
  taken.get(acc.id)!.add(slot);
  const id = await ctx.alloc('account_assignments');
  const row = { id, account_id: acc.id, account_code: acc.code, slot_no: slot, customer_id: o.customerId, subscription_id: o.subscriptionId, sale_item_id: o.saleItemId, profile_name };
  return {
    row,
    stmts: [
      stmt(
        ctx.db,
        'INSERT INTO account_assignments (id, account_id, slot_no, customer_id, subscription_id, sale_item_id, profile_name) VALUES (?, ?, ?, ?, ?, ?, ?)',
        id, acc.id, slot, o.customerId, o.subscriptionId, o.saleItemId, profile_name,
      ),
    ],
  };
}

/** The slot a subscription held, so a renewal can keep the customer on the same account and slot. */
export async function assignmentOfSubscription(ctx: Ctx, subscriptionId: number) {
  return one<any>(ctx.db, 'SELECT * FROM account_assignments WHERE subscription_id = ? AND released_at IS NULL ORDER BY id DESC LIMIT 1', subscriptionId);
}

/**
 * Picks `n` different accounts of a product that each still have a free slot, for the units of a sale.
 * Skips accounts already used in this sale (`exclude`) and slots reserved earlier in the same request (`taken`).
 * Fills accounts that are already partly used first, and avoids putting a customer twice on one account.
 */
export async function pickAccounts(ctx: Ctx, o: { productId: number; productName: string; customerId: number; n: number; exclude: Set<number> }, taken: Map<number, Set<number>>) {
  if (o.n <= 0) return [];
  const list = await listAccounts(ctx, { product_id: o.productId });
  const free = (a: any) => a.free - (taken.get(a.id)?.size ?? 0);
  const ok = list.filter((a) => a.status !== 'expired' && !o.exclude.has(a.id) && free(a) > 0);
  const mine = (a: any) => (a.assignments.some((x: any) => x.customer_id === o.customerId) ? 1 : 0);
  ok.sort((a, b) => mine(a) - mine(b) || free(a) - free(b) || a.code.localeCompare(b.code));
  if (ok.length < o.n) {
    const have = ok.length === 0 ? 'none has' : ok.length === 1 ? 'only 1 account has' : `only ${ok.length} accounts have`;
    throw bad(`${o.productName}: needs ${o.n} different account${o.n === 1 ? '' : 's'} with a free screen, but ${have} one. Pick an account and type the screen names, add accounts in Inventory, or lower the quantity.`);
  }
  return ok.slice(0, o.n).map((a) => a.id as number);
}

/** How many accounts a product has in inventory (any state), to know whether slot tracking applies. */
export async function accountCount(ctx: Ctx, productId: number) {
  const r = await one<{ n: number }>(ctx.db, 'SELECT COUNT(*) AS n FROM inventory_accounts WHERE product_id = ? AND archived_at IS NULL', productId);
  return r?.n ?? 0;
}
