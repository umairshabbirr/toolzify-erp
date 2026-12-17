import { IconCustomers } from '../icons.tsx';
import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { api, fmtDate, money, toMinor } from '../api.ts';
import { Alert, Badge, Button, Card, Field, Input, Modal, Page, Select, Stat, statusTone, Table, Textarea, useAction, useApi } from '../ui.tsx';
import { OpeningSubscriptionModal } from './Renewals.tsx';

export function CustomersList() {
  const [params] = useSearchParams();
  const [q, setQ] = useState(params.get('q') ?? '');
  useEffect(() => setQ(params.get('q') ?? ''), [params]);
  const [owing, setOwing] = useState(false);
  const list = useApi<any[]>(`/customers?q=${encodeURIComponent(q)}${owing ? '&owing=1' : ''}`, [q, owing]);
  const [open, setOpen] = useState(false);
  return (
    <Page title="Customers" icon={<IconCustomers />} accent="sky" actions={<Button onClick={() => setOpen(true)}>New customer</Button>}>
      <Alert>{list.error}</Alert>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <Input className="max-w-sm" placeholder="Search name, SH number, phone, email" value={q} onChange={(e) => setQ(e.target.value)} />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={owing} onChange={(e) => setOwing(e.target.checked)} /> Only customers who owe money
        </label>
      </div>
      <Card>
        <Table head={['ID', 'Name', 'WhatsApp', 'Active subs', 'Owes']} empty="No customers yet.">
          {(list.data ?? []).map((c) => (
            <tr key={c.id} className="hover:bg-slate-50">
              <td className="px-2 py-2 font-mono text-xs">{c.code}</td>
              <td className="px-2 py-2">
                <Link to={`/customers/${c.id}`} className="text-violet-700 hover:underline">
                  {c.name}
                </Link>
                {c.status !== 'active' && <Badge>{c.status}</Badge>}
              </td>
              <td className="px-2 py-2 text-slate-600">{c.whatsapp ?? c.phone ?? '—'}</td>
              <td className="px-2 py-2">{c.active_subs}</td>
              <td className={`px-2 py-2 text-right ${c.balance > 0 ? 'font-medium text-rose-700' : 'text-slate-400'}`}>{c.balance > 0 ? money(c.balance) : '—'}</td>
            </tr>
          ))}
        </Table>
      </Card>
      <NewCustomerModal open={open} onClose={() => setOpen(false)} onCreated={() => list.reload()} />
    </Page>
  );
}

export function NewCustomerModal({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (c: any) => void }) {
  const [f, setF] = useState<any>({});
  const a = useAction();
  return (
    <Modal open={open} onClose={onClose} title="New customer">
      <Alert>{a.error}</Alert>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Name" className="col-span-2"><Input value={f.name ?? ''} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus /></Field>
        <Field label="Phone / WhatsApp"><Input inputMode="tel" value={f.phone ?? ''} onChange={(e) => setF({ ...f, phone: e.target.value })} placeholder="03xx xxxxxxx" /></Field>
        <Field label="Email"><Input type="email" value={f.email ?? ''} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
        <Field label="Existing ID (optional)" hint="Only for 2026 customers keeping their number, e.g. SH25. Blank = next new number." className="col-span-2">
          <Input value={f.code ?? ''} onChange={(e) => setF({ ...f, code: e.target.value })} placeholder="SH…" />
        </Field>
        <Field label="Notes" className="col-span-2"><Textarea value={f.notes ?? ''} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
      </div>
      <div className="mt-4 flex justify-end">
        <Button
          disabled={a.busy}
          onClick={() =>
            a.run(async () => {
              const c = await api('/customers', { body: f });
              setF({});
              onClose();
              onCreated(c);
            })
          }
        >
          Save
        </Button>
      </div>
    </Modal>
  );
}

