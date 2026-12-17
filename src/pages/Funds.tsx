import { IconFunds } from '../icons.tsx';
import { useState } from 'react';
import { api, fmtDate, money, toMinor } from '../api.ts';
import { Alert, Badge, Button, Card, Field, Input, Modal, Page, Select, Stat, Table, useAction, useApi } from '../ui.tsx';

export default function Funds() {
  const sum = useApi<any>('/funds/summary');
  const allocs = useApi<any[]>('/fund-allocations');
  const [split, setSplit] = useState(false);
  const [move, setMove] = useState(false);
  const [edit, setEdit] = useState(false);
  const [voiding, setVoiding] = useState<any>(null);
  const reload = () => {
    sum.reload();
    allocs.reload();
  };
  const s = sum.data;
  const active = (s?.funds ?? []).filter((f: any) => !f.archived_at);
  return (
    <Page
      title="Personal funds" icon={<IconFunds />} accent="amber"
      actions={
        <>
          <Button onClick={() => setSplit(true)}>Split money into funds</Button>
          <Button kind="secondary" onClick={() => setMove(true)}>Move between funds</Button>
          <Button kind="ghost" onClick={() => setEdit(true)}>Edit funds</Button>
        </>
      }
    >
      <Alert>{sum.error || allocs.error}</Alert>
      <p className="mb-4 text-sm text-slate-600">
        Funds are labels on your personal money. Putting money into a fund is not spending. It only spends when you record a personal expense and pick the fund.
      </p>
      <div className="stagger mb-5 grid gap-3 sm:grid-cols-3">
        <Stat label="Personal money" value={money(s?.personal_money)} />
        <Stat label="In funds" value={money(s?.in_funds)} />
        <Stat label="Not in a fund yet" value={money(s?.unallocated)} tone={s && s.unallocated < 0 ? 'bad' : s?.unallocated > 0 ? 'warn' : 'default'} hint={s && s.unallocated < 0 ? 'Funds hold more than your wallets. Check for spending recorded without a fund.' : undefined} />
      </div>
      <div className="stagger mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {active.map((f: any) => (
          <div key={f.id} className="glass rounded-3xl p-4 transition hover:-translate-y-0.5">
            <div className="flex items-center justify-between text-xs font-medium uppercase tracking-wide text-slate-500">
              <span>{f.name}</span>
              <span>{f.percent_bp / 100}%</span>
            </div>
            <div className={`mt-1 text-xl font-semibold ${f.balance < 0 ? 'text-rose-700' : 'text-slate-900'}`}>{money(f.balance)}</div>
            <div className="mt-1 text-xs text-slate-500">
              In {money(f.allocated)} · spent {money(f.spent)}
            </div>
          </div>
        ))}
      </div>
      <Card title="History">
        <Table head={['Date', 'What', 'Funds', '']} empty="Nothing split into funds yet">
          {(allocs.data ?? []).map((b) => (
            <tr key={b.batch_id} className={b.voided_at ? 'text-slate-400' : ''}>
              <td className="px-2 py-2 align-top whitespace-nowrap">{fmtDate(b.date)}</td>
              <td className="px-2 py-2 align-top">
                {b.note} {b.voided_at && <Badge>voided</Badge>}
              </td>
              <td className="px-2 py-2 align-top text-xs">
                {b.items.map((i: any) => (
                  <div key={i.fund_id} className="flex justify-between gap-3">
                    <span>{i.fund_name}</span>
                    <span className={i.amount < 0 ? 'text-rose-700' : 'text-emerald-700'}>{money(i.amount)}</span>
                  </div>
                ))}
              </td>
              <td className="px-2 py-2 align-top text-right">{!b.voided_at && <Button kind="ghost" onClick={() => setVoiding(b)}>Undo</Button>}</td>
            </tr>
          ))}
        </Table>
      </Card>
      {split && s && <SplitModal funds={active} unallocated={s.unallocated} onClose={() => setSplit(false)} onDone={() => { setSplit(false); reload(); }} />}
      {move && <MoveModal funds={active} onClose={() => setMove(false)} onDone={() => { setMove(false); reload(); }} />}
      {edit && s && <EditFunds funds={s.funds} onClose={() => setEdit(false)} onDone={() => { setEdit(false); reload(); }} />}
      {voiding && <UndoModal batch={voiding} onClose={() => setVoiding(null)} onDone={() => { setVoiding(null); reload(); }} />}
    </Page>
  );
}

