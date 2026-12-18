// Customers and products.
import * as inventory from './inventory.ts';
import { all, audit, bad, int, notFound, one, oneOf, stmt, str, type Ctx } from '../db.ts';
import { nextNumber } from './ledger.ts';

// ---------------- Customers ----------------

const BALANCE_SQL = `COALESCE((SELECT SUM(l.pkr_amount) FROM journal_lines l JOIN accounts a ON a.id = l.account_id
  WHERE a.system_key = 'ar' AND l.customer_id = c.id), 0)`;

export async function listCustomers(ctx: Ctx, q?: string, opts: { owing?: boolean } = {}) {
  const like = q ? `%${q.trim()}%` : null;
  return all(
    ctx.db,
    `SELECT c.*, ${BALANCE_SQL} AS balance,
            (SELECT COUNT(*) FROM subscriptions s WHERE s.customer_id = c.id AND s.final_status IS NULL AND s.expiry_date >= ?) AS active_subs,
            -- Lifetime sales (not voided; opening balances carried in are not sales).
            (SELECT COALESCE(SUM(total), 0) FROM sales x WHERE x.customer_id = c.id AND x.voided_at IS NULL AND x.is_opening = 0) AS total_sales,
            (SELECT COUNT(*) FROM sales x WHERE x.customer_id = c.id AND x.voided_at IS NULL AND x.is_opening = 0) AS sales_count,
            (SELECT MAX(date) FROM sales x WHERE x.customer_id = c.id AND x.voided_at IS NULL AND x.is_opening = 0) AS last_sale
       FROM customers c
      WHERE c.archived_at IS NULL
        ${like ? 'AND (c.name LIKE ? OR c.code LIKE ? OR c.phone LIKE ? OR c.whatsapp LIKE ? OR c.email LIKE ?)' : ''}
        ${opts.owing ? `AND ${BALANCE_SQL} > 0` : ''}
      ORDER BY CAST(SUBSTR(c.code, 3) AS INTEGER) DESC, c.id DESC
      LIMIT 500`,
    ctx.today,
    ...(like ? [like, like, like, like, like] : []),
  );
}

/** "sh 01" → { code: 'SH01', num: 1 }. Numbers are unique, so SH01 and SH1 count as the same ID. */
export function parseCode(v: string): { code: string; num: number } {
  const m = /^SH\s*(\d{1,7})$/i.exec(v.trim());
  if (!m) throw bad(`Customer ID "${v}" must look like SH123`);
  return { code: `SH${m[1]}`, num: Number(m[1]) };
}

async function codeOwner(ctx: Ctx, code: string) {
  const num = parseCode(code).num;
  return one<{ code: string; name: string }>(ctx.db, "SELECT code, name FROM customers WHERE code LIKE 'SH%' AND CAST(SUBSTR(code, 3) AS INTEGER) = ?", num);
}

