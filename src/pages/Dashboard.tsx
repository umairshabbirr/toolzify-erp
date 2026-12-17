import { Link } from 'react-router';
import { fmtDate, money } from '../api.ts';
import { Alert, Badge, Card, Page, Stat, Table, useApi } from '../ui.tsx';

export default function Dashboard() {
  const { data: d, error } = useApi<any>('/dashboard');
  const entries = useApi<any[]>('/entries?limit=10');
  return (
    <Page
      title="Dashboard"
      actions={
        <>
          <Link to="/sales/new" className="rounded-lg bg-violet-700 px-3 py-2 text-sm font-medium text-white hover:bg-violet-800">
            New sale
          </Link>
          <Link to="/money" className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50">
            Record money
          </Link>
        </>
      }
    >
      <Alert>{error}</Alert>
      {d && (
        <>
          {d.accounts.length === 0 && (
            <Alert tone="info">
              Start in <Link to="/setup" className="font-medium underline">Setup</Link>: add your accounts (Easypaisa first) and their opening balances.
            </Alert>
          )}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Business money" value={money(d.business_money)} hint="All business accounts, in PKR" />
            <Stat label="Personal money" value={money(d.personal_money)} hint="All personal accounts" />
            <Stat label="Customers owe" value={money(d.receivables)} hint={`${d.unpaid_sales} unpaid or part-paid sales`} tone={d.receivables > 0 ? 'warn' : 'default'} />
            <Stat
              label="Renewals"
              value={d.renewals_due_7}
              hint={
                <Link to="/renewals" className="underline">
                  due in 7 days · {d.renewals_overdue} overdue
                </Link>
              }
              tone={d.renewals_overdue > 0 ? 'bad' : d.renewals_due_7 > 0 ? 'warn' : 'default'}
            />
          </div>
          <h2 className="mb-2 mt-6 text-sm font-semibold text-slate-700">This month ({d.month})</h2>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Sales" value={money(d.month_sales)} hint={`${d.month_sales_count} sales (amount sold, not money received)`} />
            <Stat label="Money received" value={money(d.month_received)} hint="Customer payments" tone="good" />
            <Stat label="Business expenses" value={money(d.month_business_expenses)} />
            <Stat label="Profit (sales − expenses)" value={money(d.month_profit)} hint={`Owner withdrawals: ${money(d.month_owner_withdrawals)} · personal spending: ${money(d.month_personal_expenses)}`} tone={d.month_profit >= 0 ? 'good' : 'bad'} />
          </div>
          <div className="mt-6 grid gap-4 md:grid-cols-2">
            <Card title="Account balances">
              <Table head={['Account', 'Book', 'Balance']} empty="No accounts yet.">
                {d.accounts.map((a: any) => (
                  <tr key={a.id}>
                    <td className="px-2 py-2">{a.name}</td>
                    <td className="px-2 py-2">
                      <Badge tone={a.book === 'business' ? 'violet' : 'blue'}>{a.book}</Badge>
                    </td>
                    <td className="px-2 py-2 text-right font-medium">
                      {money(a.balance, a.currency)}
                      {a.currency === 'USD' && <div className="text-xs font-normal text-slate-500">≈ {money(a.pkr_balance)} at recorded rates</div>}
                    </td>
                  </tr>
                ))}
              </Table>
            </Card>
            <Card title="Recent activity" actions={<Link to="/money" className="text-xs text-violet-700 underline">All</Link>}>
              <Table head={['Date', 'What', '']} empty="No transactions yet.">
                {(entries.data ?? []).map((e: any) => (
                  <tr key={e.id} className={e.voided_by ? 'text-slate-400 line-through' : ''}>
                    <td className="whitespace-nowrap px-2 py-2">{fmtDate(e.date)}</td>
                    <td className="px-2 py-2">{e.memo ?? e.type}</td>
                    <td className="px-2 py-2 text-right">
                      <Badge>{e.type.replace('_', ' ')}</Badge>
                    </td>
                  </tr>
                ))}
              </Table>
            </Card>
          </div>
        </>
      )}
    </Page>
  );
}
