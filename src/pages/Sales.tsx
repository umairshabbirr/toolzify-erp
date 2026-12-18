import { IconSales } from '../icons.tsx';
import { TxList, paymentItem } from '../TxList.tsx';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { addDuration, api, fmtDate, money, toMinor, toRate } from '../api.ts';
import { Alert, Badge, Button, Card, DurationField, Field, HelpTip, Input, Modal, Page, Select, statusTone, Table, Textarea, useAction, useApi } from '../ui.tsx';
import { NewCustomerModal } from './Customers.tsx';
import { CustomerPicker } from '../CustomerPicker.tsx';
import { RefundModal, RefundsTable, WarrantyChip } from './Refunds.tsx';
import { IconRefund } from '../icons.tsx';

export function SalesList() {
  const [status, setStatus] = useState('');
  const { data, error } = useApi<any[]>(`/sales${status ? `?status=${encodeURIComponent(status)}` : ''}`, [status]);
  return (
    <Page
      title="Sales" icon={<IconSales />} accent="indigo"
      actions={
        <Link to="/sales/new" className="brand-gradient inline-flex items-center rounded-2xl px-4 py-2 text-sm font-semibold text-[#fff] shadow-lg shadow-violet-700/25 transition hover:-translate-y-0.5">
          New sale
        </Link>
      }
    >
      <Alert>{error}</Alert>
      <div className="mb-3 flex flex-wrap gap-2">
        {['', 'unpaid', 'partly paid', 'paid', 'refunded', 'void'].map((s) => (
          <button key={s} onClick={() => setStatus(s)} className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${status === s ? 'brand-gradient text-[#fff] shadow-md shadow-violet-700/25' : 'glass text-slate-700 hover:-translate-y-0.5'}`}>
            {s || 'All'}
          </button>
        ))}
      </div>
      <Card>
        <Table head={['Date', 'Sale', 'Customer', 'Items', 'Total', 'Owed', 'Status']} empty="No sales yet.">
          {(data ?? []).map((s) => (
            <tr key={s.id} className="hover:bg-slate-50">
              <td className="whitespace-nowrap px-2 py-2">{fmtDate(s.date)}</td>
              <td className="px-2 py-2">
                <Link className="text-violet-700 hover:underline" to={`/sales/${s.id}`}>
                  {s.number}
                </Link>
                {s.is_opening ? <span className="ml-2"><Badge>opening</Badge></span> : null}
              </td>
              <td className="px-2 py-2">
                {s.customer_code} {s.customer_name}
              </td>
              <td className="max-w-xs truncate px-2 py-2 text-slate-600">{s.items}</td>
              <td className="px-2 py-2 text-right">{money(s.total)}</td>
              <td className="px-2 py-2 text-right">{s.outstanding > 0 ? money(s.outstanding) : '—'}</td>
              <td className="px-2 py-2">
                <Badge tone={statusTone[s.payment_status]}>{s.payment_status}</Badge>
                {s.payment_status !== 'refunded' && s.refunded > 0 && <span className="ml-1"><Badge tone="blue">part refunded</Badge></span>}
                {s.refunds_pending > 0 && <span className="ml-1"><Badge tone="amber">refund pending</Badge></span>}
              </td>
            </tr>
          ))}
        </Table>
      </Card>
    </Page>
  );
}

interface Item {
  product_id: string;
  unit_price: string;
  qty: string;
  description: string;
  start_date: string;
  expiry_date: string;
  account_note: string;
  duration_value: string;
  duration_unit: string;
  accounts: string[]; // [0] = the account for all screens of this item: an id, '' none, 'keep' (renewal: same as before)
  profiles: string[]; // per unit: profile / screen name on the account
  warranty_days: string; // '' = no warranty
}
const blankItem = (): Item => ({ product_id: '', unit_price: '', qty: '1', description: '', start_date: '', expiry_date: '', duration_value: '', duration_unit: 'month', account_note: '', accounts: [], profiles: [], warranty_days: '' });

export function NewSale() {
  const [params] = useSearchParams();
  const nav = useNavigate();
  const customers = useApi<any[]>('/customers');
  const products = useApi<any[]>('/products');
  const accounts = useApi<any[]>('/accounts');
  const me = useApi<any>('/me');
  const renewId = params.get('renew');
  // "Renew all" passes several ids (one per screen); each screen continues its own subscription.
  const renewIds = (renewId ?? '').split(',').map(Number).filter((x) => x > 0);
  const [customerId, setCustomerId] = useState(params.get('customer') ?? '');
  const [date, setDate] = useState('');
  const [items, setItems] = useState<Item[]>([
    { ...blankItem(), product_id: params.get('product') ?? '', qty: String(Math.max(1, renewIds.length)), unit_price: params.get('price') ? String(Number(params.get('price')) / 100) : '' },
  ]);
  const [discount, setDiscount] = useState('');
  const [notes, setNotes] = useState('');
  const [pay, setPay] = useState({ account_id: '', amount: '', fx_rate: '', method_note: '' });
  const [newCustomer, setNewCustomer] = useState(false);
  const a = useAction();

  useEffect(() => {
    if (me.data && !date) setDate(me.data.today);
  }, [me.data, date]);
  const moneyAccounts = (accounts.data ?? []).filter((x) => x.kind === 'money' && x.book === 'business');
  useEffect(() => {
    if (!pay.account_id && moneyAccounts.length) {
      const ep = moneyAccounts.find((x) => /easypaisa/i.test(x.name)) ?? moneyAccounts[0];
      setPay((p) => ({ ...p, account_id: String(ep.id) }));
    }
  }, [moneyAccounts.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const productById = (id: string) => (products.data ?? []).find((p) => String(p.id) === id);
  // Items that arrive with a product (renewals, links) get that product's default duration.
  useEffect(() => {
    if (!products.data) return;
    setItems((xs) => xs.map((it) => {
      const p = it.product_id ? productById(it.product_id) : null;
      let next = it;
      if (p?.duration_value && !it.duration_value) next = { ...next, duration_value: String(p.duration_value), duration_unit: p.duration_unit };
      if (p?.warranty_days != null && it.warranty_days === '') next = { ...next, warranty_days: String(p.warranty_days) };
      return next;
    }));
  }, [products.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const subtotal = items.reduce((t, it) => t + (toMinor(it.unit_price) || 0) * (Number(it.qty) || 0), 0);
  const disc = discount ? toMinor(discount) || 0 : 0;
  const total = subtotal - disc;
  const payAccount = moneyAccounts.find((x) => String(x.id) === pay.account_id);

  const setItem = (i: number, patch: Partial<Item>) => setItems(items.map((it, j) => (j === i ? { ...it, ...patch } : it)));

  const submit = () =>
    a.run(async () => {
      if (!customerId) throw new Error('Choose a customer');
      const body: any = {
        customer_id: Number(customerId),
        date,
        discount: disc,
        notes,
        ...(renewIds.length > 1 ? { renew_from_subscription_ids: renewIds } : { renew_from_subscription_id: renewIds[0] || undefined }),
        items: items.map((it) => {
          const price = toMinor(it.unit_price);
          if (isNaN(price)) throw new Error('Check the prices');
          return {
            product_id: it.product_id ? Number(it.product_id) : undefined,
            description: it.description || undefined,
            qty: Number(it.qty) || 1,
            unit_price: price,
            start_date: it.start_date || undefined,
            duration_value: it.duration_value ? Number(it.duration_value) : undefined,
            duration_unit: it.duration_value ? it.duration_unit : undefined,
            account_note: it.account_note || undefined,
            ...(productById(it.product_id)?.accounts_total > 0
              ? (() => {
                  const n = Math.max(1, Number(it.qty) || 1);
                  const v = itemAccount(it, !!renewId);
                  const spec = v === 'auto' || v === 'keep' ? v : v ? Number(v) : null;
                  return {
                    accounts: Array.from({ length: n }, () => spec),
                    profile_names: Array.from({ length: n }, (_, k) => (spec !== null ? it.profiles[k]?.trim() || undefined : undefined)),
                  };
                })()
              : { accounts: Array.from({ length: Math.max(1, Number(it.qty) || 1) }, () => null) }),
            warranty_days: it.warranty_days.trim() === '' ? null : (() => {
              const w = Number(it.warranty_days);
              if (!Number.isInteger(w) || w < 0) throw new Error('Warranty must be a whole number of days');
              return w;
            })(),
          };
        }),
      };
      {
        const usd = payAccount?.currency === 'USD';
        const amount = pay.amount.trim() ? toMinor(pay.amount) : usd ? NaN : total;
        if (isNaN(amount)) throw new Error(usd ? 'Enter the amount received in USD (0 if nothing was paid yet)' : 'Enter a valid amount received');
        if (amount < 0) throw new Error('Amount received can\'t be negative');
        if (!usd && amount > total) throw new Error(`Amount received is more than the total (${money(total)})`);
        if (amount > 0) {
          if (!pay.account_id) throw new Error('Choose the account the money was received in');
          body.payment = {
            account_id: Number(pay.account_id),
            amount,
            fx_rate: usd ? toRate(pay.fx_rate) : undefined,
            method_note: pay.method_note || undefined,
            date,
          };
        }
      }
      const r = await api('/sales', { body });
      nav(`/sales/${r.id}`);
    });

  return (
    <Page title={renewIds.length > 1 ? `Renew ${renewIds.length} screens` : renewId ? 'Renew subscription' : 'New sale'} icon={<IconSales />} accent="indigo">
      <Alert>{a.error}</Alert>
      {renewId && <Alert tone="info">{renewIds.length > 1 ? `Renewing ${renewIds.length} screens. Each starts after its old expiry.` : 'Renewal: the new period starts after the old expiry.'}<HelpTip>Or today, if it already lapsed. Keep Qty at {Math.max(1, renewIds.length)} so every screen is renewed.</HelpTip></Alert>}
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card title="Customer">
            <CustomerPicker customers={customers.data} value={customerId} onChange={setCustomerId} />
            <Button kind="ghost" className="mt-2" onClick={() => setNewCustomer(true)}>
              + New customer
            </Button>
          </Card>
          <Card title="Products">
            <div className="space-y-4">
              {items.map((it, i) => {
                const p = productById(it.product_id);
                return (
                  <div key={i} className="rounded-lg border border-slate-200 p-3">
                    <div className="grid gap-3 md:grid-cols-6">
                      <Field label="Product" className="md:col-span-3">
                        <Select
                          value={it.product_id}
                          onChange={(e) => {
                            const np = productById(e.target.value);
                            setItem(i, { product_id: e.target.value, unit_price: np ? String(np.default_price / 100) : it.unit_price, accounts: [], profiles: [], duration_value: np?.duration_value ? String(np.duration_value) : '', duration_unit: np?.duration_unit ?? 'month', warranty_days: np?.warranty_days != null ? String(np.warranty_days) : '' });
                          }}
                        >
                          <option value="">Choose… (or type a description)</option>
                          {(products.data ?? []).map((x) => (
                            <option key={x.id} value={x.id}>
                              {x.name}
                            </option>
                          ))}
                        </Select>
                      </Field>
                      <Field label="Price (Rs)" className="md:col-span-2">
                        <Input inputMode="decimal" value={it.unit_price} onChange={(e) => setItem(i, { unit_price: e.target.value })} />
                      </Field>
                      <Field label="Qty">
                        <Input inputMode="numeric" value={it.qty} onChange={(e) => setItem(i, { qty: e.target.value })} />
                      </Field>
                      {!it.product_id && (
                        <Field label="Description" className="md:col-span-6">
                          <Input value={it.description} onChange={(e) => setItem(i, { description: e.target.value })} placeholder="What was sold" />
                        </Field>
                      )}
                      {p && p.type !== 'subscription' && (
                        <WarrantyField className="md:col-span-2" value={it.warranty_days} start={date} onChange={(v) => setItem(i, { warranty_days: v })} />
                      )}
                      {p?.type === 'subscription' && (
                        <>
                          <DurationField
                            className="md:col-span-2"
                            value={it.duration_value}
                            unit={it.duration_unit}
                            start={renewId ? '' : date}
                            fallback={renewId ? 'Counted from the day after the old expiry' : undefined}
                            onChange={(v, u) => setItem(i, { duration_value: v, duration_unit: u })}
                          />
                          <WarrantyField className="md:col-span-2" value={it.warranty_days} start={renewId ? '' : date} onChange={(v) => setItem(i, { warranty_days: v })} />
                          {!p.accounts_total && (
                            <Field label="Account / screen" className="md:col-span-2">
                              <Input value={it.account_note} onChange={(e) => setItem(i, { account_note: e.target.value })} placeholder="e.g. S3" />
                            </Field>
                          )}
                        </>
                      )}
                      {p?.accounts_total > 0 && (
                        <AccountChooser
                          productId={p.id}
                          customerId={customerId}
                          renewal={!!renewId}
                          item={it}
                          onChange={(accounts, profiles) => setItem(i, { accounts, profiles })}
                        />
                      )}
                    </div>
                    {items.length > 1 && (
                      <Button kind="ghost" className="mt-2 text-rose-700" onClick={() => setItems(items.filter((_, j) => j !== i))}>
                        Remove
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>
            <Button kind="ghost" className="mt-2" onClick={() => setItems([...items, blankItem()])}>
              + Add product
            </Button>
          </Card>
        </div>
        <div className="space-y-4">
          <Card title="Sale">
            <div className="space-y-3">
              <Field label="Date">
                <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
              </Field>
              <Field label="Discount (Rs)">
                <Input inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value)} placeholder="0" />
              </Field>
              <Field label="Notes">
                <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
              </Field>
              <div className="flex justify-between border-t border-slate-100 pt-3 text-sm">
                <span>Total</span>
                <span className="text-lg font-semibold">{money(total)}</span>
              </div>
            </div>
          </Card>
          <Card title="Payment received now">
            <div className="space-y-3">
              <Field label="Received in">
                <Select value={pay.account_id} onChange={(e) => setPay({ ...pay, account_id: e.target.value })}>
                  {moneyAccounts.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name} ({x.currency})
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={`Amount Received (${payAccount?.currency ?? 'PKR'})`}>
                <Input
                  inputMode="decimal"
                  value={pay.amount}
                  onChange={(e) => setPay({ ...pay, amount: e.target.value })}
                  placeholder={payAccount?.currency === 'USD' ? 'Amount in USD' : `${(total / 100).toLocaleString('en-US')} (full payment)`}
                />
              </Field>
              {payAccount?.currency === 'USD' && (
                <Field label="Rate (PKR per 1 USD)">
                  <Input inputMode="decimal" value={pay.fx_rate} onChange={(e) => setPay({ ...pay, fx_rate: e.target.value })} />
                </Field>
              )}
              <PaySummary total={total} amount={pay.amount} usd={payAccount?.currency === 'USD'} />
              {(pay.amount.trim() === '' || toMinorSafe(pay.amount) > 0) && (
                <Field label="Reference (optional)">
                  <Input value={pay.method_note} onChange={(e) => setPay({ ...pay, method_note: e.target.value })} placeholder="Transaction ID" />
                </Field>
              )}
            </div>
          </Card>
          <Button className="w-full py-3" disabled={a.busy || !moneyAccounts.length} onClick={submit}>
            {a.busy ? 'Saving…' : 'Save sale'}
          </Button>
          {!moneyAccounts.length && accounts.data && <p className="text-xs text-rose-700">Add a business money account in Setup first.</p>}
        </div>
      </div>
      <NewCustomerModal
        open={newCustomer}
        onClose={() => setNewCustomer(false)}
        onCreated={(c) => {
          customers.reload();
          setCustomerId(String(c.id));
        }}
      />
    </Page>
  );
}

export function SaleDetail() {
  const { id } = useParams();
  const sale = useApi<any>(`/sales/${id}`, [id]);
  const accounts = useApi<any[]>('/accounts');
  const [payOpen, setPayOpen] = useState(false);
  const [voidTarget, setVoidTarget] = useState<{ kind: 'sale' | 'payment'; id: number } | null>(null);
  const [refundItem, setRefundItem] = useState<number | null | undefined>(undefined);
  const s = sale.data;
  const canRefund = s && !s.voided_at && !s.is_opening && s.total > 0 && s.refunded < s.total;
  return (
    <Page
      title={s ? `Sale ${s.number}` : 'Sale'}
      icon={<IconSales />}
      accent="indigo"
      actions={
        s &&
        !s.voided_at && (
          <>
            {s.outstanding > 0 && <Button onClick={() => setPayOpen(true)}>Record payment</Button>}
            {canRefund && (
              <Button kind="secondary" onClick={() => setRefundItem(null)}>
                <IconRefund /> Refund
              </Button>
            )}
            <Button kind="danger" onClick={() => setVoidTarget({ kind: 'sale', id: s.id })}>
              Void sale
            </Button>
          </>
        )
      }
    >
      <Alert>{sale.error}</Alert>
      {s && (
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="space-y-4 lg:col-span-2">
            {s.voided_at && <Alert>Voided: {s.void_reason}</Alert>}
            <Card title="Items">
              <Table head={[...(s.subscriptions.length ? ['Item', 'Expires', 'Remaining', 'Qty', 'Price', 'Total'] : ['Item', 'Qty', 'Price', 'Total']), '']}>
                {itemsWithSubs(s).map(({ it, sub }) => (
                  <tr key={it.id}>
                    <td className="px-2 py-2.5">
                      <div className="font-medium text-slate-900">{it.description}</div>
                      {it.warranty_days != null && <div className="-ml-2 mt-1"><WarrantyChip days={it.warranty_days} start={sub?.start_date ?? s.date} /></div>}
                      {(it.account_code || sub?.account_note) && (
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          {it.account_code && (
                            <Link to={`/inventory?product=${it.product_id}`} className="inline-flex items-center gap-1 rounded-lg bg-indigo-500/10 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-indigo-700">
                              {it.account_code}{it.slot_no ? ` · screen ${it.slot_no}` : ''}{it.profile_name ? ` · ${it.profile_name}` : ''}
                            </Link>
                          )}
                          {sub?.account_note && <span className="text-xs text-slate-500">{sub.account_note}</span>}
                        </div>
                      )}
                    </td>
                    {s.subscriptions.length > 0 && (
                      <>
                        <td className="px-2 py-2">{sub ? fmtDate(sub.expiry_date) : <span className="text-slate-400">—</span>}</td>
                        <td className="px-2 py-2">{sub ? <Remaining sub={sub} /> : <span className="text-slate-400">—</span>}</td>
                      </>
                    )}
                    <td className="px-2 py-2 text-center">{it.qty}</td>
                    <td className="px-2 py-2 text-right">{money(it.unit_price)}</td>
                    <td className="px-2 py-2 text-right">{money(it.line_total)}</td>
                    <td className="px-2 py-2 text-right">
                      {canRefund && it.line_total > 0 && (
                        <button className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 hover:text-rose-700" onClick={() => setRefundItem(it.id)}>
                          <IconRefund size={14} /> Refund
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </Table>
              <div className="mt-3 space-y-1 text-right text-sm">
                {s.discount > 0 && <div>Discount: −{money(s.discount)}</div>}
                <div className="text-base font-semibold">Total: {money(s.total)}</div>
              </div>
            </Card>
            <Card title="Payments">
              <TxList items={s.payments.map((p: any) => paymentItem(p, { onVoid: (x) => setVoidTarget({ kind: 'payment', id: x.id }) }))} empty="No payments yet." />
            </Card>
            {s.refunds.length > 0 && (
              <Card title="Refunds">
                <RefundsTable rows={s.refunds.map((r: any) => ({ ...r, sale_number: null }))} onChanged={sale.reload} />
              </Card>
            )}
          </div>
          <Card title="Summary">
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between"><dt>Customer</dt><dd><Link className="text-violet-700 hover:underline" to={`/customers/${s.customer.id}`}>{s.customer.code} {s.customer.name}</Link></dd></div>
              <div className="flex justify-between"><dt>Date</dt><dd>{fmtDate(s.date)}</dd></div>
              <div className="flex justify-between"><dt>Total</dt><dd>{money(s.total)}</dd></div>
              <div className="flex justify-between"><dt>Paid</dt><dd className="text-emerald-700">{money(s.paid)}</dd></div>
              {s.refunded > 0 && (
                <div className="flex justify-between"><dt>Refunded</dt><dd className="text-sky-700">−{money(s.refunded)}</dd></div>
              )}
              {s.refunded > 0 && s.credited > 0 && (
                <div className="flex justify-between text-xs text-slate-500"><dt>Taken off their balance</dt><dd>{money(s.credited)}</dd></div>
              )}
              <div className="flex justify-between font-semibold"><dt>Still owed</dt><dd className={s.outstanding > 0 ? 'text-rose-700' : ''}>{money(s.outstanding)}</dd></div>
              {s.notes && <div className="border-t border-slate-100 pt-2 text-slate-600">{s.notes}</div>}
            </dl>
          </Card>
        </div>
      )}
      {s && <PaymentModal open={payOpen} onClose={() => setPayOpen(false)} sale={s} accounts={accounts.data ?? []} onDone={sale.reload} />}
      <VoidModal target={voidTarget} onClose={() => setVoidTarget(null)} onDone={sale.reload} />
      {s && <RefundModal open={refundItem !== undefined} onClose={() => setRefundItem(undefined)} sale={s} itemId={refundItem} onDone={sale.reload} />}
    </Page>
  );
}

export function PaymentModal({ open, onClose, sale, accounts, onDone }: { open: boolean; onClose: () => void; sale: any; accounts: any[]; onDone: () => void }) {
  const moneyAccounts = accounts.filter((x) => x.kind === 'money' && x.book === 'business');
  const [f, setF] = useState<any>({ account_id: '', amount: '', fx_rate: '', date: '', method_note: '' });
  const a = useAction();
  const acc = moneyAccounts.find((x) => String(x.id) === String(f.account_id)) ?? moneyAccounts.find((x) => /easypaisa/i.test(x.name)) ?? moneyAccounts[0];
  return (
    <Modal open={open} onClose={onClose} title={`Payment for ${sale.number}`}>
      <p className="mb-3 text-sm text-slate-600">Still owed: <b>{money(sale.outstanding)}</b></p>
      <Alert>{a.error}</Alert>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Received in" className="col-span-2">
          <Select value={acc ? String(acc.id) : ''} onChange={(e) => setF({ ...f, account_id: e.target.value })}>
            {moneyAccounts.map((x) => (
              <option key={x.id} value={x.id}>{x.name} ({x.currency})</option>
            ))}
          </Select>
        </Field>
        <Field label={`Amount (${acc?.currency ?? 'PKR'})`}>
          <Input inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} placeholder={acc?.currency === 'USD' ? '' : String(sale.outstanding / 100)} autoFocus />
        </Field>
        <Field label="Date" hint="Blank = today"><Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        {acc?.currency === 'USD' && (
          <Field label="Rate (PKR per 1 USD)"><Input inputMode="decimal" value={f.fx_rate} onChange={(e) => setF({ ...f, fx_rate: e.target.value })} /></Field>
        )}
        <Field label="Reference (optional)" className="col-span-2"><Input value={f.method_note} onChange={(e) => setF({ ...f, method_note: e.target.value })} /></Field>
      </div>
      <div className="mt-4 flex justify-end">
        <Button
          disabled={a.busy}
          onClick={() =>
            a.run(async () => {
              const amount = f.amount ? toMinor(f.amount) : acc?.currency === 'USD' ? NaN : sale.outstanding;
              if (isNaN(amount)) throw new Error('Enter the amount');
              await api(`/sales/${sale.id}/payments`, {
                body: { account_id: acc?.id, amount, fx_rate: acc?.currency === 'USD' ? toRate(f.fx_rate) : undefined, date: f.date || undefined, method_note: f.method_note || undefined },
              });
              setF({ account_id: '', amount: '', fx_rate: '', date: '', method_note: '' });
              onClose();
              onDone();
            })
          }
        >
          Save payment
        </Button>
      </div>
    </Modal>
  );
}

function VoidModal({ target, onClose, onDone }: { target: { kind: 'sale' | 'payment'; id: number } | null; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const a = useAction();
  return (
    <Modal open={!!target} onClose={onClose} title={target?.kind === 'sale' ? 'Void this sale' : 'Void this payment'}>
      <p className="mb-3 text-sm text-slate-600">
        {target?.kind === 'payment' ? 'Only for a payment entered by mistake. To give money back, use Refund.' : 'Cancels this sale.'}
        <HelpTip>Nothing is deleted. A cancelling entry is added, and both stay in the history.</HelpTip>
      </p>
      <Alert>{a.error}</Alert>
      <Field label="Reason"><Input value={reason} onChange={(e) => setReason(e.target.value)} autoFocus /></Field>
      <div className="mt-4 flex justify-end gap-2">
        <Button kind="secondary" onClick={onClose}>Back</Button>
        <Button
          kind="danger"
          disabled={a.busy}
          onClick={() =>
            a.run(async () => {
              await api(`/${target!.kind === 'sale' ? 'sales' : 'payments'}/${target!.id}/void`, { body: { reason } });
              setReason('');
              onClose();
              onDone();
            })
          }
        >
          Void
        </Button>
      </div>
    </Modal>
  );
}

/** The account for an item: one choice for all its screens ('keep' = a renewal stays on its account, '' = none). */
function itemAccount(it: Item, renewal: boolean): string {
  return it.accounts[0] ?? (renewal ? 'keep' : 'auto');
}

/**
 * Netflix-style assignment: tap the account (email + screens left), type the screen name(s), save.
 * Qty 2 = two screens on the same account. Screen names may repeat; more than 2 uses of one name shows a warning.
 */
function AccountChooser({ productId, customerId, renewal, item, onChange }: { productId: number; customerId: string; renewal: boolean; item: Item; onChange: (accounts: string[], profiles: string[]) => void }) {
  const list = useApi<any[]>(`/inventory/available?product_id=${productId}${customerId ? `&customer_id=${customerId}` : ''}`, [productId, customerId]);
  const accounts = list.data ?? [];
  const n = Math.min(100, Math.max(1, Number(item.qty) || 1));
  const choice = item.accounts[0];
  const profiles = Array.from({ length: n }, (_, k) => item.profiles[k] ?? '');
  // Start on the fullest account that still fits every screen, so a sale can be saved right away.
  useEffect(() => {
    if (choice !== undefined || !list.data) return;
    const fits = accounts.filter((a) => a.free >= n).sort((x, y) => x.free - y.free || x.code.localeCompare(y.code));
    onChange([renewal ? 'keep' : fits[0] ? String(fits[0].id) : ''], profiles);
  }, [list.data, choice]); // eslint-disable-line react-hooks/exhaustive-deps
  const chosen = accounts.find((a) => String(a.id) === choice);
  const inUse: string[] = chosen ? chosen.assignments.map((x: any) => x.profile_name).filter(Boolean) : [];
  // The same screen name may be reused; only warn when one would be used more than 2 times on this account.
  const uses = (v: string) => {
    const k = v.trim().toLowerCase();
    return k ? inUse.filter((u) => u.toLowerCase() === k).length + profiles.filter((p) => p.trim().toLowerCase() === k).length : 0;
  };
  const clash = (v: string) => uses(v) > 2;
  const overused = [...new Set(profiles.filter(clash).map((p) => p.trim()))];
  const pick = (v: string) => onChange([v], profiles);
  const setProfile = (k: number, v: string) => {
    const p = [...profiles];
    p[k] = v;
    onChange([choice ?? ''], p);
  };
  const tooFew = chosen && chosen.free < n;
  const card = (active: boolean, disabled = false) =>
    `flex w-full min-w-0 items-center gap-3 rounded-2xl border px-3 py-2.5 text-left transition ${
      active ? 'border-violet-400 bg-violet-500/10 ring-2 ring-violet-400/30' : 'border-slate-200/70 bg-white/55 hover:border-violet-200 hover:bg-white/80'
    } ${disabled ? 'cursor-not-allowed opacity-45' : ''}`;
  return (
    <div className="rounded-2xl border border-indigo-200/60 bg-indigo-500/[0.04] p-3 md:col-span-6">
      <div className="mb-2 text-[13px] font-semibold text-slate-700">Account</div>
      {!list.data ? (
        <div className="h-14 animate-pulse rounded-2xl bg-slate-200/50" />
      ) : (
        <div className="grid gap-2 sm:grid-cols-2">
          {renewal && (
            <button type="button" className={card(choice === 'keep')} onClick={() => pick('keep')}>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-slate-800">Same account as before</span>
                <span className="block text-xs text-slate-500">{n > 1 ? "Keeps their screens" : "Keeps their screen"}</span>
              </span>
            </button>
          )}
          {accounts.map((a) => {
            const full = a.free <= 0;
            return (
              <button type="button" key={a.id} disabled={full} className={card(choice === String(a.id), full)} onClick={() => pick(String(a.id))}>
                <span className="min-w-0 flex-1">
                  <span className="block break-all text-sm font-semibold leading-snug text-slate-800">{a.login}</span>
                  <span className="block truncate text-xs text-slate-500">{a.code}{a.expiry_date ? ` · until ${fmtDate(a.expiry_date)}` : ''}</span>
                </span>
                <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${full ? 'bg-slate-200/70 text-slate-500' : a.free >= n ? 'bg-emerald-500/12 text-emerald-700' : 'bg-amber-500/15 text-amber-700'}`}>
                  {full ? 'Full' : `${a.free} of ${a.slots} free`}
                </span>
              </button>
            );
          })}
          {accounts.length === 0 && (
            <p className="text-xs text-slate-500 sm:col-span-2">
              No account has a free screen. <Link to={`/inventory?product=${productId}&add=1`} className="font-semibold text-violet-700 underline">Add an account</Link>
            </p>
          )}
        </div>
      )}

      {choice && (
        <div className="mt-3">
          <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-x-3 text-[13px]">
            <span className="font-semibold text-slate-700">{n > 1 ? `Screen names (${n})` : 'Screen name'}</span>
            {inUse.length > 0 && <span className="text-xs text-slate-500">In use: {inUse.join(', ')}</span>}
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {profiles.map((v, k) => (
              <Input
                key={k}
                value={v}
                onChange={(e) => setProfile(k, e.target.value)}
                placeholder={`e.g. S${k + 1}`}
                aria-label={`Screen name ${k + 1}`}
                className={clash(v) ? '!border-amber-400 !ring-amber-300/40' : ''}
              />
            ))}
          </div>
          {overused.length > 0 && (
            <p className="mt-1.5 rounded-lg bg-amber-500/10 px-2.5 py-1.5 text-xs font-medium text-amber-800 dark:text-amber-300">
              ⚠ {overused.map((p) => `${p} would be used ${uses(p)} times`).join(', ')} on this account. You can still save.
            </p>
          )}
          {tooFew && (
            <p className="mt-1.5 text-xs font-medium text-rose-700">
              This account has {chosen.free} free screen{chosen.free === 1 ? '' : 's'}, but the quantity is {n}. Pick another account or lower the quantity.
            </p>
          )}
        </div>
      )}
      <button type="button" className="mt-2.5 text-xs font-semibold text-slate-500 hover:text-slate-800" onClick={() => pick(choice === '' ? (renewal ? 'keep' : String(accounts.find((a) => a.free >= n)?.id ?? '')) : '')}>
        {choice === '' ? 'Choose an account' : 'Sell without an account'}
      </button>
    </div>
  );
}

