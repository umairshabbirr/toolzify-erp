import { IconArrowLeft, IconCaretRight, IconCustomers as IconUsers, IconProducts } from '../icons.tsx';
import { ProductLogo } from '../productLogos.tsx';
import { AccountCard, AccountModal, ReleaseModal } from './Inventory.tsx';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { api, money, plain, toMinor } from '../api.ts';
import { Alert, Badge, Button, Card, Field, Input, Modal, Page, Select, Table, Textarea, useAction, useApi } from '../ui.tsx';

export default function Products() {
  const [showArchived, setShowArchived] = useState(false);
  const list = useApi<any[]>(`/products${showArchived ? '?archived=1' : ''}`);
  const [edit, setEdit] = useState<any>(null);
  const [q, setQ] = useState('');
  const query = q.trim().toLowerCase();
  const rows = (list.data ?? []).filter((p) => !query || `${p.name} ${p.category ?? ''}`.toLowerCase().includes(query));
  return (
    <Page
      title="Products"
      subtitle={list.data ? `${list.data.filter((p) => !p.archived_at).length} products` : undefined}
      icon={<IconProducts />}
      accent="sky"
      actions={<Button onClick={() => setEdit({})}>Add product</Button>}
    >
      <Alert>{list.error}</Alert>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search products"
          className="min-w-0 flex-1 rounded-2xl border border-slate-200/70 bg-white/60 px-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 transition focus:border-violet-400 focus:bg-white focus:outline-none focus:ring-4 focus:ring-violet-500/15 sm:max-w-xs"
        />
        <label className="flex items-center gap-2 text-sm text-slate-600">
          <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> Show archived
        </label>
      </div>
      {list.data && rows.length === 0 && (
        <div className="glass rounded-3xl px-6 py-12 text-center text-sm text-slate-500">{list.data.length ? 'No products match' : 'No products yet. Add the services you sell, like Netflix.'}</div>
      )}
      <div className="stagger grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {rows.map((p) => (
          <Link
            key={p.id}
            to={`/products/${p.id}`}
            className={`glass group flex items-center gap-3 rounded-2xl p-3.5 transition hover:-translate-y-0.5 hover:border-violet-200/70 ${p.archived_at ? 'opacity-55' : ''}`}
          >
            <ProductLogo name={p.name} size={46} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] font-semibold text-slate-900">{p.name}</span>
              <span className="block truncate text-xs text-slate-500">
                {p.type === 'subscription' ? `${p.duration_value} ${p.duration_unit}${p.duration_value > 1 ? 's' : ''}` : 'No expiry'}
                {p.default_price > 0 ? ` · ${money(p.default_price)}` : ''}
                {p.archived_at ? ' · archived' : ''}
              </span>
              <span className="mt-1 flex items-center gap-1.5 text-[11px] font-semibold">
                {p.accounts_total > 0 ? (
                  <>
                    <span className="rounded-full bg-indigo-500/10 px-2 py-0.5 text-indigo-700 dark:text-indigo-300">{p.accounts_total} account{p.accounts_total === 1 ? '' : 's'}</span>
                    {p.screens_total > 0 && (
                      <span className={`rounded-full px-2 py-0.5 ${p.screens_free ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400' : 'bg-rose-500/10 text-rose-700'}`}>
                        {p.screens_free} free
                      </span>
                    )}
                  </>
                ) : (
                  <span className="text-slate-400">No accounts yet</span>
                )}
              </span>
            </span>
            <IconCaretRight size={14} className="shrink-0 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-violet-600" />
          </Link>
        ))}
      </div>
      {edit && <ProductModal product={edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); list.reload(); }} />}
    </Page>
  );
}

