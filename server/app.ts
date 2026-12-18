import { Hono } from 'hono';
import { AppError, int, karachiToday, makeCtx, type Ctx, type Db } from './db.ts';
import * as auth from './auth.ts';
import type { Env } from './auth.ts';
import * as setup from './services/setup.ts';
import * as catalog from './services/catalog.ts';
import * as sales from './services/sales.ts';
import * as money from './services/money.ts';
import * as reports from './services/reports.ts';
import * as inventory from './services/inventory.ts';
import * as testmode from './services/testmode.ts';
import * as refunds from './services/refunds.ts';
import * as suppliers from './services/suppliers.ts';
import * as reminders from './services/reminders.ts';

type Vars = { ctx: Ctx; role: string };
const app = new Hono<{ Bindings: Env; Variables: Vars }>().basePath('/api');

app.onError((err, c) => {
  if (err instanceof AppError) return c.json({ error: err.message }, err.status as any);
  console.error(err);
  const msg = String((err as Error)?.message ?? err);
  if (/UNIQUE constraint failed|SQLITE_CONSTRAINT/.test(msg)) {
    return c.json({ error: 'Someone else saved at the same moment. Please try again.' }, 409);
  }
  return c.json({ error: 'Something went wrong. Nothing was saved.' }, 500);
});

// Public login endpoints (still behind Access if that's configured).
const PUBLIC = new Set(['/api/auth/status', '/api/auth/login', '/api/auth/logout', '/api/auth/setup']);

app.use('*', async (c, next) => {
  auth.checkOrigin(c.req.raw);
  await auth.checkAccess(c.req.raw, c.env);
  c.header('Cache-Control', 'no-store');
  if (PUBLIC.has(c.req.path)) return next();
  const db = c.env.DB as unknown as Db;
  const user = await auth.identify(db, c.req.raw, c.env);
  const ctx = makeCtx(db, user.email, karachiToday(), user.name);
  ctx.credKey = c.env.CREDENTIALS_KEY;
  ctx.role = user.role;
  c.set('ctx', ctx);
  c.set('role', user.role);
  if (c.req.method !== 'GET' && user.role === 'viewer') throw new AppError(403, 'Viewers cannot make changes');
  await next();
  c.header('Cache-Control', 'no-store');
});

const id = (c: any) => int(c.req.param('id'), 'id');
const body = async (c: any) => {
  try {
    return await c.req.json();
  } catch {
    throw new AppError(400, 'Request body must be JSON');
  }
};

const dbOf = (c: any) => c.env.DB as unknown as Db;
app.get('/auth/status', async (c) => c.json(await auth.authStatus(dbOf(c))));
app.post('/auth/login', async (c) => {
  const r = await auth.login(dbOf(c), c.req.raw, await body(c));
  c.header('Set-Cookie', auth.sessionCookie(r.token, c.req.raw));
  return c.json({ email: r.email });
});
app.post('/auth/logout', async (c) => {
  const b = await c.req.json().catch(() => ({}));
  await auth.logout(dbOf(c), c.req.raw, !!(b as any).everywhere);
  c.header('Set-Cookie', auth.clearCookie(c.req.raw));
  return c.json({ ok: true });
});
app.post('/auth/setup', async (c) => {
  await auth.setupOwner(dbOf(c), c.req.raw, c.env, await body(c));
  return c.json({ ok: true });
});
app.post('/auth/password', async (c) => {
  await auth.changePassword(dbOf(c), c.get('ctx').user, await body(c));
  return c.json({ ok: true });
});

app.get('/me', (c) => c.json({ email: c.get('ctx').user, name: c.get('ctx').userName, role: c.get('role'), today: c.get('ctx').today }));
app.put('/me', async (c) => {
  await auth.setDisplayName(dbOf(c), c.get('ctx').user, (await body(c)).name);
  return c.json({ ok: true });
});

