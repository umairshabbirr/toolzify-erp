import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { api, fmtDate, money, plain, toMinor } from '../api.ts';
import { IconCheck, IconCopy, IconEdit, IconEye, IconEyeOff, IconPlus, IconSearch, IconVault } from '../icons.tsx';
import { Alert, Button, Field, Input, Modal, Page, Select, Skeleton, Textarea, useAction, useApi } from '../ui.tsx';

const STATUS: Record<string, { label: string; cls: string; dot: string }> = {
  available: { label: 'Available', cls: 'bg-emerald-500/10 text-emerald-700', dot: 'bg-emerald-500' },
  assigned: { label: 'Assigned', cls: 'bg-violet-500/10 text-violet-700', dot: 'bg-violet-500' },
  expired: { label: 'Expired', cls: 'bg-rose-500/10 text-rose-600', dot: 'bg-rose-500' },
};

export function StatusPill({ status }: { status: string }) {
  const s = STATUS[status] ?? STATUS.available;
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${s.cls}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${s.dot}`} /> {s.label}
    </span>
  );
}

function CopyBtn({ get, label, text }: { get: () => Promise<string | null> | string | null; label: string; text?: string }) {
  const [done, setDone] = useState(false);
  const [err, setErr] = useState(false);
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={async () => {
        try {
          const v = await get();
          if (v == null) return;
          await navigator.clipboard.writeText(v);
          setDone(true);
          setTimeout(() => setDone(false), 1400);
        } catch {
          setErr(true);
          setTimeout(() => setErr(false), 2000);
        }
      }}
      className={`flex h-8 shrink-0 items-center justify-center gap-1 rounded-xl transition ${text ? 'px-2 text-[11px] font-semibold' : 'w-8'} ${done ? 'bg-emerald-500/10 text-emerald-600' : err ? 'bg-rose-500/10 text-rose-600' : 'text-slate-400 hover:bg-violet-500/10 hover:text-violet-700'}`}
    >
      {done ? <IconCheck size={16} weight="bold" /> : text ? <><IconCopy size={14} /> {text}</> : <IconCopy size={16} />}
    </button>
  );
}

/**
 * Login + password with show/hide and copy. The password is fetched only when asked for
 * (owner only, logged on the server) and hidden again after 30 seconds.
 */
export function Credentials({ accountId, login, hasPassword, compact = false }: { accountId: number; login: string; hasPassword: boolean; compact?: boolean }) {
  const [pw, setPw] = useState<string | null>(null);
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const fetchPw = async () => {
    if (pw !== null) return pw;
    try {
      const r = await api<{ password: string | null }>(`/inventory/${accountId}/reveal`, { method: 'POST', body: {} });
      setPw(r.password);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => { setPw(null); setShow(false); }, 30_000);
      return r.password;
    } catch (e) {
      setError((e as Error).message);
      return null;
    }
  };
  const row = 'flex min-w-0 items-center gap-1.5 overflow-hidden rounded-xl bg-slate-500/[0.05] py-1 pl-3 pr-1';
  return (
    <div className={`grid min-w-0 gap-1.5 ${compact ? 'text-[13px]' : 'text-sm'}`}>
      <div className={row}>
        <span className="w-[4.5rem] shrink-0 text-[10.5px] font-semibold uppercase tracking-wide text-slate-400">Login</span>
        <span className="min-w-0 flex-1 truncate font-medium text-slate-800">{login}</span>
        <CopyBtn label="Copy login" get={() => login} />
      </div>
      <div className={row}>
        <span className="w-[4.5rem] shrink-0 text-[10.5px] font-semibold uppercase tracking-wide text-slate-400">Password</span>
        {hasPassword ? (
          <>
            <span className={`min-w-0 flex-1 truncate ${show && pw !== null ? 'font-mono text-slate-800' : 'tracking-[0.2em] text-slate-500'}`}>{show && pw !== null ? pw : '••••••••••'}</span>
            <button
              type="button"
              aria-label={show ? 'Hide password' : 'Show password'}
              title={show ? 'Hide password' : 'Show password'}
              onClick={async () => { if (show) return setShow(false); if ((await fetchPw()) !== null) setShow(true); }}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-slate-400 transition hover:bg-violet-500/10 hover:text-violet-700"
            >
              {show ? <IconEyeOff size={16} /> : <IconEye size={16} />}
            </button>
            <CopyBtn label="Copy password" get={fetchPw} />
            <CopyBtn label="Copy login and password" text="Both" get={async () => { const p = await fetchPw(); return p === null ? null : `${login}\n${p}`; }} />
          </>
        ) : (
          <span className="flex-1 py-1.5 text-xs text-slate-400">Not saved</span>
        )}
      </div>
      {error && <p className="text-xs text-rose-600">{error}</p>}
    </div>
  );
}

type Filter = 'all' | 'available' | 'assigned' | 'expired';

export default function Inventory() {
  const [params, setParams] = useSearchParams();
  const productFilter = params.get('product') ?? '';
  const list = useApi<any[]>('/inventory');
  const products = useApi<any[]>('/products');
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [edit, setEdit] = useState<any>(params.get('add') ? { product_id: productFilter } : null);
  const [release, setRelease] = useState<any>(null);
  const all = list.data ?? [];
  const query = q.trim().toLowerCase();

  const rows = useMemo(
    () =>
      all.filter(
        (a) =>
          (!productFilter || String(a.product_id) === productFilter) &&
          (filter === 'all' || a.status === filter) &&
          (!query ||
            `${a.code} ${a.login} ${a.product_name} ${a.notes ?? ''} ${a.assignments.map((x: any) => `${x.customer_code} ${x.customer_name} ${x.profile_name ?? ''}`).join(' ')}`.toLowerCase().includes(query)),
      ),
    [all, productFilter, filter, query],
  );
  const count = (s: Filter) => all.filter((a) => (!productFilter || String(a.product_id) === productFilter) && (s === 'all' || a.status === s)).length;

  return (
    <Page
      title="Inventory"
      subtitle={list.data ? `${all.length} accounts · ${all.filter((a) => a.status === 'available').length} available` : undefined}
      icon={<IconVault />}
      accent="indigo"
      actions={<Button onClick={() => setEdit({ product_id: productFilter })}><IconPlus weight="bold" /> Add account</Button>}
    >
      <Alert>{list.error}</Alert>
      <div className="glass mb-4 flex flex-col gap-3 rounded-3xl p-3 lg:flex-row lg:items-center">
        <div className="relative flex-1">
          <IconSearch size={18} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search ID, email, product or customer"
            className="w-full rounded-2xl border border-slate-200/70 bg-white/60 py-2.5 pl-11 pr-3 text-sm text-slate-900 placeholder:text-slate-400 transition focus:border-violet-400 focus:bg-white focus:outline-none focus:ring-4 focus:ring-violet-500/15"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="no-scrollbar flex gap-1 overflow-x-auto rounded-2xl bg-slate-500/[0.06] p-1">
            {(['all', 'available', 'assigned', 'expired'] as Filter[]).map((k) => (
              <button
                key={k}
                onClick={() => setFilter(k)}
                className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3 py-1.5 text-[13px] font-semibold capitalize transition ${filter === k ? 'bg-white text-slate-900 shadow-sm dark:bg-[#fff]/10' : 'text-slate-500 hover:text-slate-800'}`}
              >
                {k}
                <span className="rounded-full bg-slate-500/10 px-1.5 text-[11px] text-slate-500">{count(k)}</span>
              </button>
            ))}
          </div>
          <select
            value={productFilter}
            onChange={(e) => setParams(e.target.value ? { product: e.target.value } : {}, { replace: true })}
            className="rounded-2xl border border-slate-200/70 bg-white/60 px-3 py-2 text-[13px] font-semibold text-slate-700 focus:outline-none focus:ring-4 focus:ring-violet-500/15"
          >
            <option value="">All products</option>
            {(products.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
      </div>

      {!list.data ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-64" />)}</div>
      ) : rows.length === 0 ? (
        <div className="glass flex flex-col items-center rounded-3xl px-6 py-14 text-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-500/10 text-3xl text-indigo-600"><IconVault /></span>
          <p className="mt-4 font-display text-base font-semibold text-slate-900">{all.length ? 'No accounts match' : 'No accounts yet'}</p>
          <p className="mt-1 text-sm text-slate-500">{all.length ? 'Try a different search or filter.' : 'Add the accounts you buy, so you can pick one on each sale.'}</p>
        </div>
      ) : (
        <div className="stagger grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {rows.map((a) => (
            <AccountCard key={a.id} a={a} today={''} onEdit={() => setEdit(a)} onRelease={setRelease} />
          ))}
        </div>
      )}

      {edit && <AccountModal account={edit} products={products.data ?? []} onClose={() => setEdit(null)} onDone={() => { setEdit(null); list.reload(); products.reload(); }} />}
      {release && <ReleaseModal slot={release} onClose={() => setRelease(null)} onDone={() => { setRelease(null); list.reload(); }} />}
    </Page>
  );
}