/** Bulk import of the customer list (no money). dry_run returns a preview; otherwise saves all-or-nothing. */
export async function importCustomers(ctx: Ctx, body: any) {
  if (!Array.isArray(body?.rows) || !body.rows.length) throw bad('No rows to import');
  if (body.rows.length > 1000) throw bad('Import at most 1000 customers at a time');
  const existing = await all<{ code: string; name: string; phone: string | null; whatsapp: string | null }>(ctx.db, 'SELECT code, name, phone, whatsapp FROM customers');
  const usedNums = new Map<number, string>();
  for (const c of existing) {
    const m = /^SH(\d+)$/i.exec(c.code);
    if (m) usedNums.set(Number(m[1]), `${c.code} ${c.name}`);
  }
  const usedPhones = new Map<string, string>();
  for (const c of existing) for (const p of [c.phone, c.whatsapp]) if (p) usedPhones.set(p, `${c.code} ${c.name}`);
  const seq = (await one<{ next_value: number }>(ctx.db, "SELECT next_value FROM sequences WHERE name = 'customer'"))!.next_value;

  type Out = { row: number; code: string | null; name: string; phone: string | null; notes: string | null; status: 'new' | 'skip' | 'error'; message?: string; num?: number };
  const out: Out[] = [];
  const batchNums = new Map<number, Out>();
  // Pass 1: rows that bring their own ID.
  body.rows.forEach((r: any, i: number) => {
    const o: Out = { row: Number(r.row ?? i + 1), code: null, name: String(r.name ?? '').trim(), phone: null, notes: r.notes ? String(r.notes).trim().slice(0, 2000) : null, status: 'new' };
    out.push(o);
    try {
      if (!o.name) throw bad('Name is missing');
      if (o.name.length > 120) throw bad('Name is too long');
      o.phone = r.phone ? cleanPhone(String(r.phone), 'Phone') : null;
      if (r.code && String(r.code).trim()) {
        const p = parseCode(String(r.code));
        o.code = p.code;
        o.num = p.num;
        const twin = batchNums.get(p.num);
        if (twin) {
          if (twin.name.toLowerCase() === o.name.toLowerCase() && (twin.phone ?? '') === (o.phone ?? '')) {
            o.status = 'skip';
            o.message = `Same as row ${twin.row}, added once`;
            return;
          }
          throw bad(`${p.code} is also used by row ${twin.row} (${twin.name})`);
        }
        if (usedNums.has(p.num)) {
          o.status = 'skip';
          o.message = `Already in the system as ${usedNums.get(p.num)}`;
          return;
        }
        batchNums.set(p.num, o);
      }
    } catch (e) {
      o.status = 'error';
      o.message = (e as Error).message;
    }
  });
  // Rows whose ID clashes with a later row are errors too.
  for (const o of out) {
    if (o.status === 'error' && o.num !== undefined && batchNums.get(o.num)?.status === 'new') {
      const first = batchNums.get(o.num)!;
      first.status = 'error';
      first.message = `${first.code} is also used by row ${o.row} (${o.name})`;
    }
  }
  // Pass 2: rows without an ID get the next free numbers, after everything already used.
  let next = Math.max(seq, ...[...batchNums.keys()].map((n) => n + 1), ...[...usedNums.keys()].map((n) => n + 1));
  for (const o of out) {
    if (o.status !== 'new' || o.code) continue;
    o.num = next++;
    o.code = `SH${o.num}`;
    o.message = 'New ID';
  }
  // Phones must stay unique.
  const batchPhones = new Map<string, Out>();
  for (const o of out) {
    if (o.status !== 'new' || !o.phone) continue;
    if (usedPhones.has(o.phone)) {
      o.status = 'error';
      o.message = `Phone already belongs to ${usedPhones.get(o.phone)}`;
    } else if (batchPhones.has(o.phone)) {
      o.status = 'error';
      o.message = `Same phone as row ${batchPhones.get(o.phone)!.row}`;
    } else batchPhones.set(o.phone, o);
  }
  const summary = { new: out.filter((o) => o.status === 'new').length, skip: out.filter((o) => o.status === 'skip').length, error: out.filter((o) => o.status === 'error').length };
  const maxNum = Math.max(seq - 1, ...out.filter((o) => o.status === 'new').map((o) => o.num!));
  const preview = { summary, next_id_after: `SH${maxNum + 1}`, rows: out.map(({ num, ...o }) => o) };
  if (body.dry_run) return preview;
  if (summary.error) throw bad(`Fix the ${summary.error} problem row(s) first. Nothing was saved`);
  if (!summary.new) throw bad('Nothing new to import');
  const stmts = [];
  for (const o of out.filter((x) => x.status === 'new')) {
    const id = await ctx.alloc('customers');
    stmts.push(stmt(ctx.db, 'INSERT INTO customers (id, code, name, phone, whatsapp, notes) VALUES (?, ?, ?, ?, ?, ?)', id, o.code, o.name, o.phone, o.phone, o.notes));
  }
  stmts.push(stmt(ctx.db, "UPDATE sequences SET next_value = ? WHERE name = 'customer' AND next_value < ?", maxNum + 1, maxNum + 1));
  stmts.push(audit(ctx, 'import', 'customers', null, null, { count: summary.new, skipped: summary.skip, codes: out.filter((o) => o.status === 'new').map((o) => o.code) }));
  await ctx.db.batch(stmts);
  return preview;
}

