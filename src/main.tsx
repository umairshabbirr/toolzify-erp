import { StrictMode, useCallback, useEffect, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router';
import {
  IconActivity, IconClose, IconContext, IconCustomers, IconDashboard, IconFunds, IconMenu, IconMoney, IconMoon, IconPlus, IconProducts, IconRefund, IconRenewals, IconReports, IconSales, IconSearch, IconSetup, IconSignOut, IconSun, IconTruck, IconVault,
} from './icons.tsx';
import Inventory from './pages/Inventory.tsx';
import './index.css';
import { api, ApiError } from './api.ts';
import { Button } from './ui.tsx';
import Login from './pages/Login.tsx';
import Dashboard from './pages/Dashboard.tsx';
import Renewals from './pages/Renewals.tsx';
import { SalesList, NewSale, SaleDetail } from './pages/Sales.tsx';
import { CustomersList, CustomerDetail } from './pages/Customers.tsx';
import Money from './pages/Money.tsx';
import Products, { ProductDetail } from './pages/Products.tsx';
import Setup from './pages/Setup.tsx';
import Activity from './pages/Activity.tsx';
import Receipt from './pages/Receipt.tsx';
import Funds from './pages/Funds.tsx';
import Reports from './pages/Reports.tsx';
import Refunds from './pages/Refunds.tsx';
import { SuppliersList, SupplierDetail } from './pages/Suppliers.tsx';

// Each section has its own accent colour (brand purple plus complementary hues).
const NAV: [string, string, ReactNode, string][] = [
  ['/', 'Dashboard', <IconDashboard />, 'text-violet-500'],
  ['/renewals', 'Renewals', <IconRenewals />, 'text-fuchsia-500'],
  ['/sales', 'Sales', <IconSales />, 'text-indigo-500'],
  ['/refunds', 'Refunds', <IconRefund />, 'text-rose-500'],
  ['/customers', 'Customers', <IconCustomers />, 'text-sky-500'],
  ['/money', 'Money', <IconMoney />, 'text-emerald-500'],
  ['/funds', 'Funds', <IconFunds />, 'text-amber-500'],
  ['/reports', 'Reports', <IconReports />, 'text-rose-500'],
  ['/products', 'Products', <IconProducts />, 'text-teal-500'],
  ['/suppliers', 'Suppliers', <IconTruck />, 'text-orange-500'],
];
const NAV_BOTTOM: [string, string, ReactNode, string][] = [
  ['/setup', 'Setup', <IconSetup />, 'text-slate-500'],
  ['/activity', 'Activity log', <IconActivity />, 'text-slate-500'],
];

export function useTheme() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));
  const set = (d: boolean) => {
    setDark(d);
    document.documentElement.classList.toggle('dark', d);
    localStorage.setItem('tz-theme', d ? 'dark' : 'light');
  };
  return { dark, set };
}

function Background() {
  return (
    <div className="app-bg" aria-hidden>
      <span />
      <span />
      <span />
    </div>
  );
}

export function greeting() {
  const h = new Date(Date.now() + 5 * 3600_000).getUTCHours(); // Pakistan time
  return h >= 5 && h < 12 ? 'Good Morning' : h >= 12 && h < 17 ? 'Good Afternoon' : h >= 17 && h < 21 ? 'Good Evening' : 'Good Night';
}

export function Wordmark({ className = '' }: { className?: string }) {
  return <span className={`wordmark ${className}`}>Toolzify</span>;
}

/**
 * A main item with a submenu (Products > Inventory). Clicking the item opens its page and the submenu;
 * the chevron only opens or closes it. It stays open while you are on any of its pages.
 */
