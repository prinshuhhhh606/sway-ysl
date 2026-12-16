import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  BadgeCheck,
  Bell,
  BellRing,
  Bookmark,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  FileText,
  Handshake,
  Heart,
  Home,
  LogOut,
  MapPin,
  Menu,
  MessageSquare,
  MessagesSquare,
  Search,
  Settings,
  ShieldAlert,
  ShoppingBag,
  Star,
  Store,
  Truck,
  User as UserIcon,
  X,
} from 'lucide-react';
import { authApi } from '../api/auth.api';
import { deliveryApi } from '../api/delivery.api';
import { marketplaceApi } from '../api/marketplace.api';
import { sellerApi } from '../api/seller.api';
import { useWishlist } from '../context/WishlistContext';
import { prefetchRoute } from '../utils/routeLoaders';
import { useAuth } from '../context/AuthContext';
import { isApprovedRiderUser, isApprovedSellerUser } from '../types/auth.types';
import { SellerSocketProvider, useSellerSocket } from '../context/SellerSocketContext';
import { SwayyslLogo } from '../components/common/SwayyslLogo';
import { ThemeToggleButton } from '../components/common/ThemeToggle';
import { RoleSwitcher } from '../components/common/RoleSwitcher';
import { resolveMediaUrl } from '../utils/mediaUrl';
import { CustomerToastProvider } from '../components/customer/CustomerUi';
import { FloatingVoiceAssistant } from '../components/customer/FloatingVoiceAssistant';

interface NavGroup {
  heading?: string;
  items: Array<{
    to: string;
    label: string;
    icon: typeof Home;
    end?: boolean;
    badge?: number;
    badgeTone?: 'mint' | 'orange' | 'neutral';
  }>;
}