export function AccountCard({ a, onEdit, onRelease }: { a: any; today: string; onEdit: () => void; onRelease: (s: any) => void }) {
  const pct = a.purchase_cost ? Math.min(100, Math.round((a.recovered / a.purchase_cost) * 100)) : null;
  const slots = Array.from({ length: a.slots }, (_, i) => a.assignments.find((x: any) => x.slot_no === i + 1) ?? null);
  return (
    <section className="glass flex min-w-0 flex-col gap-4 rounded-3xl p-5">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="rounded-lg bg-indigo-500/10 px-2 py-0.5 font-mono text-xs font-bold text-indigo-700">{a.code}</span>
            <StatusPill status={a.status} />
          </div>
          <div className="mt-1.5 truncate font-display text-[15px] font-semibold text-slate-900">{a.product_name}</div>
        </div>
        <button onClick={onEdit} aria-label={`Edit ${a.code}`} className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-400 transition hover:bg-violet-500/10 hover:text-violet-700">
          <IconEdit size={17} />
        </button>
      </div>

      <Credentials accountId={a.id} login={a.login} hasPassword={a.has_password} />

      <div className="grid grid-cols-2 gap-2 text-xs">
        <div className="rounded-xl bg-slate-500/[0.05] px-3 py-2">
          <div className="font-semibold uppercase tracking-wider text-slate-400">Expires</div>
          <div className={`mt-0.5 text-[13px] font-semibold ${a.status === 'expired' ? 'text-rose-600' : 'text-slate-800'}`}>{a.expiry_date ? fmtDate(a.expiry_date) : 'Not set'}</div>
        </div>
        <div className="rounded-xl bg-slate-500/[0.05] px-3 py-2">
          <div className="font-semibold uppercase tracking-wider text-slate-400">Bought</div>
          <div className="mt-0.5 text-[13px] font-semibold text-slate-800">{a.purchase_cost != null ? money(a.purchase_cost) : '—'}{a.purchase_date ? <span className="font-normal text-slate-500"> · {fmtDate(a.purchase_date)}</span> : null}</div>
        </div>
      </div>

      {pct !== null && (
        <div>
          <div className="mb-1 flex justify-between text-xs">
            <span className="font-semibold text-slate-600">Cost recovered</span>
            <span className={pct >= 100 ? 'font-semibold text-emerald-600' : 'text-slate-500'}>{money(a.recovered)} of {money(a.purchase_cost)}</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-slate-500/10">
            <div className={`h-full rounded-full transition-all ${pct >= 100 ? 'bg-emerald-500' : 'brand-gradient'}`} style={{ width: `${pct}%` }} />
          </div>
        </div>
      )}

      <div>
        <div className="mb-1.5 flex items-center justify-between text-xs">
          <span className="font-semibold text-slate-600">{a.slots === 1 ? 'Customer' : 'Screens'}</span>
          {a.slots > 1 && <span className="text-slate-500">{a.free} of {a.slots} free</span>}
        </div>
        <ul className="grid gap-1">
          {slots.map((s, i) => (
            <li key={i} className={`group flex items-center gap-2 rounded-xl px-2.5 py-1.5 text-[13px] ${s ? 'bg-violet-500/[0.06]' : 'border border-dashed border-slate-300/70'}`}>
              {a.slots > 1 && <span className="w-5 shrink-0 text-center text-[11px] font-bold text-slate-400">{i + 1}</span>}
              {s ? (
                <>
                  <Link to={`/customers/${s.customer_id}`} className="min-w-0 flex-1 truncate font-medium text-slate-800 hover:text-violet-700">
                    {s.customer_name} <span className="font-mono text-[11px] text-slate-400">{s.customer_code}</span>
                    {s.profile_name && <span className="text-slate-500"> · {s.profile_name}</span>}
                  </Link>
                  {s.expiry_date && <span className="shrink-0 text-[11px] text-slate-500">to {fmtDate(s.expiry_date)}</span>}
                  <button onClick={() => onRelease({ ...s, account_code: a.code })} className="shrink-0 rounded-lg px-1.5 py-0.5 text-[11px] font-semibold text-slate-400 opacity-0 transition hover:bg-rose-500/10 hover:text-rose-600 focus:opacity-100 group-hover:opacity-100">
                    Free
                  </button>
                </>
              ) : (
                <span className="flex-1 text-slate-400">Free</span>
              )}
            </li>
          ))}
        </ul>
      </div>
      {a.notes && <p className="text-xs text-slate-500">{a.notes}</p>}
    </section>
  );
}