function SplitModal({ funds, unallocated, onClose, onDone }: { funds: any[]; unallocated: number; onClose: () => void; onDone: () => void }) {
  const act = useAction();
  const [amount, setAmount] = useState(unallocated > 0 ? String(unallocated / 100) : '');
  const [custom, setCustom] = useState<Record<number, string> | null>(null);
  const [note, setNote] = useState('');
  const minor = toMinor(amount);
  const auto = funds.map((f) => ({ f, amount: isNaN(minor) ? 0 : Math.floor((minor * f.percent_bp) / 10000) }));
  if (!isNaN(minor) && auto.length) {
    const rest = minor - auto.reduce((t, a) => t + a.amount, 0);
    const big = auto.reduce((m, a, i) => (a.f.percent_bp > auto[m].f.percent_bp ? i : m), 0);
    auto[big].amount += rest;
  }
  return (
    <Modal open title="Split money into funds" onClose={onClose}>
      <Alert>{act.error}</Alert>
      <p className="mb-3 text-sm text-slate-600">Not in a fund yet: <b>{money(unallocated)}</b></p>
      <div className="grid gap-3">
        <Field label="Amount to split (Rs)">
          <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} disabled={!!custom} />
        </Field>
        <Table head={['Fund', '%', 'Amount']}>
          {funds.map((f, i) => (
            <tr key={f.id}>
              <td className="px-2 py-1">{f.name}</td>
              <td className="px-2 py-1 text-slate-500">{f.percent_bp / 100}%</td>
              <td className="px-2 py-1">
                {custom ? (
                  <Input inputMode="decimal" value={custom[f.id] ?? ''} onChange={(e) => setCustom({ ...custom, [f.id]: e.target.value })} />
                ) : (
                  money(auto[i].amount)
                )}
              </td>
            </tr>
          ))}
        </Table>
        <button className="text-left text-xs text-violet-700 hover:underline" onClick={() => setCustom(custom ? null : Object.fromEntries(auto.map((a) => [a.f.id, String(a.amount / 100)])))}>
          {custom ? 'Use the percentages instead' : 'Change the amounts myself'}
        </button>
        <Field label="Note (optional)">
          <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. January withdrawal" />
        </Field>
        <div className="flex justify-end gap-2">
          <Button kind="secondary" onClick={onClose}>Cancel</Button>
          <Button
            disabled={act.busy}
            onClick={() =>
              act.run(async () => {
                const body: any = { note: note || undefined };
                if (custom) {
                  body.items = funds.map((f) => ({ fund_id: f.id, amount: custom[f.id] ? toMinor(custom[f.id]) : 0 }));
                  if (body.items.some((i: any) => isNaN(i.amount))) throw new Error('Check the amounts');
                } else {
                  if (isNaN(minor) || minor <= 0) throw new Error('Enter the amount');
                  body.amount = minor;
                }
                await api('/fund-allocations', { body });
                onDone();
              })
            }
          >
            Save
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function MoveModal({ funds, onClose, onDone }: { funds: any[]; onClose: () => void; onDone: () => void }) {
  const act = useAction();
  const [f, setF] = useState({ from: '', to: '', amount: '', note: '' });
  const set = (k: string) => (e: any) => setF((x) => ({ ...x, [k]: e.target.value }));
  return (
    <Modal open title="Move money between funds" onClose={onClose}>
      <Alert>{act.error}</Alert>
      <div className="grid gap-3">
        <div className="grid grid-cols-2 gap-3">
          <Field label="From fund">
            <Select value={f.from} onChange={set('from')}>
              <option value="">Pick…</option>
              {funds.map((x) => <option key={x.id} value={x.id}>{x.name} ({money(x.balance)})</option>)}
            </Select>
          </Field>
          <Field label="To fund">
            <Select value={f.to} onChange={set('to')}>
              <option value="">Pick…</option>
              {funds.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </Select>
          </Field>
        </div>
        <Field label="Amount (Rs)">
          <Input inputMode="decimal" value={f.amount} onChange={set('amount')} />
        </Field>
        <Field label="Note (optional)">
          <Input value={f.note} onChange={set('note')} />
        </Field>
        <div className="flex justify-end gap-2">
          <Button kind="secondary" onClick={onClose}>Cancel</Button>
          <Button
            disabled={act.busy}
            onClick={() =>
              act.run(async () => {
                const amt = toMinor(f.amount);
                if (!f.from || !f.to || f.from === f.to) throw new Error('Pick two different funds');
                if (isNaN(amt) || amt <= 0) throw new Error('Enter the amount');
                await api('/fund-allocations', { body: { note: f.note || undefined, items: [{ fund_id: Number(f.from), amount: -amt }, { fund_id: Number(f.to), amount: amt }] } });
                onDone();
              })
            }
          >
            Move
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function EditFunds({ funds, onClose, onDone }: { funds: any[]; onClose: () => void; onDone: () => void }) {
  const act = useAction();
  const [rows, setRows] = useState(funds.map((f) => ({ id: f.id, name: f.name, pct: String(f.percent_bp / 100), archived: !!f.archived_at })));
  const total = rows.filter((r) => !r.archived).reduce((t, r) => t + (Number(r.pct) || 0), 0);
  const upd = (i: number, k: string, v: any) => setRows(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  return (
    <Modal open title="Edit funds" onClose={onClose}>
      <Alert>{act.error}</Alert>
      <div className="grid gap-2">
        {rows.map((r, i) => (
          <div key={r.id ?? `new${i}`} className={`grid grid-cols-[1fr_5rem_auto] items-center gap-2 ${r.archived ? 'opacity-50' : ''}`}>
            <Input value={r.name} onChange={(e) => upd(i, 'name', e.target.value)} />
            <Input inputMode="decimal" value={r.pct} onChange={(e) => upd(i, 'pct', e.target.value)} />
            <label className="flex items-center gap-1 text-xs text-slate-600">
              <input type="checkbox" checked={r.archived} onChange={(e) => upd(i, 'archived', e.target.checked)} /> archive
            </label>
          </div>
        ))}
        <button className="text-left text-xs text-violet-700 hover:underline" onClick={() => setRows([...rows, { id: undefined as any, name: '', pct: '0', archived: false }])}>+ Add a fund</button>
        <p className={`text-sm ${total === 100 ? 'text-emerald-700' : 'text-rose-700'}`}>Total {total}% (must be 100%)</p>
        <div className="flex justify-end gap-2">
          <Button kind="secondary" onClick={onClose}>Cancel</Button>
          <Button
            disabled={act.busy}
            onClick={() =>
              act.run(async () => {
                await api('/funds', { method: 'PUT', body: { funds: rows.map((r) => ({ id: r.id, name: r.name, percent_bp: Math.round(Number(r.pct) * 100), archived: r.archived })) } });
                onDone();
              })
            }
          >
            Save
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function UndoModal({ batch, onClose, onDone }: { batch: any; onClose: () => void; onDone: () => void }) {
  const act = useAction();
  const [reason, setReason] = useState('');
  return (
    <Modal open title="Undo this split?" onClose={onClose}>
      <Alert>{act.error}</Alert>
      <p className="mb-3 text-sm text-slate-600">The money goes back to "not in a fund yet". The record stays in the history, marked voided.</p>
      <Field label="Reason">
        <Input value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
      <div className="mt-4 flex justify-end gap-2">
        <Button kind="secondary" onClick={onClose}>Keep it</Button>
        <Button kind="danger" disabled={act.busy || !reason.trim()} onClick={() => act.run(async () => { await api(`/fund-allocations/${batch.batch_id}/void`, { body: { reason } }); onDone(); })}>Undo</Button>
      </div>
    </Modal>
  );
}