// Setup
app.get('/settings', async (c) => c.json(await setup.getSettings(c.get('ctx'))));
app.put('/settings', async (c) => c.json(await setup.updateSettings(c.get('ctx'), await body(c))));
app.get('/accounts', async (c) => c.json(await setup.listAccounts(c.get('ctx'), c.req.query('archived') === '1')));
app.post('/accounts', async (c) => c.json(await setup.createAccount(c.get('ctx'), await body(c)), 201));
app.put('/accounts/:id', async (c) => c.json(await setup.updateAccount(c.get('ctx'), id(c), await body(c))));
app.post('/opening-balances', async (c) => c.json(await setup.postOpeningBalances(c.get('ctx'), await body(c)), 201));
app.get('/funds', async (c) => c.json(await setup.listFunds(c.get('ctx'))));
app.get('/funds/summary', async (c) => c.json(await reports.fundSummary(c.get('ctx'))));
app.put('/funds', async (c) => c.json(await reports.saveFunds(c.get('ctx'), await body(c))));
app.get('/fund-allocations', async (c) => c.json(await reports.listAllocations(c.get('ctx'))));
app.post('/fund-allocations', async (c) => c.json(await reports.allocate(c.get('ctx'), await body(c)), 201));
app.post('/fund-allocations/:id/void', async (c) => c.json(await reports.voidAllocation(c.get('ctx'), id(c), await body(c))));
app.get('/fx-rates', async (c) => c.json(await reports.listRates(c.get('ctx'))));
app.post('/fx-rates', async (c) => c.json(await reports.addRate(c.get('ctx'), await body(c)), 201));
app.get('/fx-rates/valuation', async (c) => c.json(await reports.usdValuation(c.get('ctx'))));
app.post('/month-lock', async (c) => {
  if (c.get('role') !== 'owner') throw new AppError(403, 'Only the owner can close or reopen months');
  return c.json(await reports.setLock(c.get('ctx'), await body(c)));
});
app.get('/test-mode', async (c) => c.json(await testmode.testModeStatus(c.get('ctx'))));
app.put('/test-mode', async (c) => c.json(await testmode.setTestMode(c.get('ctx'), await body(c))));
app.get('/go-live', async (c) => c.json(await testmode.goLiveChecklist(c.get('ctx'))));
app.post('/test-mode/reset', async (c) => c.json(await testmode.resetTestData(c.get('ctx'), await body(c))));
const period = (c: any) => ({ from: c.req.query('from'), to: c.req.query('to') });
app.get('/reports/profit', async (c) => c.json(await reports.profitReport(c.get('ctx'), period(c))));
app.get('/reports/accounts', async (c) => c.json(await reports.accountFlows(c.get('ctx'), period(c))));
app.get('/reports/personal', async (c) => c.json(await reports.personalSpending(c.get('ctx'), period(c))));
app.get('/reports/receivables', async (c) => c.json(await reports.receivablesAging(c.get('ctx'))));
app.get('/reports/trend', async (c) => c.json(await reports.monthlyTrend(c.get('ctx'))));
app.get('/audit', async (c) => c.json(await setup.listAudit(c.get('ctx'))));
app.get('/entries', async (c) =>
  c.json(await setup.listEntries(c.get('ctx'), { account_id: c.req.query('account_id') ? int(c.req.query('account_id'), 'account') : undefined, limit: c.req.query('limit') ? int(c.req.query('limit'), 'limit') : undefined })),
);
app.post('/entries/:id/void', async (c) => c.json(await setup.voidEntryGeneric(c.get('ctx'), id(c), (await body(c)).reason ?? null)));

