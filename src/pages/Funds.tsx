import { IconFunds } from '../icons.tsx';
import { useEffect, useId, useState } from 'react';
import { fundMode, percentTotalOk, splitPlan } from '../../shared/funds.ts';
import { api, fmtDate, money, toMinor } from '../api.ts';
import { Alert, Badge, Button, Card, Field, HelpTip, Input, Modal, Page, Select, Table, useAction, useApi } from '../ui.tsx';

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
      <div className="glass mb-4 grid grid-cols-3 divide-x divide-slate-500/10 rounded-2xl py-3">
        {[
          { label: 'Personal money', short: 'Personal', value: s?.personal_money },
          { label: 'In funds', value: s?.in_funds, help: 'Putting money in a fund is not spending. It is only spent when you record a personal expense from that fund.' },
          { label: 'Not in a fund', short: 'Unassigned', value: s?.unallocated, tone: s && s.unallocated < 0 ? 'text-rose-700' : s?.unallocated > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-slate-900', help: s && s.unallocated < 0 ? 'More in funds than in your wallets. Check for expenses without a fund.' : undefined },
        ].map((x) => (
          <div key={x.label} className="min-w-0 px-3 sm:px-5">
            <div className="flex items-center truncate text-[11px] font-semibold uppercase tracking-wide text-slate-500 sm:text-xs"><span className="sm:hidden">{(x as any).short ?? x.label}</span><span className="hidden sm:inline">{x.label}</span>{x.help && <HelpTip>{x.help}</HelpTip>}</div>
            <div className={`font-display mt-0.5 truncate text-base font-semibold tabular-nums sm:text-2xl ${x.tone ?? 'text-slate-900'}`}>{money(x.value)}</div>
          </div>
        ))}
      </div>
      {active.some((f: any) => f.fixed_amount) && (
        <div className="stagger mb-3 grid gap-3 md:grid-cols-2">
          {active.filter((f: any) => f.fixed_amount).map((f: any) => {
            const pct = Math.max(0, Math.min(100, Math.floor((Math.max(0, f.balance) / f.fixed_amount) * 100)));
            const left = f.fixed_amount - f.balance;
            return (
              <div key={f.id} className="glass flex items-center gap-4 rounded-3xl px-5 py-4 transition hover:-translate-y-0.5">
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">{f.name}</div>
                  <div className={`font-display mt-1 text-2xl font-semibold leading-tight ${f.balance < 0 ? 'text-rose-700' : 'text-slate-900'}`}>{money(f.balance)}</div>
                  <div className="text-xs text-slate-500">of {money(f.fixed_amount)}</div>
                  <div className="mt-2 flex flex-wrap gap-1.5 text-xs font-medium">
                    <span className={`rounded-lg px-2 py-1 ${left > 0 ? 'bg-violet-500/10 text-violet-700 dark:text-violet-300' : 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400'}`}>{left > 0 ? `${money(left)} left` : 'Target reached'}</span>
                    {f.next_due && <span className="rounded-lg bg-slate-500/10 px-2 py-1 text-slate-600">Due {fmtDate(f.next_due)}</span>}
                    {f.reserve_due > 0 && <span className="rounded-lg bg-emerald-500/10 px-2 py-1 text-emerald-700 dark:text-emerald-400" title="Set aside from sales, goes in at the next split">+{money(f.reserve_due)} waiting</span>}
                  </div>
                </div>
                <WaterOrb level={Math.max(0, f.balance) / f.fixed_amount} pct={pct} />
              </div>
            );
          })}
        </div>
      )}
      <div className="stagger mb-5 grid grid-cols-2 gap-3 lg:grid-cols-3">
        {active.filter((f: any) => !f.fixed_amount).map((f: any) => (
          <div key={f.id} className="glass rounded-2xl px-4 py-3 transition hover:-translate-y-0.5">
            <div className="truncate text-xs font-semibold uppercase tracking-wide text-slate-500">{f.name}</div>
            <div className={`font-display mt-0.5 text-xl font-semibold ${f.balance < 0 ? 'text-rose-700' : 'text-slate-900'}`}>{money(f.balance)}</div>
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
                  <div key={`${i.fund_id}${i.reserve ? 'r' : ''}`} className="flex justify-between gap-3">
                    <span>{i.fund_name}{i.reserve ? ' (from sales)' : ''}</span>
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
  const plan = splitPlan(isNaN(minor) ? 0 : minor, funds);
  const auto = funds.map((f) => ({ f, amount: plan.filter((p) => p.fund_id === f.id).reduce((t, p) => t + p.amount, 0), reserve: plan.find((p) => p.fund_id === f.id && p.reserve)?.amount ?? 0 }));
  const left = isNaN(minor) ? 0 : minor - auto.reduce((t, a) => t + a.amount, 0);
  return (
    <Modal open title="Split money into funds" onClose={onClose}>
      <Alert>{act.error}</Alert>
      <p className="mb-3 text-sm text-slate-600">Not in a fund yet: <b>{money(unallocated)}</b></p>
      <div className="grid gap-3">
        <Field label="Amount to split (Rs)">
          <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} disabled={!!custom} />
        </Field>
        <Table head={['Fund', 'Rule', 'Amount']}>
          {funds.map((f, i) => (
            <tr key={f.id}>
              <td className="px-2 py-1">{f.name}</td>
              <td className="px-2 py-1 text-xs text-slate-500">
                {fundMode(f) === 'target' ? `${f.fill_share_bp / 100}% until ${money(f.fixed_amount)}` : fundMode(f) === 'fixed' ? `Up to ${money(f.fixed_amount)}` : `${f.percent_bp / 100}%`}
                {!custom && auto[i].reserve > 0 && <div className="text-emerald-700">incl. {money(auto[i].reserve)} from sales</div>}
              </td>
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
        {!custom && funds.some((f) => f.fixed_amount) && (
          <p className="flex items-center text-xs text-slate-500">
            <span>Fill order{left > 0 ? ` · ${money(left)} stays outside the funds` : ''}</span>
            <HelpTip>1. Money set aside per sale<br />2. Fixed funds up to their amount<br />3. Target funds take their share until full<br />4. The rest by percentage</HelpTip>
          </p>
        )}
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
  const [rows, setRows] = useState(
    funds.map((f) => ({ id: f.id, name: f.name, kind: fundMode(f) as string, pct: String(f.percent_bp / 100), fixed: f.fixed_amount ? String(f.fixed_amount / 100) : '', due: f.due_day ? String(f.due_day) : '', share: f.fill_share_bp ? String(f.fill_share_bp / 100) : '60', perSale: f.per_sale_amount ? String(f.per_sale_amount / 100) : '', archived: !!f.archived_at })),
  );
  const pctRows = rows.filter((r) => !r.archived && r.kind === 'pct');
  const total = Math.round(pctRows.reduce((t, r) => t + (Number(r.pct) || 0), 0) * 100) / 100;
  const shares = rows.filter((r) => !r.archived && r.kind === 'target').map((r) => Math.round((Number(r.share) || 0) * 100));
  const shareTotal = shares.reduce((t, b) => t + b, 0) / 100;
  const pctOk = !pctRows.length || percentTotalOk(Math.round(total * 100), shares);
  const need = shareTotal > 0 && shareTotal < 100 ? 100 - shareTotal : 100;
  const remove = (i: number) => setRows(rows.filter((_, j) => j !== i));
  const upd = (i: number, k: string, v: any) => setRows(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const up = (i: number) => { if (i === 0) return; const r = [...rows]; [r[i - 1], r[i]] = [r[i], r[i - 1]]; setRows(r); };
  return (
    <Modal
      open
      title="Edit funds"
      onClose={onClose}
      footer={
        <>
          <Button kind="secondary" onClick={onClose}>Cancel</Button>
          <Button
            disabled={act.busy}
            onClick={() =>
              act.run(async () => {
                await api('/funds', {
                  method: 'PUT',
                  body: {
                    funds: rows.map((r) => ({
                      id: r.id,
                      name: r.name,
                      percent_bp: r.kind === 'pct' ? Math.round(Number(r.pct) * 100) : 0,
                      fixed_amount: r.kind !== 'pct' ? toMinor(r.fixed) : null,
                      due_day: r.kind !== 'pct' && r.due ? Number(r.due) : null,
                      fill_share_bp: r.kind === 'target' ? Math.round(Number(r.share) * 100) : null,
                      per_sale_amount: r.kind !== 'pct' && r.perSale ? toMinor(r.perSale) : null,
                      archived: r.archived,
                    })),
                  },
                });
                onDone();
              })
            }
          >
            Save
          </Button>
        </>
      }
    >
      <Alert>{act.error}</Alert>
      <div className="grid gap-2.5">
        {rows.map((r, i) => (
          <div key={r.id ?? `new${i}`} className={`space-y-2 rounded-2xl border border-slate-200/60 p-2.5 ${r.archived ? 'opacity-50' : ''}`}>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => up(i)} disabled={i === 0} title="Move up (funds higher up are filled first)" className="h-9 w-8 shrink-0 rounded-lg text-slate-400 transition hover:bg-slate-500/10 hover:text-violet-700 disabled:opacity-30">↑</button>
              <Input value={r.name} onChange={(e) => upd(i, 'name', e.target.value)} placeholder="Fund name" className="min-w-0 flex-1" />
              {r.id ? (
                <button type="button" onClick={() => upd(i, 'archived', !r.archived)} className={`h-9 shrink-0 rounded-lg px-2.5 text-xs font-semibold transition ${r.archived ? 'text-violet-700 hover:bg-violet-500/10' : 'text-rose-600 hover:bg-rose-500/10'}`}>
                  {r.archived ? 'Restore' : 'Remove'}
                </button>
              ) : (
                <button type="button" onClick={() => remove(i)} title="Remove this fund" aria-label="Remove this fund" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-lg leading-none text-rose-600 transition hover:bg-rose-500/10">×</button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 pl-10">
              <div className="flex rounded-xl bg-slate-100/70 p-1 text-xs font-semibold">
                {(['pct', 'fixed', 'target'] as const).map((k) => (
                  <button key={k} type="button" onClick={() => upd(i, 'kind', k)} className={`rounded-lg px-3 py-1.5 transition ${r.kind === k ? 'bg-white text-violet-700 shadow-sm' : 'text-slate-500'}`}>
                    {k === 'pct' ? 'Percent' : k === 'fixed' ? 'Fixed' : 'Target'}
                  </button>
                ))}
              </div>
              <HelpTip>
                <b>Percent</b>: a share of every split.<br />
                <b>Fixed</b>: filled up to an amount first (e.g. Committee Rs 6,000).<br />
                <b>Target</b>: a share of every split until it reaches the amount, then 0%.
              </HelpTip>
              <div className="relative w-32">
                <Input
                  inputMode="decimal"
                  value={r.kind === 'pct' ? r.pct : r.fixed}
                  onChange={(e) => upd(i, r.kind === 'pct' ? 'pct' : 'fixed', e.target.value)}
                  className={r.kind === 'pct' ? 'pr-7' : 'pl-9'}
                  placeholder={r.kind === 'pct' ? '0' : '6000'}
                />
                <span className={`pointer-events-none absolute top-1/2 -translate-y-1/2 text-xs text-slate-400 ${r.kind === 'pct' ? 'right-3' : 'left-3'}`}>{r.kind === 'pct' ? '%' : 'Rs'}</span>
              </div>
              {r.kind === 'target' && (
                <label className="flex items-center gap-2 text-xs text-slate-600">
                  Gets
                  <Input inputMode="decimal" value={r.share} onChange={(e) => upd(i, 'share', e.target.value)} className="!h-9 !w-16 text-center" />
                  % of each split until full
                </label>
              )}
              {r.kind !== 'pct' && (
                <>
                  <label className="flex items-center gap-2 text-xs text-slate-600">
                    Due on day<HelpTip>Shows a Dashboard reminder in the week before this day if the fund isn't full.</HelpTip>
                    <Input inputMode="numeric" value={r.due} onChange={(e) => upd(i, 'due', e.target.value.replace(/\D/g, '').slice(0, 2))} placeholder="—" className="!h-9 !w-14 text-center" />
                  </label>
                  <label className="flex items-center gap-2 text-xs text-slate-600">
                    Per sale Rs<HelpTip>Builds up with every sale and goes into this fund first at your next split.</HelpTip>
                    <Input inputMode="decimal" value={r.perSale} onChange={(e) => upd(i, 'perSale', e.target.value)} placeholder="—" className="!h-9 !w-20 text-center" />
                  </label>
                </>
              )}
            </div>
          </div>
        ))}
        <button className="text-left text-xs text-violet-700 hover:underline" onClick={() => setRows([...rows, { id: undefined as any, name: '', kind: 'pct', pct: '0', fixed: '', due: '', share: '60', perSale: '', archived: false }])}>+ Add a fund</button>
        <p className={`flex flex-wrap items-center text-sm ${pctOk ? 'text-emerald-700' : 'text-rose-700'}`}>
          {shareTotal > 0 && shareTotal < 100 && total !== 100 ? `Target ${shareTotal}% + percentage funds ${total}% = ${Math.round((shareTotal + total) * 100) / 100}%` : `Percentage funds: ${total}%`}
          {pctRows.length > 0 && (pctOk ? ' ✓' : ` · percentage funds must add up to ${need}%`)}
          <HelpTip>
            While a target fund is filling, it takes its share of each split first and the percentage funds share the rest. Once it is full, the percentage funds share all of it in the same proportions.
            <br />Removed funds are hidden; their history stays. Move their money out first.
          </HelpTip>
        </p>
      </div>
    </Modal>
  );
}

/**
 * A round glass that fills with softly moving purple water (two wave layers + a gentle bob).
 * level = balance ÷ target, clamped to 0–1 and clipped to the glass, so it can never spill out.
 * Pure SVG + CSS transforms, so it stays smooth on phones; motion stops when the device asks for reduced motion.
 */
function WaterOrb({ level, pct }: { level: number; pct: number }) {
  const uid = useId().replace(/:/g, '');
  const raw = Math.max(0, Math.min(1, isFinite(level) ? level : 0));
  const target = raw > 0 ? Math.max(raw, 0.05) : 0; // a little water always shows once there is any money
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const t = requestAnimationFrame(() => setShown(target));
    return () => cancelAnimationFrame(t);
  }, [target]);
  // Glass interior is a circle of r=38 at (50,50): y 12 (top) to 88 (bottom). Full sits above the top so no gap shows.
  const y = shown >= 1 ? 4 : 88 - shown * 76;
  const wave = 'M0,6 Q12.5,1.5 25,6 T50,6 T75,6 T100,6 T125,6 T150,6 T175,6 T200,6 V120 H0 Z';
  const C = 2 * Math.PI * 46;
  const onWater = shown > 0.62;
  return (
    <div className="relative h-[112px] w-[112px] shrink-0 sm:h-[124px] sm:w-[124px]" role="img" aria-label={`${pct}% of target`}>
      <svg viewBox="0 0 100 100" className="h-full w-full">
        <defs>
          <clipPath id={`c${uid}`}><circle cx="50" cy="50" r="38" /></clipPath>
          <linearGradient id={`f${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#9b6ee0" />
            <stop offset="1" stopColor="#3a1a6e" />
          </linearGradient>
          <linearGradient id={`k${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#d9c8f7" stopOpacity="0.95" />
            <stop offset="1" stopColor="#8450bd" stopOpacity="0.75" />
          </linearGradient>
          <linearGradient id={`r${uid}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#c4a6f0" />
            <stop offset="1" stopColor="#6d28d9" />
          </linearGradient>
          <radialGradient id={`s${uid}`} cx="0.32" cy="0.25" r="0.6">
            <stop offset="0" stopColor="#ffffff" stopOpacity="0.65" />
            <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
          </radialGradient>
        </defs>
        {/* progress ring */}
        <circle cx="50" cy="50" r="46" fill="none" stroke="rgba(132,80,189,0.14)" strokeWidth="3" />
        <circle
          cx="50" cy="50" r="46" fill="none" stroke={`url(#r${uid})`} strokeWidth="3" strokeLinecap="round"
          strokeDasharray={`${C * Math.min(1, shown)} ${C}`} transform="rotate(-90 50 50)"
          style={{ transition: 'stroke-dasharray 1.4s cubic-bezier(.22,.8,.2,1)' }}
        />
        {/* glass */}
        <circle cx="50" cy="50" r="38" fill="rgba(132,80,189,0.08)" />
        <g clipPath={`url(#c${uid})`}>
          <g className="bucket-level" style={{ transform: `translateY(${y}px)` }}>
            <g className="bucket-bob">
              <path className="bucket-wave-back" d={wave} fill={`url(#k${uid})`} transform="translate(0,-2)" />
              <path className="bucket-wave-front" d={wave} fill={`url(#f${uid})`} style={{ animationDirection: 'reverse' }} transform="translate(-12,1)" />
            </g>
          </g>
          <circle cx="50" cy="50" r="38" fill={`url(#s${uid})`} />
        </g>
        <circle cx="50" cy="50" r="38" fill="none" stroke="rgba(132,80,189,0.35)" strokeWidth="1.2" />
      </svg>
      <span className={`pointer-events-none absolute inset-0 flex flex-col items-center justify-center tabular-nums ${onWater ? 'text-[#fff] [text-shadow:0_1px_6px_rgba(30,10,60,0.35)]' : 'text-violet-800 dark:text-violet-200'}`}>
        <span className="font-display text-[22px] font-bold leading-none">{pct}%</span>
      </span>
    </div>
  );
}

function UndoModal({ batch, onClose, onDone }: { batch: any; onClose: () => void; onDone: () => void }) {
  const act = useAction();
  const [reason, setReason] = useState('');
  return (
    <Modal open title="Undo this split?" onClose={onClose}>
      <Alert>{act.error}</Alert>
      <p className="mb-3 text-sm text-slate-600">The money goes back to "Not in a fund yet".</p>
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