function toMinorSafe(v: string): number {
  try {
    const n = toMinor(v);
    return isNaN(n) ? NaN : n;
  } catch {
    return NaN;
  }
}

/** Live line under Amount Received: what will be recorded and what stays owed. */
function PaySummary({ total, amount, usd }: { total: number; amount: string; usd: boolean }) {
  if (total <= 0) return null;
  const blank = amount.trim() === '';
  if (usd) {
    if (blank) return <p className="text-xs text-slate-500">Enter the USD received, or 0 if unpaid. The rest stays owed.</p>;
    if (toMinorSafe(amount) === 0) return <SummaryLine tone="amber" text={`Unpaid. ${money(total)} stays owed.`} />;
    return <p className="text-xs text-slate-500">Converted at the rate above. The rest stays owed.</p>;
  }
  const paid = blank ? total : toMinorSafe(amount);
  if (isNaN(paid) || paid < 0) return <SummaryLine tone="rose" text="Enter a valid amount." />;
  if (paid > total) return <SummaryLine tone="rose" text={`That's more than the total of ${money(total)}.`} />;
  if (paid === total) return <SummaryLine tone="emerald" text={blank ? `Paid in full: ${money(total)}. Enter 0 if unpaid.` : 'Fully paid.'} />;
  if (paid === 0) return <SummaryLine tone="amber" text={`Unpaid. ${money(total)} stays owed.`} />;
  return <SummaryLine tone="amber" text={`Part paid. ${money(total - paid)} stays owed.`} />;
}

