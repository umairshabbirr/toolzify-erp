import { IconArrowLeft, IconCheckCircle, IconCustomers, IconFileCsv, IconInfo, IconSparkle, IconUpload, IconWarning } from '../icons.tsx';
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
  const [importing, setImporting] = useState(false);
  return (
    <Page title="Customers" icon={<IconCustomers />} accent="sky" actions={<><Button kind="secondary" onClick={() => setImporting(true)}>Import customers</Button><Button onClick={() => setOpen(true)}>New customer</Button></>}>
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
      {importing && <ImportModal onClose={() => setImporting(false)} onDone={() => { setImporting(false); list.reload(); }} />}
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
      subtitle={d && firstPurchase(d) ? <FirstPurchase date={firstPurchase(d)!} /> : undefined}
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

/** CSV with columns: ID, Name, Phone, Notes (header row optional). */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',' || ch === '\t') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((c) => c.trim())) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim())) rows.push(row);
  return rows;
}

function ImportModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const act = useAction();
  const [text, setText] = useState('');
  const [fileName, setFileName] = useState('');
  const [drag, setDrag] = useState(false);
  const [preview, setPreview] = useState<any>(null);
  const [done, setDone] = useState<any>(null);
  const rows = () => {
    const all = parseCsv(text);
    const body = /id|name/i.test((all[0] ?? []).join(' ')) && !/^SH\s*\d/i.test(all[0]?.[0] ?? '') ? all.slice(1) : all;
    return body.map((r, i) => ({ row: i + 1, code: r[0]?.trim(), name: r[1]?.trim(), phone: r[2]?.trim(), notes: r[3]?.trim() }));
  };
  const loadFile = async (f?: File | null) => {
    if (!f) return;
    setFileName(f.name);
    setText(await f.text());
  };
  const count = text.trim() ? rows().length : 0;
  const tone: Record<string, any> = { new: 'green', skip: 'slate', error: 'red' };

  const footer = done ? (
    <Button onClick={onDone}>Done</Button>
  ) : !preview ? (
    <>
      <Button kind="secondary" onClick={onClose}>Cancel</Button>
      <Button disabled={act.busy || !text.trim()} onClick={() => act.run(async () => setPreview(await api('/customers/import', { body: { rows: rows(), dry_run: true } })))}>
        {act.busy ? 'Checking…' : count ? `Check ${count} rows` : 'Check'}
      </Button>
    </>
  ) : (
    <>
      <Button kind="secondary" onClick={() => setPreview(null)}><IconArrowLeft /> Back</Button>
      <Button
        disabled={act.busy || preview.summary.error > 0 || preview.summary.new === 0}
        onClick={() => act.run(async () => setDone(await api('/customers/import', { body: { rows: rows() } })))}
      >
        {act.busy ? 'Importing…' : `Import ${preview.summary.new} customers`}
      </Button>
    </>
  );

  return (
    <Modal
      open
      size="lg"
      icon={<IconUpload />}
      title="Import customers"
      description="Adds the customer list only: ID, name, phone and notes. No sales or money. Nothing is saved until you confirm."
      onClose={onClose}
      footer={footer}
    >
      <Alert>{act.error}</Alert>
      {done ? (
        <div className="flex flex-col items-center py-6 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500/10 text-3xl text-emerald-600 ring-1 ring-emerald-500/20">
            <IconCheckCircle weight="fill" />
          </div>
          <p className="mt-4 font-display text-lg font-semibold text-slate-900">{done.summary.new} customers imported</p>
          <p className="mt-1 text-sm text-slate-500">Your next new customer will be <span className="font-semibold text-slate-700">{done.next_id_after}</span>.</p>
        </div>
      ) : !preview ? (
        <div className="grid gap-5">
          <label
            onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => { e.preventDefault(); setDrag(false); loadFile(e.dataTransfer.files?.[0]); }}
            className={`group flex cursor-pointer items-center gap-4 rounded-2xl border-[1.5px] border-dashed px-4 py-4 transition sm:px-5 ${
              drag ? 'border-violet-500 bg-violet-500/10' : fileName ? 'border-violet-300 bg-violet-500/[0.04]' : 'border-slate-300/80 bg-white/40 hover:border-violet-400 hover:bg-violet-500/[0.04]'
            }`}
          >
            <input type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => loadFile(e.target.files?.[0])} />
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-violet-500/10 text-2xl text-violet-600 transition group-hover:scale-105">
              <IconFileCsv />
            </div>
            <div className="min-w-0 flex-1">
              {fileName ? (
                <>
                  <p className="truncate text-sm font-semibold text-slate-900">{fileName}</p>
                  <p className="text-xs text-slate-500">{count} rows found · click to choose another file</p>
                </>
              ) : (
                <>
                  <p className="text-sm font-semibold text-slate-900">Drop your CSV here, or <span className="text-violet-600 underline decoration-violet-300 underline-offset-2">browse</span></p>
                  <p className="text-xs text-slate-500">A .csv file exported from your sheet</p>
                </>
              )}
            </div>
          </label>

          <div className="flex items-center gap-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            <span className="h-px flex-1 bg-slate-200/80" /> or paste rows <span className="h-px flex-1 bg-slate-200/80" />
          </div>

          <div>
            <Textarea
              rows={6}
              value={text}
              onChange={(e) => { setText(e.target.value); setFileName(''); }}
              placeholder={'SH01,Rida,3237888243,Old ID C01\nSH02,Hamza,3001234567,'}
              className="resize-y font-mono text-[13px] leading-relaxed"
            />
            <p className="mt-2 flex gap-1.5 text-xs leading-relaxed text-slate-500">
              <IconInfo className="mt-0.5 shrink-0 text-violet-500" />
              <span>One customer per line in the order ID, Name, Phone, Notes. A header row is fine.</span>
            </p>
          </div>
        </div>
      ) : (
        <div className="grid gap-4">
          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            {[
              { n: preview.summary.new, l: 'New', c: 'text-emerald-600', b: 'bg-emerald-500/10 ring-emerald-500/15' },
              { n: preview.summary.skip, l: 'Skipped', c: 'text-slate-600', b: 'bg-slate-500/10 ring-slate-500/15' },
              { n: preview.summary.error, l: 'Problems', c: preview.summary.error ? 'text-rose-600' : 'text-slate-400', b: preview.summary.error ? 'bg-rose-500/10 ring-rose-500/15' : 'bg-slate-500/5 ring-slate-500/10' },
            ].map((x) => (
              <div key={x.l} className={`rounded-2xl px-3 py-2.5 ring-1 sm:px-4 ${x.b}`}>
                <div className={`font-display text-xl font-semibold ${x.c}`}>{x.n}</div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{x.l}</div>
              </div>
            ))}
          </div>
          <p className="text-xs text-slate-500">Next new customer after this import: <span className="font-semibold text-slate-700">{preview.next_id_after}</span></p>
          {preview.summary.error > 0 && (
            <p className="flex items-center gap-1.5 rounded-xl bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-700">
              <IconWarning className="shrink-0 text-sm" /> Fix the problem rows in your file, then check again.
            </p>
          )}
          <div className="max-h-[42vh] overflow-auto rounded-2xl border border-slate-200/70 bg-white/40 px-2">
            <Table head={['#', 'ID', 'Name', 'Phone', 'Status']}>
              {preview.rows.map((r: any) => (
                <tr key={r.row} className={r.status === 'skip' ? 'text-slate-400' : ''}>
                  <td className="px-2 py-2 text-xs text-slate-400">{r.row}</td>
                  <td className="px-2 py-2 font-mono text-xs">{r.code}</td>
                  <td className="px-2 py-2">{r.name}</td>
                  <td className="px-2 py-2 text-xs">{r.phone}</td>
                  <td className="px-2 py-2">
                    <Badge tone={tone[r.status]}>{r.status}</Badge>
                    {r.message && r.status !== 'new' && <div className="mt-0.5 text-[11px] text-slate-500">{r.message}</div>}
                  </td>
                </tr>
              ))}
            </Table>
          </div>
        </div>
      )}
    </Modal>
  );
}

/** Earliest real sale; before go-live, the purchase date carried over from the 2026 sheet ("Added 3 Dec 26" in notes). */
function firstPurchase(d: any): string | null {
  const dates = (d.sales ?? []).filter((s: any) => !s.voided_at).map((s: any) => s.date as string).sort();
  if (dates.length) return fmtDate(dates[0]);
  const m = /Added\s+(\d{1,2})\s+([A-Za-z]{3})[a-z]*\s+(\d{2,4})/.exec(d.notes ?? '');
  if (!m) return null;
  const year = m[3].length === 2 ? `20${m[3]}` : m[3];
  return `${Number(m[1])} ${m[2][0].toUpperCase()}${m[2].slice(1, 3).toLowerCase()} ${year}`;
}

function FirstPurchase({ date }: { date: string }) {
  return (
    <span className="mt-1 inline-flex items-center gap-1.5 rounded-full border border-violet-200/70 bg-violet-50/70 px-2.5 py-0.5 text-[11px] font-semibold text-violet-700">
      <IconSparkle size={12} weight="fill" /> First purchase · {date}
    </span>
  );
}
