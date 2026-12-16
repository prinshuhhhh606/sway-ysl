import { useEffect, useMemo, useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  Bell,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Handshake,
  HelpCircle,
  LayoutDashboard,
  Lock,
  LogOut,
  Megaphone,
  Menu,
  MessageSquare,
  Package,
  PlusCircle,
  Rocket,
  Settings,
  ShoppingBag,
  Sparkles,
  Star,
  Store,
  Truck,
  User as UserIcon,
  Users,
  UserCheck,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { SellerSocketProvider, useSellerSocket } from '../context/SellerSocketContext';
import { sellerApi } from '../api/seller.api';
import { deliveryApi } from '../api/delivery.api';
import { SwayyslLogo } from '../components/common/SwayyslLogo';
import { RoleSwitcher } from '../components/common/RoleSwitcher';
import { ThemeToggleButton } from '../components/common/ThemeToggle';
import { resolveMediaUrl } from '../utils/mediaUrl';
import { prefetchRoute } from '../utils/routeLoaders';
import type { SellerProfile } from '../types/seller.types';

const SELLER_PROFILE_SNAP_PREFIX = 'swayysl_seller_profile_snap_v1_';

function readSellerProfileSnapshot(userId?: string): SellerProfile | null {
  if (typeof window === 'undefined' || !userId) return null;
  try {
    const raw = window.sessionStorage.getItem(`${SELLER_PROFILE_SNAP_PREFIX}${userId}`);
    return raw ? (JSON.parse(raw) as SellerProfile) : null;
  } catch {
    return null;
  }
}

function writeSellerProfileSnapshot(userId: string | undefined, profile: SellerProfile) {
  if (typeof window === 'undefined' || !userId) return;
  try {
    window.sessionStorage.setItem(`${SELLER_PROFILE_SNAP_PREFIX}${userId}`, JSON.stringify(profile));
  } catch {
    // Ignore storage quota issues
  }
}

function SellerShell() {
  const { user, logout } = useAuth();
  const { unreadMessages, unreadNotifications, connected } = useSellerSocket();
  const navigate = useNavigate();

  const initialProfile = useMemo(() => readSellerProfileSnapshot(user?.id), [user?.id]);
  const [collapsed, setCollapsed] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [sellerProfile, setSellerProfile] = useState<SellerProfile | null>(() => initialProfile);

  useEffect(() => {
    sellerApi
      .getProfile()
      .then((res) => {
        const profile = res.data.data.seller;
        setSellerProfile(profile);
        writeSellerProfileSnapshot(user?.id, profile);
      })
      .catch(() => {});

    const sellerRoutes = [
      '/seller',
      '/seller/deliveries',
      '/seller/orders',
      '/seller/listings',
      '/seller/messages',
      '/seller/offers',
      '/seller/deals',
      '/seller/post-ad',
      '/seller/payments',
      '/seller/leads',
    ];
    const timers: number[] = [];
    sellerRoutes.forEach((route, idx) => {
      timers.push(window.setTimeout(() => prefetchRoute(route), idx * 45));
    });
    timers.push(
      window.setTimeout(() => {
        void Promise.allSettled([
          sellerApi.getDashboard(),
          deliveryApi.getSellerDeliveryDashboard({ tab: 'AWAITING_ASSIGNMENT', page: 1, limit: 12 }),
        ]);
      }, 180)
    );
    return () => {
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [user?.id]);

  const isSellerApproved =
    sellerProfile === null
      ? true
      : Boolean(
          sellerProfile.approvalStatus === 'APPROVED' && sellerProfile.isActive !== false
        );
  const approvalLabel = sellerProfile?.approvalStatus || 'PENDING';

  const handleLogout = async () => {
    await logout();
    navigate('/seller/login');
  };

  const navItems = [
    { to: '/seller', label: 'Dashboard', icon: LayoutDashboard, end: true },
    { to: '/seller/post-ad', label: 'Post New Ad', icon: PlusCircle, restricted: true },
    { to: '/seller/listings', label: 'My Listings', icon: Package, restricted: true },
    { to: '/seller/offers', label: 'Offers & Reservations', icon: Handshake, restricted: true },
    { to: '/seller/deals', label: 'Direct Deals', icon: Handshake, restricted: true },
    { to: '/seller/leads', label: 'Buyer Leads', icon: UserCheck, restricted: true },
    { to: '/seller/messages', label: 'Messages', icon: MessageSquare, badge: unreadMessages, restricted: true },
    { to: '/seller/orders', label: 'Orders', icon: ShoppingBag, restricted: true },
    { to: '/seller/deliveries', label: 'Pickup & Deliveries', icon: Truck, restricted: true },
    { to: '/seller/payments', label: 'Payments & Earnings', icon: Wallet, restricted: true },
    { to: '/seller/promotions', label: 'Promote Listings', icon: Rocket, restricted: true },
    { to: '/seller/marketing', label: 'Marketing & QR', icon: Megaphone, restricted: true },
    { to: '/seller/store', label: 'Public Store', icon: Store, restricted: true },
    { to: '/seller/reviews', label: 'Reviews', icon: Star, restricted: true },
    { to: '/seller/ai-assistant', label: 'AI Assistant', icon: Sparkles, restricted: true },
    { to: '/seller/team', label: 'Team & Business', icon: Users, restricted: true },
    { to: '/seller/analytics', label: 'Analytics', icon: BarChart3, restricted: true },
    { to: '/seller/notifications', label: 'Notifications', icon: Bell, badge: unreadNotifications },
    { to: '/seller/profile', label: 'Seller Profile', icon: UserIcon },
    { to: '/seller/settings', label: 'Settings', icon: Settings },
    { to: '/seller/support', label: 'Help & Support', icon: HelpCircle },
  ];

  const renderSidebarLinks = (isCollapsed: boolean, closeDrawer?: () => void) => (
    <nav className="mt-6 flex-1 space-y-1 overflow-y-auto px-3">
      {navItems.map((item) => {
        const Icon = item.icon;
        const locked = Boolean(item.restricted && !isSellerApproved);
        if (locked) {
          return (
            <div
              key={item.to}
              title="Unlocks after Admin seller approval"
              className="flex cursor-not-allowed items-center justify-between rounded-xl px-3 py-2.5 text-sm font-medium text-slate-400 opacity-75"
            >
              <span className="flex items-center gap-3 min-w-0">
                <Icon className="h-[18px] w-[18px] shrink-0" />
                {!isCollapsed && <span className="truncate">{item.label}</span>}
              </span>
              {!isCollapsed && <Lock className="h-3.5 w-3.5 shrink-0 text-slate-400" />}
            </div>
          );
        }
        return (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            onClick={closeDrawer}
            onMouseEnter={() => prefetchRoute(item.to)}
            onFocus={() => prefetchRoute(item.to)}
            title={isCollapsed ? item.label : undefined}
            className={({ isActive }) =>
              `group flex items-center justify-between rounded-xl px-3 py-2.5 text-sm font-medium transition-all ${
                isActive
                  ? 'border border-[var(--color-border)] bg-[var(--color-surface-soft)] font-semibold text-[var(--color-primary)] shadow-2xs'
                  : 'text-[var(--color-text)] hover:bg-[var(--color-surface-soft)]/60 hover:text-[var(--color-text)]'
              }`
            }
          >
            <span className="flex items-center gap-3 min-w-0">
              <Icon className="h-[18px] w-[18px] shrink-0" />
              {!isCollapsed && <span className="truncate">{item.label}</span>}
            </span>
            {!isCollapsed && item.badge ? (
              <span className="ml-2 rounded-full bg-orange-500 px-2 py-0.5 text-[11px] font-bold text-white">
                {item.badge}
              </span>
            ) : null}
          </NavLink>
        );
      })}

      {!isCollapsed && (
        <div className="mt-2 border-t border-slate-100 pt-2">
          <RoleSwitcher
            currentPanel="seller"
            variant="dropdown"
            onAfterNavigate={closeDrawer}
          />
        </div>
      )}

      <button
        type="button"
        onClick={handleLogout}
        title={isCollapsed ? 'Logout' : undefined}
        className="mt-2 flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-red-600 transition hover:bg-red-50"
      >
        <LogOut className="h-[18px] w-[18px] shrink-0" />
        {!isCollapsed && <span>Logout</span>}
      </button>
    </nav>
  );

  return (
    <div className="seller-theme relative flex min-h-screen overflow-x-clip">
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

      {/* Desktop Collapsible Sidebar */}
      <aside
        className={`relative z-20 hidden flex-col border-r border-[var(--color-border)] bg-[color-mix(in_srgb,var(--color-sidebar)_94%,transparent)] backdrop-blur-md transition-all duration-200 md:flex ${
          collapsed ? 'w-20' : 'w-64'
        }`}
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-4">
          <Link to="/seller" className="min-w-0">
            <SwayyslLogo variant="seller" compact={collapsed} />
          </Link>
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50 hover:text-gray-900"
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
        </div>

        {renderSidebarLinks(collapsed)}

        <div className="border-t border-slate-100 p-3.5">
          <div className={`flex items-center gap-2.5 ${collapsed ? 'justify-center' : ''}`}>
            {user?.profileImage ? (
              <img
                src={resolveMediaUrl(user.profileImage)}
                alt={user.name}
                className="h-9 w-9 shrink-0 rounded-full border border-slate-200 object-cover"
              />
            ) : (
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-orange-100 text-xs font-bold text-orange-700">
                {user?.name?.slice(0, 2).toUpperCase() || 'SW'}
              </div>
            )}
            {!collapsed && (
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-bold text-gray-900">{user?.name}</p>
                <p className="truncate text-[11px] text-slate-500">{user?.email}</p>
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* Mobile Drawer Overlay */}
      {mobileDrawerOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs"
            onClick={() => setMobileDrawerOpen(false)}
          />
          <aside className="relative z-10 flex w-72 max-w-[85vw] flex-col border-r border-[var(--color-border)] bg-[var(--color-sidebar)] shadow-2xl">
            <div className="flex items-center justify-between border-b border-[var(--color-border)] px-4 py-4">
              <SwayyslLogo variant="seller" />
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(false)}
                aria-label="Close navigation menu"
                className="rounded-lg p-1.5 text-[var(--color-text-muted)] hover:bg-[var(--color-surface-soft)]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {renderSidebarLinks(false, () => setMobileDrawerOpen(false))}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="relative z-10 flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-[var(--color-border)] bg-[color-mix(in_srgb,var(--color-surface)_92%,transparent)] px-4 py-3.5 backdrop-blur-md will-change-transform [transform:translateZ(0)] sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              aria-label="Open menu"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-gray-700 hover:bg-slate-50 md:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div>
              <h1 className="text-base font-bold text-gray-900 sm:text-lg">SWAYYSL Seller Studio</h1>
              <div className="flex items-center gap-2 text-[11px] text-slate-500">
                <span
                  className={`inline-block h-2 w-2 rounded-full ${
                    connected ? 'bg-emerald-500' : 'bg-amber-400'
                  }`}
                />
                <span>{connected ? 'Live chat & alerts connected' : 'Connecting real-time sync...'}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <RoleSwitcher currentPanel="seller" variant="header" />

            <ThemeToggleButton />

            <Link
              to="/seller/notifications"
              aria-label="Notifications"
              className="relative flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-muted)] hover:border-orange-400 hover:text-orange-600"
            >
              <Bell className="h-4 w-4" />
              {unreadNotifications > 0 && (
                <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-orange-500 px-1 text-[10px] font-bold text-white">
                  {unreadNotifications}
                </span>
              )}
            </Link>

            <Link
              to={isSellerApproved ? '/seller/post-ad' : '/seller/profile'}
              className="seller-btn-primary inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold sm:px-4"
            >
              {isSellerApproved ? <PlusCircle className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
              <span className="hidden sm:inline">
                {isSellerApproved ? 'Post New Ad' : `Status: ${approvalLabel}`}
              </span>
            </Link>

            <Link
              to="/"
              className="seller-btn-secondary inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold"
            >
              <ExternalLink className="h-3.5 w-3.5 text-orange-600" />
              <span className="hidden sm:inline">Marketplace</span>
            </Link>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8">
          <div className="mx-auto max-w-7xl">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}

export function SellerLayout() {
  return (
    <SellerSocketProvider>
      <SellerShell />
    </SellerSocketProvider>
  );
}