function NavGroup({ to, label, icon, accent, items, onClick }: { to: string; label: string; icon: ReactNode; accent: string; items: [string, string, ReactNode][]; onClick: () => void }) {
  const { pathname } = useLocation();
  const onParent = pathname === to || pathname.startsWith(to + '/');
  const onChild = items.some(([p]) => pathname === p || pathname.startsWith(p + '/'));
  const [open, setOpen] = useState(onParent || onChild);
  useEffect(() => {
    if (onParent || onChild) setOpen(true);
  }, [onParent, onChild]);
  return (
    <div>
      <div
        className={`group relative flex items-center rounded-2xl text-sm font-medium transition duration-200 ${
          onParent ? 'brand-gradient text-[#fff] shadow-lg shadow-violet-700/30' : onChild ? 'bg-violet-500/10 text-violet-800 dark:text-violet-200' : 'text-slate-600 hover:bg-white/60 hover:text-slate-900 dark:hover:bg-white/5'
        }`}
      >
        <NavLink to={to} onClick={() => { setOpen(true); onClick(); }} className="flex min-w-0 flex-1 items-center gap-3 py-2.5 pl-3.5">
          <span className={`text-[19px] transition group-hover:scale-110 ${onParent ? 'text-[#fff]' : accent}`}>{icon}</span>
          {label}
        </NavLink>
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          aria-label={open ? `Close ${label} menu` : `Open ${label} menu`}
          className={`mr-1.5 flex h-7 w-7 items-center justify-center rounded-lg transition ${onParent ? 'text-[#fff]/85 hover:bg-white/15' : 'text-slate-400 hover:bg-slate-500/10 hover:text-slate-700'}`}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className={`transition-transform duration-300 ${open ? 'rotate-180' : ''}`}><path d="m6 9 6 6 6-6" /></svg>
        </button>
      </div>
      <div className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out ${open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}>
        <div className="overflow-hidden">
          <div className="relative ml-[1.55rem] mt-1 space-y-0.5 border-l border-violet-300/50 pl-2.5 dark:border-violet-400/25">
            {items.map(([p, l, i]) => (
              <NavLink
                key={p}
                to={p}
                onClick={onClick}
                tabIndex={open ? 0 : -1}
                className={({ isActive }) =>
                  `relative flex items-center gap-2.5 rounded-xl px-3 py-2 text-[13px] font-medium transition ${
                    isActive ? 'brand-gradient text-[#fff] shadow-md shadow-violet-700/25' : 'text-slate-500 hover:bg-white/60 hover:text-slate-900 dark:hover:bg-white/5'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    <span className={`absolute -left-[13px] top-1/2 h-1.5 w-1.5 -translate-y-1/2 rounded-full ${isActive ? 'bg-violet-500' : 'bg-violet-300/70'}`} />
                    <span className={`text-[16px] ${isActive ? 'text-[#fff]' : 'text-indigo-500'}`}>{i}</span>
                    {l}
                  </>
                )}
              </NavLink>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function NavItem({ to, label, icon, accent, onClick }: { to: string; label: string; icon: ReactNode; accent: string; onClick: () => void }) {
  return (
    <NavLink
      to={to}
      end={to === '/'}
      onClick={onClick}
      className={({ isActive }) =>
        `group relative flex items-center gap-3 rounded-2xl px-3.5 py-2.5 text-sm font-medium transition duration-200 ${
          isActive ? 'brand-gradient text-[#fff] shadow-lg shadow-violet-700/30' : 'text-slate-600 hover:bg-white/60 hover:text-slate-900 dark:hover:bg-white/5'
        }`
      }
    >
      {({ isActive }) => (
        <>
          <span className={`text-[19px] transition group-hover:scale-110 ${isActive ? 'text-[#fff]' : accent}`}>{icon}</span>
          {label}
        </>
      )}
    </NavLink>
  );
}

function Shell() {
  const [me, setMe] = useState<{ data: { email: string; name: string; role: string; today: string } | null; error: string | null; out: boolean; loading: boolean }>({ data: null, error: null, out: false, loading: true });
  const [offline, setOffline] = useState(false);
  const check = useCallback(() => {
    api('/me')
      .then((data) => {
        setOffline(false);
        setMe({ data, error: null, out: false, loading: false });
      })
      .catch((e: ApiError) => {
        // A dropped connection is not a sign-out: keep trying quietly instead of showing a dead page.
        if (e.status === 0) setOffline(true);
        setMe({ data: null, error: e.message, out: e.status === 401, loading: false });
      });
  }, []);
  useEffect(check, [check]);
  useEffect(() => {
    if (!offline) return;
    const retry = () => check();
    const t = setInterval(retry, 5000);
    window.addEventListener('online', retry);
    return () => {
      clearInterval(t);
      window.removeEventListener('online', retry);
    };
  }, [offline, check]);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const theme = useTheme();
  const loc = useLocation();
  const nav = useNavigate();
  const isReceipt = loc.pathname.startsWith('/receipt/');
  const [testMode, setTestMode] = useState<{ data: { active: boolean } | null }>({ data: null });
  useEffect(() => {
    if (me.data) api<{ active: boolean }>('/test-mode').then((data) => setTestMode({ data })).catch(() => {});
  }, [me.data, loc.pathname]);
  useEffect(() => {
    // Receipts are always light, so the saved picture looks the same for every customer.
    if (isReceipt) document.documentElement.classList.remove('dark');
    else document.documentElement.classList.toggle('dark', theme.dark);
  }, [isReceipt, theme.dark]);

  const signOut = async () => {
    await api('/auth/logout', { body: {} }).catch(() => {});
    setMe({ data: null, error: null, out: true, loading: false });
  };

  if (me.loading)
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Background />
        <Wordmark className="animate-pulse text-4xl" />
      </div>
    );
  if (me.out) return <Login onSignedIn={check} />;
  if (isReceipt) return <Routes><Route path="/receipt/:id" element={<Receipt />} /></Routes>;
  if (me.error) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <Background />
        <div className="glass max-w-md rounded-3xl p-8 text-center">
          <img src="/icon.png" alt="Toolzify" className="mx-auto mb-4 h-14 w-14 rounded-2xl" />
          {offline ? (
            <>
              <p className="font-display text-lg font-semibold text-slate-900">Reconnecting…</p>
              <p className="mt-1 text-sm text-slate-600">The connection to the server dropped. Retrying automatically.</p>
              <Button onClick={check} className="mt-5">Try now</Button>
            </>
          ) : (
            <>
              <p className="text-sm text-rose-700">{me.error}</p>
              <Button kind="secondary" onClick={() => location.reload()} className="mt-5">Reload</Button>
            </>
          )}
        </div>
      </div>
    );
  }
  const firstName = (me.data?.name ?? '').split(/[\s@]/)[0] || 'there';
  const initial = firstName[0].toUpperCase();
  const close = () => setOpen(false);

  return (
    <div className="min-h-screen md:flex">
      <Background />
      <aside
        className={`no-print fixed inset-y-0 left-0 z-40 flex w-72 transform flex-col p-3 transition duration-300 md:sticky md:top-0 md:h-screen md:w-64 md:translate-x-0 ${open ? 'translate-x-0' : '-translate-x-full'}`}
      >
        <div className="glass flex h-full flex-col rounded-3xl p-3">
          <div className="flex items-center gap-3 px-2 pb-5 pt-2">
            <img src="/icon.png" alt="" className="h-10 w-10 rounded-xl shadow-lg shadow-violet-700/30" />
            <Wordmark className="text-[24px]" />
            <button className="ml-auto rounded-xl p-1.5 text-slate-500 md:hidden" onClick={close} aria-label="Close menu"><IconClose size={20} /></button>
          </div>
          <nav className="no-scrollbar flex-1 space-y-1 overflow-y-auto">
            {NAV.map(([to, label, icon, accent]) =>
              to === '/products' ? (
                <NavGroup key={to} to={to} label={label} icon={icon} accent={accent} onClick={close} items={[['/inventory', 'Inventory', <IconVault />]]} />
              ) : (
                <NavItem key={to} to={to} label={label} icon={icon} accent={accent} onClick={close} />
              ),
            )}
          </nav>
          <div className="space-y-1 border-t border-slate-200/60 pt-3">
            {NAV_BOTTOM.map(([to, label, icon, accent]) => <NavItem key={to} to={to} label={label} icon={icon} accent={accent} onClick={close} />)}
            <button onClick={signOut} className="group flex w-full items-center gap-3 rounded-2xl px-3.5 py-2.5 text-sm font-medium text-slate-600 transition hover:bg-rose-50 hover:text-rose-700">
              <span className="text-[19px] text-rose-500 transition group-hover:scale-110"><IconSignOut /></span> Sign out
            </button>
          </div>
        </div>
      </aside>
      {open && <div className="fixed inset-0 z-30 animate-fade bg-[#0e0a1c]/30 backdrop-blur-sm md:hidden" onClick={close} />}

      <main className="min-w-0 flex-1">
        <header className="no-print sticky top-0 z-20 px-3 pt-3 md:px-8">
          <div className="glass flex items-center gap-3 rounded-3xl px-3 py-2.5 md:px-4">
            <button onClick={() => setOpen(true)} className="rounded-xl p-2 text-slate-600 md:hidden" aria-label="Menu"><IconMenu size={22} /></button>
            <div className="hidden min-w-0 md:block">
              <div className="truncate whitespace-nowrap font-display text-[17px] font-semibold tracking-tight text-slate-900">
                {greeting()}, <span className="brand-text">{firstName}</span> <span className="inline-block origin-[70%_70%] animate-[wave_2.4s_ease-in-out_1]">👋</span>
              </div>
            </div>
            <div className="truncate whitespace-nowrap font-display text-[15px] font-semibold text-slate-900 md:hidden">{greeting()}, {firstName}</div>
            <form
              className="relative ml-auto hidden flex-1 lg:block lg:max-w-sm"
              onSubmit={(e) => {
                e.preventDefault();
                nav(`/customers?q=${encodeURIComponent(q)}`);
              }}
            >
              <IconSearch size={17} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search customers, SH ID or phone…"
                className="w-full rounded-2xl border border-slate-200/70 bg-white/60 py-2 pl-10 pr-3 text-sm text-slate-900 placeholder:text-slate-400 transition focus:border-violet-400 focus:outline-none focus:ring-4 focus:ring-violet-500/15"
              />
            </form>
            <div className="flex-1 lg:hidden" />
            {testMode.data?.active && (
              <NavLink to="/setup#test-mode" title="Entries dated before go-live are test data" className="hidden shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-amber-500/15 px-3 py-1.5 text-xs font-bold text-amber-700 sm:flex">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-500" /> Test mode
              </NavLink>
            )}
            <button onClick={() => nav('/sales/new')} className="brand-gradient hidden shrink-0 whitespace-nowrap items-center gap-1.5 rounded-2xl px-3.5 py-2 text-sm font-semibold text-[#fff] shadow-lg shadow-violet-700/25 transition hover:-translate-y-0.5 sm:inline-flex">
              <IconPlus size={16} weight="bold" /> New sale
            </button>
            <div className="flex shrink-0 rounded-2xl bg-slate-100/80 p-1 text-xs font-semibold">
              <button onClick={() => theme.set(false)} className={`flex items-center gap-1 rounded-xl px-2 py-1.5 transition ${!theme.dark ? 'bg-white text-slate-900 shadow' : 'text-slate-500'}`} aria-label="Light mode">
                <IconSun size={15} /> <span className="hidden lg:inline">Light</span>
              </button>
              <button onClick={() => theme.set(true)} className={`flex items-center gap-1 rounded-xl px-2 py-1.5 transition ${theme.dark ? 'bg-slate-300 text-slate-900 shadow' : 'text-slate-500'}`} aria-label="Dark mode">
                <IconMoon size={15} /> <span className="hidden lg:inline">Dark</span>
              </button>
            </div>
            <div title={`${me.data?.name} · ${me.data?.email}`} className="brand-gradient flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl text-sm font-bold text-[#fff] shadow-lg shadow-violet-700/30">{initial}</div>
          </div>
        </header>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/renewals" element={<Renewals />} />
          <Route path="/sales" element={<SalesList />} />
          <Route path="/sales/new" element={<NewSale />} />
          <Route path="/sales/:id" element={<SaleDetail />} />
          <Route path="/refunds" element={<Refunds />} />
          <Route path="/customers" element={<CustomersList />} />
          <Route path="/customers/:id" element={<CustomerDetail />} />
          <Route path="/money" element={<Money />} />
          <Route path="/funds" element={<Funds />} />
          <Route path="/reports" element={<Reports />} />
          <Route path="/products" element={<Products />} />
          <Route path="/products/:id" element={<ProductDetail />} />
          <Route path="/inventory" element={<Inventory />} />
          <Route path="/suppliers" element={<SuppliersList />} />
          <Route path="/suppliers/:id" element={<SupplierDetail />} />
          <Route path="/setup" element={<Setup />} />
          <Route path="/activity" element={<Activity />} />
          <Route path="*" element={<div className="p-8 text-sm text-slate-600">Page not found.</div>} />
        </Routes>
      </main>
    </div>
  );
}

// Offline-safe reloads: the service worker answers page loads from its saved copy of the app
// when the connection to Cloudflare is reset, instead of the browser's "This site can't be reached".
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <IconContext.Provider value={{ weight: 'duotone', size: '1em' }}>
      <BrowserRouter>
        <Shell />
      </BrowserRouter>
    </IconContext.Provider>
  </StrictMode>,
);
