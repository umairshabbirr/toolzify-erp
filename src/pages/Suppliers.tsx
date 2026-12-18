// Suppliers: who you buy accounts from, what each purchase cost, and what you still owe them.
import { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { IconArrowLeft, IconTruck, IconWhatsapp } from '../icons.tsx';
import { api, fmtDate, money, toMinor, toRate, waLink } from '../api.ts';
import { Alert, Button, Card, Field, HelpTip, Input, Modal, Page, Select, Stat, Table, Textarea, useAction, useApi } from '../ui.tsx';
import { TxList, purchaseItem, supplierPaymentItem, type TxItem } from '../TxList.tsx';

const todayPk = () => new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10);

type Target = { kind: 'purchase' | 'supplier-payment'; id: number; label: string } | null;

function useBusinessMoney() {
  const accounts = useApi<any[]>('/accounts');
  return useMemo(() => (accounts.data ?? []).filter((a) => a.kind === 'money' && a.book === 'business' && !a.archived_at), [accounts.data]);
}

// ---------------- List page ----------------

export function SuppliersList() {
  const suppliers = useApi<any[]>('/suppliers');
  const purchases = useApi<any[]>('/purchases');
  const payments = useApi<any[]>('/supplier-payments');
  const [params, setParams] = useSearchParams();
  const [filter, setFilter] = useState<'all' | 'unpaid'>('all');
  const [adding, setAdding] = useState(false);
  const [buying, setBuying] = useState<number | 'new' | null>(null);
  const [paying, setPaying] = useState<any>(null);
  const [voiding, setVoiding] = useState<Target>(null);
  const reload = () => { suppliers.reload(); purchases.reload(); payments.reload(); };

  // A link from Money ("Open purchase") opens that purchase's pay dialog when it is still owed.
  useEffect(() => {
    const id = Number(params.get('purchase'));
    if (!id || !purchases.data) return;
    const p = purchases.data.find((x) => x.id === id);
    if (p && !p.voided_at && p.due > 0) setPaying(p);
    params.delete('purchase');
    setParams(params, { replace: true });
  }, [purchases.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const owed = (suppliers.data ?? []).reduce((t, s) => t + s.owed, 0);
  const month = todayPk().slice(0, 7);
  const monthBought = (purchases.data ?? []).filter((p) => !p.voided_at && !p.is_opening && p.date.startsWith(month)).reduce((t, p) => t + p.total, 0);
  const unpaidCount = (purchases.data ?? []).filter((p) => p.due > 0).length;

  const items: TxItem[] | null =
    purchases.data && payments.data
      ? [
          ...purchases.data.filter((p) => filter === 'all' || p.due > 0).map((p) => purchaseItem(p, { showSupplier: true, onPay: setPaying, onVoid: (x) => setVoiding({ kind: 'purchase', id: x.id, label: x.number }) })),
          ...(filter === 'all' ? payments.data.map((p) => supplierPaymentItem(p, { onVoid: (x) => setVoiding({ kind: 'supplier-payment', id: x.id, label: x.number }) })) : []),
        ]
      : null;

  return (
    <Page
      title="Suppliers"
      subtitle="What you bought and what you still owe"
      icon={<IconTruck />}
      accent="amber"
      actions={
        <>
          <Button kind="secondary" onClick={() => setAdding(true)}>+ Supplier</Button>
          <Button onClick={() => setBuying('new')} disabled={!suppliers.data?.length}>+ Purchase</Button>
        </>
      }
    >
      <Alert>{suppliers.error ?? purchases.error ?? payments.error}</Alert>
      <div className="mb-5 grid gap-4 sm:grid-cols-3">
        <Stat label="You owe suppliers" value={money(owed)} tone={owed > 0 ? 'warn' : 'default'} hint={unpaidCount ? `${unpaidCount} unpaid purchase${unpaidCount === 1 ? '' : 's'}` : 'All paid'} />
        <Stat label="Bought this month" value={money(monthBought)} hint="Business cost, paid or not" />
        <Stat label="Suppliers" value={suppliers.data?.length ?? '…'} />
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <Card title="Suppliers">
          {suppliers.data && suppliers.data.length === 0 ? (
            <div className="py-8 text-center text-sm text-slate-500">
              No suppliers yet. <button className="font-semibold text-violet-700 hover:underline" onClick={() => setAdding(true)}>Add your first supplier</button>
            </div>
          ) : (
            <Table head={['Supplier', 'Owed', 'Last purchase']}>
              {(suppliers.data ?? []).map((s) => (
                <tr key={s.id}>
                  <td className="px-2 py-2.5">
                    <Link to={`/suppliers/${s.id}`} className="font-medium text-slate-800 hover:text-violet-700">{s.name}</Link>
                    <div className="text-xs text-slate-500">{s.purchases} purchase{s.purchases === 1 ? '' : 's'}</div>
                  </td>
                  <td className={`px-2 py-2.5 text-right font-semibold ${s.owed > 0 ? 'text-amber-700' : 'text-slate-500'}`}>{money(s.owed)}</td>
                  <td className="px-2 py-2.5 text-right text-slate-500">{s.last_purchase ? fmtDate(s.last_purchase) : '—'}</td>
                </tr>
              ))}
            </Table>
          )}
        </Card>

        <Card
          title="Purchases and payments"
          actions={
            <div className="flex gap-1 rounded-2xl bg-slate-100/70 p-1">
              {(['all', 'unpaid'] as const).map((k) => (
                <button key={k} onClick={() => setFilter(k)} className={`rounded-xl px-3 py-1 text-xs font-semibold transition ${filter === k ? 'bg-white text-violet-700 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>
                  {k === 'all' ? 'All' : 'Unpaid'}
                </button>
              ))}
            </div>
          }
        >
          <TxList items={items} empty={filter === 'unpaid' ? 'Nothing owed. 🎉' : 'No purchases yet.'} />
        </Card>
      </div>

      <SupplierModal open={adding} onClose={() => setAdding(false)} onDone={reload} />
      <PurchaseModal open={buying !== null} supplierId={typeof buying === 'number' ? buying : undefined} suppliers={suppliers.data ?? []} onClose={() => setBuying(null)} onDone={reload} />
      <PayModal purchase={paying} onClose={() => setPaying(null)} onDone={reload} />
      <VoidModal target={voiding} onClose={() => setVoiding(null)} onDone={reload} />
    </Page>
  );
}

// ---------------- One supplier ----------------

export function SupplierDetail() {
  const { id } = useParams();
  const d = useApi<any>(`/suppliers/${id}`, [id]);
  const [editing, setEditing] = useState(false);
  const [buying, setBuying] = useState(false);
  const [opening, setOpening] = useState(false);
  const [paying, setPaying] = useState<any>(null);
  const [voiding, setVoiding] = useState<Target>(null);
  const s = d.data;
  const items = s
    ? [
        ...s.purchases.map((p: any) => purchaseItem(p, { onPay: setPaying, onVoid: (x) => setVoiding({ kind: 'purchase', id: x.id, label: x.number }) })),
        ...s.payments.map((p: any) => supplierPaymentItem(p, { onVoid: (x) => setVoiding({ kind: 'supplier-payment', id: x.id, label: x.number }) })),
      ]
    : null;
  const wa = s ? waLink(s.whatsapp ?? s.phone, '') : null;
  return (
    <Page
      title={s?.name ?? 'Supplier'}
      subtitle={<Link to="/suppliers" className="inline-flex items-center gap-1 hover:text-violet-700"><IconArrowLeft size={14} /> All suppliers</Link>}
      icon={<IconTruck />}
      accent="amber"
      actions={
        s && (
          <>
            <Button kind="secondary" onClick={() => setEditing(true)}>Edit</Button>
            <Button onClick={() => setBuying(true)} disabled={!!s.archived_at}>+ Purchase</Button>
          </>
        )
      }
    >
      <Alert>{d.error}</Alert>
      {s && (
        <>
          <div className="mb-5 grid gap-4 sm:grid-cols-3">
            <Stat label="You owe" value={money(s.owed)} tone={s.owed > 0 ? 'warn' : 'default'} />
            <Stat label="Bought since go-live" value={money(s.purchases.filter((p: any) => !p.voided_at && !p.is_opening).reduce((t: number, p: any) => t + p.total, 0))} />
            <Stat
              label="Contact"
              value={<span className="text-base">{s.whatsapp ?? s.phone ?? '—'}</span>}
              hint={wa ? <a href={wa} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-emerald-600"><IconWhatsapp size={14} /> WhatsApp</a> : s.notes}
            />
          </div>
          <Card title="History" actions={<Button kind="ghost" onClick={() => setOpening(true)}>+ Owed from before go-live</Button>}>
            <TxList items={items} empty="No purchases from this supplier yet." />
          </Card>
        </>
      )}
      {s && <SupplierModal open={editing} supplier={s} onClose={() => setEditing(false)} onDone={d.reload} />}
      {s && <PurchaseModal open={buying} supplierId={s.id} suppliers={[s]} onClose={() => setBuying(false)} onDone={d.reload} />}
      {s && <OpeningPayableModal open={opening} supplier={s} onClose={() => setOpening(false)} onDone={d.reload} />}
      <PayModal purchase={paying && s ? { ...paying, supplier_name: s.name } : null} onClose={() => setPaying(null)} onDone={d.reload} />
      <VoidModal target={voiding} onClose={() => setVoiding(null)} onDone={d.reload} />
    </Page>
  );
}

// ---------------- Dialogs ----------------

function SupplierModal({ open, supplier, onClose, onDone }: { open: boolean; supplier?: any; onClose: () => void; onDone: () => void }) {
  const blank = { name: '', phone: '', whatsapp: '', notes: '' };
  const [f, setF] = useState<any>(blank);
  const a = useAction();
  useEffect(() => {
    if (open) setF(supplier ? { name: supplier.name, phone: supplier.phone ?? '', whatsapp: supplier.whatsapp ?? '', notes: supplier.notes ?? '' } : blank);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = (extra: any = {}) =>
    a.run(async () => {
      const body = { ...f, ...extra };
      if (supplier) await api(`/suppliers/${supplier.id}`, { method: 'PUT', body });
      else await api('/suppliers', { body });
      onClose();
      onDone();
    });
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={supplier ? 'Edit supplier' : 'Add a supplier'}
      icon={<IconTruck />}
      size="sm"
      footer={
        <>
          {supplier && (
            <Button kind="ghost" className="sm:mr-auto" onClick={() => save({ archived: !supplier.archived_at })}>
              {supplier.archived_at ? 'Bring back' : 'Archive'}
            </Button>
          )}
          <Button kind="secondary" onClick={onClose}>Cancel</Button>
          <Button disabled={a.busy || !f.name.trim()} onClick={() => save()}>Save</Button>
        </>
      }
    >
      <Alert>{a.error}</Alert>
      <div className="grid gap-3">
        <Field label="Name"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="WhatsApp"><Input value={f.whatsapp} onChange={(e) => setF({ ...f, whatsapp: e.target.value })} placeholder="923001234567" /></Field>
          <Field label="Phone"><Input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
        </div>
        <Field label="Notes (optional)"><Textarea value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}

function PurchaseModal({ open, supplierId, suppliers, onClose, onDone }: { open: boolean; supplierId?: number; suppliers: any[]; onClose: () => void; onDone: () => void }) {
  const accounts = useApi<any[]>(open ? '/accounts' : null, [open]);
  const products = useApi<any[]>(open ? '/products' : null, [open]);
  const blank = { supplier_id: '', description: '', category_id: '', product_id: '', inventory_account_id: '', total: '', date: '', pay_from: 'none', paid: '', fx_rate: '', method_note: '' };
  const [f, setF] = useState<any>(blank);
  const inv = useApi<any[]>(open && f.product_id ? `/inventory?product_id=${f.product_id}` : null, [open, f.product_id]);
  const a = useAction();
  useEffect(() => {
    if (open) setF({ ...blank, supplier_id: supplierId ? String(supplierId) : '' });
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const cats = (accounts.data ?? []).filter((x) => x.book === 'business' && x.kind === 'expense' && !x.system_key && !x.archived_at);
  const moneyAccs = (accounts.data ?? []).filter((x) => x.kind === 'money' && x.book === 'business' && !x.archived_at);
  const defaultCat = cats.find((c) => c.name === 'Supplier account costs') ?? cats[0];
  const payAcc = moneyAccs.find((x) => String(x.id) === f.pay_from);
  const usd = payAcc?.currency === 'USD';
  const active = suppliers.filter((s) => !s.archived_at);
  const total = f.total ? toMinor(f.total) : NaN;
  const paid = !payAcc ? 0 : f.paid.trim() === '' ? (usd ? NaN : total) : toMinor(f.paid);
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New purchase"
      description="Records the cost. Money only leaves an account for the part you pay."
      icon={<IconTruck />}
      footer={
        <>
          <Button kind="secondary" onClick={onClose}>Cancel</Button>
          <Button
            disabled={a.busy}
            onClick={() =>
              a.run(async () => {
                if (isNaN(total)) throw new Error('Enter the amount');
                await api('/purchases', {
                  body: {
                    supplier_id: Number(f.supplier_id || active[0]?.id),
                    description: f.description,
                    category_id: Number(f.category_id || defaultCat?.id),
                    product_id: f.product_id ? Number(f.product_id) : undefined,
                    inventory_account_id: f.inventory_account_id ? Number(f.inventory_account_id) : undefined,
                    total,
                    date: f.date || undefined,
                    payment: payAcc
                      ? { account_id: payAcc.id, amount: f.paid.trim() === '' ? undefined : toMinor(f.paid), fx_rate: usd ? toRate(f.fx_rate) : undefined, pkr_amount: usd ? total : undefined, method_note: f.method_note || undefined }
                      : undefined,
                  },
                });
                onClose();
                onDone();
              })
            }
          >
            Save purchase
          </Button>
        </>
      }
    >
      <Alert>{a.error}</Alert>
      <div className="grid grid-cols-2 gap-3">
        {!supplierId && (
          <Field label="Supplier" className="col-span-2">
            <Select value={f.supplier_id || String(active[0]?.id ?? '')} onChange={(e) => setF({ ...f, supplier_id: e.target.value })}>
              {active.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          </Field>
        )}
        <Field label="What did you buy?" className="col-span-2"><Input value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="e.g. Netflix 4-screen account" autoFocus /></Field>
        <Field label="Amount (PKR)"><Input inputMode="decimal" value={f.total} onChange={(e) => setF({ ...f, total: e.target.value })} /></Field>
        <Field label="Date" hint="Blank = today"><Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        <Field label="Category" className="col-span-2">
          <Select value={f.category_id || String(defaultCat?.id ?? '')} onChange={(e) => setF({ ...f, category_id: e.target.value })}>
            {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </Field>
        <Field label="Product (optional)">
          <Select value={f.product_id} onChange={(e) => setF({ ...f, product_id: e.target.value, inventory_account_id: '' })}>
            <option value="">—</option>
            {(products.data ?? []).filter((p) => !p.archived_at).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        </Field>
        <Field label="Inventory account (optional)">
          <Select value={f.inventory_account_id} onChange={(e) => setF({ ...f, inventory_account_id: e.target.value })} disabled={!f.product_id}>
            <option value="">—</option>
            {(inv.data ?? []).map((x) => <option key={x.id} value={x.id}>{x.code} · {x.login}</option>)}
          </Select>
        </Field>

        <div className="col-span-2 mt-1 border-t border-slate-200/60 pt-3 text-[13px] font-semibold text-slate-700">Payment</div>
        <Field label="Paid from" className="col-span-2">
          <Select value={f.pay_from} onChange={(e) => setF({ ...f, pay_from: e.target.value })}>
            <option value="none">Not paid yet (pay later)</option>
            {moneyAccs.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.currency})</option>)}
          </Select>
        </Field>
        {payAcc && (
          <>
            <Field label={`Amount paid (${payAcc.currency})`} hint={usd ? 'USD sent' : 'Blank = full amount'}>
              <Input inputMode="decimal" value={f.paid} onChange={(e) => setF({ ...f, paid: e.target.value })} placeholder={usd ? '' : f.total} />
            </Field>
            {usd ? (
              <Field label="Rate (PKR per 1 USD)"><Input inputMode="decimal" value={f.fx_rate} onChange={(e) => setF({ ...f, fx_rate: e.target.value })} /></Field>
            ) : (
              <Field label="Reference (optional)"><Input value={f.method_note} onChange={(e) => setF({ ...f, method_note: e.target.value })} /></Field>
            )}
            {!usd && !isNaN(total) && !isNaN(paid) && (
              <p className="col-span-2 text-xs text-slate-500">
                {paid >= total ? 'Paid in full.' : paid <= 0 ? `Nothing paid now. You will owe ${money(total)}.` : `You will still owe ${money(total - paid)}.`}
              </p>
            )}
            {usd && <p className="col-span-2 text-xs text-slate-500">USD settles the full PKR amount.</p>}
          </>
        )}
      </div>
    </Modal>
  );
}

function PayModal({ purchase, onClose, onDone }: { purchase: any; onClose: () => void; onDone: () => void }) {
  const moneyAccs = useBusinessMoney();
  const [f, setF] = useState<any>({ account_id: '', amount: '', fx_rate: '', pkr: '', date: '', method_note: '' });
  const a = useAction();
  useEffect(() => {
    if (purchase) setF({ account_id: '', amount: '', fx_rate: '', pkr: '', date: '', method_note: '' });
  }, [purchase]);
  const acc = moneyAccs.find((x) => String(x.id) === f.account_id) ?? moneyAccs[0];
  const usd = acc?.currency === 'USD';
  return (
    <Modal
      open={!!purchase}
      onClose={onClose}
      title={purchase ? `Pay ${purchase.supplier_name}` : 'Pay supplier'}
      description={purchase && <>For {purchase.number} · {purchase.description}. Still owed: <b>{money(purchase.due)}</b></>}
      icon={<IconTruck />}
      size="sm"
      footer={
        <>
          <Button kind="secondary" onClick={onClose}>Cancel</Button>
          <Button
            disabled={a.busy}
            onClick={() =>
              a.run(async () => {
                const amount = f.amount ? toMinor(f.amount) : usd ? NaN : purchase.due;
                if (isNaN(amount)) throw new Error('Enter the amount');
                await api(`/purchases/${purchase.id}/payments`, {
                  body: { account_id: acc?.id, amount, fx_rate: usd ? toRate(f.fx_rate) : undefined, pkr_amount: usd && f.pkr ? toMinor(f.pkr) : undefined, date: f.date || undefined, method_note: f.method_note || undefined },
                });
                onClose();
                onDone();
              })
            }
          >
            Save payment
          </Button>
        </>
      }
    >
      <Alert>{a.error}</Alert>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Paid from" className="col-span-2">
          <Select value={acc ? String(acc.id) : ''} onChange={(e) => setF({ ...f, account_id: e.target.value })}>
            {moneyAccs.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.currency})</option>)}
          </Select>
        </Field>
        <Field label={`Amount (${acc?.currency ?? 'PKR'})`} hint={usd ? undefined : 'Blank = all that is owed'}>
          <Input inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} placeholder={usd || !purchase ? '' : String(purchase.due / 100)} autoFocus />
        </Field>
        <Field label="Date" hint="Blank = today"><Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        {usd && (
          <>
            <Field label="Rate (PKR per 1 USD)"><Input inputMode="decimal" value={f.fx_rate} onChange={(e) => setF({ ...f, fx_rate: e.target.value })} /></Field>
            <Field label="Settles (PKR)" hint="Blank = amount × rate"><Input inputMode="decimal" value={f.pkr} onChange={(e) => setF({ ...f, pkr: e.target.value })} /></Field>
          </>
        )}
        <Field label="Reference (optional)" className="col-span-2"><Input value={f.method_note} onChange={(e) => setF({ ...f, method_note: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}

function OpeningPayableModal({ open, supplier, onClose, onDone }: { open: boolean; supplier: any; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({ amount: '', description: '' });
  const a = useAction();
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Owed from before go-live"
      description={<>What you owed {supplier.name} on go-live day.<HelpTip>Not a cost of this year, so profit doesn't change.</HelpTip></>}
      icon={<IconTruck />}
      size="sm"
      footer={
        <>
          <Button kind="secondary" onClick={onClose}>Cancel</Button>
          <Button
            disabled={a.busy}
            onClick={() =>
              a.run(async () => {
                await api('/opening-payables', { body: { supplier_id: supplier.id, amount: f.amount ? toMinor(f.amount) : undefined, description: f.description || undefined } });
                setF({ amount: '', description: '' });
                onClose();
                onDone();
              })
            }
          >
            Save
          </Button>
        </>
      }
    >
      <Alert>{a.error}</Alert>
      <div className="grid gap-3">
        <Field label="Amount owed (PKR)"><Input inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} autoFocus /></Field>
        <Field label="Note (optional)"><Input value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}

function VoidModal({ target, onClose, onDone }: { target: Target; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const a = useAction();
  return (
    <Modal
      open={!!target}
      onClose={onClose}
      title={target?.kind === 'purchase' ? `Void purchase ${target.label}` : `Void payment ${target?.label ?? ''}`}
      description={<>Balances go back to how they were.<HelpTip>Nothing is deleted. A cancelling entry is added, and both stay in the history.</HelpTip></>}
      size="sm"
      footer={
        <>
          <Button kind="secondary" onClick={onClose}>Keep it</Button>
          <Button
            kind="danger"
            disabled={a.busy || !reason.trim()}
            onClick={() =>
              a.run(async () => {
                await api(`/${target!.kind === 'purchase' ? 'purchases' : 'supplier-payments'}/${target!.id}/void`, { body: { reason } });
                setReason('');
                onClose();
                onDone();
              })
            }
          >
            Void
          </Button>
        </>
      }
    >
      <Alert>{a.error}</Alert>
      <Field label="Reason"><Input value={reason} onChange={(e) => setReason(e.target.value)} autoFocus /></Field>
    </Modal>
  );
}
