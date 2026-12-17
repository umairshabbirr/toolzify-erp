import { StrictMode, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, NavLink, Route, Routes, useLocation } from 'react-router';
import './index.css';
import { api, ApiError } from './api.ts';
import Login from './pages/Login.tsx';
import Dashboard from './pages/Dashboard.tsx';
import Renewals from './pages/Renewals.tsx';
import { SalesList, NewSale, SaleDetail } from './pages/Sales.tsx';
import { CustomersList, CustomerDetail } from './pages/Customers.tsx';
import Money from './pages/Money.tsx';
import Products from './pages/Products.tsx';
import Setup from './pages/Setup.tsx';
import Activity from './pages/Activity.tsx';
import Receipt from './pages/Receipt.tsx';
import Funds from './pages/Funds.tsx';
import Reports from './pages/Reports.tsx';

const NAV = [
  ['/', 'Dashboard'],
  ['/renewals', 'Renewals'],
  ['/sales', 'Sales'],
  ['/customers', 'Customers'],
  ['/money', 'Money'],
  ['/funds', 'Funds'],
  ['/reports', 'Reports'],
  ['/products', 'Products'],
  ['/setup', 'Setup'],
  ['/activity', 'Activity log'],
] as const;

function Shell() {
  const [me, setMe] = useState<{ data: { email: string; role: string; today: string } | null; error: string | null; out: boolean; loading: boolean }>({ data: null, error: null, out: false, loading: true });
  const check = useCallback(() => {
    api('/me')
      .then((data) => setMe({ data, error: null, out: false, loading: false }))
      .catch((e: ApiError) => setMe({ data: null, error: e.message, out: e.status === 401, loading: false }));
  }, []);
  useEffect(check, [check]);
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  const signOut = async () => {
    await api('/auth/logout', { body: {} }).catch(() => {});
    setMe({ data: null, error: null, out: true, loading: false });
  };
  if (me.loading) return <div className="p-6 text-sm text-slate-500">Loading…</div>;
  if (me.out) return <Login onSignedIn={check} />;
  if (loc.pathname.startsWith('/receipt/')) return <Routes><Route path="/receipt/:id" element={<Receipt />} /></Routes>;
  if (me.error) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <div className="max-w-md rounded-xl border border-rose-200 bg-white p-6 text-center shadow-sm">
          <img src="/logo-side.png" alt="Toolzify" className="mx-auto mb-2 h-24" />
          <p className="text-sm text-rose-700">{me.error}</p>
        </div>
      </div>
    );
  }
  return (
    <div className="min-h-screen md:flex">
      <aside className={`no-print fixed inset-y-0 left-0 z-40 w-60 transform border-r border-slate-200 bg-white transition md:static md:translate-x-0 ${open ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="flex items-center gap-2 px-4 py-4">
          <img src="/icon.png" alt="" className="h-9 w-9 rounded-lg" />
          <div>
            <div className="text-sm font-semibold text-slate-900">Toolzify</div>
            <div className="text-xs text-slate-500">Business OS</div>
          </div>
        </div>
        <nav className="px-2">
          {NAV.map(([to, label]) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              onClick={() => setOpen(false)}
              className={({ isActive }) => `block rounded-lg px-3 py-2 text-sm ${isActive ? 'bg-violet-50 font-medium text-violet-800' : 'text-slate-700 hover:bg-slate-50'}`}
            >
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="absolute bottom-0 w-full border-t border-slate-100 px-4 py-3 text-xs text-slate-500">
          <div className="truncate">{me.data?.email}</div>
          <button onClick={signOut} className="mt-1 font-medium text-violet-700 hover:underline">Sign out</button>
        </div>
      </aside>
      {open && <div className="fixed inset-0 z-30 bg-slate-900/30 md:hidden" onClick={() => setOpen(false)} />}
      <main className="min-w-0 flex-1">
        <div className="no-print flex items-center gap-3 border-b border-slate-200 bg-white px-4 py-3 md:hidden">
          <button onClick={() => setOpen(true)} className="rounded-lg border border-slate-300 px-2 py-1 text-sm" aria-label="Menu">
            ☰
          </button>
          <img src="/icon.png" alt="" className="h-7 w-7 rounded-md" />
          <span className="text-sm font-semibold">Toolzify ERP</span>
        </div>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/renewals" element={<Renewals />} />
          <Route path="/sales" element={<SalesList />} />
          <Route path="/sales/new" element={<NewSale />} />
          <Route path="/sales/:id" element={<SaleDetail />} />
          <Route path="/customers" element={<CustomersList />} />
          <Route path="/customers/:id" element={<CustomerDetail />} />
          <Route path="/money" element={<Money />} />
          <Route path="/funds" element={<Funds />} />
          <Route path="/reports" element={<Reports />} />
          <Route path="/products" element={<Products />} />
          <Route path="/setup" element={<Setup />} />
          <Route path="/activity" element={<Activity />} />
          <Route path="*" element={<div className="p-6 text-sm text-slate-600">Page not found.</div>} />
        </Routes>
      </main>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <Shell />
    </BrowserRouter>
  </StrictMode>,
);
