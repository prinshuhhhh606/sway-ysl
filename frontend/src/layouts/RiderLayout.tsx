import { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  Bike,
  ClipboardList,
  ExternalLink,
  LogOut,
  Menu,
  ShoppingBag,
  UserPlus,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { SellerSocketProvider } from '../context/SellerSocketContext';
import { SwayyslLogo } from '../components/common/SwayyslLogo';

function RiderShell() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleLogout = async () => {
    await logout();
    navigate('/rider/login');
  };

  const navItems = [
    { to: '/rider', label: 'Rider Dispatch & Earnings', icon: Bike, end: true },
    { to: '/rider/vehicle', label: 'Vehicle & KYC Profile', icon: UserPlus },
    { to: '/buyer/delivery', label: 'Customer Deliveries', icon: ClipboardList },
    { to: '/buyer', label: 'Buyer Hub', icon: ShoppingBag },
  ];

  const renderLinks = (onClickItem?: () => void) => (
    <nav className="mt-5 flex-1 space-y-1 px-3">
      {navItems.map((item) => {
        const Icon = item.icon;
        return (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            onClick={onClickItem}
            className={({ isActive }) =>
              `flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-xs font-bold transition ${
                isActive
                  ? 'bg-orange-600 text-white shadow-sm'
                  : 'text-slate-300 hover:bg-white/10 hover:text-white'
              }`
            }
          >
            <Icon className="h-4 w-4 shrink-0" />
            <span>{item.label}</span>
          </NavLink>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen bg-[#FAF8F5] text-slate-900 lg:flex">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col bg-zinc-950 text-white lg:flex">
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <Link to="/" className="flex items-center gap-2">
            <SwayyslLogo />
          </Link>
          <span className="rounded-full bg-orange-500/20 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-orange-300">
            Rider
          </span>
        </div>

        <div className="border-b border-white/10 px-5 py-3 text-xs">
          <p className="truncate font-bold text-white">{user?.name || 'Delivery Partner'}</p>
          <p className="truncate text-[11px] text-slate-400">{user?.email}</p>
        </div>

        {renderLinks()}

        <div className="border-t border-white/10 p-3 space-y-1">
          <Link
            to="/"
            className="flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-300 hover:bg-white/10 hover:text-white"
          >
            <ExternalLink className="h-3.5 w-3.5" /> Marketplace Home
          </Link>
          <button
            type="button"
            onClick={handleLogout}
            className="flex w-full items-center gap-2 rounded-xl px-3.5 py-2 text-left text-xs font-semibold text-rose-300 hover:bg-white/10"
          >
            <LogOut className="h-3.5 w-3.5" /> Sign Out
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-black/60" onClick={() => setMobileOpen(false)} />
          <div className="relative z-10 flex w-64 flex-col bg-zinc-950 text-white">
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-4">
              <SwayyslLogo />
              <button type="button" onClick={() => setMobileOpen(false)} className="text-slate-300">
                <X className="h-5 w-5" />
              </button>
            </div>
            {renderLinks(() => setMobileOpen(false))}
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-slate-200 bg-white/90 px-4 py-3 backdrop-blur-md lg:hidden">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-xl border border-slate-200 p-2 text-slate-700"
            >
              <Menu className="h-4 w-4" />
            </button>
            <span className="text-sm font-extrabold text-slate-900">SWAYYSL Rider Portal</span>
          </div>
          <Link to="/rider/vehicle" className="text-xs font-bold text-orange-600">
            Vehicle KYC
          </Link>
        </header>
        <main className="mx-auto w-full max-w-6xl flex-1 p-4 sm:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

export function RiderLayout() {
  return (
    <SellerSocketProvider conversationRole="buyer">
      <RiderShell />
    </SellerSocketProvider>
  );
}