function SummaryLine({ tone, text }: { tone: 'emerald' | 'amber' | 'rose'; text: string }) {
  const cls = {
    emerald: 'border-emerald-200/70 bg-emerald-50/70 text-emerald-800 dark:border-emerald-400/20 dark:bg-emerald-400/10 dark:text-emerald-300',
    amber: 'border-amber-200/70 bg-amber-50/70 text-amber-800 dark:border-amber-400/20 dark:bg-amber-400/10 dark:text-amber-300',
    rose: 'border-rose-200/70 bg-rose-50/70 text-rose-800 dark:border-rose-400/20 dark:bg-rose-400/10 dark:text-rose-300',
  }[tone];
  return <p className={`rounded-xl border px-3 py-2 text-xs ${cls}`}>{text}</p>;
}

/** Warranty days for one sale item, with the date it runs to. Blank = no warranty. */
function WarrantyField({ value, onChange, start, className = '' }: { value: string; onChange: (v: string) => void; start: string; className?: string }) {
  const n = Number(value);
  const ok = value.trim() !== '' && Number.isInteger(n) && n > 0;
  return (
    <Field
      label="Warranty (days)" help="Days the account is covered for a refund. Blank = no warranty."
      className={className}
      hint={ok && start ? <span className="font-medium text-violet-700">Until {fmtDate(addDuration(start, n, 'day'))}</span> : undefined}
    >
      <Input type="number" min={0} inputMode="numeric" value={value} onChange={(e) => onChange(e.target.value)} placeholder="None" />
    </Field>
  );
}

