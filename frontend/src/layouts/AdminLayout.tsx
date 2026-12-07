import { useEffect, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  Bell,
  ChevronLeft,
  Crown,
  FileCheck2,
  FileText,
  Flag,
  FolderTree,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Rocket,
  Scale,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Store,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ThemeToggleButton } from '../components/common/ThemeToggle';
import { adminEnterpriseApi } from '../api/adminEnterprise.api';

interface AdminNavItem {
  section: string;
  label: string;
  icon: typeof LayoutDashboard;
  perm?: string;
}

const ADMIN_NAV_ITEMS: AdminNavItem[] = [
  { section: 'overview', label: 'Overview & Analytics', icon: LayoutDashboard },
  { section: 'customers', label: 'Customers Directory', icon: Users, perm: 'MANAGE_USERS' },
  { section: 'sellers', label: 'Sellers & KYC Verification', icon: Store, perm: 'VERIFY_SELLERS' },
  { section: 'moderation', label: 'Products & Moderation', icon: FileCheck2, perm: 'MODERATE_LISTINGS' },
  { section: 'catalog', label: 'Categories & Rules', icon: FolderTree, perm: 'MANAGE_CATEGORIES' },
  { section: 'finance', label: 'Orders, Payments & Refunds', icon: Wallet, perm: 'MANAGE_ORDERS_REFUNDS' },
  { section: 'disputes', label: 'Disputes & Resolutions', icon: Scale, perm: 'MANAGE_DISPUTES' },
  { section: 'monitoring', label: 'Reports, Chats & Reviews', icon: Flag, perm: 'MANAGE_REPORTS' },
  { section: 'plans', label: 'Promotions, Coupons & Ads', icon: Rocket, perm: 'MANAGE_FEATURED_ADS' },
  { section: 'tickets', label: 'Support Desk', icon: MessageSquare, perm: 'MANAGE_SUPPORT' },
  { section: 'cms', label: 'CMS & Content Pages', icon: FileText, perm: 'MANAGE_CMS' },
  { section: 'settings', label: 'System Settings', icon: Settings, perm: 'MANAGE_USERS' },
];