function cleanPhone(v: unknown, name: string): string | null {
  const s = str(v, name, { max: 30 });
  if (!s) return null;
  let d = s.replace(/[^\d]/g, '');
  if (d.startsWith('0')) d = '92' + d.slice(1); // 03xx… → 923xx…
  if (d.length === 10 && d.startsWith('3')) d = '92' + d; // 3xx… → 923xx…
  if (d.length < 10 || d.length > 15) throw bad(`${name} doesn't look like a phone number`);
  return d;
}

export async function createCustomer(ctx: Ctx, body: any) {
  const name = str(body.name, 'Name', { required: true, max: 120 })!;
  const phone = cleanPhone(body.phone, 'Phone');
  const whatsapp = cleanPhone(body.whatsapp ?? body.phone, 'WhatsApp');
  const email = str(body.email, 'Email', { max: 200 });
  const notes = str(body.notes, 'Notes', { max: 2000 });
  const stmts = [];
  let code: string;
  const manual = str(body.code, 'Customer ID', { max: 20 });
  if (manual) {
    // An existing customer keeping their old number, written exactly as before (SH01 stays SH01).
    const parsed = parseCode(manual);
    code = parsed.code;
    const seq = await one<{ next_value: number }>(ctx.db, "SELECT next_value FROM sequences WHERE name = 'customer'");
    if (parsed.num >= seq!.next_value) {
      stmts.push(stmt(ctx.db, "UPDATE sequences SET next_value = ? WHERE name = 'customer'", parsed.num + 1));
    }
  } else {
    const n = await nextNumber(ctx, 'customer');
    code = `SH${n.value}`;
    stmts.push(n.stmt);
  }
  const taken = await codeOwner(ctx, code);
  if (taken) throw bad(`${code} is already used by ${taken.code} ${taken.name}`);
  if (phone) {
    const dup = await one<{ code: string; name: string }>(ctx.db, 'SELECT code, name FROM customers WHERE phone = ? OR whatsapp = ?', phone, phone);
    if (dup && !body.allow_duplicate_phone) throw bad(`This phone already belongs to ${dup.code} ${dup.name}`);
  }
  const id = await ctx.alloc('customers');
  const row = { id, code, name, phone, whatsapp, email, notes };
  stmts.push(
    stmt(ctx.db, 'INSERT INTO customers (id, code, name, phone, whatsapp, email, notes) VALUES (?, ?, ?, ?, ?, ?, ?)', id, code, name, phone, whatsapp, email, notes),
    audit(ctx, 'create', 'customer', id, null, row),
  );
  await ctx.db.batch(stmts);
  return row;
}

export async function updateCustomer(ctx: Ctx, id: number, body: any) {
  const before = await one<any>(ctx.db, 'SELECT * FROM customers WHERE id = ?', id);
  if (!before) throw notFound('Customer');
  const after = {
    name: body.name !== undefined ? str(body.name, 'Name', { required: true, max: 120 }) : before.name,
    phone: body.phone !== undefined ? cleanPhone(body.phone, 'Phone') : before.phone,
    whatsapp: body.whatsapp !== undefined ? cleanPhone(body.whatsapp, 'WhatsApp') : before.whatsapp,
    email: body.email !== undefined ? str(body.email, 'Email', { max: 200 }) : before.email,
    notes: body.notes !== undefined ? str(body.notes, 'Notes', { max: 2000 }) : before.notes,
    status: body.status !== undefined ? oneOf(body.status, 'Status', ['active', 'inactive', 'blocked'] as const) : before.status,
  };
  await ctx.db.batch([
    stmt(ctx.db, 'UPDATE customers SET name = ?, phone = ?, whatsapp = ?, email = ?, notes = ?, status = ? WHERE id = ?', after.name, after.phone, after.whatsapp, after.email, after.notes, after.status, id),
    audit(ctx, 'update', 'customer', id, before, after),
  ]);
  return { ...before, ...after };
}

