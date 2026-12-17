import { IconProducts } from '../icons.tsx';
import { useState } from 'react';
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
        <Table head={['Product', 'Category', 'Type', 'Price', 'Cost', '']} empty="No products yet. Add the services you sell, like Netflix 1 month.">
          {(list.data ?? []).map((p) => (
            <tr key={p.id} className={p.archived_at ? 'text-slate-400' : ''}>
              <td className="px-2 py-2 font-medium">
                {p.name} {p.archived_at && <Badge>archived</Badge>}
              </td>
              <td className="px-2 py-2">{p.category}</td>
              <td className="px-2 py-2">{p.type === 'subscription' ? `${p.duration_value} ${p.duration_unit}${p.duration_value > 1 ? 's' : ''}` : 'One-time'}</td>
              <td className="px-2 py-2">{money(p.default_price)}</td>
              <td className="px-2 py-2">{money(p.default_cost)}</td>
              <td className="px-2 py-2 text-right">
                <Button kind="ghost" onClick={() => setEdit(p)}>Edit</Button>
              </td>
            </tr>
          ))}
        </Table>
        <p className="mt-3 text-xs text-slate-500">Prices here are only defaults. You can change the price on every sale.</p>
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
  });
  const set = (k: string) => (e: any) => setF((x) => ({ ...x, [k]: e.target.value }));
  const save = (extra: Record<string, unknown> = {}) =>
    act.run(async () => {
      const body = {
        ...f,
        duration_value: f.type === 'subscription' ? Number(f.duration_value) : null,
        default_price: f.default_price ? toMinor(f.default_price) : 0,
        default_cost: f.default_cost ? toMinor(f.default_cost) : 0,
        ...extra,
      };
      if (isNaN(body.default_price) || isNaN(body.default_cost)) throw new Error('Check the price and cost');
      await api(isNew ? '/products' : `/products/${product.id}`, { method: isNew ? 'POST' : 'PUT', body });
      onDone();
    });
  return (
    <Modal open title={isNew ? 'Add product' : `Edit ${product.name}`} onClose={onClose}>
      <Alert>{act.error}</Alert>
      <div className="grid gap-3">
        <Field label="Name">
          <Input value={f.name} onChange={set('name')} placeholder="e.g. Netflix Premium 1 screen" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Category (optional)">
            <Input value={f.category} onChange={set('category')} placeholder="Streaming, AI tools…" />
          </Field>
          <Field label="Type">
            <Select value={f.type} onChange={set('type')}>
              <option value="subscription">Subscription (has expiry)</option>
              <option value="one_time">One-time</option>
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
          <Field label="Default price (Rs)">
            <Input inputMode="decimal" value={f.default_price} onChange={set('default_price')} />
          </Field>
          <Field label="Default cost (Rs)" hint="What you usually pay the supplier">
            <Input inputMode="decimal" value={f.default_cost} onChange={set('default_cost')} />
          </Field>
        </div>
        <Field label="Notes (optional)">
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
