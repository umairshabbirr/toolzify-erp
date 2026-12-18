import { IconMoney } from '../icons.tsx';
import { TxList, describeEntry, entryItems } from '../TxList.tsx';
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

// ---------------- Recent entries ----------------

const FILTERS: [string, string][] = [
  ['all', 'All'],
  ['in', 'Money in'],
  ['out', 'Money out'],
  ['sale', 'Sales'],
  ['move', 'Moves'],
];

function RecentEntries({ entries, onVoid }: { entries: any[] | null; onVoid: (e: any) => void }) {
  const [filter, setFilter] = useState('all');
  const [showVoided, setShowVoided] = useState(false);
  // A voided entry and the entry that cancels it add up to nothing, so they stay out of the list unless asked for.
  const isVoidPair = (e: any) => !!e.voided_by || e.type === 'reversal';
  const voidedCount = (entries ?? []).filter(isVoidPair).length;
  const visible = entries && (showVoided ? entries : entries.filter((e) => !isVoidPair(e)));
  const items = entryItems(visible, onVoid);
  const shown = items && (filter === 'all' ? items : items.filter((it, i) => describeEntry(visible![i]).kind === filter));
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
      <TxList items={shown} empty="Nothing here yet." />
      {voidedCount > 0 && (
        <div className="mt-3 text-center">
          <button onClick={() => setShowVoided((v) => !v)} className="text-xs font-semibold text-slate-500 hover:text-violet-700">
            {showVoided ? 'Hide voided entries' : `Show voided entries (${voidedCount})`}
          </button>
        </div>
      )}
    </Card>
  );
}
