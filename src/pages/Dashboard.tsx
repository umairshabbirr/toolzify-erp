import { IconBell, IconDashboard, IconRefund, IconTruck, IconVault } from '../icons.tsx';
import { useState } from 'react';
import { Link } from 'react-router';
import { IconArrowRight as ArrowRight, IconBank as Landmark, IconCard as Banknote, IconFunds as PiggyBank, IconHandCoins as HandCoins, IconIn as ArrowDownLeft, IconMoney as Wallet, IconOut as ArrowUpRight, IconReceipt as Receipt, IconRenewals as CalendarClock, IconTrend as TrendingUp } from '../icons.tsx';
import { fmtDate, money } from '../api.ts';
import { TxList, entryItems } from '../TxList.tsx';
import { Alert, Badge, Card, Page, Skeleton, Stat, statusTone, useApi, useCountUp } from '../ui.tsx';

function Money({ v, currency }: { v: number; currency?: string }) {
  return <>{money(useCountUp(v), currency)}</>;
}

const TYPE_LABEL: Record<string, string> = {
  opening: 'Opening', sale: 'Sale', payment: 'Payment', transfer: 'Transfer', exchange: 'Exchange', expense: 'Expense', income: 'Income',
  owner_withdrawal: 'Withdrawal', owner_capital: 'Investment', reversal: 'Void', refund: 'Refund',
};

