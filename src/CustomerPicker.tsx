import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { money } from './api.ts';
import { IconClose, IconSearch } from './icons.tsx';

type Customer = { id: number; code: string; name: string; phone?: string | null; whatsapp?: string | null; email?: string | null; balance?: number; archived_at?: string | null };

const digits = (s: string) => s.replace(/\D/g, '');
/** 0300…, 300…, +92 300… all compare as 92300… */
const normPhone = (s: string) => {
  const d = digits(s);
  if (d.startsWith('92')) return d;
  if (d.startsWith('0')) return `92${d.slice(1)}`;
  return d.length >= 3 && d.startsWith('3') ? `92${d}` : d;
};

/** Rank a customer against the query. Lower is better; null = no match. Case-insensitive, partial. */
export function score(c: Customer, q: string): number | null {
  const name = c.name.toLowerCase();
  const code = c.code.toLowerCase();
  const num = digits(c.code);
  const qNum = /^(sh)?\s*\d+$/.test(q) ? String(Number(digits(q))) : null;
  if (code === q || (qNum && String(Number(num)) === qNum)) return 0;
  if (code.startsWith(q) || (qNum && String(Number(num)).startsWith(qNum))) return 1;
  if (name.startsWith(q)) return 2;
  if (name.split(/\s+/).some((w) => w.startsWith(q))) return 3;
  if (name.includes(q)) return 4;
  if (code.includes(q)) return 5;
  const qd = digits(q);
  if (qd.length >= 3) {
    const nq = normPhone(q);
    for (const p of [c.phone, c.whatsapp]) if (p && (digits(p).includes(qd) || normPhone(p).includes(nq))) return 6;
  }
  if (c.email && c.email.toLowerCase().includes(q)) return 7;
  return null;
}

export function Highlight({ text, q }: { text: string; q: string }) {
  const i = q ? text.toLowerCase().indexOf(q) : -1;
  if (i < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, i)}
      <mark className="rounded bg-violet-500/15 px-0.5 text-inherit">{text.slice(i, i + q.length)}</mark>
      {text.slice(i + q.length)}
    </>
  );
}

/**
 * Search-as-you-type customer picker: one field. Typing filters instantly (name, SH ID, phone, email);
 * results stay open while typing; click or Enter selects and closes the list.
 */
