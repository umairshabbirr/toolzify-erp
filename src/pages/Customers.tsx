import { IconVault, IconArrowLeft, IconColumns, IconDownload, IconFunnel, IconSortAscending, IconCaretRight, IconCheckCircle, IconCustomers, IconPlus, IconSearch, IconWhatsapp, IconFileCsv, IconInfo, IconSparkle, IconUpload, IconWarning } from '../icons.tsx';
import { TxList, paymentItem, saleItem } from '../TxList.tsx';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useParams, useSearchParams } from 'react-router';
import { api, fmtDate, money, toMinor } from '../api.ts';
import { Alert, Badge, Button, Card, Field, Input, Modal, Page, Select, Skeleton, Stat, statusTone, Table, Textarea, useAction, useApi } from '../ui.tsx';
import { OpeningSubscriptionModal } from './Renewals.tsx';
import { Highlight, score } from '../CustomerPicker.tsx';
import { Credentials } from './Inventory.tsx';
import { RefundsTable } from './Refunds.tsx';

const AVATAR_TONES = [
  'bg-violet-500/12 text-violet-700 ring-violet-500/20 dark:bg-violet-400/15 dark:text-violet-300',
  'bg-fuchsia-500/12 text-fuchsia-700 ring-fuchsia-500/20 dark:bg-fuchsia-400/15 dark:text-fuchsia-300',
  'bg-indigo-500/12 text-indigo-700 ring-indigo-500/20 dark:bg-indigo-400/15 dark:text-indigo-300',
  'bg-sky-500/12 text-sky-700 ring-sky-500/20 dark:bg-sky-400/15 dark:text-sky-300',
  'bg-emerald-500/12 text-emerald-700 ring-emerald-500/20 dark:bg-emerald-400/15 dark:text-emerald-300',
  'bg-amber-500/14 text-amber-700 ring-amber-500/20 dark:bg-amber-400/15 dark:text-amber-300',
  'bg-rose-500/12 text-rose-700 ring-rose-500/20 dark:bg-rose-400/15 dark:text-rose-400',
];
const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('') || '?';

function Avatar({ c }: { c: any }) {
  const tone = AVATAR_TONES[Number(String(c.code).replace(/\D/g, '') || c.id) % AVATAR_TONES.length];
  return <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl text-[13px] font-bold ring-1 ${tone}`}>{initials(c.name)}</span>;
}

type SortKey = 'code' | 'name' | 'sales' | 'balance' | 'since';
type Filters = { subs: 'all' | 'active' | 'none'; pay: 'all' | 'owes' | 'settled'; wa: 'all' | 'yes' | 'no'; status: 'all' | 'active' | 'inactive' | 'blocked' };
const NO_FILTERS: Filters = { subs: 'all', pay: 'all', wa: 'all', status: 'all' };
// Optional columns (Customer is always shown). Saved in this browser.
const COLS = [
  ['code', 'Customer ID'],
  ['whatsapp', 'WhatsApp'],
  ['subs', 'Subscriptions'],
  ['sales', 'Total sales'],
  ['balance', 'Balance'],
  ['since', 'Customer since'],
] as const;
type Col = (typeof COLS)[number][0];
const DEFAULT_COLS: Col[] = ['code', 'whatsapp', 'subs', 'sales', 'balance'];
const codeNum = (c: any) => Number(String(c.code).replace(/\D/g, '')) || 0;

function loadCols(): Col[] {
  try {
    const v = JSON.parse(localStorage.getItem('tz-customer-cols') ?? 'null');
    if (Array.isArray(v)) return v.filter((k) => COLS.some(([c]) => c === k));
  } catch { /* ignore */ }
  return DEFAULT_COLS;
}

/** A small glass dropdown that closes on outside click or Escape. */
function Popover({ button, children, align = 'left' }: { button: (open: boolean, toggle: () => void) => React.ReactNode; children: React.ReactNode; align?: 'left' | 'right' }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', off);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', off); document.removeEventListener('keydown', esc); };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      {button(open, () => setOpen(!open))}
      {open && <div className={`picker-panel absolute top-full z-30 mt-2 w-64 rounded-2xl p-3 ${align === 'right' ? 'right-0' : 'left-0'}`}>{children}</div>}
    </div>
  );
}

const toolBtn = (on = false) =>
  `inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-2xl border px-3.5 text-[13px] font-semibold transition ${
    on ? 'border-violet-300 bg-violet-500/10 text-violet-700' : 'border-slate-200/70 bg-white/60 text-slate-700 hover:border-slate-300 hover:bg-white'
  }`;

function Seg<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div>
      <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">{label}</div>
      <div className="flex gap-1 rounded-xl bg-slate-500/[0.07] p-1">
        {options.map(([k, l]) => (
          <button key={k} type="button" onClick={() => onChange(k)} className={`flex-1 rounded-lg px-2 py-1 text-xs font-semibold transition ${value === k ? 'seg-on shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>{l}</button>
        ))}
      </div>
    </div>
  );
}