export function AdminLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [roleMeta, setRoleMeta] = useState<{ roleTitle: string; permissions: string[]; isReadOnly: boolean }>({
    roleTitle: user?.role === 'SUPER_ADMIN' ? 'Super Admin' : 'Admin',
    permissions: ['ALL'],
    isReadOnly: false,
  });

  useEffect(() => {
    adminEnterpriseApi
      .getPermissions()
      .then((res) => setRoleMeta(res.data.data))
      .catch(() => {});
  }, []);

  const currentSection = new URLSearchParams(location.search).get('section') || 'overview';
  const visibleItems = ADMIN_NAV_ITEMS.filter((item) => {
    if (!item.perm || roleMeta.permissions.includes('ALL') || roleMeta.permissions.length === 0) return true;
    if (roleMeta.permissions.includes('READ_ONLY')) return true;
    return roleMeta.permissions.includes(item.perm);
  });

  const handleLogout = async () => {
    await logout();
    navigate('/admin/login');
  };

  const renderLinks = (isCollapsed: boolean, closeMobile?: () => void) => (
    <nav className="flex-1 space-y-1 overflow-y-auto p-3 text-xs">
      {visibleItems.map((item) => {
        const Icon = item.icon;
        const active = currentSection === item.section;
        return (
          <Link
            key={item.section}
            to={`/admin?section=${item.section}`}
            onClick={closeMobile}
            title={isCollapsed ? item.label : undefined}
            className={`flex items-center gap-2.5 rounded-xl px-3 py-2.5 font-semibold transition ${
              active
                ? 'bg-[var(--color-surface-soft)] text-[var(--color-primary)] shadow-xs'
                : 'text-[var(--color-text-muted)] hover:bg-[var(--color-surface-soft)]/60 hover:text-[var(--color-text)]'
            }`}
          >
            <Icon className="h-4 w-4 shrink-0" />
            {!isCollapsed && <span className="truncate">{item.label}</span>}
          </Link>
        );
      })}

      {user?.role === 'SUPER_ADMIN' && (
        <Link
          to="/super-admin"
          onClick={closeMobile}
          title={isCollapsed ? 'Super Admin Console' : undefined}
          className="mt-3 flex items-center gap-2.5 rounded-xl border border-[var(--color-border)] px-3 py-2.5 font-bold text-[var(--color-primary)] hover:bg-[var(--color-surface-soft)]"
        >
          <Crown className="h-4 w-4 shrink-0" />
          {!isCollapsed && <span>Super Admin Governance</span>}
        </Link>
      )}
    </nav>
  );

  return (
    <div className="flex min-h-screen bg-[var(--color-bg)] text-[var(--color-text)] transition-colors duration-200">
      {/* Desktop Collapsible Enterprise Sidebar */}
      <aside
        className={`hidden flex-col border-r border-[var(--color-border)] bg-[var(--color-sidebar)] transition-all duration-200 md:flex ${
          collapsed ? 'w-20' : 'w-64'
        }`}
      >
        <div className="flex items-center justify-between border-b border-[var(--color-border)] px-4 py-4">
          <Link to="/admin" className="flex min-w-0 items-center gap-2">
            <ShieldCheck className="h-6 w-6 shrink-0 text-[var(--color-primary)]" />
            {!collapsed && (
              <div className="min-w-0">
                <span className="font-serif-display block truncate text-base font-bold">
                  SWAYYSL Admin
                </span>
                <span className="block truncate text-[10px] font-semibold text-[var(--color-text-subtle)]">
                  {roleMeta.roleTitle}
                </span>
              </div>
            )}
          </Link>
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label="Toggle admin sidebar"
            className="rounded-lg border border-[var(--color-border)] p-1.5 text-[var(--color-text-muted)] hover:bg-[var(--color-surface-soft)]"
          >
            <ChevronLeft className={`h-4 w-4 transition-transform ${collapsed ? 'rotate-180' : ''}`} />
          </button>
        </div>

        {renderLinks(collapsed)}

        <div className="border-t border-[var(--color-border)] p-3.5 text-xs">
          {!collapsed && (
            <>
              <p className="truncate font-bold">{user?.name}</p>
              <p className="truncate text-[var(--color-text-muted)]">{user?.email}</p>
            </>
          )}
          <button
            type="button"
            onClick={handleLogout}
            className="btn-soft mt-2.5 flex w-full items-center justify-center gap-2 rounded-full px-3 py-2 text-xs font-semibold"
          >
            <LogOut className="h-4 w-4 shrink-0" />
            {!collapsed && <span>Logout</span>}
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div className="fixed inset-0 bg-black/50" onClick={() => setMobileOpen(false)} />
          <aside className="relative z-10 flex w-72 max-w-[85vw] flex-col bg-[var(--color-surface)] shadow-2xl">
            <div className="flex items-center justify-between border-b border-[var(--color-border)] px-4 py-4">
              <span className="font-serif-display text-lg font-bold">SWAYYSL Admin</span>
              <button type="button" onClick={() => setMobileOpen(false)} aria-label="Close drawer">
                <X className="h-5 w-5" />
              </button>
            </div>
            {renderLinks(false, () => setMobileOpen(false))}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-[var(--color-border)] bg-[var(--color-surface)]/98 px-4 py-3.5 will-change-transform [transform:translateZ(0)] sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open admin menu"
              className="rounded-lg border border-[var(--color-border)] p-2 md:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div>
              <h1 className="font-serif-display text-lg font-bold sm:text-xl">
                Enterprise Moderation &amp; Commerce Console
              </h1>
              <p className="text-[11px] text-[var(--color-text-muted)]">
                Role: {roleMeta.roleTitle} {roleMeta.isReadOnly ? '· Read-Only Mode' : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 text-xs">
            <Link to="/admin?section=overview" className="btn-soft hidden items-center gap-1.5 rounded-full px-3 py-1.5 font-semibold sm:inline-flex">
              <BarChart3 className="h-3.5 w-3.5" /> Analytics
            </Link>
            <Link to="/admin?section=monitoring" className="btn-soft hidden items-center gap-1.5 rounded-full px-3 py-1.5 font-semibold sm:inline-flex">
              <Bell className="h-3.5 w-3.5" /> Trust Queue
            </Link>
            <Link to="/admin?section=finance" className="btn-soft hidden items-center gap-1.5 rounded-full px-3 py-1.5 font-semibold sm:inline-flex">
              <ShoppingBag className="h-3.5 w-3.5" /> Orders
            </Link>
            <ThemeToggleButton />
            <Link to="/" className="font-bold text-[var(--color-primary)] hover:underline">
              Public Site
            </Link>
          </div>
        </header>
        <main className="flex-1 p-4 sm:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