// Customers & products
app.get('/customers', async (c) => c.json(await catalog.listCustomers(c.get('ctx'), c.req.query('q'), { owing: c.req.query('owing') === '1' })));
app.post('/customers/import', async (c) => c.json(await catalog.importCustomers(c.get('ctx'), await body(c))));
app.post('/customers', async (c) => c.json(await catalog.createCustomer(c.get('ctx'), await body(c)), 201));
app.get('/customers/:id', async (c) => c.json(await catalog.getCustomer(c.get('ctx'), id(c))));
app.put('/customers/:id', async (c) => c.json(await catalog.updateCustomer(c.get('ctx'), id(c), await body(c))));
app.get('/products', async (c) => c.json(await catalog.listProducts(c.get('ctx'), c.req.query('archived') === '1')));
app.post('/products', async (c) => c.json(await catalog.createProduct(c.get('ctx'), await body(c)), 201));
app.put('/products/:id', async (c) => c.json(await catalog.updateProduct(c.get('ctx'), id(c), await body(c))));

// Sales, payments, receipts
app.get('/sales', async (c) => c.json(await sales.listSales(c.get('ctx'), { from: c.req.query('from'), to: c.req.query('to'), status: c.req.query('status') })));
app.post('/sales', async (c) => c.json(await sales.createSale(c.get('ctx'), await body(c)), 201));
app.post('/opening-receivables', async (c) => c.json(await sales.createOpeningReceivable(c.get('ctx'), await body(c)), 201));
app.get('/sales/:id', async (c) => c.json(await sales.getSale(c.get('ctx'), id(c))));
app.post('/sales/:id/payments', async (c) => c.json(await sales.recordPayment(c.get('ctx'), id(c), await body(c)), 201));
app.post('/sales/:id/void', async (c) => c.json(await sales.voidSale(c.get('ctx'), id(c), await body(c))));
app.post('/payments/:id/void', async (c) => c.json(await sales.voidPayment(c.get('ctx'), id(c), await body(c))));
app.get('/receipts/:id', async (c) => c.json(await sales.getReceipt(c.get('ctx'), id(c))));

// Refunds (warranty-based, full or custom; pending until approved)
app.get('/refunds', async (c) =>
  c.json(await refunds.listRefunds(c.get('ctx'), { status: c.req.query('status') || undefined, customer_id: c.req.query('customer_id') ? int(c.req.query('customer_id'), 'customer') : undefined, sale_id: c.req.query('sale_id') ? int(c.req.query('sale_id'), 'sale') : undefined })),
);
app.post('/refunds/quote', async (c) => c.json(await refunds.quote(c.get('ctx'), await body(c))));
app.post('/refunds', async (c) => c.json(await refunds.createRefund(c.get('ctx'), await body(c)), 201));
app.post('/refunds/:id/approve', async (c) => c.json(await refunds.approveRefund(c.get('ctx'), id(c), await body(c))));
app.post('/refunds/:id/reject', async (c) => c.json(await refunds.rejectRefund(c.get('ctx'), id(c), await body(c))));
app.post('/refunds/:id/void', async (c) => c.json(await refunds.voidRefund(c.get('ctx'), id(c), await body(c))));

// Suppliers, purchases and supplier payments
app.get('/suppliers', async (c) => c.json(await suppliers.listSuppliers(c.get('ctx'), c.req.query('archived') === '1')));
app.post('/suppliers', async (c) => c.json(await suppliers.createSupplier(c.get('ctx'), await body(c)), 201));
app.get('/suppliers/:id', async (c) => c.json(await suppliers.getSupplier(c.get('ctx'), id(c))));
app.put('/suppliers/:id', async (c) => c.json(await suppliers.updateSupplier(c.get('ctx'), id(c), await body(c))));
app.get('/purchases', async (c) =>
  c.json(await suppliers.listPurchases(c.get('ctx'), { from: c.req.query('from'), to: c.req.query('to'), status: c.req.query('status'), supplier_id: c.req.query('supplier_id') ? int(c.req.query('supplier_id'), 'supplier') : undefined })),
);
app.post('/purchases', async (c) => c.json(await suppliers.createPurchase(c.get('ctx'), await body(c)), 201));
app.post('/opening-payables', async (c) => c.json(await suppliers.createOpeningPayable(c.get('ctx'), await body(c)), 201));
app.get('/purchases/:id', async (c) => {
  const ctx = c.get('ctx');
  return c.json({ ...(await suppliers.getPurchase(ctx, id(c))), payments: await suppliers.listSupplierPayments(ctx, { purchase_id: id(c) }) });
});
app.post('/purchases/:id/payments', async (c) => c.json(await suppliers.paySupplier(c.get('ctx'), id(c), await body(c)), 201));
app.post('/purchases/:id/void', async (c) => c.json(await suppliers.voidPurchase(c.get('ctx'), id(c), await body(c))));
app.get('/supplier-payments', async (c) => c.json(await suppliers.listSupplierPayments(c.get('ctx'))));
app.post('/supplier-payments/:id/void', async (c) => c.json(await suppliers.voidSupplierPayment(c.get('ctx'), id(c), await body(c))));

