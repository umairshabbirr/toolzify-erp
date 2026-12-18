// Warranty-based refunds: the review/approve dialog, the refund history table and the Refunds page.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { IconRefund, IconShield, IconWhatsapp } from '../icons.tsx';
import { addDuration, api, fmtDate, money, plain, toMinor, waLink } from '../api.ts';
import { Alert, Badge, Button, Card, Field, HelpTip, Input, Modal, Page, Select, Stat, Table, Textarea, useAction, useApi } from '../ui.tsx';
import { warrantyQuote } from '../../shared/warranty.ts';
import { TxList, type TxItem } from '../TxList.tsx';

type Method = 'warranty' | 'full' | 'custom';
const METHODS: { key: Method; label: string }[] = [
  { key: 'warranty', label: 'Warranty' },
  { key: 'full', label: 'Full' },
  { key: 'custom', label: 'Custom' },
];

const minorOrNaN = (s: string) => (s.trim() === '' ? NaN : toMinor(s));
const todayPk = () => new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10);
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

function useBusinessAccounts() {
  const accounts = useApi<any[]>('/accounts');
  return (accounts.data ?? []).filter((a) => a.kind === 'money' && a.book === 'business' && a.currency === 'PKR' && !a.archived_at);
}

/** Small on/off switch in the app's style. */
function Toggle({ on, onChange, label, help }: { on: boolean; onChange: (v: boolean) => void; label: string; help?: ReactNode }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-slate-200/70 px-3.5 py-2.5">
      <div className="min-w-0 flex-1 text-sm font-semibold text-slate-900">
        {label}
        {help && <HelpTip>{help}</HelpTip>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={label}
        onClick={() => onChange(!on)}
        className={`relative h-6 w-11 shrink-0 rounded-full transition ${on ? 'brand-gradient' : 'bg-slate-300'}`}
      >
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-[#fff] shadow transition-all ${on ? 'left-[22px]' : 'left-0.5'}`} />
      </button>
    </div>
  );
}

/** Timeline: days used, refundable days, and days the warranty does not cover, with a marker where it stopped. */
export function WarrantyTimeline({ w, start, expiry }: { w: any; start: string; expiry?: string | null }) {
  const total = Math.max(w.period_days ?? 0, w.warranty_days, w.days_used, 1);
  const pct = (n: number) => Math.max(0, Math.min(100, (n / total) * 100));
  const used = Math.min(w.days_used, total);
  const left = w.warranty_days_left;
  const gap = Math.max(0, total - used - left);
  return (
    <div>
      <div className="relative pt-6">
        <div
          className="absolute top-0 -translate-x-1/2 whitespace-nowrap rounded-md bg-slate-900 px-1.5 py-0.5 text-[10px] font-semibold text-[#fff] transition-[left] duration-200 dark:bg-white dark:text-slate-900"
          style={{ left: `clamp(28px, ${pct(used)}%, calc(100% - 28px))` }}
        >
          Day {w.days_used}
        </div>
        <div className="flex h-3 w-full overflow-hidden rounded-full ring-1 ring-slate-300/40 dark:ring-white/10">
          <div className="wt-used h-full transition-[width] duration-200" style={{ width: `${pct(used)}%` }} />
          <div className="wt-left h-full transition-[width] duration-200" style={{ width: `${pct(left)}%` }} />
          <div className="wt-gap h-full flex-1" style={{ width: `${pct(gap)}%` }} />
        </div>
        <div
          className="absolute top-[18px] h-[22px] w-0.5 -translate-x-1/2 rounded-full bg-slate-900 transition-[left] duration-200 dark:bg-white"
          style={{ left: `${pct(used)}%` }}
        />
      </div>
      <div className="mt-1.5 flex justify-between text-[10px] font-medium text-slate-500">
        <span>{fmtDate(start)}</span>
        <span>{expiry ? fmtDate(expiry) : `Day ${total}`}</span>
      </div>
      <div className="mt-2.5 grid grid-cols-3 gap-1.5 text-center">
        {[
          ['wt-used', w.days_used, 'used'],
          ['wt-left', left, 'refundable'],
          ['wt-gap', gap, 'not covered'],
        ].map(([cls, n, label]) => (
          <div key={label as string} className="rounded-xl bg-slate-500/[0.06] px-1 py-1.5">
            <div className="flex items-center justify-center gap-1.5 text-sm font-semibold text-slate-900">
              <span className={`h-2.5 w-2.5 rounded-full ring-1 ring-slate-400/40 ${cls}`} />
              {n as number}
            </div>
            <div className="text-[10px] text-slate-500">{label as string}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

function Row({ label, value, strong, tone }: { label: ReactNode; value: ReactNode; strong?: boolean; tone?: string }) {
  return (
    <div className={`flex items-baseline justify-between gap-3 ${strong ? 'text-[15px] font-semibold text-slate-900' : 'text-[13px] text-slate-600'}`}>
      <span>{label}</span>
      <span className={`text-right tabular-nums ${tone ?? ''}`}>{value}</span>
    </div>
  );
}

/** Where the refund goes: first off what the customer still owes, the rest paid back. */
function Settlement({ amount, outstanding }: { amount: number; outstanding: number }) {
  if (!(amount > 0)) return null;
  const credit = Math.min(amount, Math.max(0, outstanding));
  const cash = amount - credit;
  return (
    <div className="space-y-1.5 rounded-2xl border border-violet-200/60 bg-violet-500/[0.04] p-3">
      {credit > 0 && <Row label={<>Off their balance<HelpTip>They still owed {money(outstanding)}, so this part is cancelled instead of paid back.</HelpTip></>} value={money(credit)} />}
      {cash > 0 && <Row label="Pay back" value={money(cash)} />}
      <Row label="Balance after" value={money(Math.max(0, outstanding - credit))} />
    </div>
  );
}

/** Review a refund for one sale item. The calculation runs in the browser, so it updates as you pick a date. */
export function RefundModal({ open, onClose, sale, itemId, onDone }: { open: boolean; onClose: () => void; sale: any; itemId?: number | null; onDone: () => void }) {
  const today = todayPk();
  const accounts = useBusinessAccounts();
  const [item, setItem] = useState<string>('');
  const [issue, setIssue] = useState(today);
  const [method, setMethod] = useState<Method>('warranty');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [reason, setReason] = useState('');
  const [accountId, setAccountId] = useState('');
  const [refundDate, setRefundDate] = useState(today);
  const [ref, setRef] = useState('');
  const [endSub, setEndSub] = useState(true);
  const [ctx, setCtx] = useState<any>(null); // the item's facts, fetched once per item
  const [ctxErr, setCtxErr] = useState<string | null>(null);
  const a = useAction();

  useEffect(() => {
    if (!open) return;
    const first = itemId ?? sale.items[0]?.id;
    setItem(first ? String(first) : '');
    setIssue(today);
    setAmount('');
    setNote('');
    setReason('');
    setRef('');
    setRefundDate(today);
    setEndSub(true);
    a.setError(null);
  }, [open, itemId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!accountId && accounts.length) setAccountId(String((accounts.find((x) => /easypaisa/i.test(x.name)) ?? accounts[0]).id));
  }, [accounts.length]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open || !item) return;
    let live = true;
    setCtx(null);
    api('/refunds/quote', { body: { sale_item_id: Number(item), issue_date: today } })
      .then((r) => {
        if (!live) return;
        setCtx(r);
        setCtxErr(null);
        setMethod(r.warranty_days ? 'warranty' : 'custom');
      })
      .catch((e) => live && setCtxErr(e.message));
    return () => {
      live = false;
    };
  }, [open, item]); // eslint-disable-line react-hooks/exhaustive-deps

  const validDate = /^\d{4}-\d{2}-\d{2}$/.test(issue);
  const w = useMemo(
    () =>
      ctx?.warranty_days && validDate
        ? warrantyQuote({ price: ctx.price, start: ctx.start_date, expiry: ctx.expiry_date, warrantyDays: ctx.warranty_days, issueDate: issue, basis: ctx.basis, cap: ctx.refundable })
        : null,
    [ctx, issue, validDate],
  );
  const calculated = method === 'full' ? ctx?.refundable ?? 0 : w?.amount ?? 0;
  const final = method === 'full' ? ctx?.refundable ?? 0 : amount.trim() === '' ? (method === 'warranty' ? calculated : NaN) : minorOrNaN(amount);
  const adjusted = method === 'warranty' && !isNaN(final) && final !== calculated;
  const cashNeeded = ctx && final > 0 ? final - Math.min(final, Math.max(0, ctx.outstanding)) : 0;
  const subOpen = ctx?.subscription && !ctx.subscription.final_status;

  const submit = (approve: boolean) =>
    a.run(async () => {
      if (!reason.trim()) throw new Error('Add a reason');
      if (isNaN(final) || final <= 0) throw new Error('Enter the refund amount');
      if (adjusted && !note.trim()) throw new Error('Add a reason for changing the amount');
      await api('/refunds', {
        body: {
          sale_item_id: Number(item),
          issue_date: issue,
          method,
          amount: method === 'full' ? undefined : final,
          adjustment_note: note || undefined,
          reason,
          end_subscription: endSub,
          approve,
          account_id: approve && cashNeeded > 0 ? Number(accountId) : undefined,
          refund_date: approve ? refundDate : undefined,
          method_note: approve ? ref || undefined : undefined,
        },
      });
      onClose();
      onDone();
    });

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      icon={<IconRefund />}
      title={`Refund · ${sale.number}`}
      description={`${sale.customer.code} ${sale.customer.name}`}
      footer={
        <>
          <Button kind="secondary" onClick={onClose}>Cancel</Button>
          <Button kind="secondary" disabled={a.busy || !ctx} onClick={() => submit(false)} title="Keep it pending. No money moves until you approve.">Save as pending</Button>
          <Button disabled={a.busy || !ctx} onClick={() => submit(true)}>{a.busy ? 'Saving…' : `Approve${final > 0 ? ` ${money(final)}` : ''}`}</Button>
        </>
      }
    >
      <Alert>{a.error ?? ctxErr}</Alert>
      {ctx?.has_pending && <Alert tone="info">This item already has a pending refund.</Alert>}
      <div className="grid gap-5 md:grid-cols-5">
        <div className="space-y-3.5 md:col-span-3">
          {sale.items.length > 1 && (
            <Field label="Item">
              <Select value={item} onChange={(e) => setItem(e.target.value)}>
                {sale.items.map((it: any) => (
                  <option key={it.id} value={it.id}>{it.description}{it.account_code ? ` · ${it.account_code}` : ''} · {money(it.line_total)}</option>
                ))}
              </Select>
            </Field>
          )}
          <Field label="Stopped on" help={ctx ? `The day it stopped working. Warranty counts from ${fmtDate(ctx.start_date)}.` : 'The day it stopped working.'}>
            <Input type="date" value={issue} max={today} onChange={(e) => setIssue(e.target.value)} />
          </Field>
          <div>
            <span className="mb-1.5 block text-xs font-semibold text-slate-600">
              Type
              <HelpTip>
                <b>Warranty</b>: worked out from the unused warranty days.<br />
                <b>Full</b>: everything still refundable.<br />
                <b>Custom</b>: any amount you choose.
              </HelpTip>
            </span>
            <div className="grid grid-cols-3 gap-1 rounded-2xl bg-slate-500/[0.07] p-1">
              {METHODS.map((m) => {
                const disabled = m.key === 'warranty' && ctx && !ctx.warranty_days;
                return (
                  <button
                    key={m.key}
                    type="button"
                    disabled={!!disabled}
                    title={disabled ? 'No warranty on this item' : undefined}
                    onClick={() => { setMethod(m.key); setAmount(''); }}
                    className={`h-8 rounded-xl text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 ${method === m.key ? 'seg-on shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>
          </div>
          {method !== 'full' && (
            <Field label="Amount (Rs)" help={method === 'warranty' ? 'Leave blank to use the calculated amount.' : undefined}>
              <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={method === 'warranty' ? plain(calculated) : ctx ? `Up to ${plain(ctx.refundable)}` : ''} />
            </Field>
          )}
          {adjusted && (
            <Field label="Why change it?">
              <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Goodwill" />
            </Field>
          )}
          <Field label="Reason">
            <Textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Account logged out" />
          </Field>
          {subOpen && (
            <Toggle on={endSub} onChange={setEndSub} label="End subscription" help="Marks it refunded, frees its account slot and removes it from renewals." />
          )}
        </div>

        <div className="space-y-3 md:col-span-2">
          <div className="rounded-3xl border border-slate-200/70 bg-white/40 p-4 dark:bg-white/[0.03]">
            {!ctx ? (
              <div className="skeleton h-40 rounded-2xl" />
            ) : (
              <>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-slate-500">Refund</div>
                    <div className={`font-display text-[28px] font-semibold leading-tight tracking-tight tabular-nums ${adjusted ? 'text-amber-600' : 'text-violet-700 dark:text-violet-300'}`}>
                      {isNaN(final) ? '—' : money(final)}
                    </div>
                    {adjusted && <div className="text-[11px] text-slate-500">Calculated {money(calculated)}</div>}
                  </div>
                  {w && (
                    <span className={`mt-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${w.eligible ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'bg-rose-500/10 text-rose-700 dark:text-rose-300'}`}>
                      <IconShield size={12} /> {w.eligible ? 'In warranty' : 'Warranty over'}
                    </span>
                  )}
                </div>
                {w ? (
                  <>
                    <div className="mt-3"><WarrantyTimeline w={w} start={ctx.start_date} expiry={ctx.expiry_date} /></div>
                    <div className="mt-3 flex items-center justify-between rounded-xl bg-slate-500/[0.06] px-3 py-2 text-[12px] text-slate-600 tabular-nums">
                      <span>{money(ctx.price)} ÷ {w.divisor} × {w.warranty_days_left}</span>
                      <HelpTip>
                        Price ÷ {w.basis === 'subscription' ? `${w.divisor} subscription days` : `${w.divisor} warranty days`} × days left in the {w.warranty_days}-day warranty, rounded to the rupee.
                        {!w.eligible && <> The warranty ended on {fmtDate(w.warranty_ends)}.</>}
                      </HelpTip>
                    </div>
                  </>
                ) : (
                  <p className="mt-2 text-xs text-slate-500">No warranty on this item.</p>
                )}
                {ctx.already_refunded > 0 && <div className="mt-2"><Row label="Refunded before" value={`−${money(ctx.already_refunded)}`} /></div>}
              </>
            )}
          </div>
          {ctx && <Settlement amount={final} outstanding={ctx.outstanding} />}
          {cashNeeded > 0 && (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Pay from" className="col-span-2">
                <Select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                  {accounts.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                </Select>
              </Field>
              <Field label="Date"><Input type="date" value={refundDate} onChange={(e) => setRefundDate(e.target.value)} /></Field>
              <Field label="Reference"><Input value={ref} onChange={(e) => setRef(e.target.value)} placeholder="Txn ID" /></Field>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}

/** Approve a pending refund (the amount can still be changed, with a reason). */
export function ApproveRefundModal({ refund, onClose, onDone }: { refund: any | null; onClose: () => void; onDone: () => void }) {
  const today = todayPk();
  const accounts = useBusinessAccounts();
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [accountId, setAccountId] = useState('');
  const [refundDate, setRefundDate] = useState(today);
  const [ref, setRef] = useState('');
  const [endSub, setEndSub] = useState(true);
  const [q, setQ] = useState<any>(null);
  const a = useAction();
  useEffect(() => {
    if (!refund) return;
    setAmount(plain(refund.amount));
    setNote(refund.adjustment_note ?? '');
    setRefundDate(today);
    setRef('');
    setEndSub(!!refund.end_subscription);
    a.setError(null);
    api('/refunds/quote', { body: { sale_item_id: refund.sale_item_id, issue_date: refund.issue_date } }).then(setQ, (e) => a.setError(e.message));
  }, [refund?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!accountId && accounts.length) setAccountId(String((accounts.find((x) => /easypaisa/i.test(x.name)) ?? accounts[0]).id));
  }, [accounts.length]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!refund) return null;
  const final = minorOrNaN(amount);
  const adjusted = !isNaN(final) && final !== refund.calculated_amount;
  const cash = q && final > 0 ? final - Math.min(final, Math.max(0, q.outstanding)) : 0;
  return (
    <Modal
      open
      onClose={onClose}
      icon={<IconRefund />}
      title={`Approve ${refund.number}`}
      description={`${refund.item_description ?? ''} · ${refund.reason}`}
      footer={
        <>
          <Button kind="secondary" onClick={onClose}>Back</Button>
          <Button
            disabled={a.busy || !q}
            onClick={() =>
              a.run(async () => {
                if (isNaN(final) || final <= 0) throw new Error('Enter the refund amount');
                if (adjusted && !note.trim()) throw new Error('Add a reason for changing the amount');
                await api(`/refunds/${refund.id}/approve`, {
                  body: { amount: final, adjustment_note: note || undefined, account_id: cash > 0 ? Number(accountId) : undefined, refund_date: refundDate, method_note: ref || undefined, end_subscription: endSub },
                });
                onClose();
                onDone();
              })
            }
          >
            {a.busy ? 'Saving…' : `Approve ${isNaN(final) ? '' : money(final)}`}
          </Button>
        </>
      }
    >
      <Alert>{a.error}</Alert>
      <div className="space-y-3">
        <RefundCalcLine r={refund} />
        <Field label="Amount (Rs)" hint={refund.calculated_amount ? `Calculated ${money(refund.calculated_amount)}` : undefined}>
          <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        {adjusted && <Field label="Why change it?"><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field>}
        {q && <Settlement amount={final} outstanding={q.outstanding} />}
        <div className="grid grid-cols-2 gap-3">
          {cash > 0 && (
            <Field label="Pay from" className="col-span-2">
              <Select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                {accounts.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </Select>
            </Field>
          )}
          <Field label="Date"><Input type="date" value={refundDate} onChange={(e) => setRefundDate(e.target.value)} /></Field>
          {cash > 0 && <Field label="Reference"><Input value={ref} onChange={(e) => setRef(e.target.value)} placeholder="Txn ID" /></Field>}
        </div>
        {refund.subscription_id && q?.subscription && !q.subscription.final_status && (
          <Toggle on={endSub} onChange={setEndSub} label="End subscription" help="Marks it refunded and frees its account slot." />
        )}
      </div>
    </Modal>
  );
}

function RefundCalcLine({ r }: { r: any }) {
  if (r.method !== 'warranty' || r.warranty_days == null) {
    return <p className="text-xs text-slate-500">{r.method === 'full' ? 'Full refund' : 'Custom refund'} · item cost {money(r.item_price)}</p>;
  }
  const divisor = r.basis === 'subscription' ? r.period_days : r.warranty_days;
  return (
    <p className="rounded-xl bg-slate-500/[0.06] px-3 py-2 text-xs text-slate-600">
      Stopped {fmtDate(r.issue_date)} · {plural(r.days_used, 'day')} used · {r.warranty_days_left} of {r.warranty_days} left ·{' '}
      {money(r.item_price)} ÷ {divisor} × {r.warranty_days_left} = <b>{money(r.calculated_amount)}</b>
    </p>
  );
}

function ReasonModal({ title, action, danger, onSubmit, onClose }: { title: string; action: string; danger?: boolean; onSubmit: (reason: string) => Promise<void>; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const a = useAction();
  return (
    <Modal
      open
      size="sm"
      onClose={onClose}
      title={title}
      description="Nothing is deleted. It stays in the refund history with your reason."
      footer={
        <>
          <Button kind="secondary" onClick={onClose}>Back</Button>
          <Button kind={danger ? 'danger' : 'primary'} disabled={a.busy} onClick={() => a.run(async () => { await onSubmit(reason); onClose(); })}>{action}</Button>
        </>
      }
    >
      <Alert>{a.error}</Alert>
      <Field label="Reason"><Input value={reason} onChange={(e) => setReason(e.target.value)} autoFocus /></Field>
    </Modal>
  );
}

const refundTone: Record<string, 'amber' | 'green' | 'slate' | 'red'> = { pending: 'amber', approved: 'green', rejected: 'red', voided: 'slate' };

/** Refund history with review actions. */
export function RefundsTable({ rows, onChanged, showCustomer, empty }: { rows: any[]; onChanged: () => void; showCustomer?: boolean; empty?: string }) {
  const [approve, setApprove] = useState<any>(null);
  const [reject, setReject] = useState<any>(null);
  const [voidR, setVoidR] = useState<any>(null);

  const actions = (r: any) => (
    <>
              {r.status === 'pending' && (
                <span className="inline-flex gap-1">
                  <Button className="!min-h-8 !rounded-xl !px-3.5 !py-1 text-xs" onClick={() => setApprove(r)}>Approve</Button>
                  <Button kind="ghost" className="!min-h-8 !rounded-xl !px-3 !py-1 text-xs !text-rose-700" onClick={() => setReject(r)}>Reject</Button>
                </span>
              )}
              {r.status === 'approved' && (
                <span className="inline-flex items-center gap-3">
                  {waLink(r.whatsapp ?? r.phone, refundMessage(r)) && (
                    <a className="text-emerald-600 hover:text-emerald-700" href={waLink(r.whatsapp ?? r.phone, refundMessage(r))!} target="_blank" rel="noreferrer" title="Tell the customer on WhatsApp">
                      <IconWhatsapp size={18} />
                    </a>
                  )}
                  <button className="text-xs font-semibold text-rose-700 hover:underline" onClick={() => setVoidR(r)}>Void refund</button>
                </span>
              )}
    </>
  );
  return (
    <>
      <TxList
        empty={empty ?? 'No refunds.'}
        items={rows.map((r): TxItem => {
          const dead = r.status === 'voided' || r.status === 'rejected';
          const how = r.method === 'warranty' && r.warranty_days != null ? `${r.warranty_days_left}/${r.warranty_days} warranty days left` : r.method === 'full' ? 'Full refund' : 'Custom';
          const label: Record<string, string> = { pending: 'Waiting for approval', approved: r.cash_amount > 0 ? 'Paid back' : 'Off their balance', rejected: 'Rejected', voided: 'Voided' };
          return {
            key: r.id,
            date: r.refund_date ?? r.issue_date,
            tone: r.status === 'approved' && r.cash_amount > 0 ? 'out' : 'neutral',
            icon: <IconRefund />,
            title: showCustomer && r.customer_name ? <>Refund to <b>{r.customer_name}</b></> : <>Refund for {r.item_description}</>,
            subtitle: <>{showCustomer ? `${r.item_description} · ` : ''}{r.number} · {r.reason}</>,
            amount: money(r.amount),
            sign: r.status === 'approved' && r.cash_amount > 0 ? '−' : '',
            status: { label: label[r.status] ?? r.status, tone: ({ pending: 'amber', approved: 'green', rejected: 'red', voided: 'slate' } as const)[r.status as 'pending'] ?? 'slate' },
            faded: dead,
            struck: r.status === 'voided',
            actions: r.status === 'pending' || r.status === 'approved' ? actions(r) : undefined,
            details: (
              <div className="space-y-1.5 text-slate-600">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-slate-700">{r.number} · {fmtDate(r.refund_date ?? r.issue_date)}</span>
                  <span className="flex items-center gap-3">
                    {showCustomer && r.customer_id && <Link to={`/customers/${r.customer_id}`} className="font-semibold text-violet-700 hover:underline">Customer</Link>}
                    {r.sale_id && <Link to={`/sales/${r.sale_id}`} className="font-semibold text-violet-700 hover:underline">Open sale</Link>}
                  </span>
                </div>
                <div>Why: {r.reason}</div>
                <div>
                  How: {how}
                  {r.amount !== r.calculated_amount && r.calculated_amount > 0 && <> · worked out {money(r.calculated_amount)}</>}
                  {r.adjustment_note && <span className="text-amber-700"> · adjusted: {r.adjustment_note}</span>}
                </div>
                {(r.status === 'approved' || r.status === 'voided') && (
                  <div>
                    Settled:
                    {r.cash_amount > 0 && <> {money(r.cash_amount)} sent back from {r.account_name}{r.method_note ? ` (ref ${r.method_note})` : ''}</>}
                    {r.cash_amount > 0 && r.credit_amount > 0 && ' ·'}
                    {r.credit_amount > 0 && <> {money(r.credit_amount)} taken off their balance</>}
                  </div>
                )}
                {r.status === 'rejected' && r.reject_reason && <div>Rejected: {r.reject_reason}</div>}
              </div>
            ),
          };
        })}
      />
      <ApproveRefundModal refund={approve} onClose={() => setApprove(null)} onDone={onChanged} />
      {reject && (
        <ReasonModal title={`Reject ${reject.number}`} action="Reject" danger onClose={() => setReject(null)} onSubmit={async (reason) => { await api(`/refunds/${reject.id}/reject`, { body: { reason } }); onChanged(); }} />
      )}
      {voidR && (
        <ReasonModal
          title={`Void ${voidR.number}`}
          action="Void refund"
          danger
          onClose={() => setVoidR(null)}
          onSubmit={async (reason) => { await api(`/refunds/${voidR.id}/void`, { body: { reason } }); onChanged(); }}
        />
      )}
    </>
  );
}

/** WhatsApp note to the customer about an approved refund. */
export function refundMessage(r: any) {
  const parts = [`Hi ${r.customer_name}, your refund ${r.number} for ${r.item_description} is approved: ${money(r.amount)}.`];
  if (r.cash_amount > 0) parts.push(`${money(r.cash_amount)} has been sent to you${r.method_note ? ` (ref ${r.method_note})` : ''}.`);
  if (r.credit_amount > 0) parts.push(`${money(r.credit_amount)} was taken off your balance.`);
  parts.push('Sorry for the trouble. - Toolzify');
  return parts.join(' ');
}

export default function Refunds() {
  const [params] = useSearchParams();
  const [status, setStatus] = useState(params.get('status') ?? '');
  const list = useApi<any>(`/refunds${status ? `?status=${status}` : ''}`, [status]);
  const s = list.data?.summary;
  const rows = useMemo(() => list.data?.refunds ?? [], [list.data]);
  return (
    <Page title="Refunds" icon={<IconRefund />} accent="rose" subtitle="Claims, approvals and history">
      <Alert>{list.error}</Alert>
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Pending" value={s ? s.pending_count : '—'} hint={s?.pending_amount ? money(s.pending_amount) : undefined} tone={s?.pending_count ? 'warn' : 'default'} />
        <Stat label="Refunded this month" value={s ? money(s.this_month) : '—'} />
        <Stat label="Paid back" value={s ? money(s.paid_back) : '—'} hint="All time" />
        <Stat label="Off balances" value={s ? money(s.credited) : '—'} hint="All time" />
      </div>
      <div className="mb-3 flex flex-wrap gap-2">
        {['', 'pending', 'approved', 'rejected', 'voided'].map((x) => (
          <button key={x} onClick={() => setStatus(x)} className={`rounded-full px-3.5 py-1.5 text-xs font-semibold capitalize transition ${status === x ? 'brand-gradient text-[#fff] shadow-md shadow-violet-700/25' : 'glass text-slate-700 hover:-translate-y-0.5'}`}>
            {x || 'All'}
          </button>
        ))}
      </div>
      <Card>
        <RefundsTable rows={rows} onChanged={list.reload} showCustomer empty="No refunds yet. Start one from a sale: open the sale and press Refund." />
      </Card>
    </Page>
  );
}

/** Small warranty chip for a sale item. */
export function WarrantyChip({ days, start }: { days: number | null | undefined; start?: string }) {
  if (days == null) return null;
  if (days === 0) return <span className="ml-2 rounded-lg bg-slate-500/10 px-1.5 py-0.5 text-[11px] font-semibold text-slate-600">No warranty</span>;
  const ends = start ? addDuration(start, days, 'day') : null;
  return (
    <span className="ml-2 inline-flex items-center gap-1 rounded-lg bg-violet-500/10 px-1.5 py-0.5 text-[11px] font-semibold text-violet-700" title={ends ? `Warranty until ${fmtDate(ends)}` : undefined}>
      <IconShield size={12} /> {days}-day warranty{ends ? ` · to ${fmtDate(ends)}` : ''}
    </span>
  );
}
