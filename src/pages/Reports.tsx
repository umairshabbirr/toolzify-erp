import { IconBank, IconMoney, IconReports } from '../icons.tsx';
import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { fmtDate, money, waLink } from '../api.ts';
import { Alert, Card, HelpTip, Input, Page, Table, useApi } from '../ui.tsx';

const TABS = [
  ['profit', 'Business Profit'],
  ['accounts', 'Cash Flow'],
  ['personal', 'Personal Expenses'],
  ['owed', 'Customer Balances'],
  ['trend', 'Monthly Overview'],
] as const;

function monthRange(offset: number) {
  const now = new Date(Date.now() + 5 * 3600_000); // Karachi
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1));
  const end = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0));
  return { from: d.toISOString().slice(0, 10), to: (offset === 0 ? now : end).toISOString().slice(0, 10) };
}

const segBtn = (on: boolean) =>
  `h-8 shrink-0 whitespace-nowrap rounded-xl px-3 text-[13px] font-semibold transition ${on ? 'seg-on shadow-sm' : 'text-slate-600 hover:text-slate-900'}`;

export default function Reports() {
  // Print / PDF: A4 with no browser margins (so no URL or timestamp); the document carries its own padding.
  useEffect(() => {
    const style = document.createElement('style');
    style.textContent = `@media print {
      @page { size: A4; margin: 0; }
      html, body { background: #fff !important; }
      .page-head { display: none !important; }
      .page-wrap { max-width: none !important; padding: 11mm 12mm !important; animation: none !important; }
      .rep-doc, .rep-doc * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    }`;
    document.head.appendChild(style);
    const before = document.title;
    document.title = 'Toolzify report';
    return () => { style.remove(); document.title = before; };
  }, []);
  const [tab, setTab] = useState<(typeof TABS)[number][0]>('profit');
  const [range, setRange] = useState(monthRange(0));
  const q = `from=${range.from}&to=${range.to}`;
  const needsRange = tab === 'profit' || tab === 'accounts' || tab === 'personal';
  const thisM = monthRange(0);
  const lastM = monthRange(-1);
  const preset = range.from === thisM.from && range.to === thisM.to ? 'this' : range.from === lastM.from && range.to === lastM.to ? 'last' : '';
  return (
    <Page title="Reports" icon={<IconReports />} accent="rose">
      <div className="no-print mb-3 overflow-x-auto [scrollbar-width:none]">
        <div className="inline-flex gap-1 rounded-2xl bg-slate-500/[0.07] p-1" role="tablist">
          {TABS.map(([k, label]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} className={segBtn(tab === k)} onClick={() => setTab(k)}>{label}</button>
          ))}
        </div>
      </div>
      {needsRange && (
        <div className="glass no-print mb-4 flex flex-wrap items-end gap-x-3 gap-y-2 rounded-2xl px-3 py-2.5">
          <label className="flex min-w-[8.5rem] flex-1 flex-col gap-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500 sm:flex-none">
            Start Date
            <Input type="date" className="!min-h-9 !py-1.5 text-sm" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} />
          </label>
          <label className="flex min-w-[8.5rem] flex-1 flex-col gap-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500 sm:flex-none">
            End Date
            <Input type="date" className="!min-h-9 !py-1.5 text-sm" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} />
          </label>
          <div className="flex w-full items-center gap-2 sm:w-auto">
            <div className="inline-flex gap-1 rounded-2xl bg-slate-500/[0.07] p-1">
              <button type="button" className={segBtn(preset === 'this')} onClick={() => setRange(monthRange(0))}>This Month</button>
              <button type="button" className={segBtn(preset === 'last')} onClick={() => setRange(monthRange(-1))}>Last Month</button>
            </div>
            <button type="button" className="ml-auto h-9 rounded-xl px-3 text-[13px] font-semibold text-violet-700 transition hover:bg-violet-500/10 dark:text-violet-300" onClick={() => window.print()}>Print</button>
          </div>
        </div>
      )}
      <DocHeader title={tab === 'profit' ? 'Business Report' : `${TABS.find((t) => t[0] === tab)?.[1]} Report`} period={needsRange ? `${fmtDate(range.from)} – ${fmtDate(range.to)}` : tab === 'trend' ? 'Last 12 months' : `As of ${fmtDate(thisM.to)}`} />
      {tab === 'profit' && <Profit q={q} />}
      {tab === 'accounts' && <Accounts q={q} />}
      {tab === 'personal' && <Personal q={q} />}
      {tab === 'owed' && <Owed />}
      {tab === 'trend' && <Trend />}
    </Page>
  );
}

