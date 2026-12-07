import { useState } from 'react';
import { Link, Outlet, useNavigate } from 'react-router-dom';
import { Activity, Crown, LogOut, Menu, Shield, Users, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ThemeToggleButton } from '../components/common/ThemeToggle';

export function SuperAdminLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleLogout = async () => {
    await logout();
    navigate('/super-admin/login');
  };

  return (
    <div className="flex min-h-screen bg-[var(--color-bg)] text-[var(--color-text)] transition-colors duration-200">
      <aside className="hidden w-64 flex-col border-r border-[var(--color-border)] bg-[var(--color-sidebar)] p-5 md:flex">
        <Link to="/super-admin" className="flex items-center gap-2.5">
          <Crown className="h-6 w-6 text-[var(--color-primary)]" />
          <span className="font-serif-display text-lg font-bold text-[var(--color-text)]">
            Super Admin
          </span>
        </Link>

        <nav className="mt-8 flex-1 space-y-1.5 text-sm">
          <Link
            to="/super-admin"
            className="flex items-center gap-2.5 rounded-xl bg-[var(--color-surface-soft)] px-3.5 py-2.5 font-semibold text-[var(--color-primary)]"
          >
            <Activity className="h-4 w-4" />
            Platform Control
          </Link>
          <Link
            to="/admin"
            className="flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 font-medium text-[var(--color-text-muted)] hover:bg-[var(--color-surface-soft)] hover:text-[var(--color-text)]"
          >
            <Shield className="h-4 w-4" />
            Admin Panel
          </Link>
          <Link
            to="/buyer"
            className="flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 font-medium text-[var(--color-text-muted)] hover:bg-[var(--color-surface-soft)] hover:text-[var(--color-text)]"
          >
            <Users className="h-4 w-4" />
            Marketplace View
          </Link>
        </nav>

        <div className="border-t border-[var(--color-border)] pt-4">
          <p className="truncate text-sm font-semibold text-[var(--color-text)]">{user?.name}</p>
          <p className="truncate text-xs text-[var(--color-text-muted)]">{user?.email}</p>
          <button
            type="button"
            onClick={handleLogout}
            className="btn-soft mt-3 flex w-full items-center justify-center gap-2 rounded-full px-3 py-2 text-xs font-semibold"
          >
            <LogOut className="h-4 w-4" />
            Logout
          </button>
        </div>
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div className="fixed inset-0 bg-slate-900/50" onClick={() => setMobileOpen(false)} />
          <aside className="relative z-10 flex w-64 flex-col bg-[var(--color-sidebar)] p-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <Link to="/super-admin" onClick={() => setMobileOpen(false)} className="flex items-center gap-2">
                <Crown className="h-5 w-5 text-[var(--color-primary)]" />
                <span className="font-serif-display text-lg font-bold text-[var(--color-text)]">
                  Super Admin
                </span>
              </Link>
              <button type="button" onClick={() => setMobileOpen(false)} className="rounded-lg p-1">
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="mt-6 flex-1 space-y-1.5 text-sm">
              <Link
                to="/super-admin"
                onClick={() => setMobileOpen(false)}
                className="flex items-center gap-2.5 rounded-xl bg-[var(--color-surface-soft)] px-3.5 py-2.5 font-semibold text-[var(--color-primary)]"
              >
                <Activity className="h-4 w-4" />
                Platform Control
              </Link>
              <Link
                to="/admin"
                onClick={() => setMobileOpen(false)}
                className="flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 font-medium text-[var(--color-text-muted)]"
              >
                <Shield className="h-4 w-4" />
                Admin Panel
              </Link>
              <Link
                to="/buyer"
                onClick={() => setMobileOpen(false)}
                className="flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 font-medium text-[var(--color-text-muted)]"
              >
                <Users className="h-4 w-4" />
                Marketplace View
              </Link>
            </nav>
            <button
              type="button"
              onClick={handleLogout}
              className="btn-soft mt-3 flex w-full items-center justify-center gap-2 rounded-full px-3 py-2 text-xs font-semibold"
            >
              <LogOut className="h-4 w-4" />
              Logout
            </button>
          </aside>
        </div>
      )}

      <div className="flex flex-1 flex-col">
        <header className="flex items-center justify-between border-b border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open Super Admin menu"
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--color-border)] md:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            <h1 className="font-serif-display text-lg font-bold text-[var(--color-text)] sm:text-xl">
              Super Admin Platform Governance
            </h1>
          </div>
          <div className="flex items-center gap-3">
            <ThemeToggleButton />
            <Link to="/admin" className="hidden text-sm font-semibold text-[var(--color-text-muted)] hover:text-[var(--color-primary)] sm:inline">
              Admin Panel
            </Link>
            <Link to="/" className="text-sm font-semibold text-[var(--color-primary)] hover:underline">
              Public Marketplace
            </Link>
          </div>
        </header>
        <main className="flex-1 p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