function SubsBadge({ n }: { n: number }) {
  return n > 0 ? (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-500/15">
      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> {n} active
    </span>
  ) : (
    <span className="inline-flex items-center rounded-full bg-slate-500/[0.08] px-2.5 py-0.5 text-xs font-medium text-slate-500">None</span>
  );
}

function BalanceCell({ c }: { c: any }) {
  if (c.balance > 0)
    return (
      <span className="inline-flex flex-col items-end gap-0.5">
        <span className="font-display text-[14.5px] font-semibold tabular-nums text-rose-600">{money(c.balance)}</span>
        <span className="rounded-full bg-rose-500/10 px-2 py-px text-[10.5px] font-semibold text-rose-600 ring-1 ring-rose-500/15">Owes</span>
      </span>
    );
  if (c.balance < 0)
    return (
      <span className="inline-flex flex-col items-end gap-0.5">
        <span className="font-display text-[14.5px] font-semibold tabular-nums text-sky-700">{money(-c.balance)}</span>
        <span className="rounded-full bg-sky-500/10 px-2 py-px text-[10.5px] font-semibold text-sky-700 ring-1 ring-sky-500/15">Credit</span>
      </span>
    );
  return <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-500/15">Paid</span>;
}

function csvCell(v: unknown) {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function CustomersList() {
  const [params] = useSearchParams();
  const [q, setQ] = useState(params.get('q') ?? '');
  useEffect(() => setQ(params.get('q') ?? ''), [params]);
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'code', dir: -1 });
  const [cols, setCols] = useState<Col[]>(loadCols);
  const [perPage, setPerPage] = useState(25);
  const [page, setPage] = useState(1);
  const [panel, setPanel] = useState<any>(null);
  // Load the whole list once and filter in the browser, so results change instantly as you type.
  const list = useApi<any[]>('/customers');
  const [open, setOpen] = useState(false);
  const [importing, setImporting] = useState(false);
  const all = list.data ?? [];
  const query = q.trim().toLowerCase();
  const show = (k: Col) => cols.includes(k);
  useEffect(() => localStorage.setItem('tz-customer-cols', JSON.stringify(cols)), [cols]);

  const counts = useMemo(() => ({ all: all.length, owing: all.filter((c) => c.balance > 0).length, owed: all.reduce((t, c) => t + Math.max(0, c.balance), 0) }), [all]);
  const activeFilters = (Object.keys(filters) as (keyof Filters)[]).filter((k) => filters[k] !== 'all').length;
  const rows = useMemo(() => {
    const f = filters;
    let r = all.filter(
      (c) =>
        (f.subs === 'all' || (f.subs === 'active' ? c.active_subs > 0 : c.active_subs === 0)) &&
        (f.pay === 'all' || (f.pay === 'owes' ? c.balance > 0 : c.balance <= 0)) &&
        (f.wa === 'all' || (f.wa === 'yes' ? !!(c.whatsapp ?? c.phone) : !(c.whatsapp ?? c.phone))) &&
        (f.status === 'all' || c.status === f.status),
    );
    if (query) {
      const scored = r.map((c) => ({ c, s: score(c, query) })).filter((x) => x.s !== null);
      return scored.sort((a, b) => a.s! - b.s! || a.c.name.localeCompare(b.c.name)).map((x) => x.c);
    }
    const val = (c: any): number | string =>
      sort.key === 'name' ? c.name.toLowerCase() : sort.key === 'sales' ? c.total_sales ?? 0 : sort.key === 'balance' ? c.balance : sort.key === 'since' ? c.created_at ?? '' : codeNum(c);
    r = [...r].sort((a, b) => {
      const x = val(a), y = val(b);
      return (x < y ? -1 : x > y ? 1 : 0) * sort.dir || b.id - a.id;
    });
    return r;
  }, [all, filters, sort, query]);
  useEffect(() => setPage(1), [filters, sort, query, perPage]);
  const pages = Math.max(1, Math.ceil(rows.length / perPage));
  const pageRows = rows.slice((page - 1) * perPage, page * perPage);

  const sortBy = (key: SortKey) => setSort((s) => (s.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: key === 'name' ? 1 : -1 }));
  const SortHead = ({ k, children, right }: { k: SortKey; children: React.ReactNode; right?: boolean }) => (
    <th className={`px-3 py-3 ${right ? 'text-right' : 'text-left'}`}>
      <button type="button" onClick={() => sortBy(k)} disabled={!!query} className={`inline-flex items-center gap-1 uppercase tracking-wider transition hover:text-slate-800 disabled:hover:text-inherit ${sort.key === k && !query ? 'text-violet-700' : ''}`}>
        {children}
        <svg width="10" height="12" viewBox="0 0 10 14" className="opacity-70" aria-hidden><path d="M5 1 9 5H1z" fill={sort.key === k && sort.dir === 1 && !query ? 'currentColor' : 'currentColor'} opacity={sort.key === k && sort.dir === 1 && !query ? 1 : 0.35} /><path d="M5 13 1 9h8z" fill="currentColor" opacity={sort.key === k && sort.dir === -1 && !query ? 1 : 0.35} /></svg>
      </button>
    </th>
  );

  const exportCsv = () => {
    const head = ['Customer', ...COLS.filter(([k]) => show(k)).map(([, l]) => l), 'Phone', 'Email', 'Status'];
    const lines = rows.map((c) => [
      c.name,
      ...COLS.filter(([k]) => show(k)).map(([k]) =>
        k === 'code' ? c.code : k === 'whatsapp' ? c.whatsapp ?? '' : k === 'subs' ? c.active_subs : k === 'sales' ? (c.total_sales ?? 0) / 100 : k === 'balance' ? c.balance / 100 : (c.created_at ?? '').slice(0, 10),
      ),
      c.phone ?? '',
      c.email ?? '',
      c.status,
    ]);
    const csv = [head, ...lines].map((l) => l.map(csvCell).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `toolzify-customers-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Page
      title="Customers"
      subtitle={list.data ? `${counts.all} customers${counts.owing ? ` · ${counts.owing} owe ${money(counts.owed)}` : ''}` : undefined}
      icon={<IconCustomers />}
      accent="sky"
      actions={
        <>
          <Button kind="secondary" onClick={() => setImporting(true)}><IconUpload /> Import</Button>
          <Button kind="secondary" onClick={exportCsv} disabled={!rows.length}><IconDownload /> Export</Button>
          <Button onClick={() => setOpen(true)} className="shadow-lg shadow-violet-700/25"><IconPlus weight="bold" /> New customer</Button>
        </>
      }
    >
      <Alert>{list.error}</Alert>

      <section className="glass overflow-hidden rounded-3xl">
        <div className="flex flex-col gap-2.5 border-b border-slate-200/60 p-3 lg:flex-row lg:items-center">
          <div className="relative flex-1 lg:max-w-sm">
            <IconSearch size={17} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search name, SH ID or phone"
              className="h-10 w-full rounded-2xl border border-slate-200/70 bg-white/60 pl-10 pr-20 text-sm text-slate-900 placeholder:text-slate-400 transition focus:border-violet-400 focus:bg-white focus:outline-none focus:ring-4 focus:ring-violet-500/15"
            />
            {query && list.data && <span className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full bg-violet-500/10 px-2 py-0.5 text-[11px] font-semibold text-violet-700">{rows.length} found</span>}
          </div>
          <div className="flex flex-wrap items-center gap-2 lg:ml-auto">
            <Popover
              button={(o, t) => (
                <button type="button" onClick={t} className={toolBtn(o || activeFilters > 0)}>
                  <IconFunnel size={16} /> Filter
                  {activeFilters > 0 && <span className="rounded-full bg-violet-600 px-1.5 text-[10.5px] font-bold text-[#fff]">{activeFilters}</span>}
                </button>
              )}
            >
              <div className="space-y-3">
                <Seg label="Subscriptions" value={filters.subs} options={[['all', 'Any'], ['active', 'Active'], ['none', 'None']]} onChange={(v) => setFilters({ ...filters, subs: v })} />
                <Seg label="Payment" value={filters.pay} options={[['all', 'Any'], ['owes', 'Owes'], ['settled', 'Paid']]} onChange={(v) => setFilters({ ...filters, pay: v })} />
                <Seg label="WhatsApp" value={filters.wa} options={[['all', 'Any'], ['yes', 'Has'], ['no', 'Missing']]} onChange={(v) => setFilters({ ...filters, wa: v })} />
                <Seg label="Status" value={filters.status} options={[['all', 'Any'], ['active', 'Active'], ['inactive', 'Inactive'], ['blocked', 'Blocked']]} onChange={(v) => setFilters({ ...filters, status: v })} />
                {activeFilters > 0 && <button type="button" onClick={() => setFilters(NO_FILTERS)} className="w-full rounded-xl py-1.5 text-xs font-semibold text-violet-700 hover:bg-violet-500/10">Clear filters</button>}
              </div>
            </Popover>
            <label className={`${toolBtn()} cursor-pointer`}>
              <IconSortAscending size={16} />
              <span className="text-slate-500">Sort:</span>
              <select
                value={`${sort.key}:${sort.dir}`}
                disabled={!!query}
                title={query ? 'Search results are sorted by best match' : 'Sort'}
                onChange={(e) => { const [key, dir] = e.target.value.split(':'); setSort({ key: key as SortKey, dir: Number(dir) as 1 | -1 }); }}
                className="cursor-pointer bg-transparent pr-1 font-semibold text-slate-800 focus:outline-none disabled:opacity-50"
              >
                <option value="code:-1">Newest ID</option>
                <option value="code:1">Oldest ID</option>
                <option value="name:1">Name A–Z</option>
                <option value="sales:-1">Top sales</option>
                <option value="balance:-1">Owes most</option>
                <option value="since:-1">Recently added</option>
              </select>
            </label>
            <Popover
              align="right"
              button={(o, t) => (
                <span className="hidden lg:block">
                  <button type="button" onClick={t} className={toolBtn(o)}>
                    <IconColumns size={16} /> Columns
                  </button>
                </span>
              )}
            >
              <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Show columns</div>
              {COLS.map(([k, l]) => (
                <label key={k} className="flex cursor-pointer items-center gap-2.5 rounded-lg px-1.5 py-1.5 text-sm text-slate-700 hover:bg-slate-500/[0.06]">
                  <input type="checkbox" className="h-4 w-4 accent-violet-600" checked={show(k)} onChange={() => setCols(show(k) ? cols.filter((x) => x !== k) : COLS.map(([c]) => c).filter((c) => c === k || cols.includes(c)))} />
                  {l}
                </label>
              ))}
              <button type="button" onClick={() => setCols(DEFAULT_COLS)} className="mt-1 w-full rounded-xl py-1.5 text-xs font-semibold text-violet-700 hover:bg-violet-500/10">Reset</button>
            </Popover>
          </div>
        </div>

        {!list.data ? (
          <div className="grid gap-2 p-4">{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-12" />)}</div>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center px-6 py-14 text-center">
            <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-violet-500/10 text-3xl text-violet-600"><IconCustomers /></span>
            <p className="mt-4 font-display text-base font-semibold text-slate-900">{all.length ? 'No customers match' : 'No customers yet'}</p>
            <p className="mt-1 text-sm text-slate-500">{all.length ? 'Try a different search, or clear the filters.' : 'Add your first customer or import your list.'}</p>
            {activeFilters > 0 && <button onClick={() => setFilters(NO_FILTERS)} className="mt-3 text-sm font-semibold text-violet-700">Clear filters</button>}
          </div>
        ) : (
          <>
            {/* Desktop and tablet: table */}
            <div className="hidden overflow-x-auto lg:block">
              <table className="w-full text-sm">
                <thead className="bg-slate-500/[0.04] text-[11px] font-semibold text-slate-500">
                  <tr>
                    <SortHead k="name">Customer</SortHead>
                    {show('code') && <SortHead k="code">ID</SortHead>}
                    {show('whatsapp') && <th className="px-3 py-3 text-left uppercase tracking-wider">WhatsApp</th>}
                    {show('subs') && <th className="px-3 py-3 text-left uppercase tracking-wider">Subscriptions</th>}
                    {show('sales') && <SortHead k="sales" right>Total sales</SortHead>}
                    {show('balance') && <SortHead k="balance" right>Balance</SortHead>}
                    {show('since') && <SortHead k="since">Since</SortHead>}
                    <th className="px-3 py-3 text-right uppercase tracking-wider">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/50">
                  {pageRows.map((c) => {
                    const phone = c.whatsapp ?? c.phone;
                    return (
                      <tr key={c.id} onClick={() => setPanel(c)} className={`group cursor-pointer transition-colors hover:bg-violet-500/[0.045] ${panel?.id === c.id ? 'bg-violet-500/[0.06]' : ''}`}>
                        <td className="px-3 py-2.5 pl-4">
                          <span className="flex min-w-0 items-center gap-3">
                            <Avatar c={c} />
                            <span className="min-w-0">
                              <span className="flex items-center gap-2">
                                <span className="truncate font-semibold text-slate-900"><Highlight text={c.name} q={query} /></span>
                                {c.status !== 'active' && <Badge>{c.status}</Badge>}
                              </span>
                              {c.email && <span className="block max-w-[220px] truncate text-xs text-slate-500">{c.email}</span>}
                            </span>
                          </span>
                        </td>
                        {show('code') && <td className="px-3 py-2.5"><span className="rounded-md bg-slate-500/[0.08] px-1.5 py-0.5 font-mono text-[11.5px] font-semibold text-slate-600"><Highlight text={c.code} q={query} /></span></td>}
                        {show('whatsapp') && (
                          <td className="px-3 py-2.5 text-slate-600">
                            {phone ? <span className="inline-flex items-center gap-1.5 tabular-nums"><IconWhatsapp className="shrink-0 text-emerald-500" /><Highlight text={phone} q={query} /></span> : <span className="text-slate-400">—</span>}
                          </td>
                        )}
                        {show('subs') && <td className="px-3 py-2.5"><SubsBadge n={c.active_subs} /></td>}
                        {show('sales') && (
                          <td className="px-3 py-2.5 text-right tabular-nums">
                            <span className="font-medium text-slate-800">{money(c.total_sales ?? 0)}</span>
                            <span className="block text-[11px] text-slate-400">{c.sales_count ? `${c.sales_count} sale${c.sales_count > 1 ? 's' : ''}` : 'No sales'}</span>
                          </td>
                        )}
                        {show('balance') && <td className="px-3 py-2.5 text-right"><BalanceCell c={c} /></td>}
                        {show('since') && <td className="px-3 py-2.5 text-slate-600">{c.created_at ? fmtDate(c.created_at.slice(0, 10)) : '—'}</td>}
                        <td className="px-3 py-2.5 pr-4" onClick={(e) => e.stopPropagation()}>
                          <span className="flex items-center justify-end gap-1.5">
                            <button type="button" onClick={() => setPanel(c)} className="inline-flex h-8 items-center gap-1 rounded-xl border border-slate-200/80 bg-white/60 px-2.5 text-xs font-semibold text-slate-700 transition hover:border-violet-300 hover:text-violet-700">
                              <IconInfo size={14} /> Details
                            </button>
                            <Link to={`/sales/new?customer=${c.id}`} className="inline-flex h-8 items-center gap-1 rounded-xl border border-slate-200/80 bg-white/60 px-2.5 text-xs font-semibold text-slate-700 transition hover:border-violet-300 hover:text-violet-700">
                              <IconPlus size={13} weight="bold" /> Sale
                            </Link>
                            <Link to={`/customers/${c.id}`} title="Open full profile" aria-label="Open full profile" className="flex h-8 w-8 items-center justify-center rounded-xl text-slate-400 transition hover:bg-violet-500/10 hover:text-violet-700">
                              <IconCaretRight size={16} />
                            </Link>
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Phones: compact cards */}
            <ul className="divide-y divide-slate-200/50 lg:hidden">
              {pageRows.map((c) => (
                <li key={c.id}>
                  <button type="button" onClick={() => setPanel(c)} className="flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-violet-500/[0.05]">
                    <Avatar c={c} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-semibold text-slate-900"><Highlight text={c.name} q={query} /></span>
                      <span className="mt-0.5 flex items-center gap-2 text-xs text-slate-500">
                        <span className="rounded-md bg-slate-500/[0.08] px-1.5 py-px font-mono text-[11px] font-semibold text-slate-600">{c.code}</span>
                        {c.active_subs > 0 && <span className="font-medium text-emerald-700">{c.active_subs} active</span>}
                      </span>
                    </span>
                    <BalanceCell c={c} />
                  </button>
                </li>
              ))}
            </ul>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/60 px-4 py-3 text-xs text-slate-500">
              <label className="flex items-center gap-2">
                Rows per page
                <select value={perPage} onChange={(e) => setPerPage(Number(e.target.value))} className="rounded-lg border border-slate-200/80 bg-white/60 px-2 py-1 font-semibold text-slate-700 focus:outline-none">
                  {[10, 25, 50, 100].map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
                <span className="hidden sm:inline">· {(page - 1) * perPage + 1}–{Math.min(page * perPage, rows.length)} of {rows.length}</span>
              </label>
              <Pager page={page} pages={pages} onPage={setPage} />
            </div>
          </>
        )}
      </section>

      <CustomerPanel customer={panel} onClose={() => setPanel(null)} />
      <NewCustomerModal open={open} onClose={() => setOpen(false)} onCreated={() => list.reload()} />
      {importing && <ImportModal onClose={() => setImporting(false)} onDone={() => { setImporting(false); list.reload(); }} />}
    </Page>
  );
}

function Pager({ page, pages, onPage }: { page: number; pages: number; onPage: (p: number) => void }) {
  if (pages <= 1) return null;
  const nums = [...new Set([1, page - 1, page, page + 1, pages].filter((n) => n >= 1 && n <= pages))].sort((a, b) => a - b);
  const b = (on: boolean) => `flex h-8 min-w-8 items-center justify-center rounded-lg px-2 text-xs font-semibold transition ${on ? 'brand-gradient text-[#fff] shadow-md shadow-violet-700/25' : 'text-slate-600 hover:bg-slate-500/10'}`;
  return (
    <div className="flex items-center gap-1">
      <button type="button" disabled={page === 1} onClick={() => onPage(page - 1)} className={`${b(false)} disabled:opacity-40`} aria-label="Previous page">‹</button>
      {nums.map((n, i) => (
        <span key={n} className="flex items-center gap-1">
          {i > 0 && n - nums[i - 1] > 1 && <span className="px-1 text-slate-400">…</span>}
          <button type="button" onClick={() => onPage(n)} className={b(n === page)}>{n}</button>
        </span>
      ))}
      <button type="button" disabled={page === pages} onClick={() => onPage(page + 1)} className={`${b(false)} disabled:opacity-40`} aria-label="Next page">›</button>
    </div>
  );
}

/** Slide-in panel with a customer's key details; the full profile is one tap away. */
function CustomerPanel({ customer, onClose }: { customer: any; onClose: () => void }) {
  const d = useApi<any>(customer ? `/customers/${customer.id}` : null, [customer?.id]);
  const me = useApi<any>(customer ? '/me' : null, [!!customer]);
  useEffect(() => {
    if (!customer) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [customer, onClose]);
  if (!customer) return null;
  const c = d.data && d.data.id === customer.id ? d.data : null;
  const today = me.data?.today ?? '';
  const subs = (c?.subscriptions ?? []).filter((s: any) => !s.final_status && (!today || s.expiry_date >= today));
  const sales = (c?.sales ?? []).filter((s: any) => !s.voided_at).slice(0, 5);
  const phone = customer.whatsapp ?? customer.phone;
  const wa = phone ? `https://wa.me/${String(phone).replace(/\D/g, '')}` : null;
  // Rendered on <body> so the page's entrance animation can't trap the fixed panel inside it.
  return createPortal(
    <div className="fixed inset-0 z-50">
      <div className="dialog-backdrop absolute inset-0" onClick={onClose} />
      <aside className="dialog customer-panel absolute inset-y-0 right-0 flex w-full max-w-[420px] flex-col overflow-hidden rounded-l-3xl" role="dialog" aria-label={`${customer.name} details`}>
        <div className="flex items-start gap-3 border-b border-slate-200/60 p-5">
          <Avatar c={customer} />
          <div className="min-w-0 flex-1">
            <div className="truncate font-display text-lg font-semibold text-slate-900">{customer.name}</div>
            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span className="rounded-md bg-slate-500/[0.08] px-1.5 py-px font-mono text-[11px] font-semibold text-slate-600">{customer.code}</span>
              {customer.status !== 'active' && <Badge>{customer.status}</Badge>}
              {customer.created_at && <span>since {fmtDate(customer.created_at.slice(0, 10))}</span>}
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-xl p-1.5 text-slate-400 transition hover:bg-slate-500/10 hover:text-slate-700">✕</button>
        </div>
        <div className="no-scrollbar flex-1 space-y-4 overflow-y-auto p-5">
          <div className="grid grid-cols-3 gap-2">
            <MiniStat label="Total sales" value={money(customer.total_sales ?? 0)} />
            <MiniStat label={customer.balance > 0 ? 'Owes' : customer.balance < 0 ? 'Credit' : 'Balance'} value={money(Math.abs(customer.balance))} tone={customer.balance > 0 ? 'text-rose-600' : customer.balance < 0 ? 'text-sky-700' : 'text-emerald-700'} />
            <MiniStat label="Active subs" value={String(customer.active_subs)} />
          </div>
          <div className="space-y-1.5 rounded-2xl border border-slate-200/60 bg-white/40 p-3 text-sm">
            <InfoRow label="WhatsApp">{customer.whatsapp ?? '—'}</InfoRow>
            {customer.phone && customer.phone !== customer.whatsapp && <InfoRow label="Phone">{customer.phone}</InfoRow>}
            <InfoRow label="Email">{customer.email ?? '—'}</InfoRow>
            {customer.last_sale && <InfoRow label="Last sale">{fmtDate(customer.last_sale)}</InfoRow>}
            {customer.notes && <InfoRow label="Notes">{customer.notes}</InfoRow>}
          </div>
          <div>
            <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Active subscriptions</h3>
            {!c ? <Skeleton className="h-12" /> : subs.length === 0 ? <p className="text-sm text-slate-400">None</p> : (
              <ul className="space-y-1.5">
                {subs.map((s: any) => (
                  <li key={s.id} className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/50 bg-white/40 px-3 py-2 text-sm">
                    <span className="min-w-0 truncate font-medium text-slate-800">{s.product_name}</span>
                    <span className="shrink-0 text-xs text-slate-500">to {fmtDate(s.expiry_date)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Recent sales</h3>
            {!c ? <Skeleton className="h-12" /> : sales.length === 0 ? <p className="text-sm text-slate-400">No sales yet</p> : (
              <ul className="space-y-1.5">
                {sales.map((s: any) => {
                  const due = s.total - s.paid - (s.refunded ?? 0) - (s.credited ?? 0);
                  return (
                    <li key={s.id}>
                      <Link to={`/sales/${s.id}`} className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/50 bg-white/40 px-3 py-2 text-sm transition hover:border-violet-300">
                        <span className="min-w-0">
                          <span className="block truncate font-medium text-slate-800">{s.items || s.number}</span>
                          <span className="text-xs text-slate-500">{s.number} · {fmtDate(s.date)}</span>
                        </span>
                        <span className="shrink-0 text-right">
                          <span className="block font-medium tabular-nums text-slate-800">{money(s.total)}</span>
                          <span className={`text-[11px] font-semibold ${due > 0 ? 'text-rose-600' : 'text-emerald-700'}`}>{due > 0 ? `${money(due)} due` : 'Paid'}</span>
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
        <div className="grid grid-cols-3 gap-2 border-t border-slate-200/60 p-4">
          <Link to={`/customers/${customer.id}`} className="col-span-3 flex h-10 items-center justify-center rounded-xl brand-gradient text-sm font-semibold text-[#fff] shadow-md shadow-violet-700/25 transition hover:-translate-y-0.5">Open full profile</Link>
          <Link to={`/sales/new?customer=${customer.id}`} className="flex h-9 items-center justify-center gap-1 rounded-xl border border-slate-200/80 bg-white/60 text-xs font-semibold text-slate-700 hover:border-violet-300">New sale</Link>
          {wa ? (
            <a href={wa} target="_blank" rel="noreferrer" className="flex h-9 items-center justify-center gap-1 rounded-xl border border-emerald-300/60 bg-emerald-500/10 text-xs font-semibold text-emerald-700 hover:bg-emerald-500/15"><IconWhatsapp size={14} /> WhatsApp</a>
          ) : (
            <span className="flex h-9 items-center justify-center rounded-xl border border-dashed border-slate-300 text-xs text-slate-400">No WhatsApp</span>
          )}
          <button type="button" onClick={onClose} className="h-9 rounded-xl text-xs font-semibold text-slate-500 hover:bg-slate-500/10">Close</button>
        </div>
      </aside>
    </div>,
    document.body,
  );
}

function MiniStat({ label, value, tone = 'text-slate-900' }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-2xl border border-slate-200/60 bg-white/40 px-3 py-2.5">
      <div className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500">{label}</div>
      <div className={`mt-0.5 truncate font-display text-[15px] font-semibold tabular-nums ${tone}`}>{value}</div>
    </div>
  );
}

function InfoRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-3">
      <span className="text-slate-500">{label}</span>
      <span className="min-w-0 truncate text-right text-slate-800">{children}</span>
    </div>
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
        <Field label="Existing ID (optional)" hint="Blank = next new number" help="Only for 2026 customers keeping their old number, e.g. SH25." className="col-span-2">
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
      icon={<IconCustomers />}
      accent="sky"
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
            <Stat label="Total bought" value={money(d.total_spent)} hint={d.total_refunded > 0 ? `After ${money(d.total_refunded)} refunded` : 'Since go-live'} />
            <Stat label="Active subscriptions" value={d.subscriptions.filter((s: any) => !s.final_status && s.expiry_date >= new Date().toISOString().slice(0, 10)).length} />
            <Stat label="WhatsApp" value={<span className="text-base">{d.whatsapp ?? d.phone ?? '—'}</span>} hint={d.email} />
          </div>
          {d.accounts?.length > 0 && <CustomerAccounts accounts={d.accounts} />}
          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            <Card title="Subscriptions" actions={<Button kind="ghost" onClick={() => setOpenSub(true)}>+ Running from before</Button>}>
              <Table head={['Product', 'Period', 'Status']} empty="No subscriptions.">
                {d.subscriptions.map((s: any) => {
                  const today = new Date().toISOString().slice(0, 10);
                  const st = s.refund_number && s.final_status === 'cancelled' ? 'refunded' : s.final_status ?? (s.expiry_date < today ? 'expired' : 'active');
                  return (
                    <tr key={s.id}>
                      <td className="px-2 py-2">
                        {s.product_name}
                        {s.account_note && <div className="text-xs text-slate-500">{s.account_note}</div>}
                      </td>
                      <td className="px-2 py-2">
                        <div className="whitespace-nowrap text-xs text-slate-500">{fmtDate(s.start_date)} →</div>
                        <div className="whitespace-nowrap font-medium text-slate-900">{fmtDate(s.expiry_date)}</div>
                      </td>
                      <td className="px-2 py-2"><Badge tone={statusTone[st]}>{st}</Badge></td>
                    </tr>
                  );
                })}
              </Table>
            </Card>
            <Card title="History" actions={<Button kind="ghost" onClick={() => setOpenRecv(true)}>+ Owed from before go-live</Button>}>
              <TxList items={[...d.sales.map(saleItem), ...d.payments.map((p: any) => paymentItem(p, { showSale: true }))]} empty="No sales or payments yet." />
            </Card>
            {d.refunds?.length > 0 && (
              <Card title="Refunds" className="lg:col-span-2">
                <RefundsTable rows={d.refunds} onChanged={c.reload} />
              </Card>
            )}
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
      <p className="mb-3 text-xs text-slate-600">Only for what they already owed on go-live day. Not counted as a sale.</p>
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
      description="Adds names and phone numbers only. Nothing is saved until you confirm."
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

/** Accounts this customer uses now (with credentials to send them), plus earlier ones. */
function CustomerAccounts({ accounts }: { accounts: any[] }) {
  const [showPast, setShowPast] = useState(false);
  const live = accounts.filter((a) => a.live);
  const past = accounts.filter((a) => !a.live);
  return (
    <Card
      className="mt-4"
      title={<span className="flex items-center gap-2"><IconVault className="text-indigo-500" /> Accounts in use</span>}
      actions={past.length > 0 && <Button kind="ghost" onClick={() => setShowPast(!showPast)}>{showPast ? 'Hide' : 'Show'} past ({past.length})</Button>}
    >
      {live.length === 0 && <p className="text-sm text-slate-500">No account in use right now.</p>}
      <div className="grid gap-3 md:grid-cols-2">
        {live.map((a) => (
          <div key={a.id} className="rounded-2xl border border-slate-200/60 bg-white/40 p-3.5">
            <div className="mb-2.5 flex flex-wrap items-center gap-2 text-sm">
              <Link to={`/inventory?product=${a.product_id ?? ''}`} className="rounded-lg bg-indigo-500/10 px-2 py-0.5 font-mono text-xs font-bold text-indigo-700">{a.account_code}</Link>
              <span className="font-semibold text-slate-900">{a.product_name}</span>
              {a.slots > 1 && <span className="text-xs text-slate-500">Screen {a.slot_no}{a.profile_name ? ` · ${a.profile_name}` : ''}</span>}
              {a.expiry_date && <span className="ml-auto text-xs text-slate-500">until {fmtDate(a.expiry_date)}</span>}
            </div>
            <Credentials accountId={a.account_id} login={a.login} hasPassword={a.has_password} compact />
          </div>
        ))}
      </div>
      {showPast && past.length > 0 && (
        <ul className="mt-3 divide-y divide-slate-200/50 text-sm">
          {past.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-2 py-2 text-slate-500">
              <span className="font-mono text-xs font-semibold">{a.account_code}</span>
              <span>{a.product_name}</span>
              {a.sale_number && <span className="text-xs">· {a.sale_number}</span>}
              <span className="ml-auto text-xs">{a.release_reason ?? (a.final_status ? a.final_status : a.expiry_date ? `ended ${fmtDate(a.expiry_date)}` : 'ended')}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
