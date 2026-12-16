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
import { ThemeToggleButton } from '../components/common/ThemeToggle';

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
                  ? 'border border-[var(--color-border)] bg-[var(--color-surface-soft)] text-[var(--color-primary)] shadow-xs'
                  : 'text-[var(--color-text)] hover:bg-[var(--color-surface-soft)]/60 hover:text-[var(--color-text)]'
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
    <div className="relative min-h-screen text-[var(--color-text)] lg:flex">
      {/* Site-Wide Ambient Pink Silk Backdrop matching Website UI */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[var(--color-bg)] bg-cover bg-center will-change-transform [transform:translateZ(0)] [contain:strict]"
        style={{ backgroundImage: "url('/images/hero-bg-poster.jpg')" }}
      >
        <div
          className="absolute inset-0 opacity-85 dark:opacity-96"
          style={{
            background:
              'linear-gradient(125deg, color-mix(in srgb, var(--color-hero-from) 76%, transparent) 0%, color-mix(in srgb, var(--color-hero-via) 60%, transparent) 52%, color-mix(in srgb, var(--color-hero-to) 74%, transparent) 100%)',
          }}
        />
      </div>

      {/* Desktop Sidebar */}
      <aside className="relative z-20 hidden w-64 shrink-0 flex-col border-r border-[var(--color-border)] bg-[color-mix(in_srgb,var(--color-sidebar)_94%,transparent)] text-[var(--color-text)] backdrop-blur-md lg:flex">
        <div className="flex items-center justify-between border-b border-[var(--color-border)] px-5 py-4">
          <Link to="/" className="flex items-center gap-2">
            <SwayyslLogo variant="customer" />
          </Link>
          <div className="flex items-center gap-1.5">
            <ThemeToggleButton />
            <span className="rounded-full bg-[var(--color-surface-soft)] px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-[var(--color-primary)]">
              Rider
            </span>
          </div>
        </div>

        <div className="border-b border-[var(--color-border)] px-5 py-3 text-xs">
          <p className="truncate font-bold text-[var(--color-text)]">{user?.name || 'Delivery Partner'}</p>
          <p className="truncate text-[11px] text-[var(--color-text-muted)]">{user?.email}</p>
        </div>

        {renderLinks()}

        <div className="space-y-1 border-t border-[var(--color-border)] p-3">
          <Link
            to="/"
            className="flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold text-[var(--color-text)] hover:bg-[var(--color-surface-soft)]"
          >
            <ExternalLink className="h-3.5 w-3.5" /> Marketplace Home
          </Link>
          <button
            type="button"
            onClick={handleLogout}
            className="flex w-full items-center gap-2 rounded-xl px-3.5 py-2 text-left text-xs font-semibold text-rose-600 hover:bg-rose-50"
          >
            <LogOut className="h-3.5 w-3.5" /> Sign Out
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-black/50" onClick={() => setMobileOpen(false)} />
          <div className="relative z-10 flex w-64 flex-col border-r border-[var(--color-border)] bg-[var(--color-sidebar)] text-[var(--color-text)] shadow-2xl">
            <div className="flex items-center justify-between border-b border-[var(--color-border)] px-4 py-4">
              <SwayyslLogo variant="customer" />
              <button type="button" onClick={() => setMobileOpen(false)} className="text-[var(--color-text)]">
                <X className="h-5 w-5" />
              </button>
            </div>
            {renderLinks(() => setMobileOpen(false))}
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="relative z-10 flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-[var(--color-border)] bg-[color-mix(in_srgb,var(--color-surface)_92%,transparent)] px-4 py-3 backdrop-blur-md lg:hidden">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-xl border border-[var(--color-border)] p-2 text-[var(--color-text)]"
            >
              <Menu className="h-4 w-4" />
            </button>
            <span className="text-sm font-extrabold text-[var(--color-text)]">SWAYYSL Rider Portal</span>
          </div>
          <div className="flex items-center gap-2">
            <ThemeToggleButton />
            <Link to="/rider/vehicle" className="text-xs font-bold text-[var(--color-primary)]">
              Vehicle KYC
            </Link>
          </div>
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