/** One product with all of its accounts (inventory), each with its own details and free screens. */
export function ProductDetail() {
  const { id } = useParams();
  const products = useApi<any[]>('/products?archived=1');
  const accounts = useApi<any[]>(`/inventory?product_id=${id}`, [id]);
  const [edit, setEdit] = useState<any>(null);
  const [editAcc, setEditAcc] = useState<any>(null);
  const [release, setRelease] = useState<any>(null);
  const p = (products.data ?? []).find((x) => String(x.id) === String(id));
  const list = accounts.data ?? [];
  const free = list.filter((a) => a.status !== 'expired').reduce((t, a) => t + a.free, 0);
  return (
    <Page
      title={p?.name ?? 'Product'}
      subtitle={<Link to="/products" className="inline-flex items-center gap-1 hover:text-violet-700"><IconArrowLeft size={14} /> All products</Link>}
      icon={p ? <ProductLogo name={p.name} size={48} /> : <IconProducts />}
      accent="sky"
      actions={
        p && (
          <>
            <Button kind="secondary" onClick={() => setEdit(p)}>Edit product</Button>
            <Button onClick={() => setEditAcc({ product_id: String(p.id) })}>Add account</Button>
          </>
        )
      }
    >
      <Alert>{products.error || accounts.error}</Alert>
      {p && (
        <div className="glass mb-4 grid grid-cols-2 divide-slate-500/10 rounded-2xl py-3 sm:grid-cols-4 sm:divide-x">
          {[
            ['Duration', p.type === 'subscription' ? `${p.duration_value} ${p.duration_unit}${p.duration_value > 1 ? 's' : ''}` : 'No expiry'],
            ['Price', money(p.default_price)],
            ['Accounts', String(list.length)],
            ['Free screens', String(free)],
          ].map(([k, v]) => (
            <div key={k} className="min-w-0 px-4 py-1">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{k}</div>
              <div className="font-display truncate text-lg font-semibold text-slate-900">{v}</div>
            </div>
          ))}
        </div>
      )}
      {accounts.data && list.length === 0 ? (
        <div className="glass flex flex-col items-center rounded-3xl px-6 py-12 text-center">
          <p className="font-display text-base font-semibold text-slate-900">No accounts yet</p>
          <p className="mt-1 text-sm text-slate-500">Add the {p?.name ?? ''} accounts you buy, then pick one on each sale.</p>
          {p && <Button className="mt-4" onClick={() => setEditAcc({ product_id: String(p.id) })}>Add account</Button>}
        </div>
      ) : (
        <div className="stagger grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {list.map((a) => <AccountCard key={a.id} a={a} today="" onEdit={() => setEditAcc(a)} onRelease={setRelease} />)}
        </div>
      )}
      {edit && <ProductModal product={edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); products.reload(); }} />}
      {editAcc && <AccountModal account={editAcc} products={(products.data ?? []).filter((x) => !x.archived_at)} onClose={() => setEditAcc(null)} onDone={() => { setEditAcc(null); accounts.reload(); }} />}
      {release && <ReleaseModal slot={release} onClose={() => setRelease(null)} onDone={() => { setRelease(null); accounts.reload(); }} />}
    </Page>
  );
}

