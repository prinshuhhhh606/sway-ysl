import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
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
  Plus,
  Search,
  Settings,
  ShieldAlert,
  ShoppingBag,
  Star,
  Store,
  User as UserIcon,
  X,
} from 'lucide-react';
import { authApi } from '../api/auth.api';
import { useAuth } from '../context/AuthContext';
import { SellerSocketProvider, useSellerSocket } from '../context/SellerSocketContext';
import { SwayyslLogo } from '../components/common/SwayyslLogo';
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
  const navigate = useNavigate();
  const location = useLocation();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [globalQuery, setGlobalQuery] = useState('');
  const [wishlistCount, setWishlistCount] = useState(0);

  const profileMenuRef = useRef<HTMLDivElement | null>(null);

  const refreshWishlistBadge = useCallback(async () => {
    try {
      const res = await authApi.getBuyerDashboard();
      setWishlistCount(res.data.data.summary?.favouritesCount || 0);
    } catch {
      // Non-fatal
    }
  }, []);

  useEffect(() => {
    refreshWishlistBadge();
  }, [refreshWishlistBadge, location.pathname]);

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
      ],
    },
    {
      heading: 'Transactions',
      items: [
        { to: '/buyer/orders', label: 'My Orders', icon: ShoppingBag },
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
      items: [{ to: '/seller', label: 'Seller Studio', icon: Store }],
    },
  ];

  const badgeStyle = (tone?: 'mint' | 'orange' | 'neutral') => {
    if (tone === 'orange') return 'bg-[#f97316] text-white';
    if (tone === 'mint') return 'bg-emerald-100 text-emerald-700';
    return 'bg-emerald-50 text-emerald-700';
  };

  const renderSidebarNav = (isCollapsed: boolean, onNavigate?: () => void) => (
    <div className="flex flex-1 flex-col overflow-hidden">
      <nav aria-label="Customer Hub navigation" className="mt-2 flex-1 space-y-3 overflow-y-auto px-3 pb-4">
        {navGroups.map((group, idx) => (
          <div
            key={group.heading || idx}
            className={idx > 0 ? 'border-t border-slate-100 pt-3' : undefined}
          >
            {!isCollapsed && group.heading && (
              <p className="mb-1.5 px-3 text-[10px] font-bold uppercase tracking-wider text-slate-400">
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
                    title={isCollapsed ? item.label : undefined}
                    className={({ isActive }) =>
                      `group flex items-center justify-between rounded-xl px-3 py-2 text-[13px] transition-all ${
                        isActive
                          ? 'bg-[#e6f6ee] font-semibold text-[#0b7a4b]'
                          : 'font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                      }`
                    }
                  >
                    {({ isActive }) => (
                      <>
                        <span className="flex min-w-0 items-center gap-2.5">
                          <Icon
                            className={`h-[17px] w-[17px] shrink-0 ${
                              isActive ? 'text-[#0e935b]' : 'text-slate-400 group-hover:text-slate-600'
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

      <div className="border-t border-slate-100 p-3 space-y-2">
        <Link
          to="/seller/post-ad"
          onClick={onNavigate}
          title={isCollapsed ? 'Sell Product' : undefined}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#5e4ae3] to-[#7456f1] px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:from-[#513dd4] hover:to-[#6648e6]"
        >
          <span className="flex h-5 w-5 items-center justify-center rounded-full border border-white/40 bg-white/15">
            <Plus className="h-3.5 w-3.5" />
          </span>
          {!isCollapsed && <span>Sell</span>}
        </Link>

        <button
          type="button"
          onClick={handleLogout}
          title={isCollapsed ? 'Sign Out' : undefined}
          className="flex w-full items-center justify-center gap-2 rounded-xl px-3 py-1.5 text-xs font-medium text-slate-500 transition hover:bg-red-50 hover:text-red-600"
        >
          <LogOut className="h-3.5 w-3.5 shrink-0" />
          {!isCollapsed && <span>Sign Out</span>}
        </button>
      </div>
    </div>
  );

  const firstName = user?.name ? user.name.trim().split(/\s+/)[0] : 'Customer';

  return (
    <div className="customer-theme flex min-h-screen overflow-x-clip">
      {/* Desktop Collapsible Sidebar */}
      <aside
        className={`hidden flex-col border-r border-slate-200/80 bg-white transition-all duration-200 lg:flex ${
          collapsed ? 'w-20' : 'w-64'
        }`}
      >
        <div className="flex items-center justify-between px-4 py-4">
          <Link to="/" className="min-w-0">
            <SwayyslLogo variant="customer" compact={collapsed} />
          </Link>
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-400 hover:bg-slate-50 hover:text-slate-700"
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
        </div>

        {renderSidebarNav(collapsed)}
      </aside>

      {/* Mobile Drawer Navigation */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-slate-900/50" onClick={() => setMobileOpen(false)} />
          <aside className="relative z-10 flex w-72 flex-col bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-4">
              <SwayyslLogo variant="customer" />
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Close navigation menu"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {renderSidebarNav(false, () => setMobileOpen(false))}
          </aside>
        </div>
      )}

      {/* Main Workspace Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 px-4 py-3 backdrop-blur-sm will-change-transform [transform:translateZ(0)] sm:px-6">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                aria-label="Open customer hub menu"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 lg:hidden"
              >
                <Menu className="h-5 w-5" />
              </button>

              {/* Global Search Bar matching reference header */}
              <form onSubmit={handleHeaderSearch} className="relative flex-1 max-w-xl">
                <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={globalQuery}
                  onChange={(e) => setGlobalQuery(e.target.value)}
                  placeholder="Search for products, brands and more..."
                  aria-label="Global marketplace search"
                  className="w-full rounded-xl border border-slate-200/90 bg-slate-50/90 py-2 pr-4 pl-10 text-xs text-slate-800 placeholder:text-slate-400 transition focus:border-[#109b63] focus:bg-white focus:ring-2 focus:ring-emerald-500/15 focus:outline-none sm:text-[13px]"
                />
              </form>
            </div>

            <div className="flex shrink-0 items-center gap-2.5 sm:gap-3.5">
              <Link
                to="/"
                className="customer-btn-secondary hidden items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold sm:inline-flex"
              >
                <ExternalLink className="h-3.5 w-3.5 text-[#109b63]" />
                <span>Marketplace</span>
              </Link>

              <Link
                to="/buyer/notifications"
                aria-label="Notifications shortcut"
                className="relative flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200/80 bg-white text-slate-600 hover:bg-slate-50"
              >
                <Bell className="h-4 w-4" />
                {unreadNotifications > 0 && (
                  <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#f97316] px-1 text-[10px] font-bold text-white shadow-xs">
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
                  className="inline-flex items-center gap-2.5 rounded-xl py-1 pr-1.5 pl-1 text-left transition hover:bg-slate-50"
                >
                  {user?.profileImage ? (
                    <img
                      src={resolveMediaUrl(user.profileImage)}
                      alt={user.name}
                      className="h-9 w-9 rounded-full border border-slate-200 object-cover"
                    />
                  ) : (
                    <span className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-100 text-xs font-bold text-emerald-700">
                      {firstName.charAt(0).toUpperCase()}
                    </span>
                  )}
                  <div className="hidden leading-tight sm:block">
                    <div className="flex items-center gap-1">
                      <span className="max-w-[100px] truncate text-xs font-bold text-slate-900">
                        {firstName}
                      </span>
                      {user?.isVerified && (
                        <BadgeCheck className="h-3.5 w-3.5 shrink-0 text-[#109b63]" />
                      )}
                    </div>
                    <p className="text-[10px] font-medium text-slate-500">
                      {user?.isVerified ? 'Verified User' : 'Member'}
                    </p>
                  </div>
                  <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                </button>

                {profileMenuOpen && (
                  <div className="customer-card absolute right-0 z-50 mt-2 w-56 p-1.5 text-xs">
                    <div className="mb-1 border-b border-slate-100 px-3 py-2">
                      <p className="truncate font-bold text-slate-900">{user?.name}</p>
                      <p className="truncate text-[11px] text-slate-500">{user?.email}</p>
                    </div>
                    <Link
                      to="/buyer/settings"
                      onClick={() => setProfileMenuOpen(false)}
                      className="flex items-center gap-2 rounded-lg px-3 py-2 font-medium text-slate-700 hover:bg-slate-100"
                    >
                      <UserIcon className="h-3.5 w-3.5" /> Account Settings
                    </Link>
                    <Link
                      to="/buyer/addresses"
                      onClick={() => setProfileMenuOpen(false)}
                      className="flex items-center gap-2 rounded-lg px-3 py-2 font-medium text-slate-700 hover:bg-slate-100"
                    >
                      <MapPin className="h-3.5 w-3.5" /> Saved Addresses
                    </Link>
                    <Link
                      to="/seller"
                      onClick={() => setProfileMenuOpen(false)}
                      className="flex items-center gap-2 rounded-lg px-3 py-2 font-medium text-slate-700 hover:bg-slate-100"
                    >
                      <Store className="h-3.5 w-3.5" /> Seller Studio
                    </Link>
                    <button
                      type="button"
                      onClick={handleLogout}
                      className="mt-1 flex w-full items-center gap-2 rounded-lg border-t border-slate-100 px-3 py-2 font-medium text-red-600 hover:bg-red-50"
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