export function CustomerDetail() {
  const { id } = useParams();
  const c = useApi<any>(`/customers/${id}`, [id]);
  const [edit, setEdit] = useState(false);
  const [openSub, setOpenSub] = useState(false);
  const [openRecv, setOpenRecv] = useState(false);
  const d = c.data;
  return (
    <Page
      title={d ? `${d.code} ${d.name}` : 'Customer'}
      actions={
        d && (
          <>
            <Link to={`/sales/new?customer=${d.id}`} className="brand-gradient inline-flex items-center rounded-2xl px-4 py-2 text-sm font-semibold text-[#fff] shadow-lg shadow-violet-700/25 transition hover:-translate-y-0.5">
              New sale
            </Link>
            <Button kind="secondary" onClick={() => setEdit(true)}>Edit</Button>
          </>
        )
      }
    >
      <Alert>{c.error}</Alert>
      {d && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Owes" value={money(d.balance)} tone={d.balance > 0 ? 'bad' : 'default'} />
            <Stat label="Total bought" value={money(d.total_spent)} hint="Since go-live" />
            <Stat label="Active subscriptions" value={d.subscriptions.filter((s: any) => !s.final_status && s.expiry_date >= new Date().toISOString().slice(0, 10)).length} />
            <Stat label="WhatsApp" value={<span className="text-base">{d.whatsapp ?? d.phone ?? '—'}</span>} hint={d.email} />
          </div>
          {d.notes && <Alert tone="info">{d.notes}</Alert>}
          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            <Card title="Subscriptions" actions={<Button kind="ghost" onClick={() => setOpenSub(true)}>+ Running from before</Button>}>
              <Table head={['Product', 'Expires', 'Status']} empty="No subscriptions.">
                {d.subscriptions.map((s: any) => {
                  const today = new Date().toISOString().slice(0, 10);
                  const st = s.final_status ?? (s.expiry_date < today ? 'expired' : 'active');
                  return (
                    <tr key={s.id}>
                      <td className="px-2 py-2">
                        {s.product_name}
                        {s.account_note && <div className="text-xs text-slate-500">{s.account_note}</div>}
                      </td>
                      <td className="px-2 py-2">{fmtDate(s.expiry_date)}</td>
                      <td className="px-2 py-2"><Badge tone={statusTone[st]}>{st}</Badge></td>
                    </tr>
                  );
                })}
              </Table>
            </Card>
            <Card title="Sales" actions={<Button kind="ghost" onClick={() => setOpenRecv(true)}>+ Owed from before go-live</Button>}>
              <Table head={['Date', 'Sale', 'Items', 'Total', 'Owed']} empty="No sales yet.">
                {d.sales.map((s: any) => (
                  <tr key={s.id} className={s.voided_at ? 'text-slate-400 line-through' : ''}>
                    <td className="whitespace-nowrap px-2 py-2">{fmtDate(s.date)}</td>
                    <td className="px-2 py-2"><Link to={`/sales/${s.id}`} className="text-violet-700 hover:underline">{s.number}</Link></td>
                    <td className="max-w-[12rem] truncate px-2 py-2">{s.items}</td>
                    <td className="px-2 py-2 text-right">{money(s.total)}</td>
                    <td className="px-2 py-2 text-right">{!s.voided_at && s.total - s.paid > 0 ? money(s.total - s.paid) : '—'}</td>
                  </tr>
                ))}
              </Table>
            </Card>
            <Card title="Payments" className="lg:col-span-2">
              <Table head={['Receipt', 'Date', 'Sale', 'Account', 'Amount', '']} empty="No payments yet.">
                {d.payments.map((p: any) => (
                  <tr key={p.id} className={p.voided_at ? 'text-slate-400 line-through' : ''}>
                    <td className="px-2 py-2">{p.number}</td>
                    <td className="px-2 py-2">{fmtDate(p.date)}</td>
                    <td className="px-2 py-2">{p.sale_number}</td>
                    <td className="px-2 py-2">{p.account_name}</td>
                    <td className="px-2 py-2 text-right">{money(p.pkr_amount)}</td>
                    <td className="px-2 py-2 text-right">{!p.voided_at && <Link className="text-violet-700 underline" target="_blank" to={`/receipt/${p.id}`}>Receipt</Link>}</td>
                  </tr>
                ))}
              </Table>
            </Card>
          </div>
          <EditCustomerModal open={edit} onClose={() => setEdit(false)} customer={d} onDone={c.reload} />
          <OpeningSubscriptionModal open={openSub} onClose={() => setOpenSub(false)} onDone={c.reload} customerId={d.id} />
          <OpeningReceivableModal open={openRecv} onClose={() => setOpenRecv(false)} onDone={c.reload} customerId={d.id} />
        </>
      )}
    </Page>
  );
}

function EditCustomerModal({ open, onClose, customer, onDone }: { open: boolean; onClose: () => void; customer: any; onDone: () => void }) {
  const [f, setF] = useState<any>({});
  const a = useAction();
  const v = (k: string) => (f[k] !== undefined ? f[k] : (customer[k] ?? ''));
  return (
    <Modal open={open} onClose={onClose} title={`Edit ${customer.code}`}>
      <Alert>{a.error}</Alert>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Name" className="col-span-2"><Input value={v('name')} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Phone"><Input value={v('phone')} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
        <Field label="WhatsApp"><Input value={v('whatsapp')} onChange={(e) => setF({ ...f, whatsapp: e.target.value })} /></Field>
        <Field label="Email"><Input value={v('email')} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
        <Field label="Status">
          <Select value={v('status')} onChange={(e) => setF({ ...f, status: e.target.value })}>
            <option value="active">active</option>
            <option value="inactive">inactive</option>
            <option value="blocked">blocked</option>
          </Select>
        </Field>
        <Field label="Notes" className="col-span-2"><Textarea value={v('notes')} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
      </div>
      <div className="mt-4 flex justify-end">
        <Button disabled={a.busy} onClick={() => a.run(async () => { await api(`/customers/${customer.id}`, { method: 'PUT', body: f }); setF({}); onClose(); onDone(); })}>Save</Button>
      </div>
    </Modal>
  );
}

function OpeningReceivableModal({ open, onClose, onDone, customerId }: { open: boolean; onClose: () => void; onDone: () => void; customerId: number }) {
  const [f, setF] = useState<any>({});
  const a = useAction();
  return (
    <Modal open={open} onClose={onClose} title="Money owed from before go-live">
      <p className="mb-3 text-xs text-slate-600">Use this only for amounts the customer already owed on go-live day. It is not counted as a new sale.</p>
      <Alert>{a.error}</Alert>
      <div className="grid gap-3">
        <Field label="Amount owed (Rs)"><Input inputMode="decimal" value={f.amount ?? ''} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
        <Field label="What for"><Input value={f.description ?? ''} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="e.g. LinkedIn Premium, Dec 2026" /></Field>
      </div>
      <div className="mt-4 flex justify-end">
        <Button
          disabled={a.busy}
          onClick={() =>
            a.run(async () => {
              const amount = toMinor(f.amount);
              if (isNaN(amount)) throw new Error('Enter the amount');
              await api('/opening-receivables', { body: { customer_id: customerId, amount, description: f.description } });
              setF({});
              onClose();
              onDone();
            })
          }
        >
          Save
        </Button>
      </div>
    </Modal>
  );
}