function ProductModal({ product, onClose, onDone }: { product: any; onClose: () => void; onDone: () => void }) {
  const act = useAction();
  const isNew = !product.id;
  const [f, setF] = useState<Record<string, string>>({
    name: product.name ?? '',
    category: product.category ?? '',
    type: product.type ?? 'subscription',
    duration_value: String(product.duration_value ?? 1),
    duration_unit: product.duration_unit ?? 'month',
    default_price: product.default_price != null ? plain(product.default_price) : '',
    default_cost: product.default_cost != null ? plain(product.default_cost) : '',
    description: product.description ?? '',
    seats_per_account: product.seats_per_account != null ? String(product.seats_per_account) : '',
    account_cost: product.account_cost != null ? plain(product.account_cost) : '',
    warranty_days: product.warranty_days != null ? String(product.warranty_days) : '',
  });
  const [shared, setShared] = useState(!!product.shared_account);
  const set = (k: string) => (e: any) => setF((x) => ({ ...x, [k]: e.target.value }));
  const save = (extra: Record<string, unknown> = {}) =>
    act.run(async () => {
      const body = {
        ...f,
        duration_value: f.type === 'subscription' ? Number(f.duration_value) : null,
        default_price: f.default_price ? toMinor(f.default_price) : 0,
        default_cost: !shared && f.default_cost ? toMinor(f.default_cost) : 0,
        shared_account: shared,
        seats_per_account: shared ? Number(f.seats_per_account) || f.seats_per_account : null,
        account_cost: shared && f.account_cost ? toMinor(f.account_cost) : null,
        warranty_days: f.warranty_days.trim() === '' ? null : Number(f.warranty_days),
        ...extra,
      };
      if (shared && Number.isNaN(body.account_cost)) throw new Error('Check the cost of one account');
      if (isNaN(body.default_price) || isNaN(body.default_cost)) throw new Error('Check the price and cost');
      if (body.warranty_days !== null && (!Number.isInteger(body.warranty_days) || body.warranty_days < 0)) throw new Error('Warranty must be a whole number of days');
      await api(isNew ? '/products' : `/products/${product.id}`, { method: isNew ? 'POST' : 'PUT', body });
      onDone();
    });
  return (
    <Modal open title={isNew ? 'Add product' : `Edit ${product.name}`} onClose={onClose}>
      <Alert>{act.error}</Alert>
      <div className="grid gap-3">
        <Field label="Name">
          <Input value={f.name} onChange={set('name')} placeholder="e.g. Netflix 1 month" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Category">
            <Input value={f.category} onChange={set('category')} />
          </Field>
          <Field label="Type">
            <Select value={f.type} onChange={set('type')}>
              <option value="subscription">Has Expiry</option>
              <option value="one_time">One-time Purchase (No Expiry)</option>
            </Select>
          </Field>
        </div>
        {f.type === 'subscription' && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Lasts">
              <Input type="number" min={1} value={f.duration_value} onChange={set('duration_value')} />
            </Field>
            <Field label="Unit">
              <Select value={f.duration_unit} onChange={set('duration_unit')}>
                <option value="day">Days</option>
                <option value="month">Months</option>
                <option value="year">Years</option>
              </Select>
            </Field>
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Price (Rs)">
            <Input inputMode="decimal" value={f.default_price} onChange={set('default_price')} />
          </Field>
          <Field label="Cost (Rs)" className={`transition ${shared ? 'opacity-50' : ''}`}>
            <Input inputMode="decimal" value={shared ? '' : f.default_cost} onChange={set('default_cost')} disabled={shared} placeholder={shared ? 'Uses account cost' : ''} />
          </Field>
        </div>
        <Field label="Warranty (days)" help="If the account stops working within these days, the refund is worked out for you. Blank = no warranty. You can change it on each sale.">
          <Input type="number" min={0} inputMode="numeric" value={f.warranty_days} onChange={set('warranty_days')} placeholder={f.type === 'subscription' && f.duration_unit === 'day' ? `e.g. ${Math.max(1, Number(f.duration_value) - 5)}` : 'e.g. 25'} />
        </Field>
        <SharedAccount
          on={shared}
          setOn={setShared}
          seats={f.seats_per_account}
          accountCost={f.account_cost}
          price={f.default_price}
          set={set}
        />
        <Field label="Notes">
          <Textarea value={f.description} onChange={set('description')} />
        </Field>
        <div className="flex justify-between gap-2">
          <div>
            {!isNew && (
              <Button kind={product.archived_at ? 'secondary' : 'danger'} disabled={act.busy} onClick={() => save({ archived: !product.archived_at })}>
                {product.archived_at ? 'Restore' : 'Archive'}
              </Button>
            )}
          </div>
          <div className="flex gap-2">
            <Button kind="secondary" onClick={onClose}>Cancel</Button>
            <Button disabled={act.busy} onClick={() => save()}>{act.busy ? 'Saving…' : 'Save'}</Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

/** Opt-in cost recovery: only for products where one bought account is split between several customers. */
function SharedAccount({ on, setOn, seats, accountCost, price, set }: { on: boolean; setOn: (v: boolean) => void; seats: string; accountCost: string; price: string; set: (k: string) => (e: any) => void }) {
  const n = Number(seats);
  const cost = accountCost ? toMinor(accountCost) : NaN;
  const p = price ? toMinor(price) : NaN;
  const ok = n >= 2 && !isNaN(cost);
  const breakEven = ok ? Math.ceil(cost / n) : null;
  const seatsToRecover = ok && p > 0 ? Math.ceil(cost / p) : null;
  return (
    <div className={`rounded-2xl border p-4 transition ${on ? 'border-violet-300/70 bg-violet-500/[0.05]' : 'border-slate-200/70'}`}>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold text-slate-900">Shared account</div>
          <div className="mt-0.5 text-xs text-slate-500">One account sold to several customers</div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label="Shared account"
          onClick={() => setOn(!on)}
          className={`relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition ${on ? 'brand-gradient' : 'bg-slate-300'}`}
        >
          <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-[#fff] shadow transition-all ${on ? 'left-[22px]' : 'left-0.5'}`} />
        </button>
      </div>
      {on && (
        <div className="mt-4 grid animate-pop gap-3">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Customers per account">
              <Input type="number" min={2} max={100} value={seats} onChange={set('seats_per_account')} placeholder="e.g. 5" />
            </Field>
            <Field label="Account cost (Rs)">
              <Input inputMode="decimal" value={accountCost} onChange={set('account_cost')} placeholder="e.g. 3000" />
            </Field>
          </div>
          {breakEven !== null && (
            <p className="text-xs text-slate-600">
              Break-even {money(breakEven)} per customer{seatsToRecover !== null && <> · recovered after {seatsToRecover} of {n}</>}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
