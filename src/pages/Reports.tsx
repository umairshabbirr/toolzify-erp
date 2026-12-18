import { IconReports } from '../icons.tsx';
import { useState } from 'react';
import { Link } from 'react-router';
import { fmtDate, money, waLink } from '../api.ts';
import { Alert, Button, Card, Field, Input, Page, Stat, Table, useApi } from '../ui.tsx';

const TABS = [
  ['profit', 'Business profit'],
  ['accounts', 'Money in and out'],
  ['personal', 'Personal spending'],
  ['owed', 'Who owes me'],
  ['trend', '12 months'],
] as const;

function monthRange(offset: number) {
  const now = new Date(Date.now() + 5 * 3600_000); // Karachi
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1));
  const end = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0));
  return { from: d.toISOString().slice(0, 10), to: (offset === 0 ? now : end).toISOString().slice(0, 10) };
}

export default function Reports() {
  const [tab, setTab] = useState<(typeof TABS)[number][0]>('profit');
  const [range, setRange] = useState(monthRange(0));
  const q = `from=${range.from}&to=${range.to}`;
  const needsRange = tab === 'profit' || tab === 'accounts' || tab === 'personal';
  return (
    <Page title="Reports" icon={<IconReports />} accent="rose">
      <div className="no-print mb-4 flex flex-wrap gap-2">
        {TABS.map(([k, label]) => (
          <Button key={k} kind={tab === k ? 'primary' : 'secondary'} onClick={() => setTab(k)}>{label}</Button>
        ))}
      </div>
      {needsRange && (
        <Card className="no-print mb-4">
          <div className="grid grid-cols-2 items-end gap-3 sm:flex sm:flex-wrap">
            <Field label="From" className="sm:w-44"><Input type="date" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} /></Field>
            <Field label="To" className="sm:w-44"><Input type="date" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} /></Field>
            <div className="col-span-2 flex flex-wrap items-center gap-1 sm:ml-1">
              <Button kind="ghost" onClick={() => setRange(monthRange(0))}>This month</Button>
              <Button kind="ghost" onClick={() => setRange(monthRange(-1))}>Last month</Button>
              <Button kind="ghost" onClick={() => window.print()}>Print</Button>
            </div>
          </div>
        </Card>
      )}
      {tab === 'profit' && <Profit q={q} />}
      {tab === 'accounts' && <Accounts q={q} />}
      {tab === 'personal' && <Personal q={q} />}
      {tab === 'owed' && <Owed />}
      {tab === 'trend' && <Trend />}
    </Page>
  );
}

function Profit({ q }: { q: string }) {
  const r = useApi<any>(`/reports/profit?${q}`);
  const d = r.data;
  return (
    <>
      <Alert>{r.error}</Alert>
      <div className="stagger mb-4 grid gap-4 sm:grid-cols-3">
        <Stat
          label="Sales"
          value={money(d?.revenue)}
          hint={
            d?.refunds
              ? `${money(d.gross_sales)} sold − ${money(d.refunds)} refunded${d.other_income ? ` · + ${money(d.other_income)} other income` : ''}`
              : d?.other_income ? `+ ${money(d.other_income)} other income` : undefined
          }
        />
        <Stat label="Business expenses" value={money(d?.expense_total)} />
        <Stat label="Profit" value={money(d?.profit)} tone={d && d.profit < 0 ? 'bad' : 'good'} />
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <Card title="Expenses by category">
          <Table head={['Category', 'Amount']} empty="No business expenses in this period">
            {(d?.expenses ?? []).map((e: any) => (
              <tr key={e.name}><td className="px-2 py-2">{e.name}</td><td className="px-2 py-2 text-right">{money(e.total)}</td></tr>
            ))}
          </Table>
        </Card>
        <Card title="Not part of profit">
          <ul className="space-y-2 text-sm">
            <li className="flex justify-between"><span>Cash received from customers</span><b>{money(d?.cash_received)}</b></li>
            {d?.refunds_count > 0 && (
              <li className="flex justify-between"><span>Refunds paid back ({d.refunds_count} refund{d.refunds_count === 1 ? '' : 's'})</span><b>{money(d.refunds_paid_back)}</b></li>
            )}
            <li className="flex justify-between"><span>Owner withdrawals</span><b>{money(d?.owner_withdrawals)}</b></li>
            <li className="flex justify-between"><span>Owner capital put in</span><b>{money(d?.owner_capital)}</b></li>
          </ul>
          <p className="mt-3 text-xs text-slate-500">Profit counts sales when made, paid or not. Cash received is what actually came in. Your withdrawals are not a business cost.</p>
        </Card>
      </div>
    </>
  );
}

