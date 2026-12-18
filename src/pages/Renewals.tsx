import { IconBell, IconRenewals, IconWhatsapp } from '../icons.tsx';
import { CustomerPicker } from '../CustomerPicker.tsx';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { api, fillTemplate, fmtDate, money, toMinor, waLink } from '../api.ts';
import { Alert, Badge, Button, Card, DurationField, Field, HelpTip, Input, Modal, Page, statusTone, useAction, useApi } from '../ui.tsx';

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

  const due = useApi<any[]>('/reminders/due');
  const last = useApi<any[]>('/reminders/last');
  const lastBy = new Map((last.data ?? []).map((r) => [r.subscription_id, r]));
  const reloadAll = () => { board.reload(); due.reload(); last.reload(); };
  const message = (s: any) =>
    fillTemplate((s.days_left < 0 ? settings.data?.reminder_template_expired : null) || settings.data?.reminder_template || '', {
      name: s.customer_name,
      product: s.product_name,
      email: s.account_email ?? (s.account_note && s.account_note.includes('@') ? s.account_note : ''),
      expiry: fmtDate(s.expiry_date),
      price: (s.price / 100).toLocaleString('en-PK'),
      days: String(s.days_left),
    });

  return (
    <Page title="Renewals" subtitle="Nothing renews by itself. Use Renew or Cancel." icon={<IconRenewals />} accent="fuchsia" actions={<Button kind="secondary" onClick={() => setOpening(true)}>Add running subscription</Button>}>
      <Alert>{board.error}</Alert>
      <RemindersDue rows={due.data} message={message} onDone={() => { due.reload(); last.reload(); }} />
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        {COLUMNS.map(([key, label]) => (
          <div key={key} className="min-w-0">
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
                      <div className="min-w-0">
                        <Link to={`/customers/${s.customer_id}`} className="block truncate text-sm font-semibold text-slate-900 hover:underline">
                          {s.customer_code} {s.customer_name}
                        </Link>
                        <div className="truncate text-xs text-slate-600">{s.product_name}</div>
                      </div>
                      <Badge tone={statusTone[s.status]}>{s.days_left < 0 ? `${-s.days_left}d ago` : s.days_left === 0 ? 'today' : `${s.days_left}d`}</Badge>
                    </div>
                    <dl className="mt-2.5 space-y-0.5 text-xs">
                      {lastBy.get(s.id) && (
                        <div className="flex justify-between gap-2">
                          <dt className="text-slate-500">Reminder</dt>
                          <dd className={lastBy.get(s.id)!.status === 'sent' ? 'font-medium text-emerald-700' : 'text-slate-500'}>
                            {lastBy.get(s.id)!.status === 'sent' ? 'Sent' : 'Skipped'} {stageLabel(lastBy.get(s.id)!.stage, true)}
                          </dd>
                        </div>
                      )}
                      <div className="flex justify-between gap-2"><dt className="text-slate-500">Expires</dt><dd className="font-medium text-slate-800">{fmtDate(s.expiry_date)}</dd></div>
                      <div className="flex justify-between gap-2"><dt className="text-slate-500">Last price</dt><dd className="text-slate-700">{money(s.price)}</dd></div>
                      {s.sale_total > s.sale_paid && <div className="flex justify-between gap-2"><dt className="text-rose-700">Unpaid</dt><dd className="font-medium text-rose-700">{money(s.sale_total - s.sale_paid)}</dd></div>}
                      {(s.inventory_code || s.account_note) && (
                        <div className="flex justify-between gap-2">
                          <dt className="text-slate-500">Account</dt>
                          <dd className="truncate">{s.inventory_code ? <span className="font-mono font-semibold text-indigo-600">{s.inventory_code}</span> : s.account_note}</dd>
                        </div>
                      )}
                    </dl>
                    {link ? (
                      <a href={link} target="_blank" rel="noreferrer" className="mt-3 flex h-9 items-center justify-center gap-1.5 rounded-xl bg-[#059669] text-xs font-semibold text-[#fff] shadow-md shadow-emerald-600/25 transition hover:-translate-y-0.5">
                        <IconWhatsapp size={15} /> Send Renewal Reminder
                      </a>
                    ) : (
                      <Link to={`/customers/${s.customer_id}`} className="mt-3 flex h-9 items-center justify-center rounded-xl border border-dashed border-slate-300 text-xs font-medium text-slate-500" title="Add a phone or WhatsApp number on the customer">Add a WhatsApp number</Link>
                    )}
                    <div className="mt-1.5 grid grid-cols-3 gap-1.5 text-xs font-semibold">
                      <button
                        className="brand-gradient flex h-8 items-center justify-center rounded-xl text-[#fff] shadow-md shadow-violet-700/25 transition hover:-translate-y-0.5"
                        onClick={() => nav(`/sales/new?renew=${s.id}&customer=${s.customer_id}&product=${s.product_id ?? ''}&price=${s.price}`)}
                      >
                        Renew
                      </button>
                      <button className="flex h-8 items-center justify-center rounded-xl border border-slate-200 bg-white/50 text-slate-700 transition hover:bg-white" onClick={() => setEdit(s)}>
                        Edit
                      </button>
                      <button className="flex h-8 items-center justify-center rounded-xl border border-rose-200 bg-rose-50/60 text-rose-700 transition hover:bg-rose-50" onClick={() => setCancel(s)}>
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
      <CancelModal sub={cancel} onClose={() => setCancel(null)} onDone={reloadAll} />
      <EditModal sub={edit} onClose={() => setEdit(null)} onDone={reloadAll} />
      <OpeningSubscriptionModal open={opening} onClose={() => setOpening(false)} onDone={board.reload} />
    </Page>
  );
}

export function stageLabel(stage: string, short = false) {
  if (stage === 'today') return short ? '(day of expiry)' : 'Expires today';
  if (stage === 'expired') return short ? '(after expiry)' : 'Expired';
  return short ? `(${stage}-day)` : `${stage}-day reminder`;
}

/** Today's reminders: tap WhatsApp to open the message, and it is logged as sent. Never sent by itself. */
function RemindersDue({ rows, message, onDone }: { rows: any[] | null; message: (s: any) => string; onDone: () => void }) {
  const [busy, setBusy] = useState<number | null>(null);
  const log = async (s: any, status: 'sent' | 'skipped') => {
    setBusy(s.id);
    try {
      await api('/reminders', { body: { subscription_id: s.id, stage: s.stage, status, message: status === 'sent' ? message(s) : undefined } });
      onDone();
    } finally {
      setBusy(null);
    }
  };
  if (!rows) return null;
  return (
    <Card
      className="mb-5"
      title={
        <span className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-500/12 text-[17px] text-emerald-700"><IconBell /></span>
          Reminders to send today
          <Badge tone={rows.length ? 'green' : 'slate'}>{rows.length}</Badge>
        </span>
      }
    >
      {rows.length === 0 ? (
        <p className="py-3 text-center text-sm text-slate-500">All caught up.</p>
      ) : (
        <ul className="space-y-2">
          {rows.map((s) => {
            const link = waLink(s.whatsapp ?? s.phone, message(s));
            return (
              <li key={s.id} className="flex flex-wrap items-center gap-3 rounded-2xl border border-white/60 bg-white/55 px-3 py-2.5 sm:flex-nowrap">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-500/12 text-sm font-bold text-violet-800">{s.customer_name?.[0] ?? '?'}</div>
                <div className="min-w-0 flex-1">
                  <Link to={`/customers/${s.customer_id}`} className="block truncate text-sm font-medium text-slate-800 hover:text-violet-700">{s.customer_code} {s.customer_name}</Link>
                  <div className="truncate text-xs text-slate-500">{s.product_name} · {s.days_left < 0 ? `expired ${fmtDate(s.expiry_date)}` : `expires ${fmtDate(s.expiry_date)}`} · {money(s.price)}</div>
                </div>
                <Badge tone={s.stage === 'expired' ? 'red' : s.stage === 'today' || s.stage === '1' ? 'amber' : 'violet'}>{stageLabel(s.stage)}</Badge>
                <div className="flex w-full items-center justify-end gap-1.5 sm:w-auto">
                  {link ? (
                    <a
                      href={link}
                      target="_blank"
                      rel="noreferrer"
                      onClick={() => log(s, 'sent')}
                      className={`inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#059669] px-3.5 text-xs font-semibold text-[#fff] shadow-md shadow-emerald-600/25 transition hover:-translate-y-0.5 ${busy === s.id ? 'pointer-events-none opacity-60' : ''}`}
                    >
                      <IconWhatsapp size={16} /> Send Renewal Reminder
                    </a>
                  ) : (
                    <Link to={`/customers/${s.customer_id}`} className="inline-flex h-9 items-center rounded-xl border border-dashed border-slate-300 px-3 text-xs text-slate-500" title="Add a WhatsApp number on the customer">Add number</Link>
                  )}
                  <button disabled={busy === s.id} onClick={() => log(s, 'skipped')} className="h-9 rounded-xl px-3 text-xs font-semibold text-slate-500 transition hover:bg-slate-500/10 hover:text-slate-800">Skip</button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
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
      <p className="mb-3 flex items-center text-xs text-slate-600">For subscriptions sold before go-live. No money is recorded.<HelpTip>Only puts the expiry date on the renewal board, so you get reminders.</HelpTip></p>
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
