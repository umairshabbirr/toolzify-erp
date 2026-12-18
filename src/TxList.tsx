// One transaction list for the whole app: rows grouped by Today / Yesterday / date, an icon per type,
// a plain-words title, one amount (green in, red out), a small status, and optional details on tap.
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { fmtDate, money } from './api.ts';
import { IconArrowRight, IconBank, IconCaretRight, IconCoins, IconIn, IconOut, IconReceipt, IconRefund } from './icons.tsx';

export type TxTone = 'in' | 'out' | 'sale' | 'neutral';
export type TxStatusTone = 'green' | 'red' | 'amber' | 'violet' | 'sky' | 'slate';

export type TxItem = {
  key: string | number;
  date: string; // YYYY-MM-DD
  tone: TxTone;
  icon?: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  amount: string; // already formatted, without sign
  sign?: '+' | '−' | '';
  status?: { label: string; tone: TxStatusTone };
  faded?: boolean; // voided / rejected / cancelled
  struck?: boolean; // amount crossed out
  to?: string; // whole row links here
  actions?: ReactNode; // always visible, under the amount on phones
  details?: ReactNode; // shown when the row is tapped
};

const chip: Record<TxTone, string> = {
  in: 'bg-emerald-500/12 text-emerald-700',
  out: 'bg-rose-500/12 text-rose-700',
  sale: 'bg-violet-500/12 text-violet-700',
  neutral: 'bg-sky-500/12 text-sky-700',
};
const amountCls: Record<TxTone, string> = { in: 'text-emerald-700', out: 'text-rose-700', sale: 'text-slate-900', neutral: 'text-slate-900' };
const dot: Record<TxStatusTone, string> = {
  green: 'bg-emerald-500',
  red: 'bg-rose-500',
  amber: 'bg-amber-500',
  violet: 'bg-violet-500',
  sky: 'bg-sky-500',
  slate: 'bg-slate-400',
};
const defaultIcon: Record<TxTone, ReactNode> = { in: <IconIn />, out: <IconOut />, sale: <IconReceipt />, neutral: <IconArrowRight /> };

function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function dayBefore(iso: string) {
  const [y, m, d] = iso.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d - 1));
  return t.toISOString().slice(0, 10);
}
export function dayLabel(date: string, today = localToday()) {
  if (date === today) return 'Today';
  if (date === dayBefore(today)) return 'Yesterday';
  return fmtDate(date);
}