// Subscriptions
app.get('/subscriptions', async (c) =>
  c.json(await sales.listSubscriptions(c.get('ctx'), { status: c.req.query('status'), customer_id: c.req.query('customer_id') ? int(c.req.query('customer_id'), 'customer') : undefined })),
);
app.get('/renewals', async (c) => c.json(await sales.renewalBoard(c.get('ctx'))));
app.get('/reminders/due', async (c) => c.json(await reminders.dueReminders(c.get('ctx'))));
app.get('/reminders/last', async (c) => c.json(await reminders.lastReminders(c.get('ctx'))));
app.get('/reminders', async (c) => c.json(await reminders.listReminders(c.get('ctx'), { subscription_id: c.req.query('subscription_id') ? int(c.req.query('subscription_id'), 'subscription') : undefined })));
app.post('/reminders', async (c) => c.json(await reminders.logReminder(c.get('ctx'), await body(c)), 201));
app.post('/subscriptions/opening', async (c) => c.json(await sales.createOpeningSubscription(c.get('ctx'), await body(c)), 201));
app.put('/subscriptions/:id', async (c) => c.json(await sales.updateSubscription(c.get('ctx'), id(c), await body(c))));

// Account inventory (credentials are never listed; only revealed one at a time, owner only, logged)
app.get('/inventory', async (c) => c.json(await inventory.listAccounts(c.get('ctx'), { product_id: c.req.query('product_id') ? int(c.req.query('product_id'), 'product') : undefined, archived: c.req.query('archived') === '1' })));
app.get('/inventory/available', async (c) => c.json(await inventory.availableFor(c.get('ctx'), int(c.req.query('product_id'), 'product'), c.req.query('customer_id') ? int(c.req.query('customer_id'), 'customer') : undefined)));
app.post('/inventory', async (c) => c.json(await inventory.createAccount(c.get('ctx'), await body(c)), 201));
app.put('/inventory/:id', async (c) => c.json(await inventory.updateAccount(c.get('ctx'), id(c), await body(c))));
app.post('/inventory/:id/reveal', async (c) => c.json(await inventory.revealCredentials(c.get('ctx'), id(c))));
app.post('/account-slots/:id/release', async (c) => c.json(await inventory.releaseAssignment(c.get('ctx'), id(c), await body(c))));

// Money
app.post('/transfers', async (c) => c.json(await money.transfer(c.get('ctx'), await body(c)), 201));
app.post('/expenses', async (c) => c.json(await money.expense(c.get('ctx'), await body(c)), 201));
app.post('/income', async (c) => c.json(await money.income(c.get('ctx'), await body(c)), 201));
app.post('/owner-withdrawals', async (c) => c.json(await money.ownerMove(c.get('ctx'), await body(c), 'withdrawal'), 201));
app.post('/owner-capital', async (c) => c.json(await money.ownerMove(c.get('ctx'), await body(c), 'capital'), 201));
app.get('/dashboard', async (c) => c.json(await money.dashboard(c.get('ctx'))));

app.notFound((c) => c.json({ error: 'Not found' }, 404));

export default app;