export async function getCustomer(ctx: Ctx, id: number) {
  const c = await one<any>(ctx.db, `SELECT c.*, ${BALANCE_SQL} AS balance FROM customers c WHERE c.id = ?`, id);
  if (!c) throw notFound('Customer');
  c.sales = await all(
    ctx.db,
    `SELECT s.*, (SELECT GROUP_CONCAT(description, ', ') FROM sale_items WHERE sale_id = s.id) AS items,
            (SELECT GROUP_CONCAT(i.code, ', ') FROM sale_items si JOIN account_assignments a ON a.sale_item_id = si.id JOIN inventory_accounts i ON i.id = a.account_id WHERE si.sale_id = s.id) AS account_codes,
            COALESCE((SELECT SUM(pkr_amount) FROM payments WHERE sale_id = s.id AND voided_at IS NULL), 0) AS paid,
            COALESCE((SELECT SUM(amount) FROM refunds WHERE sale_id = s.id AND status = 'approved'), 0) AS refunded,
            COALESCE((SELECT SUM(credit_amount) FROM refunds WHERE sale_id = s.id AND status = 'approved'), 0) AS credited
       FROM sales s WHERE s.customer_id = ? ORDER BY s.date DESC, s.id DESC`,
    id,
  );
  c.payments = await all(
    ctx.db,
    `SELECT p.*, a.name AS account_name, s.number AS sale_number FROM payments p JOIN accounts a ON a.id = p.account_id JOIN sales s ON s.id = p.sale_id
      WHERE p.customer_id = ? ORDER BY p.date DESC, p.id DESC`,
    id,
  );
  c.subscriptions = await all(
    ctx.db,
    `SELECT s.*, (SELECT r.number FROM refunds r WHERE r.subscription_id = s.id AND r.status = 'approved' AND r.ended_subscription = 1 ORDER BY r.id DESC LIMIT 1) AS refund_number
       FROM subscriptions s WHERE s.customer_id = ? ORDER BY s.expiry_date DESC`,
    id,
  );
  c.refunds = await all(
    ctx.db,
    `SELECT r.*, s.number AS sale_number, si.description AS item_description, a.name AS account_name, cu.name AS customer_name, cu.whatsapp, cu.phone
       FROM refunds r JOIN sales s ON s.id = r.sale_id JOIN sale_items si ON si.id = r.sale_item_id JOIN customers cu ON cu.id = r.customer_id
       LEFT JOIN accounts a ON a.id = r.account_id
      WHERE r.customer_id = ? ORDER BY r.id DESC`,
    id,
  );
  c.accounts = await inventory.customerAccounts(ctx, id);
  c.total_spent = (c.sales as any[]).filter((s) => !s.voided_at && !s.is_opening).reduce((t, s) => t + s.total - s.refunded, 0);
  c.total_refunded = (c.refunds as any[]).filter((r) => r.status === 'approved').reduce((t, r) => t + r.amount, 0);
  return c;
}

// ---------------- Products ----------------

export async function listProducts(ctx: Ctx, includeArchived = false) {
  const rows = await all<any>(ctx.db, `SELECT * FROM products ${includeArchived ? '' : 'WHERE archived_at IS NULL'} ORDER BY name`);
  const accs = await inventory.listAccounts(ctx);
  for (const p of rows) {
    const mine = accs.filter((a) => a.product_id === p.id);
    p.accounts_total = mine.length;
    p.accounts_available = mine.filter((a) => a.status === 'available').length;
    const live = mine.filter((a) => a.status !== 'expired');
    p.screens_total = live.reduce((t, a) => t + a.slots, 0);
    p.screens_free = live.reduce((t, a) => t + a.free, 0);
  }
  return rows;
}

