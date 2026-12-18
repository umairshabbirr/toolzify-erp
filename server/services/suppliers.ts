// Suppliers, purchases (business costs) and what you owe them.
// A purchase never touches a money account by itself: it records the cost and what is owed.
// Money only moves when you pay the supplier (now, at purchase time, or later).
import { all, audit, bad, date, int, notFound, one, stmt, str, type Ctx, type Stmt } from '../db.ts';
import { assertOperatingDate, buildEntry, buildReversal, getAccount, getSetting, nextNumber, pkrOf, systemAccount } from './ledger.ts';

const year = (d: string) => d.slice(0, 4);

// ---------------- Suppliers ----------------

function supplierFields(body: any) {
  return {
    name: str(body.name, 'Name', { required: true, max: 120 })!,
    phone: str(body.phone, 'Phone', { max: 40 }),
    whatsapp: str(body.whatsapp, 'WhatsApp', { max: 40 }),
    notes: str(body.notes, 'Notes', { max: 1000 }),
  };
}

const DUE_SQL = `(SELECT COALESCE(SUM(-l.pkr_amount), 0) FROM journal_lines l JOIN accounts a ON a.id = l.account_id WHERE a.system_key = 'ap' AND l.supplier_id = s.id)`;

export async function listSuppliers(ctx: Ctx, archived = false) {
  return all(
    ctx.db,
    `SELECT s.*, ${DUE_SQL} AS owed,
            (SELECT COUNT(*) FROM purchases p WHERE p.supplier_id = s.id AND p.voided_at IS NULL) AS purchases,
            (SELECT COALESCE(SUM(total), 0) FROM purchases p WHERE p.supplier_id = s.id AND p.voided_at IS NULL AND p.is_opening = 0) AS bought,
            (SELECT MAX(date) FROM purchases p WHERE p.supplier_id = s.id AND p.voided_at IS NULL) AS last_purchase
       FROM suppliers s WHERE ${archived ? '1=1' : 's.archived_at IS NULL'} ORDER BY s.name COLLATE NOCASE`,
  );
}

export async function createSupplier(ctx: Ctx, body: any) {
  const f = supplierFields(body);
  const dup = await one(ctx.db, 'SELECT id FROM suppliers WHERE name = ?', f.name);
  if (dup) throw bad(`A supplier called ${f.name} already exists`);
  const id = await ctx.alloc('suppliers');
  await ctx.db.batch([
    stmt(ctx.db, 'INSERT INTO suppliers (id, name, phone, whatsapp, notes) VALUES (?, ?, ?, ?, ?)', id, f.name, f.phone, f.whatsapp, f.notes),
    audit(ctx, 'create', 'supplier', id, null, f),
  ]);
  return { id, ...f };
}

export async function updateSupplier(ctx: Ctx, id: number, body: any) {
  const before = await one<any>(ctx.db, 'SELECT * FROM suppliers WHERE id = ?', id);
  if (!before) throw notFound('Supplier');
  const f = supplierFields({ ...before, ...body });
  const dup = await one(ctx.db, 'SELECT id FROM suppliers WHERE name = ? AND id <> ?', f.name, id);
  if (dup) throw bad(`A supplier called ${f.name} already exists`);
  const archived_at = body.archived === undefined ? before.archived_at : body.archived ? before.archived_at ?? new Date().toISOString() : null;
  await ctx.db.batch([
    stmt(ctx.db, 'UPDATE suppliers SET name = ?, phone = ?, whatsapp = ?, notes = ?, archived_at = ? WHERE id = ?', f.name, f.phone, f.whatsapp, f.notes, archived_at, id),
    audit(ctx, 'update', 'supplier', id, before, { ...f, archived_at }),
  ]);
  return { ...before, ...f, archived_at };
}

export async function getSupplier(ctx: Ctx, id: number) {
  const s = await one<any>(ctx.db, `SELECT s.*, ${DUE_SQL} AS owed FROM suppliers s WHERE s.id = ?`, id);
  if (!s) throw notFound('Supplier');
  return { ...s, purchases: await listPurchases(ctx, { supplier_id: id }), payments: await listSupplierPayments(ctx, { supplier_id: id }) };
}

// ---------------- Purchases ----------------

const PAID_SQL = `COALESCE((SELECT SUM(pkr_amount) FROM supplier_payments sp WHERE sp.purchase_id = p.id AND sp.voided_at IS NULL), 0)`;