export default function Dashboard() {
  const { data: d, error } = useApi<any>('/dashboard');
  const trend = useApi<any[]>('/reports/trend');
  const funds = useApi<any>('/funds/summary');
  const board = useApi<Record<string, any[]>>('/renewals');
  const entries = useApi<any[]>('/entries?limit=8');
  const upcoming = [...(board.data?.overdue ?? []), ...(board.data?.today ?? []), ...(board.data?.next3 ?? []), ...(board.data?.next7 ?? [])].slice(0, 6);

  return (
    <Page
      title="Dashboard" icon={<IconDashboard />} accent="violet"
      subtitle={d ? `Overview for ${new Date(d.today + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })}` : ' '}
      actions={
        <>
          <Link to="/money" className="glass inline-flex items-center gap-1.5 rounded-2xl px-4 py-2 text-sm font-semibold text-slate-800 transition hover:-translate-y-0.5">
            <Wallet size={18} /> Record money
          </Link>
        </>
      }
    >
      <Alert>{error}</Alert>
      {!d ? (
        <div className="grid gap-4 md:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-32" />)}</div>
      ) : (
        <>
          {d.accounts.length === 0 && (
            <Alert tone="info">
              Start in <Link to="/setup" className="font-semibold underline">Setup</Link>: add your accounts (Easypaisa first). Opening balances go in on 1 Jan 2027.
            </Alert>
          )}
          {d.refunds_pending > 0 && (
            <Link to="/refunds?status=pending" className="glass mb-4 flex items-center gap-3 rounded-3xl px-5 py-3.5 text-sm transition hover:-translate-y-0.5">
              <span className="icon-chip flex h-9 w-9 items-center justify-center rounded-2xl bg-gradient-to-br from-[#fda4af] to-[#e11d48] text-lg text-[#fff] shadow-lg shadow-rose-600/30"><IconRefund /></span>
              <span className="flex-1 text-slate-700">
                <b className="text-slate-900">{d.refunds_pending} refund{d.refunds_pending === 1 ? '' : 's'}</b> waiting for your review ({money(d.refunds_pending_amount)})
              </span>
              <ArrowRight className="text-violet-600" />
            </Link>
          )}
          {(d.funds_due ?? []).map((f: any) => (
            <Link key={f.id} to="/funds" className="glass mb-4 flex items-center gap-3 rounded-3xl px-5 py-3.5 text-sm transition hover:-translate-y-0.5">
              <span className="icon-chip flex h-9 w-9 items-center justify-center rounded-2xl bg-gradient-to-br from-[#8450bd] to-[#3d1b68] text-lg text-[#fff] shadow-lg shadow-violet-700/30"><PiggyBank /></span>
              <span className="flex-1 text-slate-700">
                <b className="text-slate-900">{f.name}</b> is due on {fmtDate(f.due)}: {money(f.short)} still needed to reach {money(f.target)}
              </span>
              <ArrowRight className="text-violet-600" />
            </Link>
          ))}
          {d.reminders_due > 0 && (
            <Link to="/renewals" className="glass mb-4 flex items-center gap-3 rounded-3xl px-5 py-3.5 text-sm transition hover:-translate-y-0.5">
              <span className="icon-chip flex h-9 w-9 items-center justify-center rounded-2xl bg-gradient-to-br from-[#6ee7b7] to-[#059669] text-lg text-[#fff] shadow-lg shadow-emerald-600/30"><IconBell /></span>
              <span className="flex-1 text-slate-700">
                <b className="text-slate-900">{d.reminders_due} renewal reminder{d.reminders_due === 1 ? '' : 's'}</b> to send on WhatsApp today
              </span>
              <ArrowRight className="text-violet-600" />
            </Link>
          )}
          {d.payables > 0 && (
            <Link to="/suppliers" className="glass mb-4 flex items-center gap-3 rounded-3xl px-5 py-3.5 text-sm transition hover:-translate-y-0.5">
              <span className="icon-chip flex h-9 w-9 items-center justify-center rounded-2xl bg-gradient-to-br from-[#fcd34d] to-[#ea580c] text-lg text-[#fff] shadow-lg shadow-orange-500/30"><IconTruck /></span>
              <span className="flex-1 text-slate-700">
                You owe suppliers <b className="text-slate-900">{money(d.payables)}</b> on {d.unpaid_purchases} purchase{d.unpaid_purchases === 1 ? '' : 's'}
              </span>
              <ArrowRight className="text-violet-600" />
            </Link>
          )}
          {d.inventory_expiring_7 > 0 && (
            <Link to="/inventory" className="glass mb-4 flex items-center gap-3 rounded-3xl px-5 py-3.5 text-sm transition hover:-translate-y-0.5">
              <span className="icon-chip flex h-9 w-9 items-center justify-center rounded-2xl bg-gradient-to-br from-[#818cf8] to-[#4338ca] text-lg text-[#fff] shadow-lg shadow-indigo-600/30"><IconVault /></span>
              <span className="flex-1 text-slate-700">
                <b className="text-slate-900">{d.inventory_expiring_7} supplier account{d.inventory_expiring_7 === 1 ? '' : 's'}</b> expire in the next 7 days. Renew them or move customers.
              </span>
              <ArrowRight className="text-violet-600" />
            </Link>
          )}
          <div className="stagger grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Stat label="Business money" value={<Money v={d.business_money} />} hint="All business accounts" icon={<Landmark />} accent="violet" />
            <Stat label="Personal money" value={<Money v={d.personal_money} />} hint="All personal accounts" icon={<Wallet />} accent="fuchsia" />
            <Stat label="Customers owe" value={<Money v={d.receivables} />} hint={`${d.unpaid_sales} unpaid or part-paid sales`} tone={d.receivables > 0 ? 'warn' : 'default'} icon={<HandCoins />} accent="amber" />
            <Stat
              label="Renewals due (7 days)"
              value={d.renewals_due_7}
              hint={<Link to="/renewals" className="hover:underline">{d.renewals_overdue} overdue · open board →</Link>}
              tone={d.renewals_overdue > 0 ? 'bad' : d.renewals_due_7 > 0 ? 'warn' : 'default'}
              icon={<CalendarClock />}
              accent="rose"
            />
          </div>

          <div className="mt-4 grid gap-4 lg:grid-cols-3">
            <Card
              className="animate-rise lg:col-span-2"
              title={
                <span className="flex flex-wrap items-baseline gap-x-2">
                  Sales and business costs <span className="text-xs font-normal text-slate-500">last 12 months</span>
                </span>
              }
              actions={<Link to="/reports" className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-semibold text-violet-700 hover:underline">Full report <ArrowRight size={13} /></Link>}
            >
              {trend.data ? <TrendChart rows={trend.data} /> : <Skeleton className="h-56" />}
            </Card>
            <Card className="animate-rise" title="This month">
              <div className="space-y-3">
                <MonthRow icon={<TrendingUp size={18} />} label="Sales" sub={d.month_refunds > 0 ? `${d.month_sales_count} sales, after ${money(d.month_refunds)} refunded` : `${d.month_sales_count} sales, paid or not`} value={d.month_sales} />
                <MonthRow icon={<ArrowDownLeft size={18} />} label="Money received" sub="Customer payments" value={d.month_received} tone="good" />
                <MonthRow icon={<Receipt size={18} />} label="Business expenses" value={d.month_business_expenses} />
                <div className="brand-gradient rounded-2xl p-4 text-[#fff] shadow-lg shadow-violet-700/25">
                  <div className="text-xs font-medium text-[#ffffffb3]">Profit (sales − expenses)</div>
                  <div className="mt-1 text-2xl font-bold"><Money v={d.month_profit} /></div>
                  <div className="mt-1 text-xs text-[#ffffffb3]">Withdrawals {money(d.month_owner_withdrawals)} · personal spending {money(d.month_personal_expenses)}</div>
                </div>
              </div>
            </Card>
          </div>

          <div className="mt-4 grid gap-4 lg:grid-cols-3">
            <Card className="animate-rise" title="Renewals coming up" actions={<Link to="/renewals" className="text-xs font-semibold text-violet-700 hover:underline">Board</Link>}>
              {upcoming.length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-500">Nothing due in the next 7 days.</p>
              ) : (
                <ul className="space-y-2">
                  {upcoming.map((s) => (
                    <li key={s.id} className="flex items-center gap-3 rounded-2xl p-2 transition hover:bg-violet-50/60">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-violet-100 text-xs font-bold text-violet-800">{s.customer_name?.[0] ?? '?'}</div>
                      <div className="min-w-0 flex-1">
                        <Link to={`/customers/${s.customer_id}`} className="block truncate text-sm font-semibold text-slate-900 hover:underline">{s.customer_name}</Link>
                        <div className="truncate text-xs text-slate-500">{s.product_name} · {fmtDate(s.expiry_date)}</div>
                      </div>
                      <Badge tone={statusTone[s.status]}>{s.days_left < 0 ? `${-s.days_left}d late` : s.days_left === 0 ? 'today' : `${s.days_left}d`}</Badge>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card className="animate-rise" title="Accounts" actions={<Link to="/money" className="text-xs font-semibold text-violet-700 hover:underline">Money</Link>}>
              {d.accounts.length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-500">No accounts yet.</p>
              ) : (
                <ul className="space-y-2">
                  {d.accounts.map((a: any) => (
                    <li key={a.id} className="flex items-center gap-3 rounded-2xl p-2 transition hover:bg-violet-50/60">
                      <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${a.book === 'business' ? 'bg-violet-100 text-violet-800' : 'bg-sky-100 text-sky-800'}`}>
                        <Banknote size={18} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-semibold text-slate-900">{a.name}</div>
                        <div className="text-xs capitalize text-slate-500">{a.book} · {a.subtype}</div>
                      </div>
                      <div className="text-right text-sm font-bold text-slate-900">
                        {money(a.balance, a.currency)}
                        {a.currency === 'USD' && <div className="text-[11px] font-normal text-slate-500">≈ {money(a.pkr_balance)}</div>}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card className="animate-rise" title="Personal funds" actions={<Link to="/funds" className="text-xs font-semibold text-violet-700 hover:underline">Funds</Link>}>
              {funds.data ? <FundBars data={funds.data} /> : <Skeleton className="h-40" />}
            </Card>
          </div>

          <Card className="mt-4 animate-rise" title="Recent activity" actions={<Link to="/money" className="text-xs font-semibold text-violet-700 hover:underline">All entries</Link>}>
            <TxList items={entryItems(entries.data?.filter((e: any) => !e.voided_by && e.type !== 'reversal'))?.map((it) => ({ ...it, details: undefined }))} empty="No transactions yet." dense />
          </Card>
        </>
      )}
    </Page>
  );
}

function MonthRow({ icon, label, sub, value, tone }: { icon: React.ReactNode; label: string; sub?: string; value: number; tone?: 'good' }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl bg-white/50 p-3">
      <div className={`flex h-9 w-9 items-center justify-center rounded-xl ${tone === 'good' ? 'bg-emerald-100 text-emerald-700' : 'bg-violet-100 text-violet-800'}`}>{icon}</div>
      <div className="min-w-0 flex-1">
        <div className="text-sm font-semibold text-slate-800">{label}</div>
        {sub && <div className="text-xs text-slate-500">{sub}</div>}
      </div>
      <div className={`text-sm font-bold ${tone === 'good' ? 'text-emerald-700' : 'text-slate-900'}`}><Money v={value} /></div>
    </div>
  );
}

/** Grouped bars: sales vs business costs per month, with hover tooltip, legend and a table view. */
function TrendChart({ rows }: { rows: any[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const max = Math.max(1, ...rows.map((r) => Math.max(r.sales, r.business_expenses)));
  const nice = (() => {
    const p = Math.pow(10, Math.floor(Math.log10(max)));
    return Math.ceil(max / p) * p;
  })();
  const label = (ym: string) => new Date(ym + '-01T00:00:00Z').toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' });
  const short = (v: number) => {
    const r = v / 100;
    return r >= 1e5 ? `${(r / 1e5).toFixed(r >= 1e6 ? 0 : 1)}L` : r >= 1000 ? `${Math.round(r / 1000)}k` : String(Math.round(r));
  };
  const empty = rows.every((r) => !r.sales && !r.business_expenses);
  return (
    <div>
      <div className="mb-3 flex items-center gap-4 text-xs text-slate-600">
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-[#6d28d9] dark:bg-[#8b5cf6]" /> Sales</span>
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-[#0d9488]" /> Business costs</span>
        <button onClick={() => setTable(!table)} className="ml-auto font-semibold text-violet-700 hover:underline">{table ? 'Show chart' : 'Show as table'}</button>
      </div>
      {table ? (
        <div className="max-h-56 overflow-y-auto text-sm">
          <table className="w-full">
            <thead><tr className="text-left text-[11px] uppercase tracking-wider text-slate-500"><th className="py-1">Month</th><th>Sales</th><th>Costs</th><th>Profit</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.month} className="border-t border-slate-200/60"><td className="py-1.5">{label(r.month)} {r.month.slice(0, 4)}</td><td>{money(r.sales)}</td><td>{money(r.business_expenses)}</td><td className="font-semibold">{money(r.profit)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="relative flex h-56 min-w-0 gap-0.5 pl-10 sm:gap-2">
          <div className="pointer-events-none absolute inset-y-0 left-0 right-0 bottom-6 flex flex-col justify-between">
            {[1, 0.5, 0].map((k) => (
              <div key={k} className="flex items-center gap-2">
                <span className="w-8 text-right text-[10px] text-slate-400">{short(nice * k)}</span>
                <span className="h-px flex-1 bg-slate-200/70" />
              </div>
            ))}
          </div>
          {empty && <div className="absolute inset-0 bottom-6 flex items-center justify-center text-sm text-slate-500">Your chart fills in as you record sales from 1 Jan.</div>}
          {rows.map((r, i) => (
            <div key={r.month} className="relative flex flex-1 flex-col items-center" onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              <div className={`flex w-full flex-1 items-end justify-center gap-[2px] rounded-xl pb-px transition ${hover === i ? 'bg-violet-100/60' : ''}`}>
                <div className="w-[38%] max-w-3.5 rounded-t-[4px] bg-[#6d28d9] transition-all duration-700 dark:bg-[#8b5cf6]" style={{ height: `${(r.sales / nice) * 100}%` }} />
                <div className="w-[38%] max-w-3.5 rounded-t-[4px] bg-[#0d9488] transition-all duration-700" style={{ height: `${(r.business_expenses / nice) * 100}%` }} />
              </div>
              <div className={`mt-1.5 h-4 text-[10px] ${hover === i ? 'font-bold text-slate-900' : 'text-slate-400'}`}>{label(r.month)}</div>
              {hover === i && (
                <div className={`pointer-events-none absolute bottom-full z-10 mb-1 w-44 animate-fade rounded-2xl bg-[#1a1030] p-3 text-xs text-[#fff] shadow-xl dark:bg-[#2a1f48] ${i > rows.length - 4 ? 'right-0' : i < 3 ? 'left-0' : ''}`}>
                  <div className="mb-1 font-semibold">{label(r.month)} {r.month.slice(0, 4)}</div>
                  <div className="flex justify-between"><span className="text-[#ffffffb3]">Sales</span><span>{money(r.sales)}</span></div>
                  <div className="flex justify-between"><span className="text-[#ffffffb3]">Costs</span><span>{money(r.business_expenses)}</span></div>
                  <div className="mt-1 flex justify-between border-t border-[#ffffff26] pt-1 font-semibold"><span>Profit</span><span>{money(r.profit)}</span></div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function FundBars({ data }: { data: any }) {
  const active = data.funds.filter((f: any) => !f.archived_at);
  const max = Math.max(1, ...active.map((f: any) => Math.abs(f.balance)));
  return (
    <div>
      <div className="mb-3 flex items-baseline justify-between">
        <div className="text-2xl font-bold text-slate-900"><Money v={data.in_funds} /></div>
        <div className="text-xs text-slate-500">{money(data.unallocated)} not in a fund</div>
      </div>
      <ul className="space-y-2.5">
        {active.map((f: any) => (
          <li key={f.id}>
            <div className="mb-1 flex justify-between text-xs">
              <span className="font-medium text-slate-700"><PiggyBank size={13} className="mr-1 inline" />{f.name}</span>
              <span className={`font-semibold ${f.balance < 0 ? 'text-rose-700' : 'text-slate-900'}`}>{money(f.balance)}</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-slate-100">
              <div className={`h-full rounded-full transition-all duration-700 ${f.balance < 0 ? 'bg-rose-500' : 'brand-gradient'}`} style={{ width: `${(Math.abs(f.balance) / max) * 100}%` }} />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