export function ReleaseModal({ slot, onClose, onDone }: { slot: any; onClose: () => void; onDone: () => void }) {
  const act = useAction();
  const [reason, setReason] = useState('');
  return (
    <Modal
      open
      size="sm"
      title={`Free this screen on ${slot.account_code}?`}
      description={`${slot.customer_name} will no longer be listed on this account. Their subscription is not changed.`}
      onClose={onClose}
      footer={
        <>
          <Button kind="secondary" onClick={onClose}>Cancel</Button>
          <Button kind="danger" disabled={act.busy} onClick={() => act.run(async () => { await api(`/account-slots/${slot.id}/release`, { body: { reason } }); onDone(); })}>Free slot</Button>
        </>
      }
    >
      <Alert>{act.error}</Alert>
      <Field label="Reason">
        <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Left early" />
      </Field>
    </Modal>
  );
}

export function AccountModal({ account, products, onClose, onDone }: { account: any; products: any[]; onClose: () => void; onDone: () => void }) {
  const act = useAction();
  const isNew = !account.id;
  const [f, setF] = useState<Record<string, string>>({
    product_id: account.product_id ? String(account.product_id) : '',
    login: account.login ?? '',
    password: '',
    purchase_date: account.purchase_date ?? '',
    purchase_cost: account.purchase_cost != null ? plain(account.purchase_cost) : '',
    expiry_date: account.expiry_date ?? '',
    slots: account.slots ? String(account.slots) : '',
    notes: account.notes ?? '',
  });
  const [show, setShow] = useState(false);
  const set = (k: string) => (e: any) => setF((x) => ({ ...x, [k]: e.target.value }));
  const product = products.find((p) => String(p.id) === f.product_id);
  const shared = !!product?.shared_account;
  useEffect(() => {
    if (isNew && product) setF((x) => ({ ...x, slots: shared ? String(product.seats_per_account ?? 2) : '1', purchase_cost: x.purchase_cost || (product.account_cost != null ? plain(product.account_cost) : x.purchase_cost) }));
  }, [f.product_id, products.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = (extra: Record<string, unknown> = {}) =>
    act.run(async () => {
      const cost = f.purchase_cost ? toMinor(f.purchase_cost) : null;
      if (cost !== null && isNaN(cost)) throw new Error('Check the purchase cost');
      const body: any = {
        product_id: Number(f.product_id),
        login: f.login,
        purchase_date: f.purchase_date || null,
        purchase_cost: cost,
        expiry_date: f.expiry_date || null,
        slots: shared ? Number(f.slots) || f.slots : 1,
        notes: f.notes,
        ...extra,
      };
      if (f.password) body.password = f.password;
      await api(isNew ? '/inventory' : `/inventory/${account.id}`, { method: isNew ? 'POST' : 'PUT', body });
      onDone();
    });

  return (
    <Modal
      open
      icon={<IconVault />}
      title={isNew ? 'Add account' : `Edit ${account.code}`}
      onClose={onClose}
      footer={
        <>
          {!isNew && (
            <Button kind={account.archived_at ? 'secondary' : 'danger'} className="sm:mr-auto" disabled={act.busy} onClick={() => save({ archived: !account.archived_at })}>
              {account.archived_at ? 'Restore' : 'Archive'}
            </Button>
          )}
          <Button kind="secondary" onClick={onClose}>Cancel</Button>
          <Button disabled={act.busy || !f.product_id || !f.login.trim()} onClick={() => save()}>{act.busy ? 'Saving…' : 'Save'}</Button>
        </>
      }
    >
      <Alert>{act.error}</Alert>
      <div className="grid gap-3">
        <Field label="Product">
          <Select value={f.product_id} onChange={set('product_id')} disabled={!isNew}>
            <option value="">Choose…</option>
            {products.map((p) => <option key={p.id} value={p.id}>{p.name}{p.shared_account ? ' (shared)' : ''}</option>)}
          </Select>
        </Field>
        <Field label="Email / username">
          <Input value={f.login} onChange={set('login')} autoComplete="off" spellCheck={false} />
        </Field>
        <Field label="Password">
          <div className="relative">
            <Input
              type={show ? 'text' : 'password'}
              value={f.password}
              onChange={set('password')}
              autoComplete="new-password"
              spellCheck={false}
              placeholder={!isNew && account.has_password ? 'Leave blank to keep the saved one' : ''}
              className="pr-11"
            />
            <button type="button" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'} className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-xl text-slate-400 hover:text-violet-700">
              {show ? <IconEyeOff size={17} /> : <IconEye size={17} />}
            </button>
          </div>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Purchase date"><Input type="date" value={f.purchase_date} onChange={set('purchase_date')} /></Field>
          <Field label="Purchase cost (Rs)"><Input inputMode="decimal" value={f.purchase_cost} onChange={set('purchase_cost')} /></Field>
          <Field label="Expiry date"><Input type="date" value={f.expiry_date} onChange={set('expiry_date')} /></Field>
          {shared && <Field label="Screens" help="How many customers can share this account."><Input type="number" min={1} max={100} value={f.slots} onChange={set('slots')} /></Field>}
        </div>
        <Field label="Notes"><Textarea value={f.notes} onChange={set('notes')} /></Field>
      </div>
    </Modal>
  );
}
