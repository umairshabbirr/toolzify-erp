// One transaction list for the whole app: rows grouped by Today / Yesterday / date, an icon per type,
// a plain-words title, one amount (green in, red out), a small status, and optional details on tap.
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { fmtDate, money } from './api.ts';
import { IconArrowRight, IconBank, IconCaretRight, IconCoins, IconIn, IconOut, IconReceipt, IconRefund, IconTruck } from './icons.tsx';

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
  owner_capital: 'Owner investment',
  reversal: 'Void',
  purchase: 'Purchase',
  supplier_payment: 'Supplier payment',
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
    case 'purchase': {
      const sup = lines.find((l) => l.supplier_name)?.supplier_name;
      const cat = other('expense');
      return { ...base, kind: 'other', tone: 'neutral', icon: <IconTruck />, title: <>Bought from <b>{sup ?? 'supplier'}</b></>, subtitle: (e.memo ?? '').replace(/^Purchase\s+/, ''), amount: abs(cat), sign: '', status: st('Owed to supplier', 'amber') };
    }
    case 'supplier_payment': {
      const sup = lines.find((l) => l.supplier_name)?.supplier_name;
      return { ...base, kind: 'out', tone: 'out', icon: <IconTruck />, title: <>Paid <b>{sup ?? 'supplier'}</b> from {out?.account_name}</>, subtitle: ref.replace(/^Supplier payment\s+/, ''), amount: abs(out), sign: '−', status: st('Paid', 'red') };
    }
    case 'opening': {
      const sup = lines.find((l) => l.supplier_name)?.supplier_name;
      if (sup || (cust && !moneyLines.length)) {
        const owed = lines.find((l) => l.account_kind === (sup ? 'payable' : 'receivable'));
        return { ...base, kind: 'other', tone: 'neutral', icon: <IconCoins />, title: sup ? <>You owed <b>{sup}</b> before go-live</> : <><b>{cust}</b> owed you before go-live</>, subtitle: 'Opening balance', amount: abs(owed), sign: '', status: st('Starting point', 'slate') };
      }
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

/** The short facts shown when a row is tapped: a few label/value pairs and small links. */
export function TxDetails({ facts, links, voidLabel, onVoid }: { facts: [string, ReactNode][]; links?: ReactNode; voidLabel?: string; onVoid?: () => void }) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 sm:grid-cols-[auto_1fr_auto_1fr]">
        {facts
          .filter(([, v]) => v !== null && v !== undefined && v !== '')
          .map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-slate-500">{k}</dt>
              <dd className="min-w-0 truncate font-medium text-slate-800">{v}</dd>
            </div>
          ))}
      </dl>
      {(links || onVoid) && (
        <div className="flex shrink-0 flex-wrap items-center gap-3">
          {links}
          {onVoid && <button className="font-semibold text-rose-700 hover:underline" onClick={onVoid}>{voidLabel ?? 'Void'}</button>}
        </div>
      )}
    </div>
  );
}

const linkCls = 'font-semibold text-violet-700 hover:underline';

/** The accounts an entry touched, in plain words. */
function entryFacts(e: any, d: ReturnType<typeof describeEntry>): [string, ReactNode][] {
  const lines: any[] = e.lines ?? [];
  const moneyLines = lines.filter((l) => l.account_kind === 'money');
  const inn = moneyLines.filter((l) => l.amount > 0).map((l) => l.account_name).join(', ');
  const out = moneyLines.filter((l) => l.amount < 0).map((l) => l.account_name).join(', ');
  const cust = lines.find((l) => l.customer_name)?.customer_name;
  const cat = lines.find((l) => l.account_kind === (e.type === 'income' ? 'income' : 'expense'))?.account_name;
  const status = d.status?.label;
  const base: [string, ReactNode][] = [
    ['Type', ENTRY_LABEL[e.type] ?? e.type],
    ['Date', fmtDate(e.date)],
    ['Amount', `${d.sign ?? ''}${d.amount}`],
  ];
  switch (e.type) {
    case 'sale':
      return [...base, ['Customer', cust], ['Status', status]];
    case 'payment':
      return [...base, ['Customer', cust], ['Into', inn], ['Status', status]];
    case 'refund':
      return [...base, ['Customer', cust], ['From', out], ['Status', status]];
    case 'purchase':
      return [...base, ['Supplier', lines.find((l) => l.supplier_name)?.supplier_name], ['Category', lines.find((l) => l.account_kind === 'expense')?.account_name], ['Status', status]];
    case 'supplier_payment':
      return [...base, ['Supplier', lines.find((l) => l.supplier_name)?.supplier_name], ['From', out], ['Status', status]];
    case 'expense':
      return [...base, ['Category', cat], ['From', out], ['Status', status]];
    case 'income':
      return [...base, ['Category', cat], ['Into', inn], ['Status', status]];
    case 'opening':
      return [...base, ['Accounts', inn || out], ['Status', status]];
    case 'reversal':
      return [['Type', 'Void'], ['Date', fmtDate(e.date)], ['Cancels', e.reversed_memo ?? ENTRY_LABEL[e.reversed_type]], ['Reason', (e.memo ?? '').replace(/^Void:\s*/, '')]];
    default:
      return [...base, ['From', out], ['To', inn], ['Status', status]];
  }
}

