import { IconCheckCircle, IconChecklist, IconSetup } from '../icons.tsx';
import { useState } from 'react';
import { api, fmtDate, money, toMinor, toRate } from '../api.ts';
import { Alert, Badge, Button, Card, Field, HelpTip, Input, Modal, Page, Select, Table, Textarea, useAction, useApi } from '../ui.tsx';

const KIND_LABEL: Record<string, string> = { money: 'Money accounts', expense: 'Expense categories', income: 'Income categories' };

export default function Setup() {
  const [showArchived, setShowArchived] = useState(false);
  const accounts = useApi<any[]>(`/accounts${showArchived ? '?archived=1' : ''}`);
  const [add, setAdd] = useState<{ book: string; kind: string } | null>(null);
  const [edit, setEdit] = useState<any>(null);
  const editable = (accounts.data ?? []).filter((a) => !a.system_key);

  return (
    <Page title="Setup" icon={<IconSetup />} accent="violet">
      <Alert>{accounts.error}</Alert>
      <GoLiveChecklist reloadKey={accounts.data} />
      <TestMode />
      <OpeningBalances accounts={accounts.data ?? []} onDone={accounts.reload} />

      <div className="mb-2 mt-6 flex items-center justify-between">
        <h2 className="text-base font-semibold text-slate-800">Accounts and categories</h2>
        <label className="flex items-center gap-2 text-sm text-slate-600">
          <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> Show archived
        </label>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {(['business', 'personal'] as const).map((book) => (
          <div key={book} className="space-y-4">
            {(['money', 'expense', 'income'] as const).map((kind) => {
              const rows = editable.filter((a) => a.book === book && a.kind === kind);
              return (
                <Card
                  key={kind}
                  title={`${book === 'business' ? 'Business' : 'Personal'} · ${KIND_LABEL[kind]}`}
                  actions={<Button kind="ghost" onClick={() => setAdd({ book, kind })}>+ Add</Button>}
                >
                  {rows.length === 0 ? (
                    <p className="text-sm text-slate-500">None yet.</p>
                  ) : (
                    <ul className="divide-y divide-slate-100 text-sm">
                      {rows.map((a) => (
                        <li key={a.id} className={`flex items-center justify-between gap-2 py-2 ${a.archived_at ? 'text-slate-400' : ''}`}>
                          <span>
                            {a.name}
                            {kind === 'money' && <span className="ml-1 text-xs text-slate-500">{a.subtype} · {a.currency}</span>}
                            {a.archived_at && <Badge>archived</Badge>}
                          </span>
                          <span className="flex items-center gap-2">
                            {kind === 'money' && <span className="text-xs">{money(a.balance, a.currency)}</span>}
                            <Button kind="ghost" onClick={() => setEdit(a)}>Edit</Button>
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
              );
            })}
          </div>
        ))}
      </div>

      <div className="mt-6 grid gap-4 md:grid-cols-2">
        <Funds />
        <Settings />
        <MonthLock />
        <Profile />
        <ChangePassword />
      </div>

      {add && <AddAccount {...add} onClose={() => setAdd(null)} onDone={() => { setAdd(null); accounts.reload(); }} />}
      {edit && <EditAccount account={edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); accounts.reload(); }} />}
    </Page>
  );
}

function AddAccount({ book, kind, onClose, onDone }: { book: string; kind: string; onClose: () => void; onDone: () => void }) {
  const act = useAction();
  const [f, setF] = useState({ name: '', subtype: 'wallet', currency: 'PKR', notes: '' });
  const set = (k: string) => (e: any) => setF((x) => ({ ...x, [k]: e.target.value }));
  return (
    <Modal open title={`Add ${book} ${kind === 'money' ? 'money account' : `${kind} category`}`} onClose={onClose}>
      <Alert>{act.error}</Alert>
      <div className="grid gap-3">
        <Field label="Name">
          <Input value={f.name} onChange={set('name')} placeholder={kind === 'money' ? 'e.g. Easypaisa (business)' : 'e.g. Rent'} />
        </Field>
        {kind === 'money' && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Type">
              <Select value={f.subtype} onChange={set('subtype')}>
                <option value="wallet">Mobile wallet</option>
                <option value="bank">Bank</option>
                <option value="cash">Cash</option>
                <option value="exchange">Crypto / exchange</option>
                <option value="other">Other</option>
              </Select>
            </Field>
            <Field label="Currency">
              <Select value={f.currency} onChange={set('currency')}>
                <option value="PKR">PKR</option>
                <option value="USD">USD / USDT</option>
              </Select>
            </Field>
          </div>
        )}
        <Field label="Notes (optional)" hint="Don't store passwords or PINs here.">
          <Textarea value={f.notes} onChange={set('notes')} />
        </Field>
        <div className="flex justify-end gap-2">
          <Button kind="secondary" onClick={onClose}>Cancel</Button>
          <Button disabled={act.busy || !f.name.trim()} onClick={() => act.run(async () => { await api('/accounts', { body: { ...f, book, kind } }); onDone(); })}>
            Add
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function EditAccount({ account, onClose, onDone }: { account: any; onClose: () => void; onDone: () => void }) {
  const act = useAction();
  const [name, setName] = useState(account.name);
  const [notes, setNotes] = useState(account.notes ?? '');
  const save = (extra: Record<string, unknown> = {}) =>
    act.run(async () => {
      await api(`/accounts/${account.id}`, { method: 'PUT', body: { name, notes, ...extra } });
      onDone();
    });
  return (
    <Modal open title={`Edit ${account.name}`} onClose={onClose}>
      <Alert>{act.error}</Alert>
      <div className="grid gap-3">
        <Field label="Name">
          <Input value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Notes">
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        <div className="flex justify-between gap-2">
          <Button kind={account.archived_at ? 'secondary' : 'danger'} disabled={act.busy} onClick={() => save({ archived: !account.archived_at })}>
            {account.archived_at ? 'Restore' : 'Archive'}
          </Button>
          <div className="flex gap-2">
            <Button kind="secondary" onClick={onClose}>Cancel</Button>
            <Button disabled={act.busy} onClick={() => save()}>Save</Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

function OpeningBalances({ accounts, onDone }: { accounts: any[]; onDone: () => void }) {
  const settings = useApi<Record<string, string>>('/settings');
  const entries = useApi<any[]>('/entries?limit=500');
  const act = useAction();
  const [vals, setVals] = useState<Record<string, string>>({});
  const [rate, setRate] = useState('');
  const [ok, setOk] = useState('');
  const moneyAccs = accounts.filter((a) => a.kind === 'money' && !a.archived_at);
  const posted = (entries.data ?? []).filter((e) => e.type === 'opening' && !e.voided_by);
  const hasUsd = moneyAccs.some((a) => a.currency === 'USD' && vals[a.id]);

  const submit = () =>
    act.run(async () => {
      setOk('');
      const balances = moneyAccs
        .filter((a) => vals[a.id]?.trim())
        .map((a) => {
          const amount = toMinor(vals[a.id]);
          if (isNaN(amount)) throw new Error(`Check the amount for ${a.name}`);
          return { account_id: a.id, amount, fx_rate: a.currency === 'USD' ? toRate(rate) : undefined };
        });
      await api('/opening-balances', { body: { balances } });
      setVals({});
      setOk('Opening balances saved.');
      entries.reload();
      onDone();
    });

  return (
    <Card title={`Opening balances on ${fmtDate(settings.data?.go_live_date)}`}>
      <Alert tone="good">{ok}</Alert>
      <Alert>{act.error || entries.error}</Alert>
      <p className="mb-3 flex items-center text-sm text-slate-600">
        What each account holds at the start of {fmtDate(settings.data?.go_live_date)}.
        <HelpTip>Add your accounts below first. Money customers still owe you and running subscriptions are added from each customer's page.</HelpTip>
      </p>
      {posted.length > 0 && (
        <Alert tone="info">
          {posted.length} already saved. To fix one, void it in Money and enter it again.
        </Alert>
      )}
      {moneyAccs.length === 0 ? (
        <p className="text-sm text-slate-500">No money accounts yet.</p>
      ) : (
        <>
          <Table head={['Account', 'Book', 'Balance on go-live']}>
            {moneyAccs.map((a) => (
              <tr key={a.id}>
                <td className="px-2 py-2">{a.name} <span className="text-xs text-slate-500">{a.currency}</span></td>
                <td className="px-2 py-2 text-slate-500">{a.book}</td>
                <td className="px-2 py-2">
                  <Input inputMode="decimal" className="max-w-40" value={vals[a.id] ?? ''} onChange={(e) => setVals((v) => ({ ...v, [a.id]: e.target.value }))} placeholder="0" />
                </td>
              </tr>
            ))}
          </Table>
          {hasUsd && (
            <Field label="USD rate for opening (PKR per 1 USD)" className="mt-3 max-w-xs">
              <Input inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} />
            </Field>
          )}
          <div className="mt-3 flex justify-end">
            <Button disabled={act.busy || !Object.values(vals).some((v) => v.trim())} onClick={submit}>Save opening balances</Button>
          </div>
        </>
      )}
    </Card>
  );
}

function Funds() {
  const funds = useApi<any[]>('/funds');
  const total = (funds.data ?? []).reduce((t, f) => t + f.percent_bp, 0);
  return (
    <Card title="Personal funds">
      <Alert>{funds.error}</Alert>
      <ul className="divide-y divide-slate-100 text-sm">
        {(funds.data ?? []).map((f) => (
          <li key={f.id} className="flex justify-between py-2">
            <span>{f.name}</span>
            <span>{(f.percent_bp / 100).toFixed(0)}%</span>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-slate-500">
        Total {(total / 100).toFixed(0)}% · Manage on the <a className="text-violet-700 underline" href="/funds">Funds</a> page
      </p>
    </Card>
  );
}

function Settings() {
  const s = useApi<Record<string, string>>('/settings');
  const act = useAction();
  const [f, setF] = useState<Record<string, string> | null>(null);
  const [ok, setOk] = useState('');
  const v = f ?? s.data ?? {};
  const set = (k: string) => (e: any) => setF({ ...v, [k]: e.target.value });
  return (
    <Card title="Business settings">
      <Alert>{act.error || s.error}</Alert>
      <Alert tone="good">{ok}</Alert>
      <div className="grid gap-3">
        <Field label="Business name">
          <Input value={v.business_name ?? ''} onChange={set('business_name')} />
        </Field>
        <Field label="WhatsApp number on receipts" hint="With country code, e.g. 923994156445">
          <Input value={v.whatsapp_number ?? ''} onChange={set('whatsapp_number')} />
        </Field>
        <Field label="Receipt footer (optional)">
          <Textarea value={v.receipt_footer ?? ''} onChange={set('receipt_footer')} />
        </Field>
        <Field label="Reminder days before expiry" hint="e.g. 7,3,1">
          <Input value={v.reminder_days ?? ''} onChange={set('reminder_days')} />
        </Field>
        <Field label="Reminder message" help="{{Product Name}}, {{Account Email}} and {{Expiry Date}} are filled in for each customer ({name} {price} {days} also work). A line with no email is left out.">
          <Textarea rows={11} value={v.reminder_template ?? ''} onChange={set('reminder_template')} />
        </Field>
        <Field label="Message after expiry" help="Sent once, within a week after a subscription expires.">
          <Textarea rows={3} value={v.reminder_template_expired ?? ''} onChange={set('reminder_template_expired')} />
        </Field>
        <Field
          label="Refund per day"
          help={(v.refund_basis ?? 'subscription') === 'warranty'
            ? 'Rs 1,000 for 30 days, 25-day warranty, stopped on day 10: 1,000 ÷ 25 × 15 = Rs 600'
            : 'Rs 1,000 for 30 days, 25-day warranty, stopped on day 10: 1,000 ÷ 30 × 15 = Rs 500'}
        >
          <Select value={v.refund_basis ?? 'subscription'} onChange={set('refund_basis')}>
            <option value="subscription">Price ÷ subscription days</option>
            <option value="warranty">Price ÷ warranty days</option>
          </Select>
        </Field>
        <div className="flex justify-end">
          <Button
            disabled={act.busy || !f}
            onClick={() =>
              act.run(async () => {
                const { business_name, whatsapp_number, receipt_footer, reminder_days, reminder_template, reminder_template_expired, refund_basis } = v;
                s.setData(await api('/settings', { method: 'PUT', body: { business_name, whatsapp_number, receipt_footer, reminder_days, reminder_template, reminder_template_expired, refund_basis } }));
                setF(null);
                setOk('Settings saved.');
              })
            }
          >
            Save settings
          </Button>
        </div>
      </div>
    </Card>
  );
}

function Profile() {
  const me = useApi<{ name: string; email: string }>('/me');
  const act = useAction();
  const [name, setName] = useState<string | null>(null);
  const [ok, setOk] = useState('');
  return (
    <Card title="Your profile">
      <Alert>{act.error}</Alert>
      <Alert tone="good">{ok}</Alert>
      <div className="grid gap-3">
        <Field label="Your name" hint="Shown in the greeting and on every activity log entry">
          <Input value={name ?? me.data?.name ?? ''} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Sign-in email">
          <Input value={me.data?.email ?? ''} disabled />
        </Field>
        <div className="flex justify-end">
          <Button disabled={act.busy || name === null} onClick={() => act.run(async () => { await api('/me', { method: 'PUT', body: { name } }); setOk('Saved. Refresh to see it in the greeting.'); setName(null); me.reload(); })}>
            Save name
          </Button>
        </div>
      </div>
    </Card>
  );
}

function ChangePassword() {
  const act = useAction();
  const [f, setF] = useState({ current_password: '', new_password: '', confirm: '' });
  const [ok, setOk] = useState('');
  const set = (k: string) => (e: any) => setF((x) => ({ ...x, [k]: e.target.value }));
  return (
    <Card title="Change password">
      <Alert>{act.error}</Alert>
      <Alert tone="good">{ok}</Alert>
      <div className="grid gap-3">
        <Field label="Current password">
          <Input type="password" autoComplete="current-password" value={f.current_password} onChange={set('current_password')} />
        </Field>
        <Field label="New password" hint="At least 10 characters">
          <Input type="password" autoComplete="new-password" value={f.new_password} onChange={set('new_password')} />
        </Field>
        <Field label="Repeat new password">
          <Input type="password" autoComplete="new-password" value={f.confirm} onChange={set('confirm')} />
        </Field>
        <div className="flex flex-wrap justify-end gap-2">
          <Button kind="secondary" onClick={() => act.run(async () => { await api('/auth/logout', { body: { everywhere: true } }); location.reload(); })}>
            Sign out everywhere
          </Button>
          <Button
            disabled={act.busy || !f.new_password}
            onClick={() =>
              act.run(async () => {
                setOk('');
                if (f.new_password !== f.confirm) throw new Error('The two new passwords are different');
                await api('/auth/password', { body: { current_password: f.current_password, new_password: f.new_password } });
                setF({ current_password: '', new_password: '', confirm: '' });
                setOk('Password changed.');
              })
            }
          >
            Change password
          </Button>
        </div>
      </div>
    </Card>
  );
}

function MonthLock() {
  const s = useApi<Record<string, string>>('/settings');
  const me = useApi<{ today: string }>('/me');
  const act = useAction();
  const [reason, setReason] = useState('');
  const locked = s.data?.locked_through ?? '';
  const today = me.data?.today ?? '';
  const prevMonth = today ? new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 2, 1)).toISOString().slice(0, 7) : '';
  const lockedMonth = locked.slice(0, 7);
  const goLive = (s.data?.go_live_date ?? '').slice(0, 7);
  const canClose = prevMonth && prevMonth >= goLive && prevMonth > lockedMonth;
  const nextToClose = lockedMonth
    ? new Date(Date.UTC(Number(lockedMonth.slice(0, 4)), Number(lockedMonth.slice(5, 7)), 1)).toISOString().slice(0, 7)
    : goLive;
  const before = lockedMonth ? new Date(Date.UTC(Number(lockedMonth.slice(0, 4)), Number(lockedMonth.slice(5, 7)) - 2, 1)).toISOString().slice(0, 7) : '';
  return (
    <Card title="Close a month">
      <Alert>{act.error || s.error}</Alert>
      <p className="mb-3 text-sm text-slate-600">
        {locked ? <>Closed up to <b>{fmtDate(locked)}</b>. Nothing can be recorded on or before that date.</> : 'No month is closed yet.'}
        <HelpTip>Close a month once you've checked its numbers, so nothing in it can change by mistake.</HelpTip>
      </p>
      <div className="flex flex-wrap gap-2">
        {canClose && (
          <Button onClick={() => act.run(async () => { await api('/month-lock', { body: { month: nextToClose <= prevMonth ? nextToClose : prevMonth } }); s.reload(); })}>
            Close {new Date((nextToClose <= prevMonth ? nextToClose : prevMonth) + '-01T00:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })}
          </Button>
        )}
      </div>
      {locked && (
        <div className="mt-4 grid gap-2">
          <Field label="Reopen the last closed month: reason">
            <Input value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          <div>
            <Button kind="danger" disabled={act.busy || !reason.trim()} onClick={() => act.run(async () => { await api('/month-lock', { body: { month: before >= goLive ? before : '', reason } }); setReason(''); s.reload(); })}>
              Reopen {new Date(lockedMonth + '-01T00:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })}
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}

/** Before go-live: allow practice entries with earlier dates, and wipe them in one step. */
/** Go-live checklist, worked out from your data. Shown until a week after go-live. */
function GoLiveChecklist({ reloadKey }: { reloadKey: unknown }) {
  const c = useApi<any>('/go-live', [reloadKey]);
  const d = c.data;
  if (!d || !d.go_live_date) return null;
  const weekAfter = new Date(Date.parse(d.go_live_date + 'T00:00:00Z') + 7 * 86400000).toISOString().slice(0, 10);
  if (d.today > weekAfter) return null;
  const required = d.items.filter((i: any) => i.done !== null);
  const doneCount = required.filter((i: any) => i.done).length;
  return (
    <Card
      className="mb-5"
      title={
        <span className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-violet-500/12 text-[17px] text-violet-700"><IconChecklist /></span>
          Go-live checklist · {fmtDate(d.go_live_date)}
          <Badge tone={doneCount === required.length ? 'green' : 'amber'}>{doneCount}/{required.length}</Badge>
        </span>
      }
    >
      <ul className="grid gap-x-6 gap-y-2 md:grid-cols-2">
        {d.items.map((i: any) => (
          <li key={i.key} className="flex items-start gap-2.5 text-sm">
            <span className={`mt-0.5 text-[18px] ${i.done ? 'text-emerald-600' : i.done === false ? 'text-slate-300' : 'text-sky-500'}`}>
              {i.done === null ? <span className="inline-block h-[18px] w-[18px] text-center text-xs leading-[18px]">○</span> : <IconCheckCircle weight={i.done ? 'fill' : 'regular'} />}
            </span>
            <span className="min-w-0">
              <span className={`block ${i.done ? 'text-slate-500' : 'font-medium text-slate-800'}`}>{i.label}</span>
              {i.detail && <span className="block text-xs text-slate-500">{i.detail}</span>}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-3 flex items-center text-xs text-slate-500">○ items are optional<HelpTip>On go-live day: delete test data (below), then enter opening balances dated {fmtDate(d.go_live_date)}.</HelpTip></p>
    </Card>
  );
}

function TestMode() {
  const st = useApi<any>('/test-mode');
  const act = useAction();
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState('');
  const d = st.data;
  if (!d || !d.go_live_date || d.today >= d.go_live_date) return null;
  const total = d.counts.sales + d.counts.payments + d.counts.entries + d.counts.fund_moves + (d.counts.purchases ?? 0);
  return (
    <section id="test-mode" className={`mb-6 rounded-3xl border p-5 ${d.on ? 'border-amber-300/70 bg-amber-500/[0.07]' : 'glass'}`}>
      <Alert>{act.error || st.error}</Alert>
      <div className="flex flex-wrap items-start gap-4">
        <div className="min-w-[min(100%,18rem)] flex-1">
          <div className="flex items-center gap-2">
            <h2 className="text-[15px] font-semibold text-slate-900">Test mode</h2>
            {d.on && <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider text-amber-700">On</span>}
          </div>
          <p className="mt-1 text-sm text-slate-600">
            {d.on
              ? <>Practice entries dated before {fmtDate(d.go_live_date)} are allowed. Turns off by itself on go-live.</>
              : <>Dates before {fmtDate(d.go_live_date)} are blocked.</>}
          </p>
          {total > 0 && (
            <p className="mt-2 text-xs text-slate-500">
              Test data: {d.counts.sales} sales · {d.counts.payments} payments · {d.counts.entries} other entries · {d.counts.fund_moves} fund moves · {d.counts.purchases ?? 0} purchases
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button kind="secondary" disabled={act.busy} onClick={() => act.run(async () => { await api('/test-mode', { method: 'PUT', body: { on: !d.on } }); st.reload(); })}>
            {d.on ? 'Turn off' : 'Turn on'}
          </Button>
          <Button kind="danger" disabled={act.busy || total === 0} onClick={() => { setTyped(''); setConfirming(true); }}>Delete test data</Button>
        </div>
      </div>
      {confirming && (
        <Modal
          open
          size="sm"
          title="Delete all test data?"
          description={<>Removes every entry dated before {fmtDate(d.go_live_date)}. Customers, products, accounts and inventory stay. <b>This can't be undone.</b><HelpTip>Sales, payments, purchases, expenses, transfers and fund moves go. Opening balances stay, except voided ones, which go with the entries that cancel them.</HelpTip></>}
          onClose={() => setConfirming(false)}
          footer={
            <>
              <Button kind="secondary" onClick={() => setConfirming(false)}>Cancel</Button>
              <Button
                kind="danger"
                disabled={act.busy || typed.trim().toUpperCase() !== 'DELETE TEST DATA'}
                onClick={() => act.run(async () => { await api('/test-mode/reset', { body: { confirm: typed } }); setConfirming(false); st.reload(); })}
              >
                {act.busy ? 'Deleting…' : 'Delete test data'}
              </Button>
            </>
          }
        >
          <Field label="Type DELETE TEST DATA to confirm">
            <Input value={typed} onChange={(e) => setTyped(e.target.value)} autoFocus autoComplete="off" />
          </Field>
        </Modal>
      )}
    </section>
  );
}