/** Pairs each sale line with the subscription it created (same product, in order). */
function itemsWithSubs(s: any): { it: any; sub: any | null }[] {
  const left = [...(s.subscriptions ?? [])];
  return s.items.map((it: any) => {
    let i = left.findIndex((x) => x.sale_item_id === it.id);
    if (i < 0 && it.product_id != null) i = left.findIndex((x) => !x.sale_item_id && x.product_id === it.product_id);
    return { it, sub: i >= 0 ? left.splice(i, 1)[0] : null };
  });
}

/** Days from today (local date) to the expiry: "21 days left", "Expires today", "Expired 3 days ago". */
function Remaining({ sub }: { sub: any }) {
  if (sub.final_status === 'renewed') return <Badge tone="violet">Renewed</Badge>;
  if (sub.final_status === 'cancelled') return /^Refunded/.test(sub.cancel_reason ?? '') ? <Badge tone="blue">Refunded</Badge> : <Badge>Cancelled</Badge>;
  const now = new Date();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const [y, m, d] = String(sub.expiry_date).split('-').map(Number);
  const days = Math.round((Date.UTC(y, m - 1, d) - today) / 86400000);
  if (days < 0) return <Badge tone="red">Expired {-days} day{days === -1 ? '' : 's'} ago</Badge>;
  if (days === 0) return <Badge tone="amber">Expires today</Badge>;
  return <Badge tone={days <= 7 ? 'amber' : 'green'}>{days} day{days === 1 ? '' : 's'} left</Badge>;
}