/** Journal entries as transaction rows. */
export function entryItems(entries: any[] | null | undefined, onVoid?: (e: any) => void): TxItem[] | null {
  if (!entries) return null;
  return entries.map((e) => {
    const d = describeEntry(e);
    const canVoid = onVoid && !e.voided_by && e.type !== 'reversal' && !['sale', 'payment', 'refund', 'purchase', 'supplier_payment'].includes(e.type) && !(e.type === 'opening' && e.ref_type);
    return {
      ...d,
      key: e.id,
      date: e.date,
      details: (
        <TxDetails
          facts={entryFacts(e, d)}
          links={
            e.sale_id ? <Link to={`/sales/${e.sale_id}`} className={linkCls}>Open sale</Link> : e.purchase_id ? <Link to={`/suppliers?purchase=${e.purchase_id}`} className={linkCls}>Open purchase</Link> : undefined
          }
          onVoid={canVoid ? () => onVoid!(e) : undefined}
        />
      ),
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
      <TxDetails
        facts={[
          ['Type', 'Payment received'],
          ['Date', fmtDate(p.date)],
          ['Amount', `+${money(p.pkr_amount ?? p.amount)}${usd ? ` (${money(p.amount, 'USD')})` : ''}`],
          ['Into', p.account_name],
          ['Receipt', p.number],
          ['Reference', p.method_note],
          ['Status', voided ? 'Voided' : 'Received'],
          ['Void reason', voided ? p.void_reason : null],
        ]}
        links={
          <>
            {opts.showSale && p.sale_id && <Link to={`/sales/${p.sale_id}`} className={linkCls}>Open sale</Link>}
            {!voided && <Link to={`/receipt/${p.id}`} target="_blank" className={linkCls}>View receipt</Link>}
          </>
        }
        voidLabel="Void payment"
        onVoid={!voided && opts.onVoid ? () => opts.onVoid!(p) : undefined}
      />
    ),
  };
}

// ---------------- Purchases and supplier payments ----------------

/** A purchase from a supplier: what it cost and whether it's paid. */
export function purchaseItem(p: any, opts: { onPay?: (p: any) => void; onVoid?: (p: any) => void; showSupplier?: boolean } = {}): TxItem {
  const voided = !!p.voided_at;
  const status: TxItem['status'] = voided
    ? { label: 'Voided', tone: 'red' }
    : p.due <= 0
      ? { label: 'Paid', tone: 'green' }
      : p.paid > 0
        ? { label: `Partly paid · ${money(p.due)} owed`, tone: 'amber' }
        : { label: `Unpaid · ${money(p.due)} owed`, tone: 'amber' };
  return {
    key: `pu${p.id}`,
    date: p.date,
    tone: 'neutral',
    icon: <IconTruck />,
    title: opts.showSupplier ? <>Bought from <b>{p.supplier_name}</b></> : <>{p.description}</>,
    subtitle: <>{opts.showSupplier ? `${p.description} · ` : ''}{p.number}{p.account_code ? <span className="font-mono text-[11px] font-semibold text-indigo-600"> · {p.account_code}</span> : null}</>,
    amount: money(p.total),
    status,
    faded: voided,
    struck: voided,
    actions: !voided && p.due > 0 && opts.onPay ? <button className="text-xs font-semibold text-violet-700 hover:underline" onClick={() => opts.onPay!(p)}>Pay supplier</button> : undefined,
    details: (
      <TxDetails
        facts={[
          ['Type', p.is_opening ? 'Owed from before go-live' : 'Purchase'],
          ['Date', fmtDate(p.date)],
          ['Amount', money(p.total)],
          ['Supplier', p.supplier_name],
          ['Category', p.category_name],
          ['For', [p.product_name, p.account_code].filter(Boolean).join(' · ')],
          ['Paid', money(p.paid)],
          ['Status', status.label],
          ['Void reason', voided ? p.void_reason : null],
        ]}
        voidLabel="Void purchase"
        onVoid={!voided && p.paid <= 0 && opts.onVoid ? () => opts.onVoid!(p) : undefined}
      />
    ),
  };
}

/** Money paid to a supplier: red, it left a money account. */
export function supplierPaymentItem(p: any, opts: { onVoid?: (p: any) => void } = {}): TxItem {
  const voided = !!p.voided_at;
  const usd = p.currency === 'USD';
  return {
    key: `sp${p.id}`,
    date: p.date,
    tone: 'out',
    icon: <IconOut />,
    title: <>Paid <b>{p.supplier_name}</b> from {p.account_name}</>,
    subtitle: <>For {p.purchase_number} · {p.number}{usd ? ` · ${money(p.amount, 'USD')}` : ''}</>,
    amount: money(p.pkr_amount),
    sign: '−',
    status: voided ? { label: 'Voided', tone: 'red' } : { label: 'Paid', tone: 'green' },
    faded: voided,
    struck: voided,
    details: (
      <TxDetails
        facts={[
          ['Type', 'Supplier payment'],
          ['Date', fmtDate(p.date)],
          ['Amount', `−${money(p.pkr_amount)}${usd ? ` (${money(p.amount, 'USD')})` : ''}`],
          ['From', p.account_name],
          ['For', `${p.purchase_number} · ${p.purchase_description}`],
          ['Reference', p.method_note],
          ['Status', voided ? 'Voided' : 'Paid'],
          ['Void reason', voided ? p.void_reason : null],
        ]}
        voidLabel="Void payment"
        onVoid={!voided && opts.onVoid ? () => opts.onVoid!(p) : undefined}
      />
    ),
  };
}