export function CustomerPicker({
  customers,
  value,
  onChange,
  placeholder = 'Search name, SH ID or phone…',
  autoFocus,
}: {
  customers: Customer[] | null | undefined;
  value: string;
  onChange: (id: string) => void;
  placeholder?: string;
  autoFocus?: boolean;
}) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const list = customers ?? [];
  const selected = list.find((c) => String(c.id) === String(value));
  const query = q.trim().toLowerCase();

  const results = useMemo(() => {
    const live = list.filter((c) => !c.archived_at);
    if (!query) return live.slice(0, 50);
    return live
      .map((c) => ({ c, s: score(c, query) }))
      .filter((x) => x.s !== null)
      .sort((a, b) => a.s! - b.s! || a.c.name.localeCompare(b.c.name))
      .slice(0, 50)
      .map((x) => x.c);
  }, [list, query]);

  useEffect(() => setActive(0), [query]);

  // The list is portalled so it is never clipped by a card or dialog; keep it pinned under the field.
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => box.current && setRect(box.current.getBoundingClientRect());
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!box.current?.contains(t) && !listRef.current?.contains(t)) setOpen(false);
    };
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, [open]);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const pick = (c: Customer) => {
    onChange(String(c.id));
    setQ('');
    setOpen(false);
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive((a) => Math.min(a + 1, results.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    else if (e.key === 'Enter' && open && results[active]) { e.preventDefault(); pick(results[active]); }
    else if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false); }
  };

  const below = rect ? window.innerHeight - rect.bottom : 0;
  const up = rect ? below < 260 && rect.top > below : false;
  const maxH = rect ? Math.min(320, (up ? rect.top : below) - 16) : 320;

  return (
    <div ref={box} className="relative">
      {selected && !open ? (
        <button
          type="button"
          onClick={() => { setOpen(true); setTimeout(() => input.current?.focus(), 0); }}
          className="flex w-full items-center gap-3 rounded-2xl border border-violet-300/70 bg-violet-500/[0.06] px-3 py-2 text-left transition hover:border-violet-400 focus:outline-none focus:ring-4 focus:ring-violet-500/15"
        >
          <span className="brand-gradient flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-xs font-bold text-[#fff]">{selected.name.slice(0, 1).toUpperCase()}</span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold text-slate-900">{selected.name}</span>
            <span className="block truncate text-xs text-slate-500">
              <span className="font-mono">{selected.code}</span>
              {selected.phone ? ` · ${selected.phone}` : ''}
              {selected.balance && selected.balance > 0 ? <span className="text-rose-600"> · owes {money(selected.balance)}</span> : null}
            </span>
          </span>
          <span className="text-xs font-semibold text-violet-600">Change</span>
        </button>
      ) : (
        <div className="relative">
          <IconSearch size={17} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            ref={input}
            autoFocus={autoFocus}
            value={q}
            onChange={(e) => { setQ(e.target.value); setOpen(true); }}
            onFocus={() => setOpen(true)}
            onKeyDown={onKey}
            placeholder={selected ? `${selected.code} ${selected.name}` : placeholder}
            role="combobox"
            aria-expanded={open}
            aria-autocomplete="list"
            autoComplete="off"
            spellCheck={false}
            className="w-full rounded-2xl border border-slate-200 bg-white/70 py-2.5 pl-10 pr-9 text-sm text-slate-900 placeholder:text-slate-400 transition focus:border-violet-400 focus:bg-white focus:outline-none focus:ring-4 focus:ring-violet-500/15"
          />
          {(q || selected) && (
            <button
              type="button"
              aria-label={q ? 'Clear search' : 'Keep current customer'}
              onClick={() => { if (q) { setQ(''); input.current?.focus(); } else setOpen(false); }}
              className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-500/10 hover:text-slate-700"
            >
              <IconClose size={14} />
            </button>
          )}
        </div>
      )}

      {open && rect &&
        createPortal(
          <div
            ref={listRef}
            role="listbox"
            onMouseDown={(e) => e.preventDefault()}
            style={{ position: 'fixed', left: rect.left, width: rect.width, maxHeight: maxH, ...(up ? { bottom: window.innerHeight - rect.top + 6 } : { top: rect.bottom + 6 }) }}
            className="picker-panel z-[120] overflow-y-auto overscroll-contain rounded-2xl p-1.5"
          >
            {!customers ? (
              <div className="px-3 py-3 text-sm text-slate-500">Loading customers…</div>
            ) : results.length === 0 ? (
              <div className="px-3 py-3 text-sm text-slate-500">No customer matches “{q.trim()}”.</div>
            ) : (
              <>
                <div className="px-2.5 pb-1 pt-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  {query ? `${results.length}${results.length === 50 ? '+' : ''} match${results.length === 1 ? '' : 'es'}` : 'Customers'}
                </div>
                {results.map((c, i) => (
                  <div
                    key={c.id}
                    data-i={i}
                    role="option"
                    aria-selected={i === active}
                    onMouseEnter={() => setActive(i)}
                    onClick={() => pick(c)}
                    className={`flex cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2 transition-colors ${i === active ? 'bg-violet-500/10' : ''}`}
                  >
                    <span className="w-14 shrink-0 font-mono text-xs font-semibold text-violet-600"><Highlight text={c.code} q={query} /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-slate-900"><Highlight text={c.name} q={query} /></span>
                      {c.phone && <span className="block truncate text-xs text-slate-500">{c.phone}</span>}
                    </span>
                    {c.balance && c.balance > 0 ? <span className="shrink-0 rounded-full bg-rose-500/10 px-2 py-0.5 text-[11px] font-semibold text-rose-600">owes {money(c.balance)}</span> : null}
                    {String(c.id) === String(value) && <span className="shrink-0 text-xs font-semibold text-violet-600">Selected</span>}
                  </div>
                ))}
              </>
            )}
          </div>,
          document.body,
        )}
    </div>
  );
}