function productFields(body: any, before?: any) {
  const pick = (k: string) => (body[k] !== undefined ? body[k] : before?.[k]);
  const type = oneOf(pick('type') ?? 'subscription', 'Type', ['subscription', 'one_time'] as const);
  const f = {
    name: str(pick('name'), 'Name', { required: true, max: 120 })!,
    category: str(pick('category'), 'Category', { max: 60 }),
    type,
    duration_value: type === 'subscription' ? int(pick('duration_value'), 'Duration', { min: 1 }) : null,
    duration_unit: type === 'subscription' ? oneOf(pick('duration_unit'), 'Duration unit', ['day', 'month', 'year'] as const) : null,
    default_price: int(pick('default_price') ?? 0, 'Default price', { min: 0 }),
    default_cost: int(pick('default_cost') ?? 0, 'Default cost', { min: 0 }),
    description: str(pick('description'), 'Description', { max: 1000 }),
    shared_account: pick('shared_account') ? 1 : 0,
    warranty_days: (() => {
      const w = pick('warranty_days');
      if (w === null || w === undefined || w === '') return null;
      const n = int(w, 'Warranty days', { min: 0 });
      if (n > 3660) throw bad('Warranty must be 3660 days or fewer');
      return n;
    })() as number | null,
    seats_per_account: null as number | null,
    account_cost: null as number | null,
  };
  // Cost recovery is opt-in: only products where one bought account is shared by several customers.
  if (f.shared_account) {
    f.default_cost = 0; // one cost only: the whole account's cost below, never a per-sale cost as well
    f.seats_per_account = int(pick('seats_per_account'), 'Customers per account', { min: 2 });
    if (f.seats_per_account > 100) throw bad('Customers per account must be 100 or fewer');
    const ac = pick('account_cost');
    f.account_cost = ac === null || ac === undefined || ac === '' ? null : int(ac, 'Cost of one account', { min: 0 });
  }
  return f;
}

export async function createProduct(ctx: Ctx, body: any) {
  const f = productFields(body);
  if (await one(ctx.db, 'SELECT id FROM products WHERE name = ?', f.name)) throw bad(`Product "${f.name}" already exists`);
  const id = await ctx.alloc('products');
  await ctx.db.batch([
    stmt(
      ctx.db,
      'INSERT INTO products (id, name, category, type, duration_value, duration_unit, default_price, default_cost, description, shared_account, seats_per_account, account_cost, warranty_days) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      id, f.name, f.category, f.type, f.duration_value, f.duration_unit, f.default_price, f.default_cost, f.description, f.shared_account, f.seats_per_account, f.account_cost, f.warranty_days,
    ),
    audit(ctx, 'create', 'product', id, null, f),
  ]);
  return { id, ...f };
}

export async function updateProduct(ctx: Ctx, id: number, body: any) {
  const before = await one<any>(ctx.db, 'SELECT * FROM products WHERE id = ?', id);
  if (!before) throw notFound('Product');
  const f = productFields(body, before);
  if (f.name.toLowerCase() !== before.name.toLowerCase() && (await one(ctx.db, 'SELECT id FROM products WHERE name = ?', f.name))) {
    throw bad(`Product "${f.name}" already exists`);
  }
  const archived_at = body.archived === true ? before.archived_at ?? new Date().toISOString() : body.archived === false ? null : before.archived_at;
  await ctx.db.batch([
    stmt(
      ctx.db,
      'UPDATE products SET name = ?, category = ?, type = ?, duration_value = ?, duration_unit = ?, default_price = ?, default_cost = ?, description = ?, shared_account = ?, seats_per_account = ?, account_cost = ?, warranty_days = ?, archived_at = ? WHERE id = ?',
      f.name, f.category, f.type, f.duration_value, f.duration_unit, f.default_price, f.default_cost, f.description, f.shared_account, f.seats_per_account, f.account_cost, f.warranty_days, archived_at, id,
    ),
    audit(ctx, 'update', 'product', id, before, { ...f, archived_at }),
  ]);
  return { id, ...f, archived_at };
}