export async function listPurchases(ctx: Ctx, opts: { supplier_id?: number; from?: string; to?: string; status?: string } = {}) {
  const where: string[] = [];
  const args: unknown[] = [];
  if (opts.supplier_id) (where.push('p.supplier_id = ?'), args.push(opts.supplier_id));
  if (opts.from) (where.push('p.date >= ?'), args.push(opts.from));
  if (opts.to) (where.push('p.date <= ?'), args.push(opts.to));
  const rows = await all<any>(
    ctx.db,
    `SELECT p.*, s.name AS supplier_name, c.name AS category_name, pr.name AS product_name, ia.code AS account_code, ${PAID_SQL} AS paid
       FROM purchases p JOIN suppliers s ON s.id = p.supplier_id
       LEFT JOIN accounts c ON c.id = p.category_id
       LEFT JOIN products pr ON pr.id = p.product_id
       LEFT JOIN inventory_accounts ia ON ia.id = p.inventory_account_id
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY p.date DESC, p.id DESC LIMIT 500`,
    ...args,
  );
  for (const r of rows) r.due = r.voided_at ? 0 : r.total - r.paid;
  if (opts.status === 'unpaid') return rows.filter((r) => r.due > 0);
  return rows;
}

export async function getPurchase(ctx: Ctx, id: number) {
  const p = (await all<any>(
    ctx.db,
    `SELECT p.*, s.name AS supplier_name, c.name AS category_name, pr.name AS product_name, ia.code AS account_code, ${PAID_SQL} AS paid
       FROM purchases p JOIN suppliers s ON s.id = p.supplier_id LEFT JOIN accounts c ON c.id = p.category_id
       LEFT JOIN products pr ON pr.id = p.product_id LEFT JOIN inventory_accounts ia ON ia.id = p.inventory_account_id WHERE p.id = ?`,
    id,
  ))[0];
  if (!p) throw notFound('Purchase');
  p.due = p.voided_at ? 0 : p.total - p.paid;
  return p;
}

async function businessCategory(ctx: Ctx, id: unknown) {
  if (id === undefined || id === null || id === '') {
    const def = await one<any>(ctx.db, "SELECT * FROM accounts WHERE book = 'business' AND kind = 'expense' AND system_key IS NULL AND archived_at IS NULL ORDER BY (name = 'Supplier account costs') DESC, id LIMIT 1");
    if (!def) throw bad('Add a business expense category first');
    return def;
  }
  const cat = await getAccount(ctx, int(id, 'Category'));
  if (cat.kind !== 'expense' || cat.book !== 'business' || cat.system_key) throw bad('Pick a business expense category');
  if (cat.archived_at) throw bad(`${cat.name} is archived`);
  return cat;
}

async function supplierOf(ctx: Ctx, id: unknown) {
  const s = await one<any>(ctx.db, 'SELECT * FROM suppliers WHERE id = ?', int(id, 'Supplier'));
  if (!s) throw notFound('Supplier');
  return s;
}