/** Groups by day (newest first) and renders each group as a header plus glass rows. */
export function TxList({ items, empty = 'No transactions yet.', group = true, dense = false }: { items: TxItem[] | null | undefined; empty?: string; group?: boolean; dense?: boolean }) {
  if (!items) return null;
  if (!items.length) return <div className="py-8 text-center text-sm text-slate-500">{empty}</div>;
  const sorted = [...items].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  const groups: { label: string; rows: TxItem[] }[] = [];
  for (const it of sorted) {
    const label = group ? dayLabel(it.date) : '';
    const g = groups[groups.length - 1];
    if (g && g.label === label) g.rows.push(it);
    else groups.push({ label, rows: [it] });
  }
  return (
    <div className="space-y-4">
      {groups.map((g) => (
        <section key={g.label || 'all'}>
          {g.label && <h3 className="mb-2 px-1 text-xs font-semibold uppercase tracking-wider text-slate-500">{g.label}</h3>}
          <ul className="space-y-2">
            {g.rows.map((it) => (
              <TxRow key={it.key} it={it} dense={dense} showDate={!group} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function TxRow({ it, dense, showDate }: { it: TxItem; dense: boolean; showDate: boolean }) {
  const [open, setOpen] = useState(false);
  const expandable = !!it.details;
  const body = (
    <>
      <span className={`flex shrink-0 items-center justify-center rounded-xl ${dense ? 'h-9 w-9 text-[17px]' : 'h-10 w-10 text-[18px]'} ${chip[it.tone]}`}>{it.icon ?? defaultIcon[it.tone]}</span>
      <span className="min-w-0 flex-1">
        <span className={`line-clamp-2 block text-sm font-medium leading-snug text-slate-800 sm:truncate ${it.struck ? 'line-through' : ''}`}>{it.title}</span>
        {(it.subtitle || showDate) && (
          <span className="mt-0.5 block truncate text-xs text-slate-500">
            {showDate && fmtDate(it.date)}
            {showDate && it.subtitle ? ' · ' : ''}
            {it.subtitle}
          </span>
        )}
        {it.status && <StatusDot status={it.status} className="mt-1 flex sm:hidden" />}
      </span>
      <span className="shrink-0 text-right">
        <span className={`block whitespace-nowrap text-sm font-semibold tabular-nums ${amountCls[it.tone]} ${it.struck ? 'line-through' : ''}`}>
          {it.sign}
          {it.amount}
        </span>
        {it.status && <StatusDot status={it.status} className="mt-0.5 hidden sm:inline-flex" />}
      </span>
      {(expandable || it.to) && <IconCaretRight size={14} className={`shrink-0 text-slate-400 transition ${open ? 'rotate-90' : ''}`} />}
    </>
  );
  const rowCls = `flex w-full items-center gap-3 rounded-2xl px-3 text-left transition ${dense ? 'py-2' : 'py-2.5'}`;
  return (
    <li className={`tx-row rounded-2xl border border-white/60 bg-white/55 shadow-[0_1px_2px_rgba(40,20,80,0.04)] transition hover:border-violet-200/70 hover:bg-white/80 ${it.faded ? 'opacity-55' : ''}`}>
      {it.to ? (
        <Link to={it.to} className={rowCls}>{body}</Link>
      ) : expandable ? (
        <button type="button" onClick={() => setOpen(!open)} className={rowCls}>{body}</button>
      ) : (
        <div className={rowCls}>{body}</div>
      )}
      {it.actions && <div className="-mt-1 flex flex-wrap items-center justify-end gap-2 border-t border-slate-200/50 px-3 py-2 text-xs">{it.actions}</div>}
      {open && it.details && <div className="mx-3 mb-3 animate-rise rounded-xl border border-slate-200/70 bg-white/60 p-3 text-xs">{it.details}</div>}
    </li>
  );
}

function StatusDot({ status, className = '' }: { status: NonNullable<TxItem['status']>; className?: string }) {
  return (
    <span className={`items-center gap-1 whitespace-nowrap text-[11px] font-medium text-slate-500 ${className}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${dot[status.tone]}`} />
      {status.label}
    </span>
  );
}

// ---------------- Journal entries in plain words ----------------

export const ENTRY_LABEL: Record<string, string> = {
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

const abs = (l: any) => (l ? money(Math.abs(l.amount), l.currency) : '');

/** Turns one double-entry record into a sentence with one clear amount. */
export function describeEntry(e: any): Omit<TxItem, 'key' | 'date'> & { kind: 'in' | 'out' | 'sale' | 'move' | 'other' } {
  const lines: any[] = e.lines ?? [];
  const moneyLines = lines.filter((l) => l.account_kind === 'money');
  const inn = moneyLines.find((l) => l.amount > 0);
  const out = moneyLines.find((l) => l.amount < 0);
  const cust = lines.find((l) => l.customer_name)?.customer_name;
  const other = (kind: string) => lines.find((l) => l.account_kind === kind);
  const ref = (e.memo ?? '').replace(/^(Sale|Payment|Refund)\s+/, '');
  const voided = !!e.voided_by;
  const base = { faded: voided || e.type === 'reversal', struck: voided };
  const st = (label: string, tone: TxStatusTone) => ({ label: voided ? 'Voided' : label, tone: voided ? ('red' as const) : tone });
  switch (e.type) {
    case 'sale': {
      const ar = lines.find((l) => l.account_kind === 'receivable' && l.amount > 0) ?? lines.find((l) => l.amount > 0);
      return { ...base, kind: 'sale', tone: 'sale', icon: <IconReceipt />, title: <>Sale to <b>{cust ?? 'customer'}</b></>, subtitle: ref, amount: abs(ar), sign: '', status: st('Owed by customer', 'violet') };
    }
    case 'payment':
      return { ...base, kind: 'in', tone: 'in', icon: <IconIn />, title: <><b>{cust ?? 'Customer'}</b> paid into {inn?.account_name}</>, subtitle: ref, amount: abs(inn), sign: '+', status: st('Received', 'green') };
    case 'refund':
      return { ...base, kind: 'out', tone: out ? 'out' : 'neutral', icon: <IconRefund />, title: <>Refund to <b>{cust ?? 'customer'}</b>{out ? <> from {out.account_name}</> : null}</>, subtitle: ref, amount: abs(out ?? lines.find((l) => l.amount < 0)), sign: out ? '−' : '', status: st(out ? 'Paid back' : 'Off their balance', out ? 'red' : 'sky') };
    case 'transfer':
    case 'exchange':
      return { ...base, kind: 'move', tone: 'neutral', icon: <IconArrowRight />, title: <>{e.type === 'exchange' ? 'Exchanged' : 'Moved'} {out?.account_name} → {inn?.account_name}</>, subtitle: /^(Transfer|Exchange)\b/.test(e.memo ?? '') ? '' : e.memo ?? '', amount: abs(out), sign: '', status: st(inn && out && inn.currency !== out.currency ? `Got ${abs(inn)}` : 'Between your accounts', 'sky') };
    case 'expense': {
      const cat = other('expense');
      return { ...base, kind: 'out', tone: 'out', icon: <IconOut />, title: <>{cat?.account_name ?? 'Expense'} paid from {out?.account_name}</>, subtitle: e.memo ?? '', amount: abs(out), sign: '−', status: st(cat?.book === 'personal' ? 'Personal spending' : 'Business spending', 'red') };
    }
    case 'income': {
      const cat = other('income');
      return { ...base, kind: 'in', tone: 'in', icon: <IconIn />, title: <>{cat?.account_name ?? 'Income'} into {inn?.account_name}</>, subtitle: e.memo ?? '', amount: abs(inn), sign: '+', status: st('Received', 'green') };
    }
    case 'owner_withdrawal':
      return { ...base, kind: 'move', tone: 'neutral', icon: <IconBank />, title: <>Took money out of the business{out ? <>: {out.account_name} → {inn?.account_name ?? 'personal'}</> : null}</>, subtitle: e.memo ?? '', amount: abs(out), sign: '', status: st('Business → personal', 'sky') };
    case 'owner_capital':
      return { ...base, kind: 'move', tone: 'neutral', icon: <IconBank />, title: <>Put money into the business{out ? <>: {out.account_name} → {inn?.account_name ?? 'business'}</> : null}</>, subtitle: e.memo ?? '', amount: abs(out), sign: '', status: st('Personal → business', 'sky') };
    case 'opening': {
      const total = moneyLines.filter((l) => l.amount > 0 && l.currency !== 'USD').reduce((t, l) => t + l.amount, 0);
      return { ...base, kind: 'other', tone: 'neutral', icon: <IconCoins />, title: <>Opening balances for {moneyLines.length} account{moneyLines.length === 1 ? '' : 's'}</>, subtitle: 'Starting amounts', amount: money(total), sign: '', status: st('Starting point', 'slate') };
    }
    case 'reversal': {
      const pos = lines.find((l) => l.amount > 0);
      return { ...base, kind: 'other', tone: 'neutral', icon: <IconRefund />, title: <>Cancelled: {e.reversed_memo ?? ENTRY_LABEL[e.reversed_type] ?? 'an earlier entry'}</>, subtitle: (e.memo ?? '').replace(/^Void:\s*/, 'Reason: '), amount: abs(pos), sign: '', status: { label: 'Undoes the original', tone: 'slate' } };
    }
    default: {
      const pos = lines.find((l) => l.amount > 0);
      return { ...base, kind: 'other', tone: 'neutral', icon: <IconCoins />, title: ENTRY_LABEL[e.type] ?? e.type, subtitle: e.memo ?? '', amount: abs(pos), sign: '', status: undefined };
    }
  }
}

/** The ledger lines of an entry, shown when its row is tapped. */
export function EntryLines({ e, actions }: { e: any; actions?: ReactNode }) {
  return (
    <>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold text-slate-600">How the books recorded it</span>
        <span className="flex items-center gap-3">
          {e.sale_id && <Link to={`/sales/${e.sale_id}`} className="font-semibold text-violet-700 hover:underline">Open sale</Link>}
          {actions}
        </span>
      </div>
      {(e.lines ?? []).map((l: any) => (
        <div key={l.id} className="flex justify-between gap-3 py-0.5">
          <span className="min-w-0 truncate text-slate-700">
            {l.account_name}
            {l.customer_name ? ` · ${l.customer_name}` : ''} <span className="text-slate-400">({l.book})</span>
          </span>
          <span className={`whitespace-nowrap tabular-nums ${l.amount < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
            {l.amount > 0 ? '+' : '−'}
            {money(Math.abs(l.amount), l.currency)}
          </span>
        </div>
      ))}
      <p className="mt-2 text-slate-500">+ adds to that account, − takes away. Every entry balances to zero.{['sale', 'payment', 'refund'].includes(e.type) ? ' Sales, payments and refunds are voided from the sale page.' : ''}</p>
    </>
  );
}

/** Journal entries as transaction rows. */
export function entryItems(entries: any[] | null | undefined, onVoid?: (e: any) => void): TxItem[] | null {
  if (!entries) return null;
  return entries.map((e) => {
    const d = describeEntry(e);
    const canVoid = onVoid && !e.voided_by && e.type !== 'reversal' && !['sale', 'payment', 'refund'].includes(e.type);
    return {
      ...d,
      key: e.id,
      date: e.date,
      details: <EntryLines e={e} actions={canVoid ? <button className="font-semibold text-rose-700 hover:underline" onClick={() => onVoid!(e)}>Void entry</button> : undefined} />,
    };
  });
}

// ---------------- Sales and payments as transaction rows ----------------

/** A sale: what was sold, the total, and whether it's paid. Opens the sale. */
export function saleItem(s: any): TxItem {
  const due = s.voided_at ? 0 : s.total - (s.paid ?? 0) - (s.credited ?? 0);
  const status: TxItem['status'] = s.voided_at
    ? { label: 'Voided', tone: 'red' }
    : due <= 0
      ? { label: s.refunded > 0 ? `Paid · ${money(s.refunded)} refunded` : 'Paid', tone: 'green' }
      : (s.paid ?? 0) > 0
        ? { label: `Partly paid · ${money(due)} due`, tone: 'amber' }
        : { label: `Unpaid · ${money(due)} due`, tone: 'amber' };
  return {
    key: `s${s.id}`,
    date: s.date,
    tone: 'sale',
    icon: <IconReceipt />,
    title: <>Sale {s.number}</>,
    subtitle: s.is_opening ? 'Owed from before go-live' : <>{s.items}{s.account_codes ? <span className="font-mono text-[11px] font-semibold text-indigo-600"> · {s.account_codes}</span> : null}</>,
    amount: money(s.total),
    status,
    faded: !!s.voided_at,
    struck: !!s.voided_at,
    to: `/sales/${s.id}`,
  };
}

/** A payment received: green, with its receipt. */
export function paymentItem(p: any, opts: { onVoid?: (p: any) => void; showSale?: boolean } = {}): TxItem {
  const voided = !!p.voided_at;
  const usd = p.currency === 'USD';
  return {
    key: `p${p.id}`,
    date: p.date,
    tone: 'in',
    icon: <IconIn />,
    title: <>Paid into {p.account_name}</>,
    subtitle: <>{opts.showSale && p.sale_number ? `For ${p.sale_number} · ` : ''}{p.number}{p.method_note ? ` · Ref ${p.method_note}` : ''}{usd ? ` · ${money(p.amount, 'USD')}` : ''}</>,
    amount: money(p.pkr_amount ?? p.amount),
    sign: '+',
    status: voided ? { label: 'Voided', tone: 'red' } : { label: 'Received', tone: 'green' },
    faded: voided,
    struck: voided,
    details: (
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-slate-600">
          Receipt {p.number} · {fmtDate(p.date)} · {p.account_name}
          {p.method_note ? ` · Ref ${p.method_note}` : ''}
          {voided && p.void_reason ? ` · Voided: ${p.void_reason}` : ''}
        </span>
        <span className="flex items-center gap-3">
          {opts.showSale && p.sale_id && <Link to={`/sales/${p.sale_id}`} className="font-semibold text-violet-700 hover:underline">Open sale</Link>}
          {!voided && <Link to={`/receipt/${p.id}`} target="_blank" className="font-semibold text-violet-700 hover:underline">View receipt</Link>}
          {!voided && opts.onVoid && <button className="font-semibold text-rose-700 hover:underline" onClick={() => opts.onVoid!(p)}>Void payment</button>}
        </span>
      </div>
    ),
  };
}