/** Small, consistent KPI card. `hero` = the brand-gradient card for the headline number. */
function Kpi({ label, value, hint, tone, hero }: { label: string; value: ReactNode; hint?: ReactNode; tone?: 'good' | 'bad' | 'warn'; hero?: boolean }) {
  const text = tone === 'bad' ? 'text-rose-600 dark:text-rose-400' : tone === 'warn' ? 'text-amber-600 dark:text-amber-400' : tone === 'good' ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-900';
  if (hero)
    return (
      <div className="brand-gradient relative overflow-hidden rounded-2xl px-4 py-3.5 text-[#fff] shadow-lg shadow-violet-700/25">
        <div className="pointer-events-none absolute -right-6 -top-8 h-24 w-24 rounded-full bg-[#fff]/10" />
        <div className="text-[12px] font-semibold uppercase tracking-wide text-[#fff]/75">{label}</div>
        <div className="font-display mt-0.5 text-[28px] font-semibold leading-tight tracking-tight">{value}</div>
        {hint && <div className="mt-0.5 text-xs text-[#fff]/75">{hint}</div>}
      </div>
    );
  return (
    <div className="glass rounded-2xl px-4 py-3.5">
      <div className="text-[12px] font-semibold uppercase tracking-wide text-slate-500">{label}</div>
      <div className={`font-display mt-0.5 text-[22px] font-semibold leading-tight tracking-tight ${text}`}>{value}</div>
      {hint && <div className="mt-0.5 text-xs text-slate-500">{hint}</div>}
    </div>
  );
}

function Title({ children, tip }: { children: ReactNode; tip?: ReactNode }) {
  return <span className="inline-flex items-center gap-1.5">{children}{tip && <HelpTip>{tip}</HelpTip>}</span>;
}

