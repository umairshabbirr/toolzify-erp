import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { api } from './api.ts';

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
    <div className="mx-auto max-w-7xl animate-rise px-4 pb-10 pt-4 md:px-8 md:pt-6">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div className="flex items-center gap-3.5">
          {icon && <div className={`hidden h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br text-[24px] text-[#fff] shadow-lg sm:flex ${accents[accent]}`}>{icon}</div>}
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900 md:text-[28px]">{title}</h1>
            {subtitle && <p className="mt-0.5 text-sm text-slate-500">{subtitle}</p>}
          </div>
        </div>
        <div className="no-print flex flex-wrap gap-2">{actions}</div>
      </div>
      {children}
    </div>
  );
}

export function Card({ title, children, className = '', actions }: { title?: ReactNode; children: ReactNode; className?: string; actions?: ReactNode }) {
  return (
    <section className={`glass rounded-3xl p-5 transition duration-300 ${className}`}>
      {(title || actions) && (
        <div className="mb-4 flex items-center justify-between gap-2">
          {title && <h2 className="text-[15px] font-semibold text-slate-800">{title}</h2>}
          {actions}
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

export function Stat({ label, value, hint, tone = 'default', icon, accent }: { label: string; value: ReactNode; hint?: ReactNode; tone?: 'default' | 'good' | 'warn' | 'bad'; icon?: ReactNode; accent?: Accent }) {
  const t = statTones[tone];
  const chip = accent ? accents[accent] : `${t.chip} shadow-violet-500/20`;
  return (
    <div className="glass group relative overflow-hidden rounded-3xl p-5 transition duration-300 hover:-translate-y-0.5">
      <div className="flex items-start justify-between gap-3">
        <div className="text-[13px] font-semibold text-slate-500">{label}</div>
        {icon && <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br ${chip} text-[22px] text-[#fff] shadow-lg transition duration-300 group-hover:rotate-[-6deg] group-hover:scale-110`}>{icon}</div>}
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
    ghost: 'text-violet-700 hover:bg-violet-50',
  };
  return <button className={`inline-flex items-center justify-center gap-1.5 rounded-2xl px-4 py-2 text-sm font-semibold transition duration-200 active:scale-[0.98] disabled:cursor-not-allowed ${kinds[kind]} ${className}`} {...props} />;
}

export function Field({ label, children, hint, className = '' }: { label: string; children: ReactNode; hint?: ReactNode; className?: string }) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1.5 block text-xs font-semibold text-slate-600">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
    </label>
  );
}

const inputCls =
  'w-full rounded-2xl border border-slate-200 bg-white/70 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 transition focus:border-violet-400 focus:bg-white focus:outline-none focus:ring-4 focus:ring-violet-500/15 disabled:opacity-60';
export const Input = (p: React.InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={`${inputCls} ${p.className ?? ''}`} />;
export const Select = (p: React.SelectHTMLAttributes<HTMLSelectElement>) => <select {...p} className={`${inputCls} ${p.className ?? ''}`} />;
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
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${tones[tone]}`}>{children}</span>;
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
};

export function Table({ head, children, empty }: { head: ReactNode[]; children: ReactNode; empty?: string }) {
  const rows = Array.isArray(children) ? children.flat().filter(Boolean) : children ? [children] : [];
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="border-b border-slate-200/70 text-[11px] uppercase tracking-wider text-slate-500">
            {head.map((h, i) => (
              <th key={i} className="px-2 py-2.5 font-semibold">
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

export function Modal({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [open, onClose]);
  if (!open) return null;
  // Rendered into <body> so no animated parent can trap it under the top bar.
  return createPortal(
    <div className="fixed inset-0 z-[100] flex animate-fade items-end justify-center bg-[#0e0a1c]/40 p-0 backdrop-blur-sm md:items-center md:p-4" onClick={onClose}>
      <div className="glass max-h-[92vh] w-full animate-pop overflow-y-auto rounded-t-3xl !bg-white/90 p-6 shadow-2xl md:max-w-lg md:rounded-3xl dark:!bg-[#1a1030]/95" onClick={(e) => e.stopPropagation()}>
        <div className="mb-5 flex items-center justify-between">
          <h2 className="text-lg font-bold text-slate-900">{title}</h2>
          <button className="flex h-8 w-8 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-700" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}
