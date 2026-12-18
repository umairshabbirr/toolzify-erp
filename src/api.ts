// Tiny API client. All amounts travel as integers (paisa / cents).
export class ApiError extends Error {
  /** status 0 = the request never got an answer (connection dropped, reset or timed out). */
  constructor(message: string, public status = 0) {
    super(message);
  }
  get network() {
    return this.status === 0;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const READ_TIMEOUT_MS = 20_000;
const WRITE_TIMEOUT_MS = 45_000;
// Waits between attempts for reads whose connection drops before any answer arrives.
const READ_RETRY_DELAYS = [400, 1200, 3000];
// Cloudflare edge answers that mean "try again in a moment", never sent by our own code for a real error.
const TRANSIENT = new Set([502, 503, 504, 520, 521, 522, 523, 524, 525, 526, 527, 530]);

async function once(path: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    return await fetch(`/api${path}`, { ...init, signal: ctl.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Reads (GET) are retried automatically when the connection drops, resets or times out, or when
 * Cloudflare answers with a temporary edge error, because repeating a read is always safe.
 * Writes (POST/PUT/DELETE) are never retried automatically: if the connection drops we cannot know
 * whether the server already saved it, and sending it again could record a sale or payment twice.
 */
export async function api<T = any>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const method = opts.method ?? (opts.body ? 'POST' : 'GET');
  const isRead = method === 'GET';
  const init: RequestInit = {
    method,
    headers: opts.body ? { 'Content-Type': 'application/json' } : undefined,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
    credentials: 'same-origin',
    cache: 'no-store',
  };
  const delays = isRead ? READ_RETRY_DELAYS : [];
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await once(path, init, isRead ? READ_TIMEOUT_MS : WRITE_TIMEOUT_MS);
    } catch {
      if (attempt < delays.length) {
        await sleep(delays[attempt]);
        continue;
      }
      throw new ApiError(
        isRead
          ? 'Could not reach the server. Check your internet connection and try again.'
          : 'The connection dropped before the server answered. Check the list before trying again, in case it was already saved.',
        0,
      );
    }
    if (isRead && TRANSIENT.has(res.status) && attempt < delays.length) {
      await sleep(delays[attempt]);
      continue;
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new ApiError((data as any).error ?? `Request failed (${res.status})`, res.status);
    return data as T;
  }
}

/** "1,234.50" → 123450. Returns NaN for invalid input. */
export function toMinor(input: string): number {
  const s = String(input ?? '').replace(/[,\s]/g, '').replace(/^Rs\.?/i, '').replace(/^\$/, '');
  if (!/^-?\d+(\.\d{1,2})?$/.test(s)) return NaN;
  const [whole, frac = ''] = s.replace('-', '').split('.');
  const v = Number(whole) * 100 + Number((frac + '00').slice(0, 2));
  return s.startsWith('-') ? -v : v;
}
/** "280.50" PKR per USD → 2805000 (rate × 10000). */
export function toRate(input: string): number {
  const n = Number(String(input).replace(/[,\s]/g, ''));
  if (!isFinite(n) || n <= 0) return NaN;
  return Math.round(n * 10000);
}

export function money(minor: number | null | undefined, currency: 'PKR' | 'USD' | string = 'PKR'): string {
  const v = (minor ?? 0) / 100;
  const s = Math.abs(v).toLocaleString('en-PK', { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 });
  const sign = v < 0 ? '−' : '';
  return currency === 'USD' ? `${sign}$${s}` : `${sign}Rs ${s}`;
}
export const plain = (minor: number) => (minor / 100).toString();

export function fmtDate(d: string | null | undefined): string {
  if (!d) return '';
  const x = new Date(d.slice(0, 10) + 'T00:00:00Z');
  return x.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

export function waLink(number: string | null | undefined, text: string): string | null {
  if (!number) return null;
  return `https://wa.me/${number.replace(/\D/g, '')}?text=${encodeURIComponent(text)}`;
}

export function fillTemplate(tpl: string, vars: Record<string, string>): string {
  return tpl.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? `{${k}}`);
}

/** Same rule as the server: months keep the day, clamped to the month's last day (31 Jan + 1 month = 28/29 Feb). */
export function addDuration(start: string, value: number, unit: 'day' | 'month' | 'year'): string {
  const d = new Date(start + 'T00:00:00Z');
  if (unit === 'day') d.setUTCDate(d.getUTCDate() + value);
  else {
    const months = unit === 'month' ? value : value * 12;
    const day = d.getUTCDate();
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() + months);
    const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
    d.setUTCDate(Math.min(day, last));
  }
  return d.toISOString().slice(0, 10);
}

export function durationLabel(value: number | string, unit: string): string {
  const n = Number(value);
  return `${n} ${unit}${n === 1 ? '' : 's'}`;
}
