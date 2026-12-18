import { IconArrowRight, IconCaretRight, IconCoins, IconIn, IconMoney, IconOut, IconReceipt, IconRefund, IconBank } from '../icons.tsx';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { api, fmtDate, money, toMinor, toRate } from '../api.ts';
import { Alert, Badge, Button, Card, Field, Input, Modal, Page, Select, Table, useAction, useApi } from '../ui.tsx';

type Mode = 'transfer' | 'expense' | 'income' | 'withdrawal' | 'capital';
const TITLES: Record<Mode, string> = {
  transfer: 'Transfer between my accounts',
  expense: 'Record an expense',
  income: 'Record other income',
  withdrawal: 'Owner withdrawal (business → personal)',
  capital: 'Owner capital (personal → business)',
};
const TYPE_LABEL: Record<string, string> = {
  opening: 'Opening balance',
  sale: 'Sale',
  payment: 'Payment received',
  refund: 'Refund to customer',
  transfer: 'Transfer',
  exchange: 'Exchange',
  expense: 'Expense',
  income: 'Income',
  owner_withdrawal: 'Owner withdrawal',
  owner_capital: 'Owner capital',
  reversal: 'Void',
};

export default function Money() {
  const accounts = useApi<any[]>('/accounts');
  const entries = useApi<any[]>('/entries?limit=100');
  const [mode, setMode] = useState<Mode | null>(null);
  const [voiding, setVoiding] = useState<any>(null);
  const reload = () => {
    accounts.reload();
    entries.reload();
  };
  const moneyAccs = (accounts.data ?? []).filter((a) => a.kind === 'money');
  const book = (b: string) => moneyAccs.filter((a) => a.book === b);
  const total = (b: string) => book(b).reduce((t, a) => t + a.pkr_balance, 0);

  return (
    <Page
      title="Money" icon={<IconMoney />} accent="emerald"
      actions={
        <>
          <Button onClick={() => setMode('expense')}>Expense</Button>
          <Button kind="secondary" onClick={() => setMode('transfer')}>Transfer</Button>
          <Button kind="secondary" onClick={() => setMode('withdrawal')}>Owner withdrawal</Button>
          <Button kind="secondary" onClick={() => setMode('income')}>Other income</Button>
          <Button kind="ghost" onClick={() => setMode('capital')}>Owner capital</Button>
        </>
      }
    >
      <Alert>{accounts.error || entries.error}</Alert>
      {!accounts.loading && moneyAccs.length === 0 && (
        <Alert tone="info">
          No money accounts yet. Add your Easypaisa, bank and wallet accounts in <Link className="underline" to="/setup">Setup</Link> first.
        </Alert>
      )}
      <div className="mb-5 grid gap-4 md:grid-cols-2">
        {(['business', 'personal'] as const).map((b) => (
          <Card key={b} title={`${b === 'business' ? 'Business' : 'Personal'} money · ${money(total(b))}`}>
            <Table head={['Account', 'Type', 'Balance']} empty="No accounts in this book">
              {book(b).map((a) => (
                <tr key={a.id}>
                  <td className="px-2 py-2 font-medium">{a.name}</td>
                  <td className="px-2 py-2 text-slate-500">{a.subtype} · {a.currency}</td>
                  <td className="px-2 py-2 text-right">
                    {money(a.balance, a.currency)}
                    {a.currency === 'USD' && <div className="text-xs text-slate-500">≈ {money(a.pkr_balance)} at entry rates</div>}
                  </td>
                </tr>
              ))}
            </Table>
          </Card>
        ))}
      </div>

      <UsdCard />

      <RecentEntries entries={entries.data} onVoid={setVoiding} />

      {mode && <MoneyForm mode={mode} accounts={accounts.data ?? []} onClose={() => setMode(null)} onDone={() => { setMode(null); reload(); }} />}
      {voiding && <VoidEntry entry={voiding} onClose={() => setVoiding(null)} onDone={() => { setVoiding(null); reload(); }} />}
    </Page>
  );
}

