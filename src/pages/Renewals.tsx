import { IconRenewals } from '../icons.tsx';
import { CustomerPicker } from '../CustomerPicker.tsx';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { api, fillTemplate, fmtDate, money, toMinor, waLink } from '../api.ts';
import { Alert, Badge, Button, Card, DurationField, Field, Input, Modal, Page, statusTone, useAction, useApi } from '../ui.tsx';

const COLUMNS: [string, string][] = [
  ['overdue', 'Overdue'],
  ['today', 'Expires today'],
  ['next3', 'Next 3 days'],
  ['next7', 'Next 7 days'],
  ['later', 'Later this month'],
];

export default function Renewals() {
  const board = useApi<Record<string, any[]>>('/renewals');
  const settings = useApi<Record<string, string>>('/settings');
  const nav = useNavigate();
  const [cancel, setCancel] = useState<any>(null);
  const [edit, setEdit] = useState<any>(null);
  const [opening, setOpening] = useState(false);

  const message = (s: any) =>
    fillTemplate(settings.data?.reminder_template ?? '', {
      name: s.customer_name,
      product: s.product_name,
      expiry: fmtDate(s.expiry_date),
      price: (s.price / 100).toLocaleString('en-PK'),
      days: String(s.days_left),
    });

  return (
    <Page title="Renewals" icon={<IconRenewals />} accent="fuchsia" actions={<Button kind="secondary" onClick={() => setOpening(true)}>Add running subscription</Button>}>
      <Alert>{board.error}</Alert>
      <p className="mb-4 text-sm text-slate-600">
        Subscriptions are never marked renewed by themselves. Press <b>Renew</b> to record the renewal sale, or <b>Cancel</b> if the customer is not renewing.
      </p>
      <div className="grid gap-4 lg:grid-cols-5">
        {COLUMNS.map(([key, label]) => (
          <div key={key}>
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-700">{label}</h2>
              <Badge tone={key === 'overdue' ? 'red' : key === 'later' ? 'slate' : 'amber'}>{board.data?.[key]?.length ?? 0}</Badge>
            </div>
            <div className="stagger space-y-2">
              {(board.data?.[key] ?? []).length === 0 && <div className="rounded-3xl border border-dashed border-slate-300/70 p-5 text-center text-xs text-slate-400">Nothing here</div>}
              {(board.data?.[key] ?? []).map((s) => {
                const link = waLink(s.whatsapp ?? s.phone, message(s));
                return (
                  <Card key={s.id} className="!p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <Link to={`/customers/${s.customer_id}`} className="text-sm font-medium text-slate-900 hover:underline">
                          {s.customer_code} {s.customer_name}
                        </Link>
                        <div className="text-xs text-slate-600">{s.product_name}</div>
                      </div>
                      <Badge tone={statusTone[s.status]}>{s.days_left < 0 ? `${-s.days_left}d ago` : s.days_left === 0 ? 'today' : `${s.days_left}d`}</Badge>
                    </div>
                    <div className="mt-2 text-xs text-slate-500">
                      Expires {fmtDate(s.expiry_date)} · last price {money(s.price)}
                      {s.inventory_code && <div className="font-mono font-semibold text-indigo-600">{s.inventory_code}</div>}
                      {s.account_note && <div>Account: {s.account_note}</div>}
                      {s.sale_total > s.sale_paid && <div className="text-rose-700">Unpaid: {money(s.sale_total - s.sale_paid)}</div>}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1">
                      {link ? (
                        <a href={link} target="_blank" rel="noreferrer" className="rounded-xl bg-[#059669] px-2.5 py-1 text-xs font-semibold text-[#fff] shadow-md shadow-emerald-600/25 transition hover:-translate-y-0.5">
                          WhatsApp
                        </a>
                      ) : (
                        <span className="text-xs text-slate-400">No number</span>
                      )}
                      <button
                        className="brand-gradient rounded-xl px-2.5 py-1 text-xs font-semibold text-[#fff] shadow-md shadow-violet-700/25 transition hover:-translate-y-0.5"
                        onClick={() => nav(`/sales/new?renew=${s.id}&customer=${s.customer_id}&product=${s.product_id ?? ''}&price=${s.price}`)}
                      >
                        Renew
                      </button>
                      <button className="rounded-md border border-slate-300 px-2 py-1 text-xs" onClick={() => setEdit(s)}>
                        Edit
                      </button>
                      <button className="rounded-md border border-rose-300 px-2 py-1 text-xs text-rose-700" onClick={() => setCancel(s)}>
                        Cancel
                      </button>
                    </div>
                  </Card>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      <CancelModal sub={cancel} onClose={() => setCancel(null)} onDone={board.reload} />
      <EditModal sub={edit} onClose={() => setEdit(null)} onDone={board.reload} />
      <OpeningSubscriptionModal open={opening} onClose={() => setOpening(false)} onDone={board.reload} />
    </Page>
  );
}

function CancelModal({ sub, onClose, onDone }: { sub: any; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const a = useAction();
  return (
    <Modal open={!!sub} onClose={onClose} title={`Cancel ${sub?.product_name ?? ''}`}>
      <Alert>{a.error}</Alert>
      <Field label="Reason">
        <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Customer did not reply" autoFocus />
      </Field>
      <div className="mt-4 flex justify-end gap-2">
        <Button kind="secondary" onClick={onClose}>Back</Button>
        <Button
          kind="danger"
          disabled={a.busy}
          onClick={() =>
            a.run(async () => {
              await api(`/subscriptions/${sub.id}`, { method: 'PUT', body: { cancel: true, cancel_reason: reason } });
              setReason('');
              onClose();
              onDone();
            })
          }
        >
          Cancel subscription
        </Button>
      </div>
    </Modal>
  );
}

function EditModal({ sub, onClose, onDone }: { sub: any; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState<any>({});
  const a = useAction();
  const v = (k: string) => (f[k] !== undefined ? f[k] : k === 'price' ? (sub?.price ?? 0) / 100 : (sub?.[k] ?? ''));
  return (
    <Modal
      open={!!sub}
      onClose={() => {
        setF({});
        onClose();
      }}
      title="Edit subscription"
    >
      <Alert>{a.error}</Alert>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Start date"><Input type="date" value={v('start_date')} onChange={(e) => setF({ ...f, start_date: e.target.value })} /></Field>
        <DurationField
          value={f.duration_value ?? ''}
          unit={f.duration_unit ?? 'month'}
          start={f.duration_value ? v('start_date') : ''}
          fallback={sub?.expiry_date ? `Now expires ${fmtDate(sub.expiry_date)}` : undefined}
          onChange={(dv, du) => setF({ ...f, duration_value: dv, duration_unit: du })}
        />
        <Field label="Renewal price (Rs)"><Input inputMode="decimal" value={v('price')} onChange={(e) => setF({ ...f, price: e.target.value })} /></Field>
        <Field label="Account / screen"><Input value={v('account_note')} onChange={(e) => setF({ ...f, account_note: e.target.value })} /></Field>
        <Field label="Notes" className="col-span-2"><Input value={v('notes')} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
      </div>
      <div className="mt-4 flex justify-end">
        <Button
          disabled={a.busy}
          onClick={() =>
            a.run(async () => {
              const body: any = { ...f };
              if (body.price !== undefined) body.price = toMinor(String(body.price));
              await api(`/subscriptions/${sub.id}`, { method: 'PUT', body });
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

export function OpeningSubscriptionModal({ open, onClose, onDone, customerId }: { open: boolean; onClose: () => void; onDone: () => void; customerId?: number }) {
  const customers = useApi<any[]>(open && !customerId ? '/customers' : null, [open]);
  const products = useApi<any[]>(open ? '/products' : null, [open]);
  const [f, setF] = useState<any>({});
  const a = useAction();
  const product = (products.data ?? []).find((p) => String(p.id) === String(f.product_id));
  return (
    <Modal open={open} onClose={onClose} title="Add a subscription that is already running">
      <p className="mb-3 text-xs text-slate-600">For subscriptions sold before go-live (or outside the system). No money is recorded: this only puts the expiry date on the renewal board.</p>
      <Alert>{a.error}</Alert>
      <div className="grid grid-cols-2 gap-3">
        {!customerId && (
          <Field label="Customer" className="col-span-2">
            <CustomerPicker customers={customers.data} value={f.customer_id ?? ''} onChange={(id) => setF({ ...f, customer_id: id })} />
          </Field>
        )}
        <Field label="Product" className="col-span-2">
          <select className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" value={f.product_id ?? ''} onChange={(e) => setF({ ...f, product_id: e.target.value })}>
            <option value="">Choose…</option>
            {(products.data ?? []).filter((p) => p.type === 'subscription').map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </Field>
        <Field label="Started on"><Input type="date" value={f.start_date ?? ''} onChange={(e) => setF({ ...f, start_date: e.target.value })} /></Field>
        <DurationField
          value={f.duration_value ?? (product?.duration_value ? String(product.duration_value) : '')}
          unit={f.duration_unit ?? product?.duration_unit ?? 'month'}
          start={f.start_date}
          fallback="Pick the start date"
          onChange={(v, u) => setF({ ...f, duration_value: v, duration_unit: u })}
        />
        <Field label="Renewal price (Rs)" hint={product ? `Default ${money(product.default_price)}` : undefined}>
          <Input inputMode="decimal" value={f.price ?? ''} onChange={(e) => setF({ ...f, price: e.target.value })} />
        </Field>
        {product?.accounts_total > 0 ? (
          <OpeningAccount productId={product.id} value={f.inventory_account_id ?? ''} onChange={(id) => setF({ ...f, inventory_account_id: id })} />
        ) : (
          <Field label="Account / screen" className="col-span-2"><Input value={f.account_note ?? ''} onChange={(e) => setF({ ...f, account_note: e.target.value })} placeholder="e.g. S3" /></Field>
        )}
      </div>
      <div className="mt-4 flex justify-end">
        <Button
          disabled={a.busy}
          onClick={() =>
            a.run(async () => {
              await api('/subscriptions/opening', {
                body: {
                  ...f,
                  customer_id: customerId ?? f.customer_id,
                  price: f.price ? toMinor(f.price) : undefined,
                  duration_value: Number(f.duration_value ?? product?.duration_value) || undefined,
                  duration_unit: f.duration_unit ?? product?.duration_unit ?? 'month',
                },
              });
              setF({});
              onClose();
              onDone();
            })
          }
        >
          Add
        </Button>
      </div>
    </Modal>
  );
}

function OpeningAccount({ productId, value, onChange }: { productId: number; value: string; onChange: (id: string) => void }) {
  const list = useApi<any[]>(`/inventory/available?product_id=${productId}`, [productId]);
  return (
    <Field label="Account" className="col-span-2">
      <select className="w-full rounded-2xl border border-slate-200 bg-white/70 px-3.5 py-2.5 text-sm text-slate-900" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">No account</option>
        {(list.data ?? []).map((a) => (
          <option key={a.id} value={a.id}>{a.code} · {a.login} · {a.slots > 1 ? `${a.free} of ${a.slots} free` : 'available'}</option>
        ))}
      </select>
    </Field>
  );
}
