// Warranty-based refunds: the review/approve dialog, the refund history table and the Refunds page.
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { IconRefund, IconShield, IconWhatsapp } from '../icons.tsx';
import { addDuration, api, fmtDate, money, plain, toMinor, waLink } from '../api.ts';
import { Alert, Badge, Button, Card, Field, Input, Modal, Page, Select, Stat, statusTone, Table, Textarea, useAction, useApi } from '../ui.tsx';

type Method = 'warranty' | 'full' | 'custom';

const METHODS: { key: Method; label: string; hint: string }[] = [
  { key: 'warranty', label: 'Warranty', hint: 'Worked out from the unused warranty days' },
  { key: 'full', label: 'Full', hint: 'Everything still refundable for this item' },
  { key: 'custom', label: 'Custom', hint: 'Any amount you choose' },
];

const minorOrNaN = (s: string) => (s.trim() === '' ? NaN : toMinor(s));

function useBusinessAccounts() {
  const accounts = useApi<any[]>('/accounts');
  return (accounts.data ?? []).filter((a) => a.kind === 'money' && a.book === 'business' && a.currency === 'PKR' && !a.archived_at);
}

/** A small on/off switch in the app's style. */
function Toggle({ on, onChange, label, hint }: { on: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <div className="flex items-start gap-3 rounded-2xl border border-slate-200/70 p-3">
      <div className="min-w-0 flex-1">
        <div className="text-sm font-semibold text-slate-900">{label}</div>
        {hint && <div className="mt-0.5 text-xs text-slate-500">{hint}</div>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={label}
        onClick={() => onChange(!on)}
        className={`relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition ${on ? 'brand-gradient' : 'bg-slate-300'}`}
      >
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-[#fff] shadow transition-all ${on ? 'left-[22px]' : 'left-0.5'}`} />
      </button>
    </div>
  );
}

/** Timeline: days used, refundable warranty days left, and days the warranty doesn't cover. */
export function WarrantyTimeline({ w, start, issue }: { w: any; start: string; issue: string }) {
  const total = Math.max(w.period_days ?? w.warranty_days, w.warranty_days, w.days_used, 1);
  const pct = (n: number) => `${Math.max(0, Math.min(100, (n / total) * 100))}%`;
  const used = Math.min(w.days_used, total);
  const left = w.warranty_days_left;
  const uncovered = Math.max(0, total - used - left);
  return (
    <div>
      <div className="flex h-3 w-full overflow-hidden rounded-full bg-slate-200/70">
        <div className="h-full bg-slate-400/80" style={{ width: pct(used) }} title={`${w.days_used} days used`} />
        <div className="brand-gradient h-full" style={{ width: pct(left) }} title={`${left} warranty days left`} />
        <div className="h-full" style={{ width: pct(uncovered) }} />
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500">
        <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-slate-400" /> Used {w.days_used} day{w.days_used === 1 ? '' : 's'} ({fmtDate(start)} → {fmtDate(issue)})</span>
        <span className="inline-flex items-center gap-1.5"><span className="brand-gradient h-2 w-2 rounded-full" /> {left} warranty day{left === 1 ? '' : 's'} left</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-slate-200 ring-1 ring-slate-300" /> Warranty ends {fmtDate(w.warranty_ends)}</span>
      </div>
    </div>
  );
}

function Row({ label, value, strong, tone }: { label: React.ReactNode; value: React.ReactNode; strong?: boolean; tone?: string }) {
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
      {credit > 0 && <Row label="Taken off what they still owe" value={money(credit)} />}
      {cash > 0 && <Row label="Paid back to the customer" value={money(cash)} />}
      <Row label="Their balance after" value={money(Math.max(0, outstanding - credit))} />
    </div>
  );
}

/** Review a refund for one sale item: live calculation, adjustments, then save for review or approve now. */
export function RefundModal({ open, onClose, sale, itemId, onDone }: { open: boolean; onClose: () => void; sale: any; itemId?: number | null; onDone: () => void }) {
  const today = new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10);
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
  const [q, setQ] = useState<any>(null);
  const [qErr, setQErr] = useState<string | null>(null);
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

  // Live quote as the item or date changes.
  useEffect(() => {
    if (!open || !item || !/^\d{4}-\d{2}-\d{2}$/.test(issue)) return;
    let live = true;
    const t = setTimeout(() => {
      api('/refunds/quote', { body: { sale_item_id: Number(item), issue_date: issue } })
        .then((r) => {
          if (!live) return;
          setQ(r);
          setQErr(null);
        })
        .catch((e) => live && setQErr(e.message));
    }, 150);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [open, item, issue]);

  // Default method follows whether the item has a warranty.
  useEffect(() => {
    if (q && !q.warranty && method === 'warranty') setMethod('custom');
    if (q?.warranty && method === 'custom' && !amount) setMethod('warranty');
  }, [q?.sale_item_id, !!q?.warranty]); // eslint-disable-line react-hooks/exhaustive-deps

  const w = q?.warranty;
  const calculated = method === 'warranty' ? w?.amount ?? 0 : method === 'full' ? q?.refundable ?? 0 : w?.amount ?? 0;
  const typed = minorOrNaN(amount);
  const final = method === 'full' ? q?.refundable ?? 0 : amount.trim() === '' ? (method === 'warranty' ? calculated : NaN) : typed;
  const adjusted = method === 'warranty' && !isNaN(final) && final !== calculated;
  const cashNeeded = q && final > 0 ? final - Math.min(final, Math.max(0, q.outstanding)) : 0;
  const subOpen = q?.subscription && !q.subscription.final_status;

  const submit = (approve: boolean) =>
    a.run(async () => {
      if (!reason.trim()) throw new Error('Say what went wrong (for example: account logged out)');
      if (isNaN(final) || final <= 0) throw new Error('Enter the refund amount');
      if (adjusted && !note.trim()) throw new Error('Say why the amount differs from the calculated refund');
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
      title={`Refund from ${sale.number}`}
      description={`${sale.customer.code} ${sale.customer.name}. Nothing is posted until you approve it.`}
      footer={
        <>
          <Button kind="secondary" onClick={onClose}>Cancel</Button>
          <Button kind="secondary" disabled={a.busy || !q} onClick={() => submit(false)}>Save for review</Button>
          <Button disabled={a.busy || !q} onClick={() => submit(true)}>{a.busy ? 'Saving…' : `Approve & refund${final > 0 ? ` ${money(final)}` : ''}`}</Button>
        </>
      }
    >
      <Alert>{a.error ?? qErr}</Alert>
      {q?.has_pending && <Alert tone="info">This item already has a refund waiting for review. Approve or reject it first.</Alert>}
      <div className="grid gap-4 md:grid-cols-5">
        <div className="space-y-3 md:col-span-3">
          {sale.items.length > 1 && (
            <Field label="Item">
              <Select value={item} onChange={(e) => setItem(e.target.value)}>
                {sale.items.map((it: any) => (
                  <option key={it.id} value={it.id}>{it.description} · {money(it.line_total)}</option>
                ))}
              </Select>
            </Field>
          )}
          <Field label="Stopped working on" hint={q ? `Warranty counts from ${fmtDate(q.start_date)}` : undefined}>
            <Input type="date" value={issue} onChange={(e) => setIssue(e.target.value)} />
          </Field>
          <div>
            <span className="mb-1.5 block text-xs font-semibold text-slate-600">Refund type</span>
            <div className="grid grid-cols-3 gap-1 rounded-2xl bg-slate-500/[0.07] p-1">
              {METHODS.map((m) => {
                const disabled = m.key === 'warranty' && q && !q.warranty;
                return (
                  <button
                    key={m.key}
                    type="button"
                    disabled={!!disabled}
                    title={disabled ? 'This item has no warranty' : m.hint}
                    onClick={() => { setMethod(m.key); setAmount(''); }}
                    className={`rounded-xl px-2 py-1.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 ${method === m.key ? 'bg-white text-violet-700 shadow-sm dark:bg-white/10' : 'text-slate-600 hover:text-slate-900'}`}
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>
            <p className="mt-1 text-[11px] text-slate-500">{METHODS.find((m) => m.key === method)!.hint}</p>
          </div>
          {method !== 'full' && (
            <Field label={method === 'warranty' ? 'Refund amount (Rs), change it if needed' : 'Refund amount (Rs)'}>
              <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={method === 'warranty' ? plain(calculated) : q ? `Up to ${plain(q.refundable)}` : ''} />
            </Field>
          )}
          {(adjusted || method === 'custom') && (
            <Field label={adjusted ? 'Why is it different?' : 'Note (optional)'}>
              <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder={adjusted ? 'e.g. Goodwill for a loyal customer' : ''} />
            </Field>
          )}
          <Field label="What went wrong">
            <Textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Account logged out and the supplier could not restore it" />
          </Field>
          {subOpen && (
            <Toggle on={endSub} onChange={setEndSub} label="End the subscription" hint="Marks it refunded, frees its account slot and takes it off the renewal board." />
          )}
        </div>

        <div className="space-y-3 md:col-span-2">
          <div className="rounded-3xl border border-slate-200/70 bg-white/40 p-4 dark:bg-white/[0.03]">
            <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-800">
              <IconShield className="text-violet-600" /> Calculation
            </div>
            {!q ? (
              <div className="skeleton h-28 rounded-2xl" />
            ) : (
              <div className="space-y-2">
                <Row label="Paid for this item" value={money(q.price)} />
                {w && (
                  <>
                    {w.period_days ? <Row label="Subscription" value={`${w.period_days} days`} /> : null}
                    <Row label="Warranty" value={`${w.warranty_days} days`} />
                    <Row label="Days used" value={w.days_used} />
                    <Row label="Warranty days left" value={w.warranty_days_left} tone={w.eligible ? 'text-violet-700 font-semibold' : 'text-rose-700 font-semibold'} />
                    <div className="py-1"><WarrantyTimeline w={w} start={q.start_date} issue={q.issue_date} /></div>
                    <div className="rounded-xl bg-slate-500/[0.06] px-3 py-2 text-[12px] text-slate-600">
                      {money(q.price)} ÷ {w.divisor} {w.basis === 'subscription' ? 'subscription' : 'warranty'} days × {w.warranty_days_left} = <b className="text-slate-900">{money(w.amount)}</b>
                    </div>
                    {!w.eligible && <p className="text-xs text-rose-700">The warranty ended on {fmtDate(w.warranty_ends)}. Nothing is due under the warranty, but you can still give a custom refund.</p>}
                  </>
                )}
                {!w && <p className="text-xs text-slate-500">No warranty on this item. Set one on the product or on the sale to have it worked out for you.</p>}
                {q.already_refunded > 0 && <Row label="Already refunded" value={`−${money(q.already_refunded)}`} />}
                <div className="border-t border-slate-200/70 pt-2">
                  <Row strong label="Refund" value={isNaN(final) ? '—' : money(final)} tone={adjusted ? 'text-amber-700' : 'text-violet-700'} />
                  {adjusted && <p className="mt-0.5 text-right text-[11px] text-amber-700">Calculated {money(calculated)}</p>}
                </div>
              </div>
            )}
          </div>
          {q && <Settlement amount={final} outstanding={q.outstanding} />}
          {cashNeeded > 0 && (
            <div className="grid gap-3">
              <Field label="Paid back from">
                <Select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                  {accounts.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                </Select>
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Refund date"><Input type="date" value={refundDate} onChange={(e) => setRefundDate(e.target.value)} /></Field>
                <Field label="Reference"><Input value={ref} onChange={(e) => setRef(e.target.value)} placeholder="Transaction ID" /></Field>
              </div>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}

/** Approve a pending refund (the amount can still be adjusted, with a note). */
export function ApproveRefundModal({ refund, onClose, onDone }: { refund: any | null; onClose: () => void; onDone: () => void }) {
  const today = new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10);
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
                if (adjusted && !note.trim()) throw new Error('Say why the amount differs from the calculated refund');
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
        <Field label="Refund amount (Rs)" hint={refund.calculated_amount ? `Calculated ${money(refund.calculated_amount)}` : undefined}>
          <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        {adjusted && (
          <Field label="Why is it different?"><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        )}
        {q && <Settlement amount={final} outstanding={q.outstanding} />}
        <div className="grid grid-cols-2 gap-3">
          {cash > 0 && (
            <Field label="Paid back from" className="col-span-2">
              <Select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                {accounts.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </Select>
            </Field>
          )}
          <Field label="Refund date"><Input type="date" value={refundDate} onChange={(e) => setRefundDate(e.target.value)} /></Field>
          {cash > 0 && <Field label="Reference"><Input value={ref} onChange={(e) => setRef(e.target.value)} placeholder="Transaction ID" /></Field>}
        </div>
        {refund.subscription_id && q?.subscription && !q.subscription.final_status && (
          <Toggle on={endSub} onChange={setEndSub} label="End the subscription" hint="Marks it refunded and frees its account slot." />
        )}
      </div>
    </Modal>
  );
}

function RefundCalcLine({ r }: { r: any }) {
  if (r.method !== 'warranty' || r.warranty_days == null) {
    return <p className="text-xs text-slate-500">{r.method === 'full' ? 'Full refund' : 'Custom refund'} of an item that cost {money(r.item_price)}.</p>;
  }
  const divisor = r.basis === 'subscription' ? r.period_days : r.warranty_days;
  return (
    <p className="rounded-xl bg-slate-500/[0.06] px-3 py-2 text-xs text-slate-600">
      Stopped {fmtDate(r.issue_date)} after {r.days_used} day{r.days_used === 1 ? '' : 's'}; {r.warranty_days_left} of {r.warranty_days} warranty days left.{' '}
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
                  <Button className="!px-3 !py-1.5 text-xs" onClick={() => setApprove(r)}>Approve</Button>
                  <Button kind="ghost" className="!px-2 !py-1.5 text-xs text-rose-700" onClick={() => setReject(r)}>Reject</Button>
                </span>
              )}
              {r.status === 'approved' && (
                <span className="inline-flex items-center gap-3">
                  {waLink(r.whatsapp ?? r.phone, refundMessage(r)) && (
                    <a className="text-emerald-600 hover:text-emerald-700" href={waLink(r.whatsapp ?? r.phone, refundMessage(r))!} target="_blank" rel="noreferrer" title="Tell the customer on WhatsApp">
                      <IconWhatsapp size={18} />
                    </a>
                  )}
                  <button className="text-xs text-rose-700 underline" onClick={() => setVoidR(r)}>Void</button>
                </span>
              )}
    </>
  );
  return (
    <>
      <Table head={showCustomer ? ['Refund', 'Customer', 'Why', 'Amount', 'Settled', 'Status', ''] : ['Refund', 'Why', 'Amount', 'Settled', 'Status']} empty={empty ?? 'No refunds.'}>
        {rows.map((r) => (
          <tr key={r.id} className={r.status === 'voided' || r.status === 'rejected' ? 'text-slate-400' : ''}>
            <td className="whitespace-nowrap px-2 py-2">
              <div className="font-medium text-slate-900">{r.number}</div>
              <div className="text-xs text-slate-500">{fmtDate(r.refund_date ?? r.issue_date)}</div>
              {!showCustomer && <div className="max-w-[9rem] truncate text-xs text-slate-500">{r.item_description}</div>}
            </td>
            {showCustomer && <td className="px-2 py-2">
              {showCustomer && r.customer_id && (
                <Link to={`/customers/${r.customer_id}`} className="block text-violet-700 hover:underline">{r.customer_code} {r.customer_name}</Link>
              )}
              <div className="text-xs text-slate-600">
                {r.item_description}
                {r.sale_number && <> · <Link to={`/sales/${r.sale_id}`} className="text-violet-700 hover:underline">{r.sale_number}</Link></>}
              </div>
            </td>}
            <td className={`${showCustomer ? 'max-w-[14rem]' : 'max-w-[11rem]'} px-2 py-2 text-xs`}>
              <div className="truncate text-slate-700" title={r.reason}>{r.reason}</div>
              <div className="text-slate-500">
                {r.method === 'warranty' && r.warranty_days != null
                  ? `${r.warranty_days_left} of ${r.warranty_days} warranty days left`
                  : r.method === 'full' ? 'Full refund' : 'Custom'}
                {r.adjustment_note && <span className="text-amber-700"> · adjusted: {r.adjustment_note}</span>}
              </div>
            </td>
            <td className="whitespace-nowrap px-2 py-2 text-right font-semibold">
              {money(r.amount)}
              {r.amount !== r.calculated_amount && r.calculated_amount > 0 && <div className="text-[11px] font-normal text-slate-500">calc. {money(r.calculated_amount)}</div>}
            </td>
            <td className="px-2 py-2 text-xs text-slate-600">
              {r.status === 'approved' || r.status === 'voided' ? (
                <>
                  {r.cash_amount > 0 && <div className="whitespace-nowrap" title={r.method_note ? `Ref ${r.method_note}` : undefined}>{money(r.cash_amount)} back · {r.account_name}</div>}
                  {r.credit_amount > 0 && <div className="whitespace-nowrap">{money(r.credit_amount)} off balance</div>}
                </>
              ) : r.status === 'rejected' ? (
                <span title={r.reject_reason}>{r.reject_reason}</span>
              ) : (
                '—'
              )}
            </td>
            <td className="px-2 py-2"><Badge tone={refundTone[r.status]}>{r.status}</Badge>{!showCustomer && <div className="mt-1.5">{actions(r)}</div>}</td>
            {showCustomer && <td className="whitespace-nowrap px-2 py-2 text-right">{actions(r)}</td>}
          </tr>
        ))}
      </Table>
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
    <Page title="Refunds" icon={<IconRefund />} accent="rose" subtitle="Warranty claims, approvals and every refund given">
      <Alert>{list.error}</Alert>
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Waiting for review" value={s ? s.pending_count : '—'} hint={s?.pending_amount ? `${money(s.pending_amount)} claimed` : 'Nothing pending'} tone={s?.pending_count ? 'warn' : 'default'} />
        <Stat label="Refunded this month" value={s ? money(s.this_month) : '—'} />
        <Stat label="Paid back (all time)" value={s ? money(s.paid_back) : '—'} hint="Money that left your accounts" />
        <Stat label="Taken off balances" value={s ? money(s.credited) : '—'} hint="Owed amounts cancelled" />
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
