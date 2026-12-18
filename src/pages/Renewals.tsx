import { IconBell, IconRenewals, IconWhatsapp } from '../icons.tsx';
import { CustomerPicker } from '../CustomerPicker.tsx';
import { useState, type ReactNode } from 'react';
import { ProductLogo } from '../productLogos.tsx';
import { Link, useNavigate } from 'react-router';
import { api, fillTemplate, fmtDate, money, toMinor, waLink } from '../api.ts';
import { Alert, Badge, Button, Card, DurationField, Field, HelpTip, Input, Modal, Page, statusTone, useAction, useApi } from '../ui.tsx';

const COLUMNS: [string, string][] = [
  ['overdue', 'Overdue'],
  ['today', 'Expires today'],
  ['next3', 'Next 3 days'],
  ['later', 'Later this month'],
];

export default function Renewals() {
  const raw = useApi<Record<string, any[]>>('/renewals');
  // No separate "Next 7 days" section: those subscriptions show under "Later this month".
  const data: Record<string, any[]> | null = raw.data ? { ...raw.data, later: [...(raw.data.next7 ?? []), ...(raw.data.later ?? [])] } : null;
  const board = { ...raw, data };
  const settings = useApi<Record<string, string>>('/settings');
  const nav = useNavigate();
  const [cancel, setCancel] = useState<any>(null);
  const [edit, setEdit] = useState<any[] | null>(null);
  const [opening, setOpening] = useState(false);

  const due = useApi<any[]>('/reminders/due');
  const last = useApi<any[]>('/reminders/last');
  const lastBy = new Map((last.data ?? []).map((r) => [r.subscription_id, r]));
  const reloadAll = () => { board.reload(); due.reload(); last.reload(); };
  // One message per group: the screens share customer, product and expiry, so the customer gets it once.
  const message = (rows: any[]) => {
    const s = rows[0];
    const emails = uniq(rows.map((r) => r.account_email ?? (r.account_note && r.account_note.includes('@') ? r.account_note : '')));
    return fillTemplate((s.days_left < 0 ? settings.data?.reminder_template_expired : null) || settings.data?.reminder_template || '', {
      name: s.customer_name,
      product: s.product_name,
      email: emails.join(', '),
      expiry: fmtDate(s.expiry_date),
      price: (sum(rows.map((r) => r.price)) / 100).toLocaleString('en-PK'),
      days: String(s.days_left),
    });
  };

  return (
    <Page title="Renewals" subtitle="Nothing renews by itself. Use Renew or Cancel." icon={<IconRenewals />} accent="fuchsia" actions={<Button kind="secondary" onClick={() => setOpening(true)}>Add running subscription</Button>}>
      <Alert>{board.error}</Alert>
      <RemindersDue rows={due.data} message={message} onDone={() => { due.reload(); last.reload(); }} />
      <div className="space-y-5">
        {COLUMNS.map(([key, label]) => (
          <section key={key} className="min-w-0">
            <div className="mb-2 flex items-center gap-2">
              <h2 className="text-sm font-semibold text-slate-700">{label}</h2>
              <Badge tone={key === 'overdue' ? 'red' : key === 'later' ? 'slate' : 'amber'}>{groupRows(board.data?.[key] ?? []).length}</Badge>
            </div>
            <div className="stagger grid items-start gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
              {(board.data?.[key] ?? []).length === 0 && <div className="rounded-3xl border border-dashed border-slate-300/70 p-4 text-center text-xs text-slate-400 sm:col-span-2 lg:col-span-3 2xl:col-span-4">Nothing here</div>}
              {groupRows(board.data?.[key] ?? []).map((g) => (
                <GroupCard
                  key={g[0].id}
                  rows={g}
                  message={message}
                  lastBy={lastBy}
                  onRenew={(rows) => nav(renewLink(rows))}
                  onEdit={setEdit}
                  onCancel={setCancel}
                />
              ))}
            </div>
          </section>
        ))}
      </div>
      <CancelModal sub={cancel} onClose={() => setCancel(null)} onDone={reloadAll} />
      <EditModal subs={edit} onClose={() => setEdit(null)} onDone={reloadAll} />
      <OpeningSubscriptionModal open={opening} onClose={() => setOpening(false)} onDone={board.reload} />
    </Page>
  );
}