/** Builds a supplier payment against a purchase. `due` is what is still owed on it. */
async function buildSupplierPayment(ctx: Ctx, purchaseId: number, supplierId: number, due: number, p: any) {
  const acc = await getAccount(ctx, int(p.account_id, 'Paid from'));
  if (acc.kind !== 'money' || acc.book !== 'business') throw bad('Suppliers are paid from a business money account');
  if (acc.archived_at) throw bad(`${acc.name} is archived`);
  const amount = int(p.amount, 'Amount paid', { min: 1 });
  const fx = acc.currency === 'USD' ? int(p.fx_rate, 'Exchange rate', { min: 1 }) : null;
  const pkr = acc.currency === 'USD' && p.pkr_amount != null && p.pkr_amount !== '' ? int(p.pkr_amount, 'PKR value', { min: 1 }) : pkrOf(acc, amount, fx);
  if (pkr > due) throw bad(`Payment (Rs ${pkr / 100}) is more than what is owed (Rs ${due / 100})`);
  const d = date(p.date, 'Payment date');
  await assertOperatingDate(ctx, d);
  const ap = await systemAccount(ctx, 'ap');
  const num = await nextNumber(ctx, 'supplier_payment');
  const number = `SP-${year(d)}-${String(num.value).padStart(4, '0')}`;
  const id = await ctx.alloc('supplier_payments');
  const entry = await buildEntry(ctx, {
    date: d,
    type: 'supplier_payment',
    memo: `Supplier payment ${number}`,
    ref_type: 'supplier_payment',
    ref_id: id,
    lines: [
      { account_id: ap.id, amount: pkr, supplier_id: supplierId },
      { account_id: acc.id, amount: -amount, fx_rate: fx, pkr_amount: acc.currency === 'USD' ? -pkr : undefined, supplier_id: supplierId },
    ],
  });
  const method_note = str(p.method_note, 'Reference', { max: 200 });
  const stmts: Stmt[] = [
    num.stmt,
    ...entry.stmts,
    stmt(
      ctx.db,
      `INSERT INTO supplier_payments (id, number, supplier_id, purchase_id, account_id, date, amount, fx_rate, pkr_amount, method_note, journal_entry_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id, number, supplierId, purchaseId, acc.id, d, amount, fx, pkr, method_note, entry.id,
    ),
  ];
  return { id, number, pkr, stmts };
}

/** A purchase from a supplier. `payment` (optional) pays all or part of it now; blank amount = in full. */
export async function createPurchase(ctx: Ctx, body: any) {
  const sup = await supplierOf(ctx, body.supplier_id);
  if (sup.archived_at) throw bad(`${sup.name} is archived`);
  const d = date(body.date ?? ctx.today, 'Date');
  await assertOperatingDate(ctx, d);
  const total = int(body.total, 'Amount', { min: 1 });
  const description = str(body.description, 'Description', { required: true, max: 300 })!;
  const cat = await businessCategory(ctx, body.category_id);
  const productId = body.product_id ? int(body.product_id, 'Product') : null;
  if (productId && !(await one(ctx.db, 'SELECT id FROM products WHERE id = ?', productId))) throw notFound('Product');
  const invId = body.inventory_account_id ? int(body.inventory_account_id, 'Account') : null;
  if (invId && !(await one(ctx.db, 'SELECT id FROM inventory_accounts WHERE id = ?', invId))) throw notFound('Inventory account');
  const ap = await systemAccount(ctx, 'ap');
  const num = await nextNumber(ctx, 'purchase');
  const number = `P-${year(d)}-${String(num.value).padStart(4, '0')}`;
  const id = await ctx.alloc('purchases');
  const entry = await buildEntry(ctx, {
    date: d,
    type: 'purchase',
    memo: `Purchase ${number}: ${description}`,
    ref_type: 'purchase',
    ref_id: id,
    lines: [
      { account_id: cat.id, amount: total, supplier_id: sup.id },
      { account_id: ap.id, amount: -total, supplier_id: sup.id },
    ],
  });
  const stmts: Stmt[] = [
    num.stmt,
    ...entry.stmts,
    stmt(
      ctx.db,
      `INSERT INTO purchases (id, number, supplier_id, date, description, category_id, product_id, inventory_account_id, total, journal_entry_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id, number, sup.id, d, description, cat.id, productId, invId, total, entry.id,
    ),
  ];
  let payment: { id: number; number: string } | null = null;
  if (body.payment && body.payment.account_id) {
    const acc = await getAccount(ctx, int(body.payment.account_id, 'Paid from'));
    const blank = body.payment.amount === undefined || body.payment.amount === null || body.payment.amount === '';
    if (blank && acc.currency !== 'PKR') throw bad('Enter the USD amount paid');
    const amount = blank ? total : body.payment.amount;
    if (!(blank === false && int(amount, 'Amount paid', { min: 0 }) === 0)) {
      const p = await buildSupplierPayment(ctx, id, sup.id, total, { ...body.payment, amount, date: d });
      stmts.push(...p.stmts);
      payment = { id: p.id, number: p.number };
    }
  }
  stmts.push(audit(ctx, 'create', 'purchase', id, null, { ...body, number }));
  await ctx.db.batch(stmts);
  return { id, number, payment };
}

/** Money owed to a supplier from before go-live. Not a cost of this year: offset to opening balance. */
export async function createOpeningPayable(ctx: Ctx, body: any) {
  const sup = await supplierOf(ctx, body.supplier_id);
  const total = int(body.amount, 'Amount owed', { min: 1 });
  const d = await getSetting(ctx, 'go_live_date');
  if (!d) throw bad('Set the go-live date first');
  const description = str(body.description, 'Description', { max: 300 }) ?? 'Owed before go-live';
  const ap = await systemAccount(ctx, 'ap');
  const ob = await systemAccount(ctx, 'opening_business');
  const num = await nextNumber(ctx, 'purchase');
  const number = `P-${year(d)}-${String(num.value).padStart(4, '0')}`;
  const id = await ctx.alloc('purchases');
  const entry = await buildEntry(ctx, {
    date: d,
    type: 'opening',
    memo: `Opening payable ${sup.name}`,
    ref_type: 'purchase',
    ref_id: id,
    lines: [
      { account_id: ob.id, amount: total },
      { account_id: ap.id, amount: -total, supplier_id: sup.id },
    ],
  });
  await ctx.db.batch([
    num.stmt,
    ...entry.stmts,
    stmt(ctx.db, 'INSERT INTO purchases (id, number, supplier_id, date, description, total, is_opening, journal_entry_id) VALUES (?, ?, ?, ?, ?, ?, 1, ?)', id, number, sup.id, d, description, total, entry.id),
    audit(ctx, 'create', 'opening_payable', id, null, body),
  ]);
  return { id, number };
}

export async function paySupplier(ctx: Ctx, purchaseId: number, body: any) {
  const p = await getPurchase(ctx, purchaseId);
  if (p.voided_at) throw bad('This purchase is voided');
  if (p.due <= 0) throw bad('This purchase is already paid');
  const pay = await buildSupplierPayment(ctx, p.id, p.supplier_id, p.due, { ...body, date: body.date ?? ctx.today });
  await ctx.db.batch([...pay.stmts, audit(ctx, 'create', 'supplier_payment', pay.id, null, { purchase_id: p.id, ...body, pkr_amount: pay.pkr })]);
  return { id: pay.id, number: pay.number };
}

export async function listSupplierPayments(ctx: Ctx, opts: { supplier_id?: number; purchase_id?: number } = {}) {
  const where: string[] = [];
  const args: unknown[] = [];
  if (opts.supplier_id) (where.push('sp.supplier_id = ?'), args.push(opts.supplier_id));
  if (opts.purchase_id) (where.push('sp.purchase_id = ?'), args.push(opts.purchase_id));
  return all(
    ctx.db,
    `SELECT sp.*, a.name AS account_name, a.currency, s.name AS supplier_name, p.number AS purchase_number, p.description AS purchase_description
       FROM supplier_payments sp JOIN accounts a ON a.id = sp.account_id JOIN suppliers s ON s.id = sp.supplier_id JOIN purchases p ON p.id = sp.purchase_id
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY sp.date DESC, sp.id DESC LIMIT 500`,
    ...args,
  );
}

export async function voidSupplierPayment(ctx: Ctx, id: number, body: any) {
  const p = await one<any>(ctx.db, 'SELECT * FROM supplier_payments WHERE id = ?', id);
  if (!p) throw notFound('Supplier payment');
  if (p.voided_at) throw bad('This payment is already voided');
  const reason = str(body.reason, 'Reason', { required: true, max: 300 })!;
  const r = await buildReversal(ctx, p.journal_entry_id, `Void supplier payment ${p.number}: ${reason}`);
  await ctx.db.batch([
    ...r.stmts,
    stmt(ctx.db, 'UPDATE supplier_payments SET voided_at = ?, void_reason = ? WHERE id = ?', new Date().toISOString(), reason, id),
    audit(ctx, 'void', 'supplier_payment', id, p, { reason, reversal_id: r.id }),
  ]);
  return { ok: true };
}

export async function voidPurchase(ctx: Ctx, id: number, body: any) {
  const p = await getPurchase(ctx, id);
  if (p.voided_at) throw bad('This purchase is already voided');
  if (p.paid > 0) throw bad('Void its payments first, then the purchase');
  const reason = str(body.reason, 'Reason', { required: true, max: 300 })!;
  const r = await buildReversal(ctx, p.journal_entry_id, `Void purchase ${p.number}: ${reason}`);
  await ctx.db.batch([
    ...r.stmts,
    stmt(ctx.db, 'UPDATE purchases SET voided_at = ?, void_reason = ? WHERE id = ?', new Date().toISOString(), reason, id),
    audit(ctx, 'void', 'purchase', id, p, { reason, reversal_id: r.id }),
  ]);
  return { ok: true };
}
