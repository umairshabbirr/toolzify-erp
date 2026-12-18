import { IconCustomers as IconUsers, IconProducts } from '../icons.tsx';
import { useState } from 'react';
import { Link } from 'react-router';
import { api, money, plain, toMinor } from '../api.ts';
import { Alert, Badge, Button, Card, Field, Input, Modal, Page, Select, Table, Textarea, useAction, useApi } from '../ui.tsx';

export default function Products() {
  const [showArchived, setShowArchived] = useState(false);
  const list = useApi<any[]>(`/products${showArchived ? '?archived=1' : ''}`);
  const [edit, setEdit] = useState<any>(null);
  return (
    <Page title="Products" icon={<IconProducts />} accent="sky" actions={<Button onClick={() => setEdit({})}>Add product</Button>}>
      <Alert>{list.error}</Alert>
      <Card>
        <label className="mb-3 flex items-center gap-2 text-sm text-slate-600">
          <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> Show archived
        </label>
        <Table head={['Product', 'Category', 'Type', 'Warranty', 'Price', 'Cost', '']} empty="No products yet. Add the services you sell, like Netflix 1 month.">
          {(list.data ?? []).map((p) => (
            <tr key={p.id} className={p.archived_at ? 'text-slate-400' : ''}>
              <td className="px-2 py-2.5">
                <div className="font-medium">{p.name} {p.archived_at && <Badge>archived</Badge>}</div>
                {(!p.archived_at && p.accounts_total === 0) || p.accounts_total > 0 || !!p.shared_account ? (
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    {!p.archived_at && p.accounts_total === 0 && (
                      <Link to={`/inventory?product=${p.id}&add=1`} className="text-[11px] font-semibold text-indigo-600 hover:underline">+ Add account</Link>
                    )}
                    {p.accounts_total > 0 && (
                      <Link to={`/inventory?product=${p.id}`} className="inline-flex items-center gap-1 rounded-full bg-indigo-500/10 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-500/15">
                        {p.accounts_available} of {p.accounts_total} account{p.accounts_total === 1 ? '' : 's'} available
                      </Link>
                    )}
                    {!!p.shared_account && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-violet-500/10 px-2 py-0.5 text-[11px] font-semibold text-violet-700" title="Cost recovery is tracked for this product">
                        <IconUsers size={12} /> Shared · {p.seats_per_account} per account
                      </span>
                    )}
                  </div>
                ) : null}
              </td>
              <td className="px-2 py-2 text-slate-600">{p.category || '—'}</td>
              <td className="px-2 py-2">{p.type === 'subscription' ? `${p.duration_value} ${p.duration_unit}${p.duration_value > 1 ? 's' : ''}` : 'No expiry'}</td>
              <td className="px-2 py-2">{p.warranty_days ? `${p.warranty_days} days` : <span className="text-slate-400">None</span>}</td>
              <td className="px-2 py-2 text-right">{money(p.default_price)}</td>
              <td className="px-2 py-2 text-right">{p.shared_account && p.account_cost != null ? <>{money(p.account_cost)} <span className="text-xs text-slate-500">per account</span></> : money(p.default_cost)}</td>
              <td className="px-2 py-2 text-right">
                <Button kind="ghost" onClick={() => setEdit(p)}>Edit</Button>
              </td>
            </tr>
          ))}
        </Table>
      </Card>
      {edit && <ProductModal product={edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); list.reload(); }} />}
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
        <Field
          label="Warranty (days)"
          hint={
            f.warranty_days && Number(f.warranty_days) > 0
              ? `Refunds for a dead account are worked out for the first ${f.warranty_days} days. You can change it on each sale.`
              : 'Leave blank for no warranty. You can still set one on a sale.'
          }
        >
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