export function stageLabel(stage: string, short = false) {
  if (stage === 'today') return short ? '(day of expiry)' : 'Expires today';
  if (stage === 'expired') return short ? '(after expiry)' : 'Expired';
  return short ? `(${stage}-day)` : `${stage}-day reminder`;
}

/** Today's reminders, one row per group: tap WhatsApp to open the message, and every screen in it is logged as sent. Never sent by itself. */
function RemindersDue({ rows, message, onDone }: { rows: any[] | null; message: (rows: any[]) => string; onDone: () => void }) {
  const [busy, setBusy] = useState<number | null>(null);
  const log = async (g: any[], status: 'sent' | 'skipped') => {
    setBusy(g[0].id);
    try {
      const text = status === 'sent' ? message(g) : undefined;
      for (const s of g) await api('/reminders', { body: { subscription_id: s.id, stage: s.stage, status, message: text } });
      onDone();
    } finally {
      setBusy(null);
    }
  };
  if (!rows) return null;
  const groups = groupRows(rows, (s) => s.stage);
  return (
    <Card
      className="mb-5"
      title={
        <span className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-500/12 text-[17px] text-emerald-700"><IconBell /></span>
          Reminders to send today
          <Badge tone={groups.length ? 'green' : 'slate'}>{groups.length}</Badge>
        </span>
      }
    >
      {groups.length === 0 ? (
        <p className="py-3 text-center text-sm text-slate-500">All caught up.</p>
      ) : (
        <ul className="space-y-2">
          {groups.map((g) => {
            const s = g[0];
            const link = waLink(s.whatsapp ?? s.phone, message(g));
            return (
              <li key={s.id} className="flex flex-wrap items-center gap-3 rounded-2xl border border-white/60 bg-white/55 px-3 py-2.5 sm:flex-nowrap">
                <ProductLogo name={s.product_name} size={40} />
                <div className="min-w-0 flex-1">
                  <Link to={`/customers/${s.customer_id}`} className="block truncate text-sm font-medium text-slate-800 hover:text-violet-700">{s.customer_code} {s.customer_name}</Link>
                  <div className="truncate text-xs text-slate-500">
                    {s.product_name}{g.length > 1 ? ` × ${g.length}` : ''} · {s.days_left < 0 ? `expired ${fmtDate(s.expiry_date)}` : `expires ${fmtDate(s.expiry_date)}`} · {money(sum(g.map((r) => r.price)))}
                  </div>
                </div>
                <Badge tone={s.stage === 'expired' ? 'red' : s.stage === 'today' || s.stage === '1' ? 'amber' : 'violet'}>{stageLabel(s.stage)}</Badge>
                <div className="flex w-full items-center justify-end gap-1.5 sm:w-auto">
                  {link ? (
                    <a
                      href={link}
                      target="_blank"
                      rel="noreferrer"
                      onClick={() => log(g, 'sent')}
                      className={`inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#059669] px-3.5 text-xs font-semibold text-[#fff] shadow-md shadow-emerald-600/25 transition hover:-translate-y-0.5 ${busy === s.id ? 'pointer-events-none opacity-60' : ''}`}
                    >
                      <IconWhatsapp size={16} /> Send Renewal Reminder
                    </a>
                  ) : (
                    <Link to={`/customers/${s.customer_id}`} className="inline-flex h-9 items-center rounded-xl border border-dashed border-slate-300 px-3 text-xs text-slate-500" title="Add a WhatsApp number on the customer">Add number</Link>
                  )}
                  <button disabled={busy === s.id} onClick={() => log(g, 'skipped')} className="h-9 rounded-xl px-3 text-xs font-semibold text-slate-500 transition hover:bg-slate-500/10 hover:text-slate-800">Skip</button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

const sum = (xs: number[]) => xs.reduce((t, x) => t + (x || 0), 0);
const uniq = (xs: (string | null | undefined)[]) => [...new Set(xs.filter((x): x is string => !!x))];

/** Groups subscriptions by customer + product + expiry date (plus an optional extra key), keeping the board order. */
export function groupRows(rows: any[], extra?: (s: any) => string): any[][] {
  const map = new Map<string, any[]>();
  for (const s of rows) {
    const k = `${s.customer_id}|${s.product_id ?? s.product_name}|${s.expiry_date}|${extra ? extra(s) : ''}`;
    if (!map.has(k)) map.set(k, []);
    map.get(k)!.push(s);
  }
  return [...map.values()];
}

/** New-sale link that renews these subscriptions: one screen each, same product and customer. */
function renewLink(rows: any[]) {
  const s = rows[0];
  const prices = uniq(rows.map((r) => String(r.price)));
  const price = prices.length === 1 ? s.price : Math.round(sum(rows.map((r) => r.price)) / rows.length);
  return `/sales/new?renew=${rows.map((r) => r.id).join(',')}&customer=${s.customer_id}&product=${s.product_id ?? ''}&price=${price}`;
}

/** Combined unpaid for the sales behind a group (each sale counted once). */
function unpaidOf(rows: any[]) {
  const seen = new Map<number, number>();
  for (const r of rows) if (r.sale_id && r.sale_total > r.sale_paid) seen.set(r.sale_id, r.sale_total - r.sale_paid);
  return sum([...seen.values()]);
}

const btn = {
  primary: 'brand-gradient flex h-8 items-center justify-center rounded-xl px-2 text-[#fff] shadow-md shadow-violet-700/25 transition hover:-translate-y-0.5',
  plain: 'flex h-8 items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white/50 px-2 text-slate-700 transition hover:bg-white',
  danger: 'flex h-8 items-center justify-center rounded-xl border border-rose-200 bg-rose-50/60 px-2 text-rose-700 transition hover:bg-rose-50',
};

function GroupCard({ rows, message, lastBy, onRenew, onEdit, onCancel }: {
  rows: any[];
  message: (rows: any[]) => string;
  lastBy: Map<number, any>;
  onRenew: (rows: any[]) => void;
  onEdit: (rows: any[]) => void;
  onCancel: (s: any) => void;
}) {
  const [open, setOpen] = useState(false);
  const s = rows[0];
  const n = rows.length;
  const link = waLink(s.whatsapp ?? s.phone, message(rows));
  const total = sum(rows.map((r) => r.price));
  const same = uniq(rows.map((r) => String(r.price))).length === 1;
  const unpaid = unpaidOf(rows);
  const codes = uniq(rows.map((r) => r.inventory_code));
  const notes = codes.length ? [] : uniq(rows.map((r) => r.account_note));
  const reminders = rows.map((r) => lastBy.get(r.id)).filter(Boolean).sort((x: any, y: any) => y.id - x.id);
  const rem = reminders[0];
  const phone = s.whatsapp ?? s.phone;
  return (
    <Card className="!p-3">
      <div className="flex items-start gap-2.5">
        <ProductLogo name={s.product_name} size={36} className="shrink-0" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="truncate text-sm font-semibold text-slate-900">{s.product_name}</span>
            {n > 1 && <span className="shrink-0 rounded-full bg-violet-500/12 px-1.5 py-0.5 text-[10.5px] font-bold text-violet-700">× {n}</span>}
          </div>
          <Link to={`/customers/${s.customer_id}`} className="block truncate text-xs text-slate-600 hover:text-violet-700 hover:underline">
            {s.customer_code} {s.customer_name}
          </Link>
        </div>
        <Badge tone={statusTone[s.status]}>{s.days_left < 0 ? `${-s.days_left}d ago` : s.days_left === 0 ? 'today' : `${s.days_left}d`}</Badge>
      </div>
      <dl className="mt-2.5 space-y-0.5 text-xs">
        <Line label="Expires"><span className="font-medium text-slate-800">{fmtDate(s.expiry_date)}</span></Line>
        <Line label="Last price">
          <span className="text-slate-700">{money(total)}{n > 1 && same && <span className="text-slate-400"> · {n} × {money(s.price)}</span>}</span>
        </Line>
        {unpaid > 0 && <Line label="Unpaid" tone="text-rose-700"><span className="font-medium text-rose-700">{money(unpaid)}</span></Line>}
        {(codes.length > 0 || notes.length > 0) && (
          <Line label="Account">
            {codes.length ? (
              <span className="font-mono font-semibold text-indigo-600" title={codes.join(', ')}>{codes[0]}{codes.length > 1 && <span className="font-sans text-slate-400"> +{codes.length - 1}</span>}</span>
            ) : (
              <span title={notes.join(', ')}>{notes[0]}{notes.length > 1 && <span className="text-slate-400"> +{notes.length - 1}</span>}</span>
            )}
          </Line>
        )}
        {phone && <Line label="WhatsApp"><span className="text-slate-700">{phone}</span></Line>}
        {rem && (
          <Line label="Reminder">
            <span className={rem.status === 'sent' ? 'font-medium text-emerald-700' : 'text-slate-500'}>{rem.status === 'sent' ? 'Sent' : 'Skipped'} {stageLabel(rem.stage, true)}</span>
          </Line>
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
        <button className={btn.primary} onClick={() => onRenew(rows)}>{n > 1 ? 'Renew All' : 'Renew'}</button>
        {n > 1 ? (
          <button className={btn.plain} onClick={() => setOpen(!open)} aria-expanded={open}>
            {open ? 'Hide' : 'Details'}
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" className={`transition ${open ? 'rotate-180' : ''}`}><path d="m6 9 6 6 6-6" /></svg>
          </button>
        ) : (
          <button className={btn.plain} onClick={() => onEdit(rows)}>Edit</button>
        )}
        {n > 1 ? <button className={btn.plain} onClick={() => onEdit(rows)}>Edit</button> : <button className={btn.danger} onClick={() => onCancel(s)}>Cancel</button>}
      </div>
      {open && n > 1 && (
        <ul className="mt-2.5 divide-y divide-slate-200/60 overflow-hidden rounded-2xl border border-slate-200/60 bg-white/45">
          {rows.map((r, k) => {
            const rr = lastBy.get(r.id);
            return (
              <li key={r.id} className="px-2.5 py-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="min-w-0 truncate font-semibold text-slate-800">
                    {r.profile_name || (r.account_note && !r.account_note.includes('@') ? r.account_note : null) || `Screen ${k + 1}`}
                    {r.inventory_code && <span className="ml-1.5 font-mono text-[11px] font-semibold text-indigo-600">{r.inventory_code}</span>}
                  </span>
                  <span className="shrink-0 text-slate-700">{money(r.price)}</span>
                </div>
                <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-slate-500">
                  <span className="truncate">
                    {r.account_email ?? 'No account email'}
                    {rr && <span className={rr.status === 'sent' ? ' text-emerald-700' : ''}> · {rr.status === 'sent' ? 'Reminder sent' : 'Skipped'}</span>}
                  </span>
                </div>
                <div className="mt-1.5 grid grid-cols-3 gap-1 text-[11px] font-semibold">
                  <button className={`${btn.primary} !h-7`} onClick={() => onRenew([r])}>Renew</button>
                  <button className={`${btn.plain} !h-7`} onClick={() => onEdit([r])}>Edit</button>
                  <button className={`${btn.danger} !h-7`} onClick={() => onCancel(r)}>Cancel</button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function Line({ label, tone = 'text-slate-500', children }: { label: string; tone?: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-2">
      <dt className={tone}>{label}</dt>
      <dd className="min-w-0 truncate text-right">{children}</dd>
    </div>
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

/** Edits one subscription, or every screen of a group at once (same change applied to each). */
function EditModal({ subs, onClose, onDone }: { subs: any[] | null; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState<any>({});
  const sub = subs?.[0];
  const many = (subs?.length ?? 0) > 1;
  const a = useAction();
  const v = (k: string) => (f[k] !== undefined ? f[k] : k === 'price' ? (sub?.price ?? 0) / 100 : (sub?.[k] ?? ''));
  return (
    <Modal
      open={!!sub}
      onClose={() => {
        setF({});
        onClose();
      }}
      title={many ? `Edit ${subs!.length} screens` : 'Edit subscription'}
      description={many ? 'Changes apply to every screen in this group.' : undefined}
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
        <Field label={many ? 'Price per screen (Rs)' : 'Renewal price (Rs)'}><Input inputMode="decimal" value={v('price')} onChange={(e) => setF({ ...f, price: e.target.value })} /></Field>
        {!many && <Field label="Account / screen"><Input value={v('account_note')} onChange={(e) => setF({ ...f, account_note: e.target.value })} /></Field>}
        <Field label="Notes" className={many ? '' : 'col-span-2'}><Input value={v('notes')} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
      </div>
      <div className="mt-4 flex justify-end">
        <Button
          disabled={a.busy}
          onClick={() =>
            a.run(async () => {
              const body: any = { ...f };
              if (body.price !== undefined) body.price = toMinor(String(body.price));
              for (const s of subs!) await api(`/subscriptions/${s.id}`, { method: 'PUT', body });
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
