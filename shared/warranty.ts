// The warranty refund formula. Pure, so the server (which records it) and the refund screen
// (which shows it instantly as you pick a date) always agree.

export type Basis = 'subscription' | 'warranty';

const DAY = 86400000;
const dayNum = (d: string) => Math.round(Date.parse(d + 'T00:00:00Z') / DAY);
const fromDayNum = (n: number) => new Date(n * DAY).toISOString().slice(0, 10);

export interface QuoteInput {
  price: number; // paisa paid for the item
  start: string; // warranty starts with the subscription (or the sale date for one-time items)
  expiry?: string | null; // subscription end; null for one-time items
  warrantyDays: number;
  issueDate: string; // the day it stopped working
  basis: Basis;
  cap?: number; // never more than what can still be refunded
}

/**
 *  days used      = stopped date − start
 *  warranty left  = warranty days − days used (never below 0)
 *  refund         = price ÷ (subscription days, or warranty days) × warranty left, to the nearest rupee
 * Example: Rs 1,000 for 30 days, 25-day warranty, stopped after 10 days → 15 left → 1,000 ÷ 30 × 15 = Rs 500.
 */
export function warrantyQuote(q: QuoteInput) {
  const s = dayNum(q.start);
  const period_days = q.expiry ? Math.max(0, dayNum(q.expiry) - s) : null;
  const days_used = Math.max(0, dayNum(q.issueDate) - s);
  const warranty_days_left = Math.max(0, q.warrantyDays - days_used);
  const basis: Basis = q.basis === 'subscription' && period_days ? 'subscription' : 'warranty';
  const divisor = basis === 'subscription' ? period_days! : q.warrantyDays;
  const per_day = divisor > 0 ? q.price / divisor : 0;
  let amount = divisor > 0 ? Math.min(q.price, Math.round((per_day * warranty_days_left) / 100) * 100) : 0;
  if (q.cap !== undefined) amount = Math.min(amount, Math.max(0, q.cap));
  return {
    basis,
    period_days,
    warranty_days: q.warrantyDays,
    warranty_ends: fromDayNum(s + q.warrantyDays),
    days_used,
    warranty_days_left,
    per_day: Math.round(per_day),
    divisor,
    eligible: warranty_days_left > 0,
    amount,
  };
}
