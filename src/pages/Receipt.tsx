import { useRef, useState } from 'react';
import { useParams } from 'react-router';
import { toPng } from 'html-to-image';
import { fmtDate, money, waLink } from '../api.ts';
import { Alert, useApi } from '../ui.tsx';

export default function Receipt() {
  const { id } = useParams();
  const r = useApi<any>(`/receipts/${id}`, [id]);
  const ref = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const d = r.data;

  const download = async () => {
    if (!ref.current) return;
    setBusy(true);
    try {
      const url = await toPng(ref.current, { pixelRatio: 2, backgroundColor: '#ffffff' });
      const a = document.createElement('a');
      a.href = url;
      a.download = `${d.payment.number}.png`;
      a.click();
    } finally {
      setBusy(false);
    }
  };

  if (r.error) return <div className="p-6"><Alert>{r.error}</Alert></div>;
  if (!d) return <div className="p-6 text-sm text-slate-500">Loading…</div>;
  const customerNumber = d.customer.whatsapp ?? d.customer.phone;
  const shareText = `Hi ${d.customer.name}, thank you for your payment of ${money(d.payment.pkr_amount)} to ${d.business.name}. Receipt ${d.payment.number}.${d.remaining > 0 ? ` Remaining balance: ${money(d.remaining)}.` : ''}`;
  const wa = waLink(customerNumber, shareText);

  return (
    <div className="min-h-screen bg-slate-100 p-4">
      <div className="no-print mx-auto mb-4 flex max-w-md flex-wrap gap-2">
        <button onClick={download} disabled={busy} className="rounded-lg bg-violet-700 px-3 py-2 text-sm font-medium text-white">
          {busy ? 'Preparing…' : 'Download image'}
        </button>
        <button onClick={() => window.print()} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium">
          Print / save PDF
        </button>
        {wa && (
          <a href={wa} target="_blank" rel="noreferrer" className="rounded-lg bg-emerald-600 px-3 py-2 text-sm font-medium text-white">
            Open WhatsApp chat
          </a>
        )}
      </div>
      <div ref={ref} className="mx-auto max-w-md overflow-hidden rounded-2xl bg-white shadow">
        <div className="flex items-center justify-between bg-gradient-to-br from-[#1b1036] to-[#7b2fc9] px-6 py-5 text-white">
          <div className="flex items-center gap-3">
            <img src="/icon.png" alt="" className="h-11 w-11 rounded-lg ring-1 ring-white/30" />
            <div>
              <div className="text-lg font-semibold">{d.business.name}</div>
              <div className="text-xs text-white/80">Payment receipt</div>
            </div>
          </div>
          <div className="text-right text-xs">
            <div className="font-mono text-sm">{d.payment.number}</div>
            <div>{fmtDate(d.payment.date)}</div>
          </div>
        </div>
        <div className="space-y-4 px-6 py-5 text-sm">
          <div>
            <div className="text-xs uppercase tracking-wide text-slate-500">Customer</div>
            <div className="font-medium">
              {d.customer.name} <span className="text-slate-500">({d.customer.code})</span>
            </div>
          </div>
          <table className="w-full">
            <thead>
              <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                <th className="py-1 text-left font-medium">Item</th>
                <th className="py-1 text-right font-medium">Amount</th>
              </tr>
            </thead>
            <tbody>
              {d.sale.items.map((it: any) => (
                <tr key={it.id} className="border-b border-slate-100">
                  <td className="py-2">
                    {it.description}
                    {it.qty > 1 && <span className="text-slate-500"> × {it.qty}</span>}
                    {d.subscriptions
                      .filter((s: any) => s.product_id === it.product_id)
                      .map((s: any) => (
                        <div key={s.id} className="text-xs text-slate-500">
                          Valid {fmtDate(s.start_date)} – {fmtDate(s.expiry_date)}
                        </div>
                      ))}
                  </td>
                  <td className="py-2 text-right">{money(it.line_total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <dl className="space-y-1">
            {d.sale.discount > 0 && (
              <div className="flex justify-between text-slate-600"><dt>Discount</dt><dd>−{money(d.sale.discount)}</dd></div>
            )}
            <div className="flex justify-between"><dt>Order total ({d.sale.number})</dt><dd>{money(d.sale.total)}</dd></div>
            <div className="flex justify-between text-base font-semibold text-emerald-700">
              <dt>Paid now</dt>
              <dd>{money(d.payment.pkr_amount)}</dd>
            </div>
            {d.payment.currency === 'USD' && <div className="text-right text-xs text-slate-500">{money(d.payment.amount, 'USD')}</div>}
            <div className="flex justify-between text-slate-600"><dt>Paid so far</dt><dd>{money(d.paid_to_date)}</dd></div>
            <div className={`flex justify-between font-semibold ${d.remaining > 0 ? 'text-rose-700' : 'text-slate-900'}`}>
              <dt>Remaining balance</dt>
              <dd>{money(d.remaining)}</dd>
            </div>
          </dl>
          <div className="text-xs text-slate-500">Paid via {d.payment.account_name}{d.payment.method_note ? ` · Ref ${d.payment.method_note}` : ''}</div>
        </div>
        <div className="border-t border-slate-100 bg-slate-50 px-6 py-3 text-center text-xs text-slate-500">
          {d.business.footer && <div className="mb-1">{d.business.footer}</div>}
          {d.business.whatsapp && <div>WhatsApp: wa.me/{d.business.whatsapp}</div>}
        </div>
      </div>
    </div>
  );
}
