import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useParams } from 'react-router';
import { toPng } from 'html-to-image';
import { fmtDate, money, waLink } from '../api.ts';
import { Alert, useApi } from '../ui.tsx';

// The receipt is always a white document (also when the app is in dark mode), so it uses fixed colours.
const C = {
  ink: '#140d26',
  body: '#3b3552',
  muted: '#7a7490',
  line: '#ece8f4',
  soft: '#f8f6fc',
  brand: '#5b21b6',
};

/** "1 month", "3 months", "1 year", "45 days" from a start and expiry date. */
function durationText(start: string, expiry: string): string {
  const [y1, m1, d1] = start.split('-').map(Number);
  const [y2, m2, d2] = expiry.split('-').map(Number);
  if (d1 === d2) {
    const months = (y2 - y1) * 12 + (m2 - m1);
    if (months > 0 && months % 12 === 0) return `${months / 12} year${months === 12 ? '' : 's'}`;
    if (months > 0) return `${months} month${months === 1 ? '' : 's'}`;
  }
  const days = Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
  return `${days} day${days === 1 ? '' : 's'}`;
}

/** Shows +923994156445 as +92 399 4156445. */
function phone(n: string | null | undefined) {
  if (!n) return null;
  const s = String(n).replace(/\D/g, '');
  return s.startsWith('92') && s.length === 12 ? `+92 ${s.slice(2, 5)} ${s.slice(5)}` : `+${s}`;
}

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
      const url = await toPng(ref.current, { pixelRatio: 3, backgroundColor: '#ffffff' });
      const a = document.createElement('a');
      a.href = url;
      a.download = `Toolzify-${d.payment.number}.png`;
      a.click();
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!d) return;
    const before = document.title;
    document.title = `Toolzify receipt ${d.payment.number}`;
    return () => { document.title = before; };
  }, [d]);

  // Print/PDF: one page exactly as tall as the receipt (A5 width), so it never splits or scales.
  useEffect(() => {
    const style = document.createElement('style');
    document.head.appendChild(style);
    const fit = () => {
      const el = ref.current;
      if (!el) return;
      const sheetMm = (el.scrollHeight * 25.4) / 96; // CSS px to mm; on a desktop screen the sheet is already ~148 mm wide
      style.textContent = `@media print { @page { size: 148mm ${Math.ceil(sheetMm + 6)}mm; margin: 0; } }`;
    };
    fit();
    window.addEventListener('beforeprint', fit);
    return () => { window.removeEventListener('beforeprint', fit); style.remove(); };
  }, [d]);

  if (r.error) return <div className="p-6"><Alert>{r.error}</Alert></div>;
  if (!d) return <div className="p-6 text-sm text-slate-500">Loading…</div>;

  const p = d.payment;
  const business = d.business.name || 'Toolzify';
  const support = phone(d.business.whatsapp);
  const customerNumber = d.customer.whatsapp ?? d.customer.phone;
  const paidEarlier = Math.max(0, d.paid_to_date - p.pkr_amount);
  const voided = !!p.voided_at;
  const status = voided ? { label: 'Void', bg: '#fee2e2', fg: '#b91c1c' } : d.remaining > 0 ? { label: 'Partly paid', bg: '#fef3c7', fg: '#92400e' } : { label: 'Paid', bg: '#d1fae5', fg: '#047857' };
  const shareText = `Hi ${d.customer.name}, thank you for your payment of ${money(p.pkr_amount)} to ${business}. Receipt ${p.number}.${d.remaining > 0 ? ` Remaining balance: ${money(d.remaining)}.` : ''}`;
  const wa = waLink(customerNumber, shareText);

  // Each sale line with the subscription it created (its own period and expiry).
  const subs = [...(d.subscriptions ?? [])];
  const lines = d.sale.items.map((it: any) => {
    let i = subs.findIndex((s: any) => s.sale_item_id === it.id);
    if (i < 0 && it.product_id != null) i = subs.findIndex((s: any) => !s.sale_item_id && s.product_id === it.product_id);
    return { it, sub: i >= 0 ? subs.splice(i, 1)[0] : null };
  });

  return (
    <div className="receipt-page min-h-screen bg-[#efedf5] px-3 py-5 sm:py-10">
      <div className="no-print mx-auto mb-4 flex max-w-[560px] flex-wrap gap-2">
        <ToolButton onClick={download} disabled={busy} primary>{busy ? 'Preparing…' : 'Download image'}</ToolButton>
        <ToolButton onClick={() => window.print()}>Print / save PDF</ToolButton>
        {wa && (
          <a href={wa} target="_blank" rel="noreferrer" className="inline-flex h-10 items-center rounded-xl bg-[#059669] px-4 text-sm font-semibold text-[#fff] shadow-sm">
            Send on WhatsApp
          </a>
        )}
      </div>

      <div ref={ref} className="receipt-sheet mx-auto max-w-[560px] overflow-hidden rounded-[24px] bg-[#fff] shadow-[0_20px_60px_-20px_rgba(40,20,80,0.25)]" style={{ color: C.body, fontVariantNumeric: 'tabular-nums' }}>
        <div className="px-5 pb-5 pt-5 sm:px-7 sm:pt-6 print:px-0 print:pb-3 print:pt-0">
          {/* Brand bar */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <img src="/icon.png" alt="" className="h-8 w-8 rounded-[9px]" />
              <span className="text-[20px] font-bold tracking-[-0.045em]" style={{ color: "#2a1352", fontFamily: "var(--font-display)" }}>Toolzify</span>
            </div>
            <span className="text-[15px] font-semibold" style={{ color: C.ink }}>Receipt</span>
          </div>

          {/* Amount hero */}
          <div className="mt-4 rounded-[18px] px-5 py-5 text-center text-[#fff] print:py-4" style={{ background: 'linear-gradient(135deg, #1b1036 0%, #3a1a6e 55%, #7b2fc9 100%)' }}>
            <div className="text-[13px] text-[#fff]/80">{voided ? 'This payment was voided' : `${business} received your payment of`}</div>
            <div style={{ fontFamily: "var(--font-display)" }} className={`mt-1 text-[32px] font-bold tracking-tight sm:text-[36px] print:text-[30px] ${voided ? 'line-through opacity-70' : ''}`}>{money(p.pkr_amount)}</div>
            {p.currency === 'USD' && <div className="text-xs text-[#fff]/75">{money(p.amount, 'USD')} at Rs {(p.fx_rate / 10000).toLocaleString('en-PK')} per $1</div>}
          </div>

          {/* Billed to / receipt details */}
          <div className="mt-4 grid grid-cols-2 gap-4 text-[13px]">
            <div className="min-w-0">
              <div className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: C.muted }}>Billed to</div>
              <div className="mt-1 font-semibold" style={{ color: C.ink }}>{d.customer.name}</div>
              <div style={{ color: C.muted }}>
                {d.customer.code}
                {customerNumber ? <> · <span className="whitespace-nowrap">{phone(customerNumber)}</span></> : ''}
              </div>
            </div>
            <div className="text-right">
              <div className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: C.muted }}>Receipt</div>
              <div className="mt-1 font-semibold" style={{ color: C.ink }}>{p.number}</div>
              <div className="flex items-center justify-end gap-2" style={{ color: C.muted }}>
                {fmtDate(p.date)}
                <span className="rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider" style={{ background: status.bg, color: status.fg }}>{status.label}</span>
              </div>
            </div>
          </div>

          {/* Items */}
          <div className="mt-4 overflow-hidden rounded-2xl border" style={{ borderColor: C.line }}>
            <table className="w-full text-[13px]">
              <thead>
                <tr style={{ background: C.soft, color: C.ink }}>
                  <th className="px-3 py-2.5 text-left font-semibold sm:px-4 print:px-4">Description</th>
                  <th className="w-10 px-2 py-2.5 text-center font-semibold">Qty</th>
                  <th className="hidden px-2 py-2.5 text-right font-semibold sm:table-cell print:table-cell">Unit price</th>
                  <th className="px-3 py-2.5 text-right font-semibold sm:px-4">Amount</th>
                </tr>
              </thead>
              <tbody>
                {lines.map(({ it, sub }: any) => (
                  <tr key={it.id} className="border-t align-top" style={{ borderColor: C.line }}>
                    <td className="px-3 py-2.5 sm:px-4">
                      <div className="font-medium" style={{ color: C.ink }}>{it.description}</div>
                      {sub && (
                        <div className="mt-0.5 text-xs" style={{ color: C.muted }}>
                          {durationText(sub.start_date, sub.expiry_date)} · <span style={{ color: C.body }}>Expires {fmtDate(sub.expiry_date)}</span>
                        </div>
                      )}
                      <div className="text-xs sm:hidden print:hidden" style={{ color: C.muted }}>{money(it.unit_price)} each</div>
                    </td>
                    <td className="px-2 py-2.5 text-center">{it.qty}</td>
                    <td className="hidden whitespace-nowrap px-2 py-2.5 text-right sm:table-cell print:table-cell">{money(it.unit_price)}</td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right font-medium sm:px-4" style={{ color: C.ink }}>{money(it.line_total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            {/* Totals */}
            <div className="border-t px-3 py-2 sm:pl-[40%] sm:pr-4 print:pl-[40%] print:pr-4" style={{ borderColor: C.line }}>
              <Row label="Subtotal" value={money(d.sale.subtotal)} />
              {d.sale.discount > 0 && <Row label="Discount" value={`−${money(d.sale.discount)}`} muted />}
              <Row label="Total" value={money(d.sale.total)} strong divider />
              {paidEarlier > 0 && <Row label="Paid earlier" value={money(paidEarlier)} muted />}
              <Row label="Amount paid" value={money(p.pkr_amount)} strong caps />
              <Row
                label="Balance due"
                value={money(d.remaining)}
                valueColor={d.remaining > 0 ? '#b91c1c' : '#047857'}
                strong
              />
              <Row label="Payment method" value={p.account_name} divider />
              {p.method_note && <Row label="Reference" value={p.method_note} />}
              <Row label="Order" value={d.sale.number} />
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="border-t px-5 py-4 text-center text-xs sm:px-7 print:rounded-xl print:border print:py-3" style={{ borderColor: C.line, background: C.soft, color: C.muted }}>
          <div className="text-[13px] font-semibold" style={{ color: C.ink }}>Thank you for choosing {business}!</div>
          <div className="mt-1">
            Questions about your order?{support ? <> WhatsApp us at <span className="whitespace-nowrap font-semibold" style={{ color: C.brand }}>{support}</span>.</> : ' Reply to the message this came with.'}
          </div>
          {d.business.footer && <div className="mt-2 whitespace-pre-line">{d.business.footer}</div>}
        </div>
      </div>
    </div>
  );
}

function Row({ label, value, strong, muted, caps, divider, valueColor }: { label: string; value: ReactNode; strong?: boolean; muted?: boolean; caps?: boolean; divider?: boolean; valueColor?: string }) {
  return (
    <div className={`flex items-baseline justify-between gap-4 py-1 text-[13px] ${divider ? 'mt-1 border-t pt-2' : ''}`} style={{ borderColor: C.line }}>
      <span className={caps ? 'text-[12px] font-bold uppercase tracking-wide' : strong ? 'font-semibold' : ''} style={{ color: muted ? C.muted : strong || caps ? C.ink : C.body }}>
        {label}
      </span>
      <span className={`whitespace-nowrap text-right ${strong ? 'text-[15px] font-bold' : ''}`} style={{ color: valueColor ?? (muted ? C.muted : strong ? C.ink : C.body) }}>
        {value}
      </span>
    </div>
  );
}

function ToolButton({ children, onClick, disabled, primary }: { children: ReactNode; onClick: () => void; disabled?: boolean; primary?: boolean }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex h-10 items-center rounded-xl px-4 text-sm font-semibold shadow-sm transition disabled:opacity-60 ${primary ? 'text-[#fff]' : 'border border-[#e2ddf0] bg-[#fff] text-[#140d26]'}`}
      style={primary ? { background: 'linear-gradient(135deg, #1b1036, #7b2fc9)' } : undefined}
    >
      {children}
    </button>
  );
}