function CustomerShell() {
  const { user, logout } = useAuth();
  const { unreadMessages, unreadNotifications } = useSellerSocket();
  const { wishlistCount } = useWishlist();
  const navigate = useNavigate();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [globalQuery, setGlobalQuery] = useState('');

  const profileMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!user?.id || typeof window === 'undefined') return;
    const conn = (navigator as unknown as { connection?: { saveData?: boolean; effectiveType?: string } })
      .connection;
    if (conn?.saveData || conn?.effectiveType === '2g' || conn?.effectiveType === 'slow-2g') {
      return;
    }

    const hubRoutes = [
      '/buyer',
      '/buyer/messages',
      '/buyer/orders',
      '/buyer/delivery',
      '/buyer/offers',
      '/buyer/wishlist',
      '/buyer/deals',
      '/buyer/notifications',
      '/buyer/saved-searches',
      '/buyer/price-alerts',
      '/buyer/recently-viewed',
      '/buyer/addresses',
      '/buyer/disputes',
      '/buyer/reviews',
      '/buyer/settings',
    ];

    // Stagger JS chunk preloading immediately, then silently warm core Customer Hub API cache.
    const timers: number[] = [];
    hubRoutes.forEach((route, idx) => {
      timers.push(window.setTimeout(() => prefetchRoute(route), idx * 45));
    });

    const city = user?.preferredLocation?.city || user?.location?.city || undefined;
    timers.push(
      window.setTimeout(() => {
        void Promise.allSettled([
          authApi.getBuyerDashboard({ full: true, city }),
          sellerApi.getBuyerOrders(),
          sellerApi.getBuyerOffers(),
          deliveryApi.getMyDeliveryRequests(),
          deliveryApi.getMyBookings(),
          marketplaceApi.getWishlist(),
        ]);
      }, 220)
    );

    return () => {
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [user?.id, user?.preferredLocation?.city, user?.location?.city]);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(e.target as Node)) {
        setProfileMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const handleHeaderSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = globalQuery.trim();
    if (!q) {
      navigate('/');
      return;
    }
    navigate(`/?q=${encodeURIComponent(q)}`);
  };

  const navGroups: NavGroup[] = [
    {
      items: [
        { to: '/buyer', label: 'Dashboard', icon: Home, end: true },
        {
          to: '/buyer/wishlist',
          label: 'Wishlist',
          icon: Heart,
          badge: wishlistCount,
          badgeTone: 'neutral',
        },
        { to: '/buyer/saved-searches', label: 'Saved Searches', icon: Bookmark },
        { to: '/buyer/price-alerts', label: 'Price Alerts', icon: BellRing },
        { to: '/buyer/recently-viewed', label: 'Recently Viewed', icon: Clock },
      ],
    },
    {
      heading: 'Communication',
      items: [
        {
          to: '/buyer/messages',
          label: 'Messages',
          icon: MessageSquare,
          badge: unreadMessages,
          badgeTone: 'mint',
        },
        { to: '/buyer/seller-chats', label: 'My Seller Chats', icon: MessagesSquare },
        { to: '/buyer/offers', label: 'Price Offers', icon: Handshake },
        { to: '/buyer/deals', label: 'Direct Deals', icon: Handshake },
      ],
    },
    {
      heading: 'Transactions',
      items: [
        { to: '/buyer/orders', label: 'My Orders', icon: ShoppingBag },
        { to: '/buyer/delivery', label: 'Deliveries & Tracking', icon: Truck },
        { to: '/buyer/invoices', label: 'Invoices', icon: FileText },
      ],
    },
    {
      heading: 'Account & Support',
      items: [
        {
          to: '/buyer/notifications',
          label: 'Notifications',
          icon: Bell,
          badge: unreadNotifications,
          badgeTone: 'orange',
        },
        { to: '/buyer/disputes', label: 'Disputes & Tickets', icon: ShieldAlert },
        { to: '/buyer/reviews', label: 'My Reviews', icon: Star },
        { to: '/buyer/addresses', label: 'Saved Addresses', icon: MapPin },
        { to: '/buyer/settings', label: 'Account Settings', icon: Settings },
      ],
    },
    {
      heading: 'Seller Tools',
      items: [
        ...(!isApprovedSellerUser(user)
          ? [{ to: '/buyer/become-seller', label: 'Become a Seller', icon: Store }]
          : []),
        isApprovedRiderUser(user)
          ? { to: '/rider', label: 'Delivery Partner Panel', icon: Truck }
          : {
              to: '/rider/register',
              label:
                user?.riderStatus === 'PENDING'
                  ? 'Rider Approval Pending'
                  : 'Become Delivery Partner',
              icon: Truck,
            },
      ],
    },
  ];

  const badgeStyle = (tone?: 'mint' | 'orange' | 'neutral') => {
    if (tone === 'orange') return 'bg-[var(--color-primary)] text-[var(--color-primary-text)]';
    if (tone === 'mint') return 'bg-[var(--color-surface-soft)] text-[var(--color-primary)] border border-[var(--color-border)]';
    return 'bg-[var(--color-surface-soft)] text-[var(--color-text-muted)] border border-[var(--color-border)]';
  };

  const renderSidebarNav = (isCollapsed: boolean, onNavigate?: () => void) => (
    <div className="flex flex-1 flex-col overflow-hidden">
      <nav aria-label="Customer Hub navigation" className="mt-2 flex-1 space-y-3 overflow-y-auto px-3 pb-4">
        {navGroups.map((group, idx) => (
          <div
            key={group.heading || idx}
            className={idx > 0 ? 'border-t border-[var(--color-border)] pt-3' : undefined}
          >
            {!isCollapsed && group.heading && (
              <p className="mb-1.5 px-3 text-[10px] font-bold uppercase tracking-wider text-[var(--color-text)]">
                {group.heading}
              </p>
            )}
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    onClick={onNavigate}
                    onMouseEnter={() => prefetchRoute(item.to)}
                    onFocus={() => prefetchRoute(item.to)}
                    title={isCollapsed ? item.label : undefined}
                    className={({ isActive }) =>
                      `group flex items-center justify-between rounded-xl px-3 py-2 text-[13px] transition-all ${
                        isActive
                          ? 'border border-[var(--color-border)] bg-[var(--color-surface-soft)] font-semibold text-[var(--color-primary)] shadow-2xs'
                          : 'font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-soft)]/55 hover:text-[var(--color-text)]'
                      }`
                    }
                  >
                    {({ isActive }) => (
                      <>
                        <span className="flex min-w-0 items-center gap-2.5">
                          <Icon
                            className={`h-[17px] w-[17px] shrink-0 ${
                              isActive
                                ? 'text-[var(--color-primary)]'
                                : 'text-[var(--color-text)] group-hover:text-[var(--color-primary)]'
                            }`}
                          />
                          {!isCollapsed && <span className="truncate">{item.label}</span>}
                        </span>
                        {!isCollapsed && item.badge ? (
                          <span
                            className={`ml-2 flex h-5 min-w-[20px] items-center justify-center rounded-full px-1.5 text-[10px] font-bold ${badgeStyle(
                              item.badgeTone
                            )}`}
                          >
                            {item.badge}
                          </span>
                        ) : null}
                      </>
                    )}
                  </NavLink>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="space-y-2 border-t border-[var(--color-border)] p-3">
        <div className="w-full">
          <RoleSwitcher
            currentPanel="buyer"
            variant="header"
            onAfterNavigate={onNavigate}
          />
        </div>

        <button
          type="button"
          onClick={handleLogout}
          title={isCollapsed ? 'Sign Out' : undefined}
          className="flex w-full items-center justify-center gap-2 rounded-full px-3 py-1.5 text-xs font-medium text-[var(--color-text-muted)] transition hover:bg-[var(--color-danger-bg)] hover:text-[var(--color-danger-text)]"
        >
          <LogOut className="h-3.5 w-3.5 shrink-0" />
          {!isCollapsed && <span>Sign Out</span>}
        </button>
      </div>
    </div>
  );

  const firstName = user?.name ? user.name.trim().split(/\s+/)[0] : 'Customer';

  return (
    <div className="customer-theme relative flex min-h-screen overflow-x-clip">
      {/* Site-Wide Ambient Pink Silk Backdrop matching Public Website */}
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
        className={`relative z-20 hidden flex-col border-r border-[var(--color-border)] bg-[color-mix(in_srgb,var(--color-sidebar)_94%,transparent)] backdrop-blur-md transition-all duration-200 lg:flex ${
          collapsed ? 'w-20' : 'w-64'
        }`}
      >
        <div className="flex items-center justify-between border-b border-[var(--color-border)]/70 px-4 py-4">
          <Link to="/" className="min-w-0">
            <SwayyslLogo variant="customer" compact={collapsed} />
          </Link>
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-muted)] transition hover:border-[var(--color-primary)] hover:text-[var(--color-primary)]"
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
        </div>

        {renderSidebarNav(collapsed)}
      </aside>

      {/* Mobile Drawer Navigation */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-black/50 backdrop-blur-2xs" onClick={() => setMobileOpen(false)} />
          <aside className="relative z-10 flex w-72 flex-col border-r border-[var(--color-border)] bg-[var(--color-sidebar)] shadow-2xl">
            <div className="flex items-center justify-between border-b border-[var(--color-border)] px-4 py-4">
              <SwayyslLogo variant="customer" />
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Close navigation menu"
                className="rounded-lg p-1.5 text-[var(--color-text-muted)] hover:bg-[var(--color-surface-soft)] hover:text-[var(--color-text)]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {renderSidebarNav(false, () => setMobileOpen(false))}
          </aside>
        </div>
      )}

      {/* Main Workspace Area */}
      <div className="relative z-10 flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b border-[var(--color-border)] bg-[color-mix(in_srgb,var(--color-surface)_90%,transparent)] px-4 py-3 backdrop-blur-md will-change-transform [transform:translateZ(0)] sm:px-6">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                aria-label="Open customer hub menu"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text)] hover:border-[var(--color-primary)] lg:hidden"
              >
                <Menu className="h-5 w-5" />
              </button>

              {/* Global Search Bar matching Website Navbar */}
              <form onSubmit={handleHeaderSearch} className="relative flex-1 max-w-xl">
                <Search className="pointer-events-none absolute top-1/2 left-4 h-4 w-4 -translate-y-1/2 text-[var(--color-text-subtle)]" />
                <input
                  type="text"
                  value={globalQuery}
                  onChange={(e) => setGlobalQuery(e.target.value)}
                  placeholder="Search for products, brands and more..."
                  aria-label="Global marketplace search"
                  className="market-input w-full rounded-full py-2 pr-4 pl-10 text-xs sm:text-[13px]"
                />
              </form>
            </div>

            <div className="flex shrink-0 items-center gap-2 sm:gap-3">
              <Link
                to="/"
                className="btn-soft hidden items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold sm:inline-flex"
              >
                <ExternalLink className="h-3.5 w-3.5 text-[var(--color-primary)]" />
                <span>Marketplace</span>
              </Link>

              <ThemeToggleButton />

              <Link
                to="/buyer/notifications"
                aria-label="Notifications shortcut"
                className="relative flex h-9 w-9 items-center justify-center rounded-full border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-muted)] transition hover:border-[var(--color-primary)] hover:text-[var(--color-primary)]"
              >
                <Bell className="h-4 w-4" />
                {unreadNotifications > 0 && (
                  <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[var(--color-primary)] px-1 text-[10px] font-bold text-[var(--color-primary-text)] shadow-xs">
                    {unreadNotifications}
                  </span>
                )}
              </Link>

              {/* Profile Pill Dropdown */}
              <div className="relative" ref={profileMenuRef}>
                <button
                  type="button"
                  onClick={() => setProfileMenuOpen((v) => !v)}
                  aria-expanded={profileMenuOpen}
                  className="inline-flex items-center gap-2.5 rounded-full border border-transparent py-1 pr-2 pl-1 text-left transition hover:border-[var(--color-border)] hover:bg-[var(--color-surface-soft)]/50"
                >
                  {user?.profileImage ? (
                    <img
                      src={resolveMediaUrl(user.profileImage)}
                      alt={user.name}
                      className="h-9 w-9 rounded-full border border-[var(--color-border)] object-cover"
                    />
                  ) : (
                    <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--color-surface-soft)] text-xs font-bold text-[var(--color-primary)]">
                      {firstName.charAt(0).toUpperCase()}
                    </span>
                  )}
                  <div className="hidden leading-tight sm:block">
                    <div className="flex items-center gap-1">
                      <span className="max-w-[100px] truncate text-xs font-bold text-[var(--color-text)]">
                        {firstName}
                      </span>
                      {user?.isVerified && (
                        <BadgeCheck className="h-3.5 w-3.5 shrink-0 text-[var(--color-primary)]" />
                      )}
                    </div>
                    <p className="text-[10px] font-medium text-[var(--color-text-muted)]">
                      {user?.isVerified ? 'Verified User' : 'Member'}
                    </p>
                  </div>
                  <ChevronDown className="h-3.5 w-3.5 text-[var(--color-text-subtle)]" />
                </button>

                {profileMenuOpen && (
                  <div className="market-card absolute right-0 z-50 mt-2 w-56 p-1.5 text-xs">
                    <div className="mb-1 border-b border-[var(--color-border)] px-3 py-2">
                      <p className="truncate font-bold text-[var(--color-text)]">{user?.name}</p>
                      <p className="truncate text-[11px] text-[var(--color-text-muted)]">{user?.email}</p>
                    </div>
                    <Link
                      to="/buyer/settings"
                      onClick={() => setProfileMenuOpen(false)}
                      className="flex items-center gap-2 rounded-xl px-3 py-2 font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-soft)]"
                    >
                      <UserIcon className="h-3.5 w-3.5 text-[var(--color-primary)]" /> Account Settings
                    </Link>
                    <Link
                      to="/buyer/addresses"
                      onClick={() => setProfileMenuOpen(false)}
                      className="flex items-center gap-2 rounded-xl px-3 py-2 font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-soft)]"
                    >
                      <MapPin className="h-3.5 w-3.5 text-[var(--color-primary)]" /> Saved Addresses
                    </Link>
                    <div className="my-1 border-y border-[var(--color-border)] py-1.5">
                      <RoleSwitcher
                        variant="dropdown"
                        currentPanel="buyer"
                        onAfterNavigate={() => setProfileMenuOpen(false)}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={handleLogout}
                      className="mt-1 flex w-full items-center gap-2 rounded-xl border-t border-[var(--color-border)] px-3 py-2 font-medium text-[var(--color-danger-text)] hover:bg-[var(--color-danger-bg)]"
                    >
                      <LogOut className="h-3.5 w-3.5" /> Sign Out
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1380px] flex-1 p-4 sm:p-6">
          <Outlet />
        </main>
      </div>

      <FloatingVoiceAssistant />
    </div>
  );
}

export function CustomerLayout() {
  return (
    <SellerSocketProvider conversationRole="buyer">
      <CustomerToastProvider>
        <CustomerShell />
      </CustomerToastProvider>
    </SellerSocketProvider>
  );
}