function MoneyForm({ mode, accounts, onClose, onDone }: { mode: Mode; accounts: any[]; onClose: () => void; onDone: () => void }) {
  const funds = useApi<any[]>('/funds');
  const me = useApi<{ today: string }>('/me');
  const val = useApi<any>('/fx-rates/valuation');
  const act = useAction();
  const [f, setF] = useState<Record<string, string>>({ book: 'business' });
  const latestRate = val.data?.latest ? String(val.data.latest.rate / 10000) : '';
  const set = (k: string) => (e: any) => setF((x) => ({ ...x, [k]: e.target.value }));
  const moneyAccs = accounts.filter((a) => a.kind === 'money');
  const byId = (id: string) => accounts.find((a) => String(a.id) === id);

  const two = mode === 'transfer' || mode === 'withdrawal' || mode === 'capital';
  const fromBook = mode === 'withdrawal' ? 'business' : mode === 'capital' ? 'personal' : f.book;
  const toBook = mode === 'withdrawal' ? 'personal' : mode === 'capital' ? 'business' : f.book;
  const fromAcc = byId(f.from ?? '');
  const toAcc = byId(f.to ?? '');
  const acc = byId(f.account ?? '');
  const cats = useMemo(
    () => accounts.filter((a) => a.book === f.book && !a.system_key && (mode === 'expense' ? a.kind === 'expense' : a.kind === 'income' || a.kind === 'expense')),
    [accounts, f.book, mode],
  );
  const cross = two && fromAcc && toAcc && fromAcc.currency !== toAcc.currency;
  const usdFrom = two && fromAcc?.currency === 'USD' && toAcc?.currency === 'USD';

  const submit = () =>
    act.run(async () => {
      const date = f.date || me.data?.today;
      const memo = f.memo || undefined;
      if (two) {
        const body: any = { from_account_id: Number(f.from), to_account_id: Number(f.to), amount_from: toMinor(f.amount ?? ''), date, memo };
        if (f.amount_to) body.amount_to = toMinor(f.amount_to);
        if (usdFrom) body.fx_rate = toRate(f.rate || latestRate);
        if (isNaN(body.amount_from)) throw new Error('Enter the amount sent');
        const path = mode === 'transfer' ? '/transfers' : mode === 'withdrawal' ? '/owner-withdrawals' : '/owner-capital';
        await api(path, { body });
      } else {
        const body: any = { account_id: Number(f.account), category_id: Number(f.category), amount: toMinor(f.amount ?? ''), date, memo };
        if (acc?.currency === 'USD') body.fx_rate = toRate(f.rate || latestRate);
        if (mode === 'expense' && f.fund) body.fund_id = Number(f.fund);
        if (isNaN(body.amount)) throw new Error('Enter the amount');
        await api(mode === 'expense' ? '/expenses' : '/income', { body });
      }
      onDone();
    });

  const accOptions = (b: string) => moneyAccs.filter((a) => a.book === b).map((a) => <option key={a.id} value={a.id}>{a.name} ({a.currency})</option>);

  return (
    <Modal open title={TITLES[mode]} onClose={onClose}>
      <Alert>{act.error}</Alert>
      <div className="grid gap-3">
        {(mode === 'transfer' || mode === 'expense' || mode === 'income') && (
          <Field label="Book">
            <Select value={f.book} onChange={(e) => setF({ book: e.target.value, date: f.date ?? '' })}>
              <option value="business">Business</option>
              <option value="personal">Personal</option>
            </Select>
          </Field>
        )}
        {two ? (
          <>
            <div className="grid grid-cols-2 gap-3">
              <Field label={`From (${fromBook})`}>
                <Select value={f.from ?? ''} onChange={set('from')}>
                  <option value="">Pick…</option>
                  {accOptions(fromBook)}
                </Select>
              </Field>
              <Field label={`To (${toBook})`}>
                <Select value={f.to ?? ''} onChange={set('to')}>
                  <option value="">Pick…</option>
                  {accOptions(toBook)}
                </Select>
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label={`Amount sent${fromAcc ? ` (${fromAcc.currency})` : ''}`}>
                <Input inputMode="decimal" value={f.amount ?? ''} onChange={set('amount')} />
              </Field>
              <Field label={`Amount received${toAcc ? ` (${toAcc.currency})` : ''}`} hint={cross ? 'Required for an exchange' : 'Leave blank if no charge'}>
                <Input inputMode="decimal" value={f.amount_to ?? ''} onChange={set('amount_to')} />
              </Field>
            </div>
            {usdFrom && (
              <Field label="Rate today (PKR per 1 USD)">
                <Input inputMode="decimal" value={f.rate ?? latestRate} onChange={set('rate')} />
              </Field>
            )}
            {!cross && <p className="text-xs text-slate-500">If less arrives than was sent, the difference is saved as a transfer charge.</p>}
          </>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3">
              <Field label={mode === 'expense' ? 'Paid from' : 'Received in'}>
                <Select value={f.account ?? ''} onChange={set('account')}>
                  <option value="">Pick…</option>
                  {accOptions(f.book)}
                </Select>
              </Field>
              <Field label="Category">
                <Select value={f.category ?? ''} onChange={set('category')}>
                  <option value="">Pick…</option>
                  {cats.map((c) => <option key={c.id} value={c.id}>{c.name}{mode === 'income' && c.kind === 'expense' ? ' (refund)' : ''}</option>)}
                </Select>
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label={`Amount${acc ? ` (${acc.currency})` : ''}`}>
                <Input inputMode="decimal" value={f.amount ?? ''} onChange={set('amount')} />
              </Field>
              {acc?.currency === 'USD' && (
                <Field label="Rate (PKR per 1 USD)">
                  <Input inputMode="decimal" value={f.rate ?? latestRate} onChange={set('rate')} />
                </Field>
              )}
            </div>
            {mode === 'expense' && f.book === 'personal' && (
              <Field label="Fund (optional)">
                <Select value={f.fund ?? ''} onChange={set('fund')}>
                  <option value="">None</option>
                  {(funds.data ?? []).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                </Select>
              </Field>
            )}
          </>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Date">
            <Input type="date" value={f.date ?? me.data?.today ?? ''} onChange={set('date')} />
          </Field>
          <Field label={two ? 'Note (optional)' : 'Description'}>
            <Input value={f.memo ?? ''} onChange={set('memo')} />
          </Field>
        </div>
        <div className="flex justify-end gap-2">
          <Button kind="secondary" onClick={onClose}>Cancel</Button>
          <Button disabled={act.busy} onClick={submit}>{act.busy ? 'Saving…' : 'Save'}</Button>
        </div>
      </div>
    </Modal>
  );
}

function VoidEntry({ entry, onClose, onDone }: { entry: any; onClose: () => void; onDone: () => void }) {
  const act = useAction();
  const [reason, setReason] = useState('');
  return (
    <Modal open title="Void this entry?" onClose={onClose}>
      <Alert>{act.error}</Alert>
      <p className="mb-3 text-sm text-slate-600">
        Nothing is deleted. A reversing entry is added on today's books so the balances go back, and both stay in the history.
      </p>
      <Field label="Reason">
        <Input value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
      <div className="mt-4 flex justify-end gap-2">
        <Button kind="secondary" onClick={onClose}>Keep it</Button>
        <Button kind="danger" disabled={act.busy || !reason.trim()} onClick={() => act.run(async () => { await api(`/entries/${entry.id}/void`, { body: { reason } }); onDone(); })}>
          Void entry
        </Button>
      </div>
    </Modal>
  );
}

function UsdCard() {
  const val = useApi<any>('/fx-rates/valuation');
  const act = useAction();
  const [rate, setRate] = useState('');
  const d = val.data;
  if (d && !d.accounts.length) return null;
  return (
    <Card title="USD accounts" className="mb-5">
      <Alert>{act.error || val.error}</Alert>
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Field label="Today's rate (PKR per 1 USD)" className="w-full sm:w-56">
          <Input inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} />
        </Field>
        <Button
          kind="secondary"
          disabled={act.busy || !rate}
          onClick={() => act.run(async () => { await api('/fx-rates', { body: { rate: toRate(rate) } }); setRate(''); val.reload(); })}
        >
          Save rate
        </Button>
        <div className="flex h-10 items-center text-sm text-slate-500">
          Latest:&nbsp;{d?.latest ? <b className="text-slate-700">Rs {(d.latest.rate / 10000).toLocaleString('en-PK')} per $1</b> : 'none yet'}
          {d?.latest && <span className="ml-1 text-slate-400">({fmtDate(d.latest.date)})</span>}
        </div>
      </div>
      <Table head={['Account', 'USD', 'Recorded PKR value', 'Worth today', 'Difference']}>
        {(d?.accounts ?? []).map((a: any) => (
          <tr key={a.id}>
            <td className="px-2 py-2">{a.name}</td>
            <td className="px-2 py-2">{money(a.usd, 'USD')}</td>
            <td className="px-2 py-2">{money(a.book_pkr)}</td>
            <td className="px-2 py-2">{a.value_now === null ? '—' : money(a.value_now)}</td>
            <td className={`px-2 py-2 ${a.difference > 0 ? 'text-emerald-700' : a.difference < 0 ? 'text-rose-700' : ''}`}>{a.difference === null ? '—' : money(a.difference)}</td>
          </tr>
        ))}
      </Table>
      <p className="mt-2 text-xs text-slate-500">The difference is a gain or loss on paper only. It becomes real when you exchange the USD, and the exchange records it.</p>
    </Card>
  );
}

// ---------------- Recent entries in plain words ----------------

type Tone = 'in' | 'out' | 'neutral' | 'sale';
type Story = { icon: React.ReactNode; tone: Tone; title: React.ReactNode; detail: string; amount: string; sign: '+' | '−' | ''; caption: string };

const money_ = (l: any) => (l ? money(Math.abs(l.amount), l.currency) : '');

/** Turns one double-entry record into a sentence with one clear amount. */
function describe(e: any): Story {
  const lines: any[] = e.lines ?? [];
  const moneyLines = lines.filter((l) => l.account_kind === 'money');
  const inn = moneyLines.find((l) => l.amount > 0);
  const out = moneyLines.find((l) => l.amount < 0);
  const cust = lines.find((l) => l.customer_name)?.customer_name;
  const other = (kind: string) => lines.find((l) => l.account_kind === kind);
  const memoRef = (e.memo ?? '').replace(/^(Sale|Payment|Refund)\s+/, '');
  switch (e.type) {
    case 'sale': {
      const ar = lines.find((l) => l.account_kind === 'receivable' && l.amount > 0) ?? lines.find((l) => l.amount > 0);
      return { icon: <IconReceipt />, tone: 'sale', title: <>Sale to <b>{cust ?? 'customer'}</b></>, detail: memoRef, amount: money_(ar), sign: '', caption: 'Added to what they owe' };
    }
    case 'payment':
      return { icon: <IconIn />, tone: 'in', title: <><b>{cust ?? 'Customer'}</b> paid into {inn?.account_name}</>, detail: memoRef, amount: money_(inn), sign: '+', caption: 'Money in' };
    case 'refund':
      return { icon: <IconRefund />, tone: 'out', title: <>Refund to <b>{cust ?? 'customer'}</b>{out ? <> from {out.account_name}</> : null}</>, detail: memoRef, amount: money_(out ?? lines.find((l) => l.amount < 0)), sign: out ? '−' : '', caption: out ? 'Money out' : 'Taken off what they owe' };
    case 'transfer':
    case 'exchange':
      return { icon: <IconArrowRight />, tone: 'neutral', title: <>{e.type === 'exchange' ? 'Exchanged' : 'Moved'} {out?.account_name} → {inn?.account_name}</>, detail: /^(Transfer|Exchange)\b/.test(e.memo ?? '') ? '' : e.memo ?? '', amount: money_(out), sign: '', caption: inn && out && inn.currency !== out.currency ? `Got ${money_(inn)}` : 'Between your accounts' };
    case 'expense': {
      const cat = other('expense');
      return { icon: <IconOut />, tone: 'out', title: <>{cat?.account_name ?? 'Expense'} paid from {out?.account_name}</>, detail: e.memo ?? '', amount: money_(out), sign: '−', caption: `${cat?.book === 'personal' ? 'Personal' : 'Business'} spending` };
    }
    case 'income': {
      const cat = other('income');
      return { icon: <IconIn />, tone: 'in', title: <>{cat?.account_name ?? 'Income'} into {inn?.account_name}</>, detail: e.memo ?? '', amount: money_(inn), sign: '+', caption: 'Money in' };
    }
    case 'owner_withdrawal':
      return { icon: <IconBank />, tone: 'neutral', title: <>Took money out of the business{out ? <>: {out.account_name} → {inn?.account_name ?? 'personal'}</> : null}</>, detail: e.memo ?? '', amount: money_(out), sign: '', caption: 'Business → personal' };
    case 'owner_capital':
      return { icon: <IconBank />, tone: 'neutral', title: <>Put money into the business{out ? <>: {out.account_name} → {inn?.account_name ?? 'business'}</> : null}</>, detail: e.memo ?? '', amount: money_(out), sign: '', caption: 'Personal → business' };
    case 'opening': {
      const total = moneyLines.filter((l) => l.amount > 0 && l.currency !== 'USD').reduce((t, l) => t + l.amount, 0);
      return { icon: <IconCoins />, tone: 'neutral', title: <>Opening balances for {moneyLines.length} account{moneyLines.length === 1 ? '' : 's'}</>, detail: 'Starting amounts', amount: money(total), sign: '', caption: 'Starting point' };
    }
    case 'reversal': {
      const pos = lines.find((l) => l.amount > 0);
      return { icon: <IconRefund />, tone: 'neutral', title: <>Cancelled: {e.reversed_memo ?? (TYPE_LABEL[e.reversed_type] ?? 'an earlier entry')}</>, detail: (e.memo ?? '').replace(/^Void:\s*/, 'Reason: '), amount: money_(pos), sign: '', caption: 'Undoes the original' };
    }
    default: {
      const pos = lines.find((l) => l.amount > 0);
      return { icon: <IconCoins />, tone: 'neutral', title: TYPE_LABEL[e.type] ?? e.type, detail: e.memo ?? '', amount: money_(pos), sign: '', caption: '' };
    }
  }
}

const toneCls: Record<Tone, { chip: string; amount: string }> = {
  in: { chip: 'bg-emerald-500/12 text-emerald-700', amount: 'text-emerald-700' },
  out: { chip: 'bg-rose-500/12 text-rose-700', amount: 'text-rose-700' },
  sale: { chip: 'bg-violet-500/12 text-violet-700', amount: 'text-slate-900' },
  neutral: { chip: 'bg-sky-500/12 text-sky-700', amount: 'text-slate-900' },
};

const FILTERS: [string, string, (s: Story, e: any) => boolean][] = [
  ['all', 'All', () => true],
  ['in', 'Money in', (s) => s.tone === 'in'],
  ['out', 'Money out', (s) => s.tone === 'out'],
  ['sale', 'Sales', (s) => s.tone === 'sale'],
  ['moves', 'Moves', (_s, e) => ['transfer', 'exchange', 'owner_withdrawal', 'owner_capital'].includes(e.type)],
];

function RecentEntries({ entries, onVoid }: { entries: any[] | null; onVoid: (e: any) => void }) {
  const [filter, setFilter] = useState('all');
  const [open, setOpen] = useState<number | null>(null);
  const rows = (entries ?? []).map((e) => ({ e, s: describe(e) }));
  const test = FILTERS.find((f) => f[0] === filter)![2];
  const shown = rows.filter(({ e, s }) => test(s, e));
  return (
    <Card
      title="Recent entries"
      actions={
        <div className="flex flex-wrap gap-1 rounded-2xl bg-slate-100/70 p-1">
          {FILTERS.map(([k, label]) => (
            <button key={k} onClick={() => setFilter(k)} className={`rounded-xl px-3 py-1 text-xs font-semibold transition ${filter === k ? 'bg-white text-violet-700 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>
              {label}
            </button>
          ))}
        </div>
      }
    >
      {entries && shown.length === 0 && <div className="py-8 text-center text-sm text-slate-500">Nothing here yet.</div>}
      <ul className="-mx-2 divide-y divide-slate-200/60">
        {shown.map(({ e, s }) => {
          const voided = !!e.voided_by;
          const isReversal = e.type === 'reversal';
          const canVoid = !voided && !isReversal && !['sale', 'payment', 'refund'].includes(e.type);
          const expanded = open === e.id;
          const t = toneCls[s.tone];
          return (
            <li key={e.id} className={voided || isReversal ? 'opacity-55' : ''}>
              <button type="button" onClick={() => setOpen(expanded ? null : e.id)} className="flex w-full items-center gap-3 rounded-2xl px-2 py-3 text-left transition hover:bg-violet-50/60">
                <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[18px] ${t.chip}`}>{s.icon}</span>
                <span className="min-w-0 flex-1">
                  <span className={`line-clamp-2 block text-sm leading-snug text-slate-800 sm:truncate ${voided ? 'line-through' : ''}`}>{s.title}</span>
                  <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-slate-500">
                    <span>{fmtDate(e.date)}</span>
                    {s.detail && <><span>·</span><span className="truncate">{s.detail}</span></>}
                    {voided && <Badge tone="red">Voided</Badge>}
                  </span>
                </span>
                <span className="shrink-0 text-right">
                  <span className={`block whitespace-nowrap text-sm font-semibold tabular-nums ${t.amount} ${voided ? 'line-through' : ''}`}>{s.sign}{s.amount}</span>
                  {s.caption && <span className="hidden whitespace-nowrap text-[11px] text-slate-500 sm:block">{s.caption}</span>}
                </span>
                <IconCaretRight size={14} className={`shrink-0 text-slate-400 transition ${expanded ? 'rotate-90' : ''}`} />
              </button>
              {expanded && (
                <div className="mb-3 ml-2 mr-2 animate-rise sm:ml-[3.25rem] rounded-2xl border border-slate-200/70 bg-white/50 p-3 text-xs">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-slate-600">How the books recorded it</span>
                    <span className="flex items-center gap-3">
                      {e.sale_id && <Link to={`/sales/${e.sale_id}`} className="font-semibold text-violet-700 hover:underline">Open sale</Link>}
                      {canVoid && <button className="font-semibold text-rose-700 hover:underline" onClick={() => onVoid(e)}>Void entry</button>}
                    </span>
                  </div>
                  {e.lines.map((l: any) => (
                    <div key={l.id} className="flex justify-between gap-3 py-0.5">
                      <span className="min-w-0 truncate text-slate-700">
                        {l.account_name}
                        {l.customer_name ? ` · ${l.customer_name}` : ''} <span className="text-slate-400">({l.book})</span>
                      </span>
                      <span className={`whitespace-nowrap tabular-nums ${l.amount < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                        {l.amount > 0 ? '+' : '−'}{money(Math.abs(l.amount), l.currency)}
                      </span>
                    </div>
                  ))}
                  <p className="mt-2 text-slate-500">+ adds to that account, − takes away. Every entry balances to zero.{['sale', 'payment', 'refund'].includes(e.type) ? ' Sales, payments and refunds are voided from the sale page.' : ''}</p>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