function Accounts({ q }: { q: string }) {
  const r = useApi<any>(`/reports/accounts?${q}`);
  return (
    <Card>
      <Alert>{r.error}</Alert>
      <Table head={['Account', 'Book', 'Start', 'In', 'Out', 'End']}>
        {(r.data?.accounts ?? []).map((a: any) => (
          <tr key={a.id}>
            <td className="px-2 py-2 font-medium">{a.name}</td>
            <td className="px-2 py-2 text-slate-500">{a.book}</td>
            <td className="px-2 py-2">{money(a.opening, a.currency)}</td>
            <td className="px-2 py-2 text-emerald-700">{money(a.money_in, a.currency)}</td>
            <td className="px-2 py-2 text-rose-700">{money(a.money_out, a.currency)}</td>
            <td className="px-2 py-2 font-medium">{money(a.closing, a.currency)}</td>
          </tr>
        ))}
      </Table>
      <p className="mt-3 text-xs text-slate-500">In and out include transfers between your own accounts.</p>
    </Card>
  );
}

function Personal({ q }: { q: string }) {
  const r = useApi<any>(`/reports/personal?${q}`);
  const d = r.data;
  const rows = (list: any[]) =>
    list.map((x) => (
      <tr key={x.name}>
        <td className="px-2 py-2">{x.name}</td>
        <td className="px-2 py-2 text-right">{money(x.total)}</td>
        <td className="px-2 py-2 w-1/3"><div className="h-2 rounded bg-violet-500" style={{ width: `${d.total ? Math.max(2, (x.total / d.total) * 100) : 0}%` }} /></td>
      </tr>
    ));
  return (
    <>
      <Alert>{r.error}</Alert>
      <div className="stagger mb-4 grid gap-4 sm:grid-cols-2">
        <Stat label="Personal spending" value={money(d?.total)} />
        <Stat label="Put into the business" value={money(d?.put_into_business)} hint="Owner capital, not spending" />
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <Card title="By category"><Table head={['Category', 'Amount', '']} empty="No personal spending">{d ? rows(d.by_category) : null}</Table></Card>
        <Card title="By fund"><Table head={['Fund', 'Amount', '']} empty="No personal spending">{d ? rows(d.by_fund) : null}</Table></Card>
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
      <div className="stagger mb-4 grid gap-4 sm:grid-cols-5">
        <Stat label="Total owed" value={money(d?.total)} />
        <Stat label="0–7 days" value={money(d?.buckets.d0_7)} />
        <Stat label="8–30 days" value={money(d?.buckets.d8_30)} tone="warn" />
        <Stat label="31–60 days" value={money(d?.buckets.d31_60)} tone="bad" />
        <Stat label="Over 60 days" value={money(d?.buckets.d60_plus)} tone="bad" />
      </div>
      <Card>
        <Table head={['Customer', 'Owes', 'Oldest', 'Unpaid sales', '']} empty="Nobody owes you money">
          {(d?.customers ?? []).map((c: any) => {
            const link = waLink(c.whatsapp, `Hi ${c.name}, a friendly reminder from Toolzify: Rs ${(c.owed / 100).toLocaleString('en-PK')} is still pending. Thank you!`);
            return (
              <tr key={c.customer_id}>
                <td className="px-2 py-2"><Link className="font-medium hover:underline" to={`/customers/${c.customer_id}`}>{c.code} {c.name}</Link></td>
                <td className="px-2 py-2 font-medium">{money(c.owed)}</td>
                <td className="px-2 py-2">{c.oldest_days} days</td>
                <td className="px-2 py-2 text-xs">
                  {c.sales.map((s: any) => (
                    <div key={s.id}><Link className="hover:underline" to={`/sales/${s.id}`}>{s.number}</Link> · {fmtDate(s.date)} · {money(s.outstanding)}</div>
                  ))}
                </td>
                <td className="px-2 py-2 text-right">{link && <a className="text-xs font-medium text-emerald-700 hover:underline" href={link} target="_blank" rel="noreferrer">WhatsApp</a>}</td>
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
  return (
    <Card>
      <Alert>{r.error}</Alert>
      <Table head={['Month', 'Sales', 'Refunds', 'Received', 'Business costs', 'Profit', 'Personal spending', '']}>
        {rows.map((m) => (
          <tr key={m.month}>
            <td className="px-2 py-2 whitespace-nowrap">{new Date(m.month + '-01T00:00:00Z').toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' })}</td>
            <td className="px-2 py-2">{money(m.sales)}</td>
            <td className="px-2 py-2 text-slate-500">{m.refunds ? `−${money(m.refunds)}` : '—'}</td>
            <td className="px-2 py-2">{money(m.received)}</td>
            <td className="px-2 py-2">{money(m.business_expenses)}</td>
            <td className={`px-2 py-2 font-medium ${m.profit < 0 ? 'text-rose-700' : ''}`}>{money(m.profit)}</td>
            <td className="px-2 py-2">{money(m.personal_spending)}</td>
            <td className="px-2 py-2 w-40">
              <div className="h-1.5 rounded bg-[#6d28d9] dark:bg-[#8b5cf6]" style={{ width: `${(m.sales / max) * 100}%` }} title="Sales" />
              <div className="mt-0.5 h-1.5 rounded bg-[#0d9488]" style={{ width: `${(m.business_expenses / max) * 100}%` }} title="Business costs" />
            </td>
          </tr>
        ))}
      </Table>
      <p className="mt-3 text-xs text-slate-500">Purple bar: sales. Teal bar: business costs.</p>
    </Card>
  );
}
