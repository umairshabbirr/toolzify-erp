import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { addDuration, api, fmtDate } from './api.ts';

export function useApi<T = any>(path: string | null, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const reload = useCallback(async () => {
    if (!path) return;
    setLoading(true);
    try {
      setData(await api<T>(path));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [path]);
  useEffect(() => {
    reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reload, ...deps]);
  return { data, error, loading, reload, setData };
}

export function Page({ title, subtitle, actions, children, icon, accent = 'violet' }: { title: string; subtitle?: ReactNode; actions?: ReactNode; children: ReactNode; icon?: ReactNode; accent?: Accent }) {
  return (
    <div className="page-wrap mx-auto max-w-7xl animate-rise px-4 pb-10 pt-4 md:px-8 md:pt-6">
      <div className="page-head mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3.5">
          {icon && <div className={`icon-chip hidden h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br text-[24px] text-[#fff] shadow-lg sm:flex ${accents[accent]}`}>{icon}</div>}
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900 md:text-[28px]">{title}</h1>
            {subtitle && <p className="mt-0.5 text-sm text-slate-500">{subtitle}</p>}
          </div>
        </div>
        {actions && <div className="page-actions no-print flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children}
    </div>
  );
}

export function Card({ title, children, className = '', actions }: { title?: ReactNode; children: ReactNode; className?: string; actions?: ReactNode }) {
  return (
    <section className={`glass min-w-0 rounded-3xl p-5 transition duration-300 ${className}`}>
      {(title || actions) && (
        <div className="card-head mb-4 flex min-h-9 flex-wrap items-center justify-between gap-x-3 gap-y-2">
          {title && <h2 className="text-[15px] font-semibold text-slate-800">{title}</h2>}
          {actions && <div className="card-actions flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

/** Animates a number from 0 to its value once. */
export function useCountUp(target: number, ms = 700) {
  const [v, setV] = useState(0);
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return setV(target);
    let raf = 0;
    const t0 = performance.now();
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / ms);
      setV(Math.round(target * (1 - Math.pow(1 - k, 3))));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return v;
}

const statTones = {
  default: { text: 'text-slate-900', chip: 'from-violet-500 to-violet-800' },
  good: { text: 'text-emerald-700', chip: 'from-emerald-400 to-teal-600' },
  warn: { text: 'text-amber-700', chip: 'from-amber-300 to-orange-500' },
  bad: { text: 'text-rose-700', chip: 'from-rose-400 to-pink-600' },
};

const accents = {
  violet: 'from-[#8450bd] to-[#3d1b68] shadow-violet-700/30',
  fuchsia: 'from-[#e879f9] to-[#a21caf] shadow-fuchsia-600/30',
  indigo: 'from-[#818cf8] to-[#4338ca] shadow-indigo-600/30',
  sky: 'from-[#7dd3fc] to-[#0284c7] shadow-sky-600/30',
  emerald: 'from-[#6ee7b7] to-[#059669] shadow-emerald-600/30',
  amber: 'from-[#fcd34d] to-[#ea580c] shadow-orange-500/30',
  rose: 'from-[#fda4af] to-[#e11d48] shadow-rose-600/30',
};
export type Accent = keyof typeof accents;

export function Stat({ label, value, hint, tone = 'default', icon, accent, help }: { label: string; value: ReactNode; hint?: ReactNode; tone?: 'default' | 'good' | 'warn' | 'bad'; icon?: ReactNode; accent?: Accent; help?: ReactNode }) {
  const t = statTones[tone];
  const chip = accent ? accents[accent] : `${t.chip} shadow-violet-500/20`;
  return (
    <div className="glass group relative overflow-hidden rounded-3xl p-5 transition duration-300 hover:-translate-y-0.5">
      <div className="flex items-start justify-between gap-3">
        <div className="text-[13px] font-semibold text-slate-500">{label}{help && <HelpTip>{help}</HelpTip>}</div>
        {icon && <div className={`icon-chip flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br ${chip} text-[22px] text-[#fff] shadow-lg transition duration-300 group-hover:rotate-[-6deg] group-hover:scale-110`}>{icon}</div>}
      </div>
      <div className={`font-display mt-1 text-[26px] font-semibold tracking-tight ${t.text}`}>{value}</div>
      {hint && <div className="mt-1 text-xs text-slate-500">{hint}</div>}
    </div>
  );
}

export function Button({ kind = 'primary', className = '', ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & { kind?: 'primary' | 'secondary' | 'danger' | 'ghost' }) {
  const kinds = {
    primary: 'brand-gradient text-[#fff] shadow-lg shadow-violet-700/25 hover:-translate-y-0.5 hover:shadow-xl hover:shadow-violet-700/30 disabled:opacity-50 disabled:hover:translate-y-0',
    secondary: 'glass text-slate-800 hover:-translate-y-0.5',
    danger: 'border border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100',
    ghost: 'btn-ghost text-violet-700 hover:bg-violet-50',
  };
  return <button className={`inline-flex min-h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-2xl px-4 py-2 text-sm font-semibold transition duration-200 active:scale-[0.98] disabled:cursor-not-allowed ${kinds[kind]} ${className}`} {...props} />;
}

/**
 * Small (?) icon with a short explanation. Opens on hover, focus or tap; rendered into <body> with fixed
 * positioning so scrolling dialogs can't clip it.
 */
export function HelpTip({ children, label = 'More info' }: { children: ReactNode; label?: string }) {
  const [pos, setPos] = useState<{ x: number; y: number; below: boolean } | null>(null);
  const [pinned, setPinned] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const show = () => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    const below = r.top < 140;
    setPos({ x: Math.min(Math.max(r.left + r.width / 2, 132), window.innerWidth - 132), y: below ? r.bottom + 8 : r.top - 8, below });
  };
  const hide = () => !pinned && setPos(null);
  useEffect(() => {
    if (!pinned) return;
    const off = (e: Event) => {
      if (ref.current && e.target instanceof Node && ref.current.contains(e.target)) return;
      setPinned(false);
      setPos(null);
    };
    window.addEventListener('pointerdown', off);
    window.addEventListener('scroll', off, true);
    return () => {
      window.removeEventListener('pointerdown', off);
      window.removeEventListener('scroll', off, true);
    };
  }, [pinned]);
  return (
    <span
      ref={ref}
      role="button"
      tabIndex={0}
      aria-label={label}
      className="ml-1 inline-flex h-4 w-4 cursor-help items-center justify-center rounded-full bg-slate-400/15 align-[-2px] text-[10px] font-bold leading-none text-slate-500 transition hover:bg-violet-500/15 hover:text-violet-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-500/40"
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (pinned) { setPinned(false); setPos(null); } else { show(); setPinned(true); }
      }}
    >
      ?
      {pos &&
        createPortal(
          <span
            role="tooltip"
            className="tooltip pointer-events-none fixed z-[200] w-max max-w-[240px] rounded-xl px-3 py-2 text-left text-[12px] font-medium leading-snug"
            style={{ left: pos.x, top: pos.y, transform: `translate(-50%, ${pos.below ? '0' : '-100%'})` }}
          >
            {children}
          </span>,
          document.body,
        )}
    </span>
  );
}

export function Field({ label, children, hint, help, className = '' }: { label: string; children: ReactNode; hint?: ReactNode; help?: ReactNode; className?: string }) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1.5 block text-xs font-semibold text-slate-600">{label}{help && <HelpTip>{help}</HelpTip>}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
    </label>
  );
}

const inputCls =
  'w-full rounded-2xl border border-slate-200 bg-white/70 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 transition focus:border-violet-400 focus:bg-white focus:outline-none focus:ring-4 focus:ring-violet-500/15 disabled:opacity-60';
export const Input = (p: React.InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={`${inputCls} h-10 ${p.className ?? ''}`} />;
export const Select = (p: React.SelectHTMLAttributes<HTMLSelectElement>) => <select {...p} className={`${inputCls} h-10 ${p.className ?? ''}`} />;
export const Textarea = (p: React.TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea rows={2} {...p} className={`${inputCls} ${p.className ?? ''}`} />;

export function Alert({ children, tone = 'bad' }: { children: ReactNode; tone?: 'bad' | 'good' | 'info' }) {
  if (!children) return null;
  const tones = { bad: 'border-rose-200 bg-rose-50 text-rose-800', good: 'border-emerald-200 bg-emerald-50 text-emerald-800', info: 'border-sky-200 bg-sky-50 text-sky-800' };
  return <div className={`mb-4 animate-pop rounded-2xl border px-4 py-3 text-sm ${tones[tone]}`}>{children}</div>;
}

export function Badge({ children, tone = 'slate' }: { children: ReactNode; tone?: 'slate' | 'green' | 'amber' | 'red' | 'violet' | 'blue' }) {
  const tones = {
    slate: 'bg-slate-100 text-slate-700',
    green: 'bg-emerald-100 text-emerald-800',
    amber: 'bg-amber-100 text-amber-800',
    red: 'bg-rose-100 text-rose-800',
    violet: 'bg-violet-100 text-violet-800',
    blue: 'bg-sky-100 text-sky-800',
  };
  return <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${tones[tone]}`}>{children}</span>;
}

export function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`skeleton rounded-2xl ${className}`} />;
}

export const statusTone: Record<string, 'green' | 'amber' | 'red' | 'slate' | 'violet' | 'blue'> = {
  active: 'green',
  expiring: 'amber',
  expired: 'red',
  renewed: 'violet',
  cancelled: 'slate',
  paid: 'green',
  'partly paid': 'amber',
  unpaid: 'red',
  void: 'slate',
  refunded: 'blue',
  pending: 'amber',
  approved: 'green',
  rejected: 'red',
  voided: 'slate',
};

export function Table({ head, children, empty }: { head: ReactNode[]; children: ReactNode; empty?: string }) {
  const rows = Array.isArray(children) ? children.flat().filter(Boolean) : children ? [children] : [];
  const ref = useRef<HTMLTableElement>(null);
  // Headers follow their column: a column whose cells are right-aligned (money) or
  // centred gets a header aligned the same way, so labels sit over their numbers.
  useLayoutEffect(() => {
    const t = ref.current;
    if (!t) return;
    const ths = t.tHead?.rows[0]?.cells;
    const first = t.tBodies[0]?.rows[0]?.cells;
    if (!ths) return;
    for (let i = 0; i < ths.length; i++) {
      const td = first?.[i];
      const align = td ? (td.classList.contains('text-right') ? 'right' : td.classList.contains('text-center') ? 'center' : 'left') : 'left';
      ths[i].style.textAlign = align;
    }
  });
  return (
    <div className="table-wrap -mx-1 overflow-x-auto px-1">
      <table ref={ref} className="data-table w-full text-left text-sm">
        <thead>
          <tr className="border-b border-slate-200/70 text-[11px] uppercase tracking-wider text-slate-500">
            {head.map((h, i) => (
              <th key={i} className="whitespace-nowrap px-2 py-2.5 font-semibold">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200/60 [&>tr]:transition-colors [&>tr:hover]:bg-violet-50/60">{children}</tbody>
      </table>
      {rows.length === 0 && <div className="py-8 text-center text-sm text-slate-500">{empty ?? 'Nothing here yet.'}</div>}
    </div>
  );
}

/** Runs an async action with busy and error state. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    setBusy(true);
    setError(null);
    try {
      return await fn();
    } catch (e) {
      setError((e as Error).message);
      return undefined;
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, error, setError, run };
}

const MODAL_WIDTH = { sm: 'max-w-[420px]', md: 'max-w-[540px]', lg: 'max-w-[720px]' };

/**
 * One dialog for the whole app: centred glass panel over a soft blurred overlay.
 * Rendered into <body> so no animated parent can trap it; the page behind keeps its size
 * (scroll is locked with a stable scrollbar gutter, so nothing shifts).
 */
export function Modal({
  open,
  onClose,
  title,
  description,
  icon,
  size = 'md',
  footer,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: ReactNode;
  icon?: ReactNode;
  size?: 'sm' | 'md' | 'lg';
  footer?: ReactNode;
  children: ReactNode;
}) {
  const [closing, setClosing] = useState(false);
  const close = useCallback(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return onClose();
    setClosing(true);
    window.setTimeout(() => { setClosing(false); onClose(); }, 160);
  }, [onClose]);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', esc);
    // Lock page scroll; pad by the scrollbar's width so the page behind does not shift or resize.
    const html = document.documentElement;
    const gap = window.innerWidth - html.clientWidth;
    const prev = [html.style.overflow, document.body.style.paddingRight];
    html.style.overflow = 'hidden';
    if (gap > 0) document.body.style.paddingRight = `${gap}px`;
    return () => {
      window.removeEventListener('keydown', esc);
      [html.style.overflow, document.body.style.paddingRight] = prev;
    };
  }, [open, close]);
  if (!open) return null;
  return createPortal(
    <div className={`dialog-overlay fixed inset-0 z-[100] overflow-y-auto overscroll-contain ${closing ? 'is-closing' : ''}`}>
      {/* Blur lives on its own layer: a blurred parent would stop the glass panel from blurring the page. */}
      <div className="dialog-backdrop fixed inset-0" aria-hidden="true" />
      <div className="relative flex min-h-full items-center justify-center p-3 sm:p-6" onMouseDown={(e) => e.target === e.currentTarget && close()}>
        <div
          role="dialog"
          aria-modal="true"
          aria-label={title}
          className={`dialog relative flex max-h-[calc(100dvh-1.5rem)] w-full flex-col overflow-hidden rounded-[28px] sm:max-h-[calc(100dvh-3rem)] ${MODAL_WIDTH[size]}`}
        >
          <div className="flex items-start gap-3 px-5 pt-5 pb-4 sm:px-7 sm:pt-6">
            {icon && (
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-violet-500/10 text-xl text-violet-600 ring-1 ring-violet-500/15">
                {icon}
              </div>
            )}
            <div className="min-w-0 flex-1 pt-0.5">
              <h2 className="font-display text-[17px] font-semibold tracking-tight text-slate-900">{title}</h2>
              {description && <p className="mt-1 text-[13px] leading-relaxed text-slate-500">{description}</p>}
            </div>
            <button
              className="-mt-1 -mr-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-500/10 hover:text-slate-700"
              onClick={close}
              aria-label="Close"
            >
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M1 1l12 12M13 1L1 13" /></svg>
            </button>
          </div>
          <div className="dialog-divider" />
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-7">{children}</div>
          {footer && (
            <>
              <div className="dialog-divider" />
              <div className="flex flex-col-reverse gap-2 px-5 py-4 sm:flex-row sm:items-center sm:justify-end sm:px-7">{footer}</div>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** Duration picker (number + unit) with the worked-out expiry date shown under it. */
export function DurationField({
  value,
  unit,
  onChange,
  start,
  label = 'Duration',
  className = '',
  fallback,
}: {
  value: string;
  unit: string;
  onChange: (value: string, unit: string) => void;
  start?: string;
  label?: string;
  className?: string;
  fallback?: ReactNode;
}) {
  const n = Number(value);
  const ok = start && Number.isInteger(n) && n > 0;
  const expiry = ok ? addDuration(start!, n, unit as any) : null;
  return (
    <Field
      label={label}
      className={className}
      hint={expiry ? <span className="font-medium text-violet-700">Expires {fmtDate(expiry)}</span> : fallback}
    >
      <div className="flex h-10 overflow-hidden rounded-2xl border border-slate-200 bg-white/70 transition focus-within:border-violet-400 focus-within:bg-white focus-within:ring-4 focus-within:ring-violet-500/15">
        <input
          type="number"
          min={1}
          inputMode="numeric"
          value={value}
          onChange={(e) => onChange(e.target.value, unit)}
          className="w-16 min-w-0 flex-1 bg-transparent px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
          placeholder="1"
        />
        <select
          value={unit}
          onChange={(e) => onChange(value, e.target.value)}
          className="border-l border-slate-200 bg-transparent px-3 py-2.5 text-sm font-medium text-slate-700 focus:outline-none"
        >
          <option value="day">{n === 1 ? 'Day' : 'Days'}</option>
          <option value="month">{n === 1 ? 'Month' : 'Months'}</option>
          <option value="year">{n === 1 ? 'Year' : 'Years'}</option>
        </select>
      </div>
    </Field>
  );
}
