import { IconActivity } from '../icons.tsx';
import { Fragment, useState } from 'react';
import { Alert, Badge, Card, Page, Table, useApi } from '../ui.tsx';

const tone: Record<string, 'green' | 'amber' | 'red' | 'slate' | 'violet' | 'blue'> = { create: 'green', update: 'blue', void: 'red', cancel: 'amber', renew: 'violet' };

export default function Activity() {
  const log = useApi<any[]>('/audit');
  const [open, setOpen] = useState<number | null>(null);
  return (
    <Page title="Activity log" icon={<IconActivity />} accent="indigo">
      <Alert>{log.error}</Alert>
      <Card>
        <p className="mb-3 text-sm text-slate-600">Every change is recorded here with who made it and when. Records are never deleted; mistakes are voided.</p>
        <Table head={['When', 'Who', 'Action', 'Record', '']} empty="No activity yet">
          {(log.data ?? []).map((r) => (
            <Fragment key={r.id}>
              <tr>
                <td className="px-2 py-2 whitespace-nowrap">{new Date(r.at.endsWith('Z') || r.at.includes('T') ? r.at : r.at.replace(' ', 'T') + 'Z').toLocaleString('en-GB', { timeZone: 'Asia/Karachi' })}</td>
                <td className="px-2 py-2">
                  <span className="inline-flex items-center gap-2">
                    <span className="brand-gradient flex h-7 w-7 items-center justify-center rounded-lg text-xs font-bold text-[#fff]">{(r.user_name || r.user_email)[0].toUpperCase()}</span>
                    <span className="font-medium text-slate-800">{r.user_name || r.user_email}</span>
                  </span>
                </td>
                <td className="px-2 py-2"><Badge tone={tone[r.action] ?? 'slate'}>{r.action}</Badge></td>
                <td className="px-2 py-2">{r.entity.replace(/_/g, ' ')} {r.entity_id ? `#${r.entity_id}` : ''}</td>
                <td className="px-2 py-2 text-right">
                  <button className="text-xs text-violet-700 hover:underline" onClick={() => setOpen(open === r.id ? null : r.id)}>{open === r.id ? 'Hide' : 'Details'}</button>
                </td>
              </tr>
              {open === r.id && (
                <tr>
                  <td colSpan={5} className="bg-slate-50 px-2 py-2">
                    <div className="grid gap-2 md:grid-cols-2">
                      <pre className="overflow-x-auto text-xs"><b>Before</b>{'\n'}{pretty(r.before_json)}</pre>
                      <pre className="overflow-x-auto text-xs"><b>After</b>{'\n'}{pretty(r.after_json)}</pre>
                    </div>
                  </td>
                </tr>
              )}
            </Fragment>
          ))}
        </Table>
      </Card>
    </Page>
  );
}

function pretty(s: string | null) {
  if (!s) return '—';
  try {
    return JSON.stringify(JSON.parse(s), null, 2);
  } catch {
    return s;
  }
}