/** Category / amount / share-of-total list with a thin purple bar. */
function Breakdown({ items, empty }: { items: { name: string; total: number }[]; empty: string }) {
  const sum = items.reduce((s, x) => s + x.total, 0);
  if (!items.length) return <div className="rounded-xl bg-slate-500/[0.05] px-3 py-6 text-center text-sm text-slate-500">{empty}</div>;
  return (
    <div>
      <div className="flex px-1 pb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
        <span className="flex-1">Category</span><span className="w-24 text-right sm:w-28">Amount</span><span className="w-12 text-right sm:w-14">%</span>
      </div>
      <ul className="divide-y divide-slate-500/10">
        {items.map((x) => {
          const pct = sum ? (x.total / sum) * 100 : 0;
          return (
            <li key={x.name} className="px-1 py-2">
              <div className="flex items-center text-sm">
                <span className="min-w-0 flex-1 truncate text-slate-800">{x.name}</span>
                <span className="w-24 text-right sm:w-28 font-medium tabular-nums text-slate-900">{money(x.total)}</span>
                <span className="w-12 text-right sm:w-14 text-xs tabular-nums text-slate-500">{pct >= 10 ? pct.toFixed(0) : pct.toFixed(1)}%</span>
              </div>
              <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-slate-500/10">
                <div className="h-full rounded-full bg-[#6d28d9] dark:bg-[#8b5cf6]" style={{ width: `${Math.max(1.5, pct)}%` }} />
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Row({ label, value, sub }: { label: ReactNode; value: ReactNode; sub?: ReactNode }) {
  return (
    <li className="flex items-baseline justify-between gap-3 py-2 text-sm">
      <span className="text-slate-700">{label}{sub && <span className="ml-1 text-xs text-slate-500">{sub}</span>}</span>
      <b className="tabular-nums text-slate-900">{value}</b>
    </li>
  );
}

function Profit({ q }: { q: string }) {
  const r = useApi<any>(`/reports/profit?${q}`);
  const d = r.data;
  const salesHint = d?.refunds
    ? `${money(d.gross_sales)} sold − ${money(d.refunds)} refunded${d.other_income ? ` + ${money(d.other_income)} other` : ''}`
    : d?.other_income ? `Includes ${money(d.other_income)} other income` : undefined;
  return (
    <>
      <Alert>{r.error}</Alert>
      {d && <ProfitDoc d={d} salesHint={salesHint} />}
      <div className="no-print">
      <div className="stagger mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Kpi label="Total Sales" value={money(d?.revenue)} hint={salesHint} />
        <Kpi label="Business Expenses" value={money(d?.expense_total)} />
        <div className="col-span-2 sm:col-span-1">
          <Kpi hero label="Net Profit" value={money(d?.profit)} hint={d ? (d.profit < 0 ? 'Loss for this period' : 'Sales minus business expenses') : undefined} />
        </div>
      </div>
      <div className="grid gap-4 md:grid-cols-[3fr_2fr]">
        <Card title="Expense Breakdown" className="!p-4">
          <Breakdown items={d?.expenses ?? []} empty="No business expenses in this period" />
        </Card>
        <Card
          className="!p-4"
          title={
            <Title tip={<>These are <b>not counted in profit</b>. Profit counts a sale when it's made, paid or not. Customer payments, refunds paid back, and money you take out or put in only move cash.</>}>
              Other Transactions
            </Title>
          }
        >
          <ul className="divide-y divide-slate-500/10">
            <Row label="Customer Payments Received" value={money(d?.cash_received)} />
            {d?.refunds_count > 0 && <Row label="Refunds Paid Back" sub={`(${d.refunds_count})`} value={money(d.refunds_paid_back)} />}
            <Row label="Owner Withdrawals" value={money(d?.owner_withdrawals)} />
            <Row label="Owner Investments" value={money(d?.owner_capital)} />
          </ul>
        </Card>
      </div>
      </div>
    </>
  );
}

function Accounts({ q }: { q: string }) {
  const r = useApi<any>(`/reports/accounts?${q}`);
  const list: any[] = r.data?.accounts ?? [];
  const groups = (['business', 'personal'] as const).map((book) => ({ book, rows: list.filter((a) => a.book === book) })).filter((g) => g.rows.length);
  return (
    <>
      <Alert>{r.error}</Alert>
      <div className="mb-3 flex items-center px-1 text-xs text-slate-500">
        Each account for the selected dates
        <HelpTip>Money in and money out include transfers between your own accounts.</HelpTip>
      </div>
      {r.data && !list.length && <div className="glass rounded-2xl py-8 text-center text-sm text-slate-500">No accounts yet</div>}
      <div className="space-y-4">
        {groups.map((g) => (
          <section key={g.book}>
            <h3 className="mb-2 px-1 text-xs font-semibold uppercase tracking-wider text-slate-500">{g.book === 'business' ? 'Business accounts' : 'Personal accounts'}</h3>
            <ul className="space-y-2">
              {g.rows.map((a) => <AccountRow key={a.id} a={a} />)}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}

function AccountRow({ a }: { a: any }) {
  const change = a.closing - a.opening;
  const m = (v: number) => money(v, a.currency);
  return (
    <li className="tx-row flex items-center gap-3 rounded-2xl border border-white/60 bg-white/55 px-3 py-2.5 shadow-[0_1px_2px_rgba(40,20,80,0.04)] transition hover:border-violet-200/70 hover:bg-white/80">
      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[18px] ${a.book === 'business' ? 'bg-violet-500/12 text-violet-700' : 'bg-fuchsia-500/12 text-fuchsia-700'}`}>
        {a.book === 'business' ? <IconBank /> : <IconMoney />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-slate-800">
          {a.name}
          {a.currency !== 'PKR' && <span className="ml-1.5 rounded-md bg-slate-500/10 px-1.5 py-px text-[10px] font-semibold text-slate-500">{a.currency}</span>}
        </span>
        <span className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs tabular-nums">
          <span className="text-slate-500">Opening {m(a.opening)}</span>
          <span className={a.money_in ? 'font-medium text-emerald-700 dark:text-emerald-400' : 'text-slate-400'}>+{m(a.money_in)}</span>
          <span className={a.money_out ? 'font-medium text-rose-700 dark:text-rose-400' : 'text-slate-400'}>−{m(a.money_out)}</span>
        </span>
      </span>
      <span className="shrink-0 text-right">
        <span className="block whitespace-nowrap text-sm font-semibold tabular-nums text-slate-900">{m(a.closing)}</span>
        <span className="mt-0.5 inline-flex items-center gap-1 whitespace-nowrap text-[11px] font-medium text-slate-500">
          <span className={`h-1.5 w-1.5 rounded-full ${change > 0 ? 'bg-emerald-500' : change < 0 ? 'bg-rose-500' : 'bg-slate-400'}`} />
          {change > 0 ? `Up ${m(change)}` : change < 0 ? `Down ${m(-change)}` : 'No change'}
        </span>
      </span>
    </li>
  );
}

function Personal({ q }: { q: string }) {
  const r = useApi<any>(`/reports/personal?${q}`);
  const d = r.data;
  return (
    <>
      <Alert>{r.error}</Alert>
      <div className="stagger mb-4 grid grid-cols-2 gap-3 sm:max-w-xl">
        <Kpi label="Personal Expenses" value={money(d?.total)} />
        <Kpi label="Invested in Business" value={money(d?.put_into_business)} hint="Not an expense" />
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <Card title="By Category" className="!p-4"><Breakdown items={d?.by_category ?? []} empty="No personal expenses in this period" /></Card>
        <Card title="By Fund" className="!p-4"><Breakdown items={d?.by_fund ?? []} empty="No personal expenses in this period" /></Card>
      </div>
    </>
  );
}

function Owed() {
  const r = useApi<any>('/reports/receivables');
  const d = r.data;
  return (
    <>
      <Alert>{r.error}</Alert>
      <div className="stagger mb-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
        <div className="col-span-2 sm:col-span-1"><Kpi hero label="Total Owed" value={money(d?.total)} hint={d ? `${d.customers.length} customer${d.customers.length === 1 ? '' : 's'}` : undefined} /></div>
        <Kpi label="0–7 days" value={money(d?.buckets.d0_7)} />
        <Kpi label="8–30 days" value={money(d?.buckets.d8_30)} tone={d?.buckets.d8_30 ? 'warn' : undefined} />
        <Kpi label="31–60 days" value={money(d?.buckets.d31_60)} tone={d?.buckets.d31_60 ? 'bad' : undefined} />
        <Kpi label="60+ days" value={money(d?.buckets.d60_plus)} tone={d?.buckets.d60_plus ? 'bad' : undefined} />
      </div>
      <Card className="!p-4" title="Unpaid Balances">
        <Table head={['Customer', 'Balance', 'Oldest', 'Unpaid Sales', '']} empty="Nobody owes you money">
          {(d?.customers ?? []).map((c: any) => {
            const link = waLink(c.whatsapp, `Hi ${c.name}, a friendly reminder from Toolzify: Rs ${(c.owed / 100).toLocaleString('en-PK')} is still pending. Thank you!`);
            return (
              <tr key={c.customer_id}>
                <td className="px-2 py-2"><Link className="font-medium hover:underline" to={`/customers/${c.customer_id}`}><span className="text-slate-500">{c.code}</span> {c.name}</Link></td>
                <td className="px-2 py-2 font-semibold tabular-nums">{money(c.owed)}</td>
                <td className="px-2 py-2 whitespace-nowrap text-slate-600">{c.oldest_days} days</td>
                <td className="px-2 py-2 text-xs">
                  {c.sales.map((s: any) => (
                    <div key={s.id}><Link className="font-medium text-violet-700 hover:underline dark:text-violet-300" to={`/sales/${s.id}`}>{s.number}</Link> <span className="text-slate-500">· {fmtDate(s.date)} ·</span> {money(s.outstanding)}</div>
                  ))}
                </td>
                <td className="px-2 py-2 text-right">{link && <a className="text-xs font-semibold text-emerald-700 hover:underline dark:text-emerald-400" href={link} target="_blank" rel="noreferrer">WhatsApp</a>}</td>
              </tr>
            );
          })}
        </Table>
      </Card>
    </>
  );
}

function Trend() {
  const r = useApi<any[]>('/reports/trend');
  const rows = r.data ?? [];
  const max = Math.max(1, ...rows.map((m) => Math.max(m.sales, m.business_expenses, m.personal_spending)));
  const legend = (
    <span className="flex items-center gap-3 text-xs font-medium text-slate-500">
      <span className="inline-flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-[#6d28d9] dark:bg-[#8b5cf6]" />Sales</span>
      <span className="inline-flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-[#0d9488]" />Expenses</span>
    </span>
  );
  return (
    <Card className="!p-4" title="Last 12 Months" actions={legend}>
      <Alert>{r.error}</Alert>
      <Table head={['Month', 'Sales', 'Refunds', 'Received', 'Expenses', 'Net Profit', 'Personal', '']}>
        {rows.map((m) => (
          <tr key={m.month}>
            <td className="px-2 py-2 whitespace-nowrap font-medium">{new Date(m.month + '-01T00:00:00Z').toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' })}</td>
            <td className="px-2 py-2 tabular-nums">{money(m.sales)}</td>
            <td className="px-2 py-2 tabular-nums text-slate-500">{m.refunds ? `−${money(m.refunds)}` : '—'}</td>
            <td className="px-2 py-2 tabular-nums">{money(m.received)}</td>
            <td className="px-2 py-2 tabular-nums">{money(m.business_expenses)}</td>
            <td className={`px-2 py-2 font-semibold tabular-nums ${m.profit < 0 ? 'text-rose-700 dark:text-rose-400' : 'text-slate-900'}`}>{money(m.profit)}</td>
            <td className="px-2 py-2 tabular-nums text-slate-600">{money(m.personal_spending)}</td>
            <td className="w-36 px-2 py-2">
              <div className="h-1.5 rounded-full bg-[#6d28d9] dark:bg-[#8b5cf6]" style={{ width: `${(m.sales / max) * 100}%` }} title="Sales" />
              <div className="mt-0.5 h-1.5 rounded-full bg-[#0d9488]" style={{ width: `${(m.business_expenses / max) * 100}%` }} title="Expenses" />
            </td>
          </tr>
        ))}
      </Table>
    </Card>
  );
}

// ---------------- Printed report (A4), same look as the receipt ----------------
// Fixed colours: the paper is always white, also when the app is in dark mode.
const P = { ink: '#140d26', body: '#3b3552', muted: '#7a7490', line: '#ece8f4', soft: '#f8f6fc', green: '#047857', red: '#be123c' };
const GRAD = 'linear-gradient(135deg, #1b1036 0%, #3a1a6e 55%, #7b2fc9 100%)';

function DocHeader({ title, period }: { title: string; period: string }) {
  return (
    <div className="print-only rep-doc mb-[7mm]" style={{ color: P.body }}>
      <div className="flex items-center justify-between border-b pb-[4mm]" style={{ borderColor: P.line }}>
        <div className="flex items-center gap-2.5">
          <img src="/icon.png" alt="" className="h-9 w-9 rounded-[10px]" />
          <span className="text-[21px] font-bold tracking-[-0.045em]" style={{ color: '#2a1352', fontFamily: 'var(--font-display)' }}>Toolzify</span>
        </div>
        <div className="text-right">
          <div className="text-[18px] font-semibold leading-tight" style={{ color: P.ink, fontFamily: 'var(--font-display)' }}>{title}</div>
          <div className="mt-0.5 text-[12px]" style={{ color: P.muted }}>{period}</div>
        </div>
      </div>
    </div>
  );
}

function DocSection({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="overflow-hidden rounded-[14px] border" style={{ borderColor: P.line, breakInside: 'avoid' }}>
      <div className="flex items-baseline justify-between px-4 py-2.5" style={{ background: P.soft }}>
        <span className="text-[13px] font-semibold" style={{ color: P.ink }}>{title}</span>
        {note && <span className="text-[11px]" style={{ color: P.muted }}>{note}</span>}
      </div>
      {children}
    </section>
  );
}

function ProfitDoc({ d, salesHint }: { d: any; salesHint?: string }) {
  const expenses: { name: string; total: number }[] = d.expenses ?? [];
  const sum = expenses.reduce((t, e) => t + e.total, 0);
  const others: { label: string; value: number; dir: 'in' | 'out'; note?: string }[] = [
    { label: 'Customer Payments Received', value: d.cash_received, dir: 'in' },
    ...(d.refunds_count > 0 ? [{ label: 'Refunds Paid Back', value: d.refunds_paid_back, dir: 'out' as const, note: `${d.refunds_count} refund${d.refunds_count === 1 ? '' : 's'}` }] : []),
    { label: 'Owner Withdrawals', value: d.owner_withdrawals, dir: 'out' },
    { label: 'Owner Investments', value: d.owner_capital, dir: 'in' },
  ];
  const card = 'rounded-[14px] px-4 py-3';
  return (
    <div className="print-only rep-doc text-[12.5px]" style={{ color: P.body, fontVariantNumeric: 'tabular-nums' }}>
      <div className="grid grid-cols-3 gap-[4mm]">
        <div className={`${card} border`} style={{ borderColor: P.line, boxShadow: '0 4px 14px -8px rgba(40,20,80,0.18)' }}>
          <div className="text-[10.5px] font-semibold uppercase tracking-wider" style={{ color: P.muted }}>Total Sales</div>
          <div className="mt-1 whitespace-nowrap text-[20px] font-bold tracking-tight" style={{ color: P.ink, fontFamily: 'var(--font-display)' }}>{money(d.revenue)}</div>
          {salesHint && <div className="mt-0.5 text-[10.5px]" style={{ color: P.muted }}>{salesHint}</div>}
        </div>
        <div className={`${card} border`} style={{ borderColor: P.line, boxShadow: '0 4px 14px -8px rgba(40,20,80,0.18)' }}>
          <div className="text-[10.5px] font-semibold uppercase tracking-wider" style={{ color: P.muted }}>Business Expenses</div>
          <div className="mt-1 whitespace-nowrap text-[20px] font-bold tracking-tight" style={{ color: P.ink, fontFamily: 'var(--font-display)' }}>{money(d.expense_total)}</div>
        </div>
        <div className={card} style={{ background: GRAD, color: '#fff', boxShadow: '0 8px 20px -10px rgba(91,33,182,0.55)' }}>
          <div className="text-[10.5px] font-semibold uppercase tracking-wider" style={{ color: 'rgba(255,255,255,0.75)' }}>Net Profit</div>
          <div className="mt-1 whitespace-nowrap text-[22px] font-bold tracking-tight" style={{ fontFamily: 'var(--font-display)' }}>{money(d.profit)}</div>
          <div className="mt-0.5 text-[10.5px]" style={{ color: 'rgba(255,255,255,0.75)' }}>{d.profit < 0 ? 'Loss for this period' : 'Sales minus business expenses'}</div>
        </div>
      </div>

      <div className="mt-[6mm]">
        <DocSection title="Expense Breakdown" note={expenses.length ? `${expenses.length} categor${expenses.length === 1 ? 'y' : 'ies'}` : undefined}>
          {expenses.length ? (
            <table className="w-full">
              <thead>
                <tr className="text-[10.5px] font-semibold uppercase tracking-wider" style={{ color: P.muted }}>
                  <th className="px-4 pb-1.5 pt-2.5 text-left">Category</th>
                  <th className="w-[22%] px-4 pb-1.5 pt-2.5 text-right">Share</th>
                  <th className="w-[26%] px-4 pb-1.5 pt-2.5 text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {expenses.map((e) => {
                  const pct = sum ? (e.total / sum) * 100 : 0;
                  return (
                    <tr key={e.name} className="border-t" style={{ borderColor: P.line }}>
                      <td className="px-4 py-2" style={{ color: P.ink }}>{e.name}</td>
                      <td className="px-4 py-2 text-right">
                        <span className="inline-flex items-center gap-2">
                          <span className="inline-block h-[5px] w-[22mm] overflow-hidden rounded-full" style={{ background: P.line }}>
                            <span className="block h-full rounded-full" style={{ width: `${Math.max(2, pct)}%`, background: GRAD }} />
                          </span>
                          <span className="w-9 text-right" style={{ color: P.muted }}>{pct >= 10 ? pct.toFixed(0) : pct.toFixed(1)}%</span>
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-2 text-right font-semibold" style={{ color: P.ink }}>{money(e.total)}</td>
                    </tr>
                  );
                })}
                <tr className="border-t" style={{ borderColor: P.line }}>
                  <td className="px-4 py-2.5 font-semibold" style={{ color: P.ink }}>Total</td>
                  <td />
                  <td className="whitespace-nowrap px-4 py-2.5 text-right text-[14px] font-bold" style={{ color: P.ink }}>{money(d.expense_total)}</td>
                </tr>
              </tbody>
            </table>
          ) : (
            <div className="px-4 py-4 text-center" style={{ color: P.muted }}>No business expenses in this period</div>
          )}
        </DocSection>
      </div>

      <div className="mt-[6mm]">
        <DocSection title="Other Transactions" note="Not counted in profit">
          <ul>
            {others.map((o, i) => (
              <li key={o.label} className={`flex items-center gap-3 px-4 py-2 ${i ? 'border-t' : ''}`} style={{ borderColor: P.line }}>
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[13px] font-bold" style={{ background: o.dir === 'in' ? '#d1fae5' : '#ffe4e6', color: o.dir === 'in' ? P.green : P.red }}>
                  {o.dir === 'in' ? '↓' : '↑'}
                </span>
                <span className="flex-1" style={{ color: P.ink }}>
                  {o.label}
                  {o.note && <span className="ml-1.5 text-[11px]" style={{ color: P.muted }}>({o.note})</span>}
                </span>
                <span className="whitespace-nowrap font-semibold" style={{ color: o.value ? (o.dir === 'in' ? P.green : P.red) : P.muted }}>
                  {o.value ? (o.dir === 'in' ? '+' : '−') : ''}{money(o.value)}
                </span>
              </li>
            ))}
          </ul>
        </DocSection>
      </div>

      <div className="mt-[7mm] border-t pt-[3mm] text-center text-[10.5px]" style={{ borderColor: P.line, color: P.muted }}>
        Toolzify · Profit counts sales when they are made, paid or not
      </div>
    </div>
  );
}
