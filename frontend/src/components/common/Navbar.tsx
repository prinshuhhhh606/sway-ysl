import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  BadgeCheck,
  Bell,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Compass,
  Crosshair,
  Gift,
  GitCompare,
  Heart,
  HelpCircle,
  Home,
  LayoutDashboard,
  LayoutGrid,
  LogIn,
  LogOut,
  MapPin,
  Menu,
  MessageSquare,
  Mic,
  Plus,
  Search,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Store,
  Truck,
  User as UserIcon,
  UserPlus,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { getUserRoles, hasAnyUserRole, hasUserRole, isApprovedRiderUser, isApprovedSellerUser } from '../../types/auth.types';
import { useCompare } from '../../context/CompareContext';
import { useWishlist } from '../../context/WishlistContext';
import { sellerApi } from '../../api/seller.api';
import { marketplaceApi } from '../../api/marketplace.api';
import { ThemeToggleButton } from './ThemeToggle';
import { RoleSwitcher } from './RoleSwitcher';
import { prefetchRoute } from '../../utils/routeLoaders';

const PRIMARY_NAV_CATEGORIES = [
  { label: 'Mobiles', q: 'Mobiles & Tablets' },
  { label: 'Fashion', q: 'Fashion' },
  { label: 'Electronics', q: 'Electronics' },
  { label: 'Vehicles', q: 'Vehicles' },
  { label: 'Furniture', q: 'Furniture' },
];

const SELL_MENU_ITEMS = [
  {
    title: 'Seller Hub',
    to: '/sell',
    description: 'Explore selling opportunities on SWAYYSL.',
    icon: Store,
    primary: false,
  },
  {
    title: 'Register as Seller',
    to: '/seller/register',
    description: 'Create your seller account and start selling.',
    icon: UserPlus,
    primary: true,
  },
  {
    title: 'Seller Login',
    to: '/seller/login',
    description: 'Login to your existing seller account.',
    icon: LogIn,
    primary: false,
  },
  {
    title: 'Seller Benefits & Pricing',
    to: '/sell/plans',
    description: 'Explore seller benefits and available plans.',
    icon: BadgeCheck,
    primary: false,
  },
  {
    title: 'Seller Help & Support',
    to: '/sell/help',
    description: 'Get assistance with seller onboarding and account management.',
    icon: CircleHelp,
    primary: false,
  },
  {
    title: 'Delivery Partner Login',
    to: '/rider/login',
    description: 'Sign in as a SWAYYSL rider to accept deliveries & verify OTPs.',
    icon: Truck,
    primary: false,
  },
  {
    title: 'Register as Delivery Boy',
    to: '/rider/register',
    description: 'Join with your Bike, Auto, Mini Pickup, or Cargo vehicle.',
    icon: UserPlus,
    primary: false,
  },
] as const;

const ALL_MEGA_CATEGORIES = [
  { label: 'Mobiles & Tablets', to: '/?category=Mobiles+%26+Tablets#listings-results' },
  { label: 'Electronics', to: '/?category=Electronics#listings-results' },
  { label: 'Computers & Laptops', to: '/?category=Computers+%26+Laptops#listings-results' },
  { label: 'Vehicles', to: '/?category=Vehicles#listings-results' },
  { label: 'Furniture', to: '/?category=Furniture#listings-results' },
  { label: 'Fashion', to: '/?category=Fashion#listings-results' },
  { label: 'Home Appliances', to: '/?category=Home+Appliances#listings-results' },
  { label: 'Properties', to: '/?category=Properties#listings-results' },
  { label: 'Books & Hobbies', to: '/?category=Books+%26+Hobbies#listings-results' },
  { label: 'Sports Equipment', to: '/?category=Sports+Equipment#listings-results' },
  { label: 'Jobs', to: '/?category=Jobs#listings-results' },
  { label: 'Services', to: '/?category=Services#listings-results' },
];

export function BrandBagMark({ accent = 'pink' }: { accent?: 'pink' | 'emerald' }) {
  const grad =
    accent === 'emerald'
      ? 'from-emerald-500 via-emerald-600 to-teal-700 shadow-emerald-600/30'
      : 'from-[#ff4d8d] via-[#e91e63] to-[#b0104a] shadow-[#e91e63]/30';

  return (
    <div className="relative flex h-11 w-11 shrink-0 items-center justify-center">
      {/* Glossy handle arc */}
      <span
        aria-hidden="true"
        className="absolute -top-0.5 h-3.5 w-5 rounded-t-full border-2 border-[var(--color-text)]/80 border-b-0"
      />
      <div
        className={`relative mt-1.5 flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br text-white shadow-md ${grad}`}
      >
        <span className="font-serif-display text-lg font-extrabold leading-none">S</span>
        <span
          aria-hidden="true"
          className="absolute -top-1 -right-1 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-white text-[8px] text-[#e91e63] shadow-xs"
        >
          ✦
        </span>
      </div>
    </div>
  );
}

export function Navbar() {
  const { user, isAuthenticated, logout } = useAuth();
  const { compareIds } = useCompare();
  const { wishlistCount, openWishlistPopup } = useWishlist();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();

  const [searchQuery, setSearchQuery] = useState(searchParams.get('q') || '');
  const [city, setCity] = useState(
    () => searchParams.get('city') || localStorage.getItem('swayysl_pref_city') || user?.preferredLocation?.city || 'Indore'
  );
  const [stateFilter, setStateFilter] = useState(() => localStorage.getItem('swayysl_pref_state') || '');
  const [pincodeFilter, setPincodeFilter] = useState(() => localStorage.getItem('swayysl_pref_pin') || '');
  const [radiusKm, setRadiusKm] = useState<number>(() => Number(localStorage.getItem('swayysl_pref_radius')) || 50);
  const [geoCoords, setGeoCoords] = useState<{ lat: number; lng: number } | null>(() => {
    const raw = localStorage.getItem('swayysl_pref_coords');
    return raw ? (JSON.parse(raw) as { lat: number; lng: number }) : null;
  });

  const [locationModalOpen, setLocationModalOpen] = useState(false);
  const [geoFeedback, setGeoFeedback] = useState('');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [sellMenuOpen, setSellMenuOpen] = useState(false);
  const [mobileSellOpen, setMobileSellOpen] = useState(false);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [unreadMessages, setUnreadMessages] = useState(0);

  const profileRef = useRef<HTMLDivElement>(null);
  const moreRef = useRef<HTMLDivElement>(null);
  const sellDesktopRef = useRef<HTMLDivElement>(null);
  const sellMobileRef = useRef<HTMLDivElement>(null);
  const sellDesktopTriggerRef = useRef<HTMLButtonElement>(null);
  const sellMobileTriggerRef = useRef<HTMLButtonElement>(null);
  const activeSellTriggerRef = useRef<HTMLButtonElement | null>(null);

  const closeSellDropdown = (restoreFocus = false) => {
    if (restoreFocus) {
      activeSellTriggerRef.current?.focus();
    } else {
      const activeElement = document.activeElement;
      if (sellDesktopRef.current?.contains(activeElement)) {
        sellDesktopTriggerRef.current?.focus();
      } else if (sellMobileRef.current?.contains(activeElement)) {
        sellMobileTriggerRef.current?.focus();
      }
    }
    setSellMenuOpen(false);
  };

  useEffect(() => {
    setSearchQuery(searchParams.get('q') || '');
  }, [searchParams]);

  useEffect(() => {
    let active = true;
    if (!isAuthenticated || !user) {
      setUnreadNotifications(0);
      setUnreadMessages(0);
      return;
    }
    Promise.all([
      sellerApi.getNotifications('ALL').catch(() => null),
      sellerApi.getConversations({ role: 'buyer' }).catch(() => null),
    ]).then(([notifRes, convRes]) => {
      if (!active) return;
      if (notifRes?.data?.data) setUnreadNotifications(notifRes.data.data.unreadCount || 0);
      if (convRes?.data?.data?.conversations) {
        const count = convRes.data.data.conversations.reduce(
          (acc, c) => acc + (c.unreadCount || 0),
          0
        );
        setUnreadMessages(count);
      }
    });
    return () => {
      active = false;
    };
  }, [isAuthenticated, user?.id]);

  useEffect(() => {
    closeSellDropdown();
    setMobileSellOpen(false);
    setProfileMenuOpen(false);
    setMoreMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setProfileMenuOpen(false);
        setMoreMenuOpen(false);
        if (sellMenuOpen) closeSellDropdown(true);
        setMobileSellOpen(false);
        setLocationModalOpen(false);
      }
    };
    const onClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (profileRef.current && !profileRef.current.contains(target)) {
        setProfileMenuOpen(false);
      }
      if (moreRef.current && !moreRef.current.contains(target)) {
        setMoreMenuOpen(false);
      }
      const insideDesktopSell = sellDesktopRef.current && sellDesktopRef.current.contains(target);
      const insideMobileSell = sellMobileRef.current && sellMobileRef.current.contains(target);
      if (sellMenuOpen && !insideDesktopSell && !insideMobileSell) {
        closeSellDropdown();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onClickOutside);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onClickOutside);
    };
  }, [sellMenuOpen]);

  const persistLocationAndApply = async (
    nextCity: string,
    nextState = '',
    nextPin = '',
    nextCoords: { lat: number; lng: number } | null = null,
    nextRadius = 50
  ) => {
    localStorage.setItem('swayysl_pref_city', nextCity);
    localStorage.setItem('swayysl_pref_state', nextState);
    localStorage.setItem('swayysl_pref_pin', nextPin);
    localStorage.setItem('swayysl_pref_radius', String(nextRadius));
    if (nextCoords) {
      localStorage.setItem('swayysl_pref_coords', JSON.stringify(nextCoords));
    } else {
      localStorage.removeItem('swayysl_pref_coords');
    }

    if (isAuthenticated) {
      marketplaceApi
        .updatePreferences({
          preferredLocation: {
            city: nextCity,
            state: nextState,
            pincode: nextPin,
            lat: nextCoords?.lat ?? null,
            lng: nextCoords?.lng ?? null,
            radiusKm: nextRadius,
          },
        })
        .catch(() => {});
    }

    const params = new URLSearchParams();
    if (searchQuery.trim()) params.set('q', searchQuery.trim());
    if (nextCity.trim()) params.set('city', nextCity.trim());
    if (nextPin.trim()) params.set('pincode', nextPin.trim());
    if (nextCoords) {
      params.set('lat', String(nextCoords.lat));
      params.set('lng', String(nextCoords.lng));
      params.set('radiusKm', String(nextRadius));
    }
    setLocationModalOpen(false);
    navigate(`/?${params.toString()}#listings-results`);
    window.setTimeout(() => {
      document.getElementById('listings-results')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  const handleDetectGps = () => {
    setGeoFeedback('');
    if (!navigator.geolocation) {
      setGeoFeedback('Geolocation is not supported in this browser. Enter your city or PIN below.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords = {
          lat: Number(pos.coords.latitude.toFixed(4)),
          lng: Number(pos.coords.longitude.toFixed(4)),
        };
        setGeoCoords(coords);
        setGeoFeedback(`GPS coordinates captured (${coords.lat}, ${coords.lng}). Click Apply to filter nearby items.`);
      },
      () => {
        setGeoFeedback('Location permission denied. Please choose your city or PIN code manually.');
      },
      { timeout: 6000 }
    );
  };

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const params = new URLSearchParams();
    if (searchQuery.trim()) params.set('q', searchQuery.trim());
    if (city.trim()) params.set('city', city.trim());
    if (pincodeFilter.trim()) params.set('pincode', pincodeFilter.trim());
    if (geoCoords) {
      params.set('lat', String(geoCoords.lat));
      params.set('lng', String(geoCoords.lng));
      params.set('radiusKm', String(radiusKm));
    }
    navigate(`/?${params.toString()}#listings-results`);
    setMobileOpen(false);
    window.setTimeout(() => {
      document.getElementById('listings-results')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  const toggleSellDropdown = (event: React.MouseEvent<HTMLButtonElement>) => {
    setProfileMenuOpen(false);
    setMoreMenuOpen(false);
    setMobileOpen(false);
    activeSellTriggerRef.current = event.currentTarget;
    if (sellMenuOpen) {
      closeSellDropdown(true);
    } else {
      setSellMenuOpen(true);
    }
  };

  const handleSellMenuKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(e.currentTarget.querySelectorAll<HTMLAnchorElement>('[role="menuitem"]'));
    if (!items.length) return;
    const currentIndex = items.findIndex((el) => el === document.activeElement);

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      items[(currentIndex + 1) % items.length]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      items[(currentIndex - 1 + items.length) % items.length]?.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      items[0]?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      items[items.length - 1]?.focus();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeSellDropdown(true);
    }
  };

  const handleLogout = async () => {
    setProfileMenuOpen(false);
    setMobileOpen(false);
    await logout();
    navigate('/login');
  };

  const dashboardPath =
    hasUserRole(user, 'SUPER_ADMIN')
      ? '/super-admin'
      : hasUserRole(user, 'ADMIN')
        ? '/admin'
        : user?.activePanel === 'SELLER' && isApprovedSellerUser(user)
          ? '/seller'
          : '/buyer';

  const approvedSeller = isApprovedSellerUser(user);

  const sellMenuItems = isAuthenticated && user
    ? [
        approvedSeller
          ? {
              title: 'Switch to Seller Dashboard',
              to: '/become-seller',
              description: 'Manage your listings, inventory, buyer chats & orders.',
              icon: Store,
              primary: true,
              badge: 'Approved',
            }
          : {
              title:
                user.sellerStatus && user.sellerStatus !== 'NOT_APPLIED'
                  ? 'Seller Application Status'
                  : 'Become a Seller',
              to: '/become-seller',
              description:
                user.sellerStatus === 'PENDING_VERIFICATION'
                  ? 'Your seller application is currently under review.'
                  : user.sellerStatus === 'REJECTED'
                    ? 'Review admin feedback and update your application.'
                    : user.sellerStatus === 'SUSPENDED' || user.sellerStatus === 'BLOCKED'
                      ? 'View your seller account verification status.'
                      : 'Apply to sell with your existing customer account.',
              icon: UserPlus,
              primary: true,
              badge:
                user.sellerStatus === 'PENDING_VERIFICATION'
                  ? 'Under Review'
                  : 'Same Account',
            },
        ...(approvedSeller
          ? [
              {
                title: 'Customer Dashboard',
                to: '/buyer',
                description: 'Browse deals, orders, wishlist & offers as a buyer.',
                icon: ShoppingBag,
                primary: false,
              },
            ]
          : []),
        {
          title: 'Seller Hub',
          to: '/sell',
          description: 'Explore selling opportunities on SWAYYSL.',
          icon: Sparkles,
          primary: false,
        },
        {
          title: 'Seller Benefits & Pricing',
          to: '/sell/plans',
          description: 'Explore seller benefits and available plans.',
          icon: BadgeCheck,
          primary: false,
        },
        {
          title: 'Seller Help & Support',
          to: '/sell/help',
          description: 'Get assistance with seller onboarding and account management.',
          icon: CircleHelp,
          primary: false,
        },
      ]
    : SELL_MENU_ITEMS.map((item) => ({
        ...item,
        badge: item.primary ? 'Start Free' : undefined,
      }));

  const isHomeActive =
    location.pathname === '/' && !searchParams.get('category') && !searchParams.get('q') && !searchParams.get('maxPrice');

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-[var(--color-border)] bg-[linear-gradient(120deg,color-mix(in_srgb,var(--color-hero-from)_98%,transparent)_0%,color-mix(in_srgb,var(--color-bg)_98%,transparent)_52%,color-mix(in_srgb,var(--color-hero-via)_97%,transparent)_100%)] text-[var(--color-text)] shadow-[0_8px_30px_-14px_rgba(233,30,99,0.22)] will-change-transform [transform:translateZ(0)] transition-colors duration-200">
        {/* Top Trust & Quick Utility Strip (Matching Website Blush UI) */}
        <div className="hidden border-b border-[var(--color-border)]/75 bg-[color-mix(in_srgb,var(--color-surface-soft)_68%,transparent)] md:block">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-1.5 text-[11px] sm:px-6">
            <div className="flex items-center gap-5 font-medium text-[var(--color-text-muted)]">
              <Link to="/safety" className="inline-flex items-center gap-1.5 transition hover:text-[var(--color-primary)]">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                <span>Safe &amp; Secure Shopping</span>
              </Link>
              <span className="h-3 w-px bg-[var(--color-border)]" aria-hidden="true" />
              <Link to="/?sort=featured" className="inline-flex items-center gap-1.5 transition hover:text-[var(--color-primary)]">
                <CheckCircle2 className="h-3.5 w-3.5 text-[var(--color-primary)]" />
                <span>Verified Local Sellers</span>
              </Link>
              <span className="h-3 w-px bg-[var(--color-border)]" aria-hidden="true" />
              <Link to="/voice-assistant" className="inline-flex items-center gap-1.5 transition hover:text-[var(--color-primary)]">
                <Heart className="h-3.5 w-3.5 fill-[var(--color-primary)]/20 text-[var(--color-primary)]" />
                <span>AI Voice Powered · Trusted Marketplace</span>
              </Link>
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setLocationModalOpen(true)}
                title="Change city, PIN code or nearby radius"
                className="inline-flex items-center gap-1 rounded-full border border-[var(--color-border)] bg-[var(--color-surface)]/80 px-2.5 py-0.5 text-[11px] font-semibold text-[var(--color-text)] transition hover:border-[var(--color-primary)]"
              >
                <MapPin className="h-3 w-3 text-[var(--color-primary)]" />
                <span className="max-w-[110px] truncate">{city || pincodeFilter || 'All India'}</span>
                {geoCoords && (
                  <span className="rounded bg-emerald-100 px-1 text-[9px] font-bold text-emerald-700">
                    {radiusKm}km
                  </span>
                )}
                <ChevronDown className="h-3 w-3 opacity-60" />
              </button>

              <ThemeToggleButton />

              <Link
                to="/buyer/notifications"
                onMouseEnter={() => prefetchRoute('/buyer/notifications')}
                onFocus={() => prefetchRoute('/buyer/notifications')}
                title="Notifications & Price Alerts"
                aria-label="Notifications"
                className="relative flex h-7 w-7 items-center justify-center rounded-full border border-[var(--color-border)] bg-[var(--color-surface)]/80 text-[var(--color-text)] transition hover:border-[var(--color-primary)] hover:text-[var(--color-primary)]"
              >
                <Bell className="h-3.5 w-3.5" />
                {unreadNotifications > 0 && (
                  <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[var(--color-primary)] px-1 text-[9px] font-bold text-white">
                    {unreadNotifications}
                  </span>
                )}
              </Link>

              {/* Account Dropdown Trigger */}
              <div className="relative" ref={profileRef}>
                <button
                  type="button"
                  onClick={() => setProfileMenuOpen((p) => !p)}
                  aria-expanded={profileMenuOpen}
                  title="Account Menu"
                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-surface)]/85 py-0.5 pr-2 pl-1 text-[11px] font-bold text-[var(--color-text)] transition hover:border-[var(--color-primary)]"
                >
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-gradient-to-br from-[#ff5c99] to-[#e91e63] text-[10px] font-extrabold text-white">
                    {isAuthenticated && user ? user.name.charAt(0).toUpperCase() : <UserIcon className="h-3 w-3" />}
                  </span>
                  <span className="max-w-[90px] truncate">
                    {isAuthenticated && user ? user.name.split(' ')[0] : 'Account'}
                  </span>
                  <ChevronDown className="h-3 w-3 opacity-70" />
                </button>

                {profileMenuOpen && (
                  <div className="absolute right-0 z-50 mt-2 w-60 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-2 text-xs text-[var(--color-text)] shadow-2xl">
                    {isAuthenticated && user ? (
                      <>
                        <div className="mb-1.5 border-b border-[var(--color-border)] px-3 py-2">
                          <p className="truncate font-bold">{user.name}</p>
                          <p className="truncate text-[11px] text-[var(--color-text-muted)]">
                            {user.email} · {getUserRoles(user).join(' · ')}
                          </p>
                        </div>
                        <Link
                          to="/profile"
                          onClick={() => setProfileMenuOpen(false)}
                          onMouseEnter={() => prefetchRoute('/profile')}
                          className="flex items-center gap-2 rounded-xl px-3 py-2 font-medium hover:bg-[var(--color-surface-soft)]"
                        >
                          <UserIcon className="h-3.5 w-3.5" /> My Profile &amp; Preferences
                        </Link>
                        <Link
                          to="/buyer/orders"
                          onClick={() => setProfileMenuOpen(false)}
                          onMouseEnter={() => prefetchRoute('/buyer/orders')}
                          className="flex items-center gap-2 rounded-xl px-3 py-2 font-medium hover:bg-[var(--color-surface-soft)]"
                        >
                          <ShoppingBag className="h-3.5 w-3.5" /> My Orders
                        </Link>
                        <button
                          type="button"
                          onClick={() => {
                            setProfileMenuOpen(false);
                            openWishlistPopup();
                          }}
                          className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left font-medium hover:bg-[var(--color-surface-soft)]"
                        >
                          <span className="inline-flex items-center gap-2">
                            <Heart className="h-3.5 w-3.5" /> My Wishlist
                          </span>
                          {wishlistCount > 0 && (
                            <span className="rounded-full bg-[var(--color-surface-soft)] px-2 py-0.5 text-[10px] font-bold text-[var(--color-primary)]">
                              {wishlistCount}
                            </span>
                          )}
                        </button>
                        <Link
                          to="/buyer/messages"
                          onClick={() => setProfileMenuOpen(false)}
                          onMouseEnter={() => prefetchRoute('/buyer/messages')}
                          className="flex items-center gap-2 rounded-xl px-3 py-2 font-medium hover:bg-[var(--color-surface-soft)]"
                        >
                          <MessageSquare className="h-3.5 w-3.5" /> My Messages
                        </Link>
                        <Link
                          to="/saved-searches"
                          onClick={() => setProfileMenuOpen(false)}
                          className="flex items-center gap-2 rounded-xl px-3 py-2 font-medium hover:bg-[var(--color-surface-soft)]"
                        >
                          <Bell className="h-3.5 w-3.5" /> Saved Searches &amp; Alerts
                        </Link>
                        <Link
                          to="/buyer/delivery"
                          onClick={() => setProfileMenuOpen(false)}
                          className="flex items-center gap-2 rounded-xl px-3 py-2 font-medium hover:bg-[var(--color-surface-soft)]"
                        >
                          <ShoppingBag className="h-3.5 w-3.5 text-orange-600" /> My Deliveries &amp; Tracking
                        </Link>
                        <Link
                          to={isApprovedRiderUser(user) ? '/rider' : '/rider/register'}
                          onClick={() => setProfileMenuOpen(false)}
                          className="flex items-center gap-2 rounded-xl px-3 py-2 font-medium hover:bg-[var(--color-surface-soft)]"
                        >
                          <Compass className="h-3.5 w-3.5 text-orange-600" />{' '}
                          {isApprovedRiderUser(user)
                            ? 'Delivery Partner Portal'
                            : user?.riderStatus === 'PENDING'
                              ? 'Rider Status (Pending)'
                              : 'Become Delivery Partner'}
                        </Link>
                        {hasUserRole(user, 'BUYER') || !hasAnyUserRole(user, ['ADMIN', 'SUPER_ADMIN']) ? (
                          <div className="my-1 border-y border-[var(--color-border)]/70 py-1.5">
                            <RoleSwitcher
                              variant="dropdown"
                              currentPanel="public"
                              onAfterNavigate={() => setProfileMenuOpen(false)}
                            />
                          </div>
                        ) : null}
                        {hasAnyUserRole(user, ['ADMIN', 'SUPER_ADMIN']) && (
                          <Link
                            to={dashboardPath}
                            onClick={() => setProfileMenuOpen(false)}
                            className="flex items-center gap-2 rounded-xl px-3 py-2 font-semibold text-[var(--color-primary)] hover:bg-[var(--color-surface-soft)]"
                          >
                            <LayoutDashboard className="h-3.5 w-3.5" />{' '}
                            {hasUserRole(user, 'SUPER_ADMIN') ? 'Super Admin Panel' : 'Admin Panel'}
                          </Link>
                        )}
                        <button
                          type="button"
                          onClick={handleLogout}
                          className="mt-1 flex w-full items-center gap-2 rounded-xl px-3 py-2 font-semibold text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                        >
                          <LogOut className="h-3.5 w-3.5" /> Logout
                        </button>
                      </>
                    ) : (
                      <>
                        <Link
                          to="/login"
                          onClick={() => setProfileMenuOpen(false)}
                          className="flex items-center gap-2 rounded-xl px-3 py-2 font-semibold hover:bg-[var(--color-surface-soft)]"
                        >
                          <UserIcon className="h-3.5 w-3.5" /> Sign In
                        </Link>
                        <Link
                          to="/register"
                          onClick={() => setProfileMenuOpen(false)}
                          className="flex items-center gap-2 rounded-xl px-3 py-2 font-medium hover:bg-[var(--color-surface-soft)]"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" /> Create Account
                        </Link>
                        <Link
                          to="/seller/register"
                          onClick={() => setProfileMenuOpen(false)}
                          className="flex items-center gap-2 rounded-xl px-3 py-2 font-semibold text-orange-600 hover:bg-orange-50 dark:text-orange-400 dark:hover:bg-white/10"
                        >
                          <Sparkles className="h-3.5 w-3.5" /> Register as Seller
                        </Link>
                        <div className="my-1 border-t border-[var(--color-border)]" />
                        <Link
                          to="/safety"
                          onClick={() => setProfileMenuOpen(false)}
                          className="flex items-center gap-2 rounded-xl px-3 py-2 font-medium hover:bg-[var(--color-surface-soft)]"
                        >
                          <ShieldCheck className="h-3.5 w-3.5" /> Trust &amp; Safety Center
                        </Link>
                        <Link
                          to="/help"
                          onClick={() => setProfileMenuOpen(false)}
                          className="flex items-center gap-2 rounded-xl px-3 py-2 font-medium hover:bg-[var(--color-surface-soft)]"
                        >
                          <HelpCircle className="h-3.5 w-3.5" /> Help Center &amp; FAQs
                        </Link>
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Main Navigation Row */}
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
          {/* LEFT: 3D Shopping Bag Logo & Brand Tagline */}
          <Link to="/" className="flex shrink-0 items-center gap-2.5 focus:outline-none">
            <BrandBagMark accent="pink" />
            <div>
              <span className="font-serif-display block text-xl font-extrabold leading-none tracking-tight text-[var(--color-text)] sm:text-2xl">
                SWAYYSL
              </span>
              <p className="mt-0.5 text-[10px] font-semibold tracking-wide text-[var(--color-text-muted)]">
                Curated Local Marketplace
              </p>
            </div>
          </Link>

          {/* CENTER: Pill Search Bar + AI Voice Mic + Vibrant Pink Search CTA */}
          <form
            onSubmit={handleSearch}
            className="hidden max-w-2xl flex-1 items-center gap-2 lg:flex"
          >
            <div className="flex flex-1 items-center rounded-full border border-[var(--color-border)] bg-[var(--color-surface-input)]/95 p-1 pl-4 shadow-[0_6px_22px_-10px_rgba(233,30,99,0.28)] focus-within:border-[var(--color-primary)]">
              <Search className="mr-2.5 h-4 w-4 shrink-0 text-[var(--color-text-subtle)]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Search marketplace products"
                placeholder="Search for mobiles, cars, furniture..."
                className="w-full bg-transparent text-sm text-[var(--color-text)] outline-none placeholder:text-[var(--color-text-subtle)]"
              />
              <Link
                to="/voice-assistant"
                title="AI Voice Assistant"
                aria-label="Open AI Voice Assistant"
                className="mr-1.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--color-primary)] transition hover:bg-[var(--color-surface-soft)]"
              >
                <Mic className="h-4 w-4" />
              </Link>
              <button
                type="submit"
                aria-label="Search"
                title="Search products"
                className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-gradient-to-r from-[#ff4d8d] via-[#e91e63] to-[#c2185b] px-5 py-2 text-xs font-bold text-white shadow-sm transition hover:brightness-105"
              >
                <Search className="h-3.5 w-3.5" />
                <span>Search</span>
              </button>
            </div>
          </form>

          {/* RIGHT: Compare, Wishlist (stacked icon+label), Messages (stacked icon+label), Green + SELL */}
          <nav className="hidden items-center gap-3 md:flex">
            {compareIds.length > 0 && (
              <Link
                to="/compare"
                title="Compare selected products"
                aria-label={`Compare ${compareIds.length} products`}
                className="relative flex h-9 items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-surface)]/85 px-3 text-xs font-bold text-[var(--color-text)] shadow-xs transition hover:border-[var(--color-primary)]"
              >
                <GitCompare className="h-4 w-4 text-emerald-600" />
                <span>{compareIds.length}</span>
              </Link>
            )}

            <button
              type="button"
              onClick={openWishlistPopup}
              title="Open Wishlist Popup"
              aria-label={`Open Wishlist (${wishlistCount} saved)`}
              className="group relative flex flex-col items-center rounded-xl px-2 py-1 text-[var(--color-text)] transition hover:bg-[var(--color-surface-soft)]"
            >
              <div className="relative">
                <Heart className="h-4 w-4 text-[var(--color-text)] transition group-hover:text-[var(--color-primary)]" />
                {wishlistCount > 0 && (
                  <span className="absolute -top-2 -right-2.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[var(--color-primary)] px-1 text-[9px] font-bold text-white">
                    {wishlistCount}
                  </span>
                )}
              </div>
              <span className="mt-0.5 text-[10px] font-semibold text-[var(--color-text-muted)]">Wishlist</span>
            </button>

            <Link
              to="/buyer/messages"
              onMouseEnter={() => prefetchRoute('/buyer/messages')}
              onFocus={() => prefetchRoute('/buyer/messages')}
              title="Messages"
              aria-label="My Messages"
              className="group relative flex flex-col items-center rounded-xl px-2 py-1 text-[var(--color-text)] transition hover:bg-[var(--color-surface-soft)]"
            >
              <div className="relative">
                <MessageSquare className="h-4 w-4 text-[var(--color-text)] transition group-hover:text-[var(--color-primary)]" />
                {unreadMessages > 0 && (
                  <span className="absolute -top-2 -right-2.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[var(--color-primary)] px-1 text-[9px] font-bold text-white">
                    {unreadMessages}
                  </span>
                )}
              </div>
              <span className="mt-0.5 text-[10px] font-semibold text-[var(--color-text-muted)]">Messages</span>
            </Link>

            {/* Premium SELL Dropdown Menu Trigger (Desktop) */}
            <div className="relative" ref={sellDesktopRef}>
              <button
                ref={sellDesktopTriggerRef}
                type="button"
                onClick={toggleSellDropdown}
                aria-haspopup="menu"
                aria-expanded={sellMenuOpen}
                aria-controls="navbar-sell-dropdown"
                title="Sell on SWAYYSL"
                className="relative inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-emerald-600 to-teal-700 px-5 py-2.5 text-xs font-extrabold tracking-wide text-white shadow-[0_10px_22px_-8px_rgba(5,150,105,0.55)] transition hover:-translate-y-0.5 hover:brightness-105 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
              >
                <Plus className="h-4 w-4 stroke-[2.6]" />
                <span>SELL</span>
                <ChevronDown
                  className={`h-3.5 w-3.5 transition-transform duration-200 ${
                    sellMenuOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              <div
                id="navbar-sell-dropdown"
                role="menu"
                aria-label="Seller options"
                aria-hidden={!sellMenuOpen}
                inert={!sellMenuOpen}
                onKeyDown={handleSellMenuKeyDown}
                className={`absolute right-0 top-full z-50 mt-2.5 w-[348px] origin-top-right rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-2 text-[var(--color-text)] shadow-[0_22px_50px_-14px_rgba(15,23,42,0.22)] transition-all duration-200 ease-out ${
                  sellMenuOpen
                    ? 'pointer-events-auto translate-y-0 scale-100 opacity-100'
                    : 'pointer-events-none -translate-y-1.5 scale-95 opacity-0'
                }`}
              >
                <div className="mb-1.5 flex items-center justify-between border-b border-[var(--color-border)]/70 px-2.5 pb-2 pt-1">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--color-text-muted)]">
                    Start Selling on SWAYYSL
                  </span>
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                    Seller Center
                  </span>
                </div>

                <div className="space-y-1">
                  {sellMenuItems.map((item) => {
                    const Icon = item.icon;
                    return (
                      <Link
                        key={item.to}
                        to={item.to}
                        role="menuitem"
                        tabIndex={sellMenuOpen ? 0 : -1}
                        onClick={() => closeSellDropdown(false)}
                        onMouseEnter={() => prefetchRoute(item.to)}
                        onFocus={() => prefetchRoute(item.to)}
                        className={`group flex items-start gap-3 rounded-xl px-3 py-2.5 transition-all ${
                          item.primary
                            ? 'border border-emerald-200/90 bg-emerald-50/75 hover:bg-emerald-100/80 dark:border-emerald-800/50 dark:bg-emerald-950/35 dark:hover:bg-emerald-950/60'
                            : 'border border-transparent hover:border-[var(--color-border)] hover:bg-[var(--color-surface-soft)]/70'
                        } focus:outline-none focus:ring-2 focus:ring-emerald-500/40`}
                      >
                        <span
                          className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition ${
                            item.primary
                              ? 'bg-emerald-600 text-white shadow-xs group-hover:bg-emerald-700'
                              : 'bg-[var(--color-surface-soft)] text-emerald-700 group-hover:bg-emerald-100 group-hover:text-emerald-800 dark:text-emerald-300'
                          }`}
                        >
                          <Icon className="h-4 w-4" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-[var(--color-text)]">
                              {item.title}
                            </span>
                            {item.primary && 'badge' in item && item.badge ? (
                              <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wider text-white">
                                {item.badge}
                              </span>
                            ) : (
                              <ArrowRight className="h-3.5 w-3.5 text-[var(--color-text-muted)] opacity-0 transition-opacity group-hover:opacity-100" />
                            )}
                          </div>
                          <p className="mt-0.5 text-[11px] leading-snug text-[var(--color-text-muted)]">
                            {item.description}
                          </p>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              </div>
            </div>
          </nav>

          {/* Mobile Controls */}
          <div className="flex items-center gap-2 md:hidden">
            <div className="relative" ref={sellMobileRef}>
              <button
                ref={sellMobileTriggerRef}
                type="button"
                onClick={toggleSellDropdown}
                aria-haspopup="menu"
                aria-expanded={sellMenuOpen}
                aria-controls="mobile-sell-dropdown"
                className="inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-emerald-600 to-teal-700 px-3 py-1.5 text-xs font-bold text-white shadow-xs"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>SELL</span>
                <ChevronDown
                  className={`h-3 w-3 transition-transform duration-200 ${
                    sellMenuOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              <div
                id="mobile-sell-dropdown"
                role="menu"
                aria-label="Mobile seller options"
                aria-hidden={!sellMenuOpen}
                inert={!sellMenuOpen}
                className={`fixed right-3 top-[92px] z-50 w-[min(92vw,340px)] origin-top-right rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-2 text-[var(--color-text)] shadow-2xl transition-all duration-200 ease-out ${
                  sellMenuOpen
                    ? 'pointer-events-auto translate-y-0 scale-100 opacity-100'
                    : 'pointer-events-none -translate-y-1.5 scale-95 opacity-0'
                }`}
              >
                <div className="space-y-1">
                  {sellMenuItems.map((item) => {
                    const Icon = item.icon;
                    return (
                      <Link
                        key={`mobile-top-${item.to}`}
                        to={item.to}
                        role="menuitem"
                        tabIndex={sellMenuOpen ? 0 : -1}
                        onClick={() => closeSellDropdown(false)}
                        onMouseEnter={() => prefetchRoute(item.to)}
                        onFocus={() => prefetchRoute(item.to)}
                        className={`flex items-start gap-2.5 rounded-xl px-2.5 py-2 transition ${
                          item.primary
                            ? 'border border-emerald-200 bg-emerald-50/80 dark:border-emerald-800/50 dark:bg-emerald-950/35'
                            : 'hover:bg-[var(--color-surface-soft)]'
                        }`}
                      >
                        <span
                          className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                            item.primary
                              ? 'bg-emerald-600 text-white'
                              : 'bg-[var(--color-surface-soft)] text-emerald-700'
                          }`}
                        >
                          <Icon className="h-4 w-4" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold text-[var(--color-text)]">{item.title}</p>
                          <p className="text-[11px] leading-snug text-[var(--color-text-muted)]">
                            {item.description}
                          </p>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              </div>
            </div>
            <ThemeToggleButton />
            <button
              type="button"
              onClick={() => setMobileOpen((p) => !p)}
              aria-label="Toggle Menu"
              className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)]/80 p-2 text-[var(--color-text)]"
            >
              {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {/* Sub-Navigation Pill Row (Blush-Pink UI Matching Image 2) */}
        <div className="border-t border-[var(--color-border)]/70 bg-[color-mix(in_srgb,var(--color-surface-soft)_70%,transparent)]">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-4 py-1.5 text-xs sm:px-6">
            <div className="flex flex-1 items-center gap-1.5 min-w-0">
              <Link
                to="/"
                onMouseEnter={() => prefetchRoute('/')}
                onClick={() => {
                  setMoreMenuOpen(false);
                  if (location.pathname === '/' && !searchParams.toString()) {
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }
                }}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 font-bold transition ${
                  isHomeActive
                    ? 'bg-gradient-to-r from-[#ff4d8d] to-[#e91e63] text-white shadow-sm'
                    : 'text-[var(--color-text)] hover:bg-[var(--color-surface)]/80'
                }`}
              >
                <Home className="h-3.5 w-3.5" />
                <span>Home</span>
              </Link>

              {/* Keep All Categories outside overflow-x-auto so dropdown popover is never clipped */}
              <div className="relative shrink-0" ref={moreRef}>
                <button
                  type="button"
                  onClick={() => setMoreMenuOpen((p) => !p)}
                  aria-expanded={moreMenuOpen}
                  aria-haspopup="menu"
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 font-semibold transition ${
                    moreMenuOpen
                      ? 'bg-[var(--color-surface)] text-[var(--color-primary)] ring-1 ring-[var(--color-primary)]/40'
                      : 'text-[var(--color-text)] hover:bg-[var(--color-surface)]/85'
                  }`}
                >
                  <LayoutGrid className="h-3.5 w-3.5 text-[var(--color-primary)]" />
                  <span>All Categories</span>
                  <ChevronDown className={`h-3.5 w-3.5 opacity-60 transition-transform ${moreMenuOpen ? 'rotate-180' : ''}`} />
                </button>
                {moreMenuOpen && (
                  <div className="fixed left-4 right-4 z-[60] mt-2 max-w-xl rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 text-[var(--color-text)] shadow-2xl sm:absolute sm:left-0 sm:right-auto sm:w-[500px]">
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div>
                        <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-[var(--color-text-subtle)]">
                          Browse Categories
                        </p>
                        <div className="space-y-1">
                          {ALL_MEGA_CATEGORIES.map((c) => (
                            <Link
                              key={c.label}
                              to={c.to}
                              onMouseEnter={() => prefetchRoute('/')}
                              onClick={() => {
                                setMoreMenuOpen(false);
                                window.setTimeout(() => {
                                  document.getElementById('listings-results')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                                }, 60);
                              }}
                              className="flex items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-medium hover:bg-[var(--color-surface-soft)]"
                            >
                              <span>{c.label}</span>
                              <ChevronRight className="h-3.5 w-3.5 opacity-50" />
                            </Link>
                          ))}
                        </div>
                      </div>
                      <div>
                        <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-[var(--color-text-subtle)]">
                          Smart Tools &amp; Safety
                        </p>
                        <div className="space-y-1">
                          <Link
                            to="/voice-assistant"
                            onMouseEnter={() => prefetchRoute('/voice-assistant')}
                            onClick={() => setMoreMenuOpen(false)}
                            className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium hover:bg-[var(--color-surface-soft)]"
                          >
                            <Mic className="h-3.5 w-3.5 text-[var(--color-primary)]" /> AI Voice Assistant
                          </Link>
                          <Link
                            to="/compare"
                            onMouseEnter={() => prefetchRoute('/compare')}
                            onClick={() => setMoreMenuOpen(false)}
                            className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium hover:bg-[var(--color-surface-soft)]"
                          >
                            <GitCompare className="h-3.5 w-3.5 text-emerald-600" /> Compare Products ({compareIds.length})
                          </Link>
                          <Link
                            to="/saved-searches"
                            onMouseEnter={() => prefetchRoute('/saved-searches')}
                            onClick={() => setMoreMenuOpen(false)}
                            className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium hover:bg-[var(--color-surface-soft)]"
                          >
                            <Bell className="h-3.5 w-3.5 text-[var(--color-primary)]" /> Saved Searches
                          </Link>
                          <Link
                            to="/safety"
                            onMouseEnter={() => prefetchRoute('/safety')}
                            onClick={() => setMoreMenuOpen(false)}
                            className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium hover:bg-[var(--color-surface-soft)]"
                          >
                            <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" /> Trust &amp; Safety
                          </Link>
                          <Link
                            to="/help"
                            onMouseEnter={() => prefetchRoute('/help')}
                            onClick={() => setMoreMenuOpen(false)}
                            className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium hover:bg-[var(--color-surface-soft)]"
                          >
                            <BookOpen className="h-3.5 w-3.5 text-[var(--color-text-muted)]" /> Help &amp; Buying Guides
                          </Link>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="flex flex-1 items-center gap-1.5 overflow-x-auto no-scrollbar">
                <Link
                  to="/?sort=featured#listings-results"
                  onMouseEnter={() => prefetchRoute('/')}
                  onClick={() => {
                    setMoreMenuOpen(false);
                    window.setTimeout(() => {
                      document.getElementById('listings-results')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    }, 60);
                  }}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 font-semibold transition ${
                    location.pathname === '/' && searchParams.get('sort') === 'featured'
                      ? 'bg-[var(--color-surface)] text-[var(--color-primary)] shadow-xs'
                      : 'text-[var(--color-text)] hover:bg-[var(--color-surface)]/85 hover:text-[var(--color-primary)]'
                  }`}
                >
                  <Compass className="h-3.5 w-3.5 text-[var(--color-text-muted)]" />
                  <span>Explore</span>
                </Link>

                <button
                  type="button"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    setLocationModalOpen(true);
                  }}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 font-semibold text-[var(--color-text)] transition hover:bg-[var(--color-surface)]/85 hover:text-[var(--color-primary)]"
                >
                  <MapPin className="h-3.5 w-3.5 text-[var(--color-primary)]" />
                  <span>Nearby Deals</span>
                </button>

                <Link
                  to="/saved-searches"
                  onMouseEnter={() => prefetchRoute('/saved-searches')}
                  onFocus={() => prefetchRoute('/saved-searches')}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 font-semibold transition ${
                    location.pathname === '/saved-searches'
                      ? 'bg-[var(--color-surface)] text-[var(--color-primary)] shadow-xs'
                      : 'text-[var(--color-text-muted)] hover:bg-[var(--color-surface)]/85 hover:text-[var(--color-primary)]'
                  }`}
                >
                  <Bell className="h-3.5 w-3.5" />
                  <span>Saved Alerts</span>
                </Link>

                {PRIMARY_NAV_CATEGORIES.map((cat) => (
                  <Link
                    key={cat.label}
                    to={`/?category=${encodeURIComponent(cat.q)}#listings-results`}
                    onMouseEnter={() => prefetchRoute('/')}
                    onClick={() => {
                      window.setTimeout(() => {
                        document.getElementById('listings-results')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      }, 60);
                    }}
                    className={`hidden shrink-0 rounded-full px-3 py-1.5 font-medium transition xl:inline-flex ${
                      searchParams.get('category') === cat.q
                        ? 'bg-[var(--color-surface)] font-bold text-[var(--color-primary)]'
                        : 'text-[var(--color-text-muted)] hover:bg-[var(--color-surface)]/85 hover:text-[var(--color-primary)]'
                    }`}
                  >
                    {cat.label}
                  </Link>
                ))}
              </div>
            </div>

            <Link
              to="/?maxPrice=20000&sort=popular#listings-results"
              onMouseEnter={() => prefetchRoute('/')}
              onClick={() => {
                window.setTimeout(() => {
                  document.getElementById('listings-results')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }, 60);
              }}
              className="hidden shrink-0 items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-surface)]/90 px-3.5 py-1 text-[11px] font-bold text-[var(--color-text)] shadow-xs transition hover:border-[var(--color-primary)] hover:text-[var(--color-primary)] lg:inline-flex"
            >
              <Gift className="h-3.5 w-3.5 text-[var(--color-primary)]" />
              <span>Get Best Deals Near You</span>
              <ArrowRight className="h-3 w-3 text-[var(--color-primary)]" />
            </Link>
          </div>
        </div>

        {/* Mobile Drawer Menu */}
        {mobileOpen && (
          <div className="border-t border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-4 md:hidden">
            <form onSubmit={handleSearch} className="mb-3 space-y-2">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setLocationModalOpen(true)}
                  className="flex items-center gap-1 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-soft)] px-3 py-2 text-xs font-semibold text-[var(--color-text)]"
                >
                  <MapPin className="h-3.5 w-3.5 text-[var(--color-primary)]" />
                  <span>{city || 'City'}</span>
                </button>
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search phones, cars, furniture..."
                  className="market-input flex-1 rounded-xl px-3 py-2 text-sm"
                />
                <button type="submit" className="btn-primary rounded-xl px-3.5 py-2 text-xs font-bold">
                  Go
                </button>
              </div>
            </form>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <Link
                to="/?sort=featured#listings-results"
                onClick={() => {
                  setMobileOpen(false);
                  window.setTimeout(() => {
                    document.getElementById('listings-results')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }, 60);
                }}
                className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-soft)]/50 p-2.5 font-semibold"
              >
                Explore Featured
              </Link>
              <Link to="/voice-assistant" onClick={() => setMobileOpen(false)} className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-soft)]/50 p-2.5 font-semibold">
                AI Voice Assistant
              </Link>
              <Link to="/compare" onClick={() => setMobileOpen(false)} className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-soft)]/50 p-2.5 font-semibold">
                Compare ({compareIds.length})
              </Link>
              <Link to="/saved-searches" onClick={() => setMobileOpen(false)} className="rounded-xl border border-[var(--color-border)] p-2.5 font-semibold">
                Saved Alerts
              </Link>
              <Link to="/safety" onClick={() => setMobileOpen(false)} className="rounded-xl border border-[var(--color-border)] p-2.5 font-semibold">
                Trust &amp; Safety
              </Link>
              <Link to="/help" onClick={() => setMobileOpen(false)} className="rounded-xl border border-[var(--color-border)] p-2.5 font-semibold">
                Help &amp; Guides
              </Link>
              <Link to="/?maxPrice=20000&sort=popular#listings-results" onClick={() => setMobileOpen(false)} className="rounded-xl border border-[var(--color-border)] p-2.5 font-semibold text-[var(--color-primary)]">
                Best Deals
              </Link>
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  openWishlistPopup();
                }}
                className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-soft)]/50 p-2.5 text-left font-semibold"
              >
                Wishlist ({wishlistCount})
              </button>
              {isAuthenticated && user ? (
                <>
                  <Link to="/buyer" onClick={() => setMobileOpen(false)} className="rounded-xl border border-[var(--color-border)] p-2.5 font-semibold">
                    My Orders &amp; Chats
                  </Link>
                  <Link
                    to={approvedSeller ? '/seller' : '/become-seller'}
                    onClick={() => setMobileOpen(false)}
                    className="rounded-xl border border-[var(--color-border)] p-2.5 font-semibold text-emerald-700"
                  >
                    {approvedSeller ? 'Seller Dashboard' : 'Become a Seller'}
                  </Link>
                  <Link to="/profile" onClick={() => setMobileOpen(false)} className="rounded-xl border border-[var(--color-border)] p-2.5 font-semibold">
                    Profile &amp; Settings
                  </Link>
                  <button type="button" onClick={handleLogout} className="rounded-xl border border-red-200 p-2.5 text-left font-semibold text-red-600">
                    Logout
                  </button>
                </>
              ) : (
                <>
                  <Link to="/login" onClick={() => setMobileOpen(false)} className="rounded-xl border border-[var(--color-border)] p-2.5 font-semibold">
                    Sign In
                  </Link>
                  <Link to="/register" onClick={() => setMobileOpen(false)} className="rounded-xl border border-[var(--color-border)] p-2.5 font-semibold">
                    Create Account
                  </Link>
                  <Link to="/rider/login" onClick={() => setMobileOpen(false)} className="rounded-xl border border-orange-200 bg-orange-50 p-2.5 font-semibold text-orange-700">
                    Delivery Boy Login
                  </Link>
                  <Link to="/rider/register" onClick={() => setMobileOpen(false)} className="rounded-xl border border-orange-200 bg-orange-50 p-2.5 font-semibold text-orange-700">
                    Rider Register
                  </Link>
                </>
              )}
            </div>

            {/* Expandable Mobile Seller Menu */}
            <div className="mt-3 border-t border-[var(--color-border)] pt-3">
              <button
                type="button"
                onClick={() => setMobileSellOpen((v) => !v)}
                aria-expanded={mobileSellOpen}
                className="flex w-full items-center justify-between rounded-xl bg-emerald-50 px-3 py-2.5 text-xs font-bold text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
              >
                <span className="inline-flex items-center gap-2">
                  <Store className="h-4 w-4" /> Sell on SWAYYSL
                </span>
                <ChevronDown
                  className={`h-4 w-4 transition-transform duration-200 ${
                    mobileSellOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>
              {mobileSellOpen && (
                <div className="mt-2 space-y-1.5 pl-1">
                  {sellMenuItems.map((item) => {
                    const Icon = item.icon;
                    return (
                      <Link
                        key={`drawer-${item.to}`}
                        to={item.to}
                        onClick={() => {
                          setMobileSellOpen(false);
                          setMobileOpen(false);
                        }}
                        className={`flex items-start gap-2.5 rounded-xl border px-3 py-2 text-xs ${
                          item.primary
                            ? 'border-emerald-200 bg-emerald-50/70 dark:border-emerald-800/50 dark:bg-emerald-950/30'
                            : 'border-[var(--color-border)] bg-[var(--color-surface)]'
                        }`}
                      >
                        <Icon
                          className={`mt-0.5 h-4 w-4 shrink-0 ${
                            item.primary ? 'text-emerald-600' : 'text-[var(--color-text-muted)]'
                          }`}
                        />
                        <div>
                          <p className="font-bold text-[var(--color-text)]">{item.title}</p>
                          <p className="text-[11px] text-[var(--color-text-muted)]">{item.description}</p>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </header>

      {/* Location Picker Modal */}
      {locationModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-6 text-[var(--color-text)] shadow-2xl">
            <div className="flex items-center justify-between border-b border-[var(--color-border)] pb-3">
              <h3 className="font-serif-display text-lg font-bold">Select Location &amp; Radius</h3>
              <button type="button" onClick={() => setLocationModalOpen(false)} className="rounded-lg p-1 hover:bg-[var(--color-surface-soft)]">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 space-y-3 text-xs">
              <button
                type="button"
                onClick={handleDetectGps}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-600 bg-emerald-50 px-4 py-2.5 font-bold text-emerald-700 hover:bg-emerald-100"
              >
                <Crosshair className="h-4 w-4" /> Detect Current Location (GPS)
              </button>
              {geoFeedback && <p className="rounded-lg bg-[var(--color-surface-soft)] p-2 text-[var(--color-text)]">{geoFeedback}</p>}

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="font-semibold">City</label>
                  <input
                    type="text"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="e.g. Indore"
                    className="market-input mt-1 w-full rounded-xl px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="font-semibold">State</label>
                  <input
                    type="text"
                    value={stateFilter}
                    onChange={(e) => setStateFilter(e.target.value)}
                    placeholder="e.g. Madhya Pradesh"
                    className="market-input mt-1 w-full rounded-xl px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="font-semibold">PIN Code</label>
                  <input
                    type="text"
                    value={pincodeFilter}
                    onChange={(e) => setPincodeFilter(e.target.value)}
                    placeholder="e.g. 452001"
                    className="market-input mt-1 w-full rounded-xl px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="font-semibold">Nearby Radius ({radiusKm} km)</label>
                  <input
                    type="range"
                    min={5}
                    max={250}
                    step={5}
                    value={radiusKm}
                    onChange={(e) => setRadiusKm(Number(e.target.value))}
                    className="mt-2.5 w-full accent-emerald-600"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setCity('');
                    setStateFilter('');
                    setPincodeFilter('');
                    setGeoCoords(null);
                    persistLocationAndApply('', '', '', null, 50);
                  }}
                  className="btn-soft rounded-xl px-3 py-2 font-semibold"
                >
                  Clear Location
                </button>
                <button
                  type="button"
                  onClick={() => persistLocationAndApply(city, stateFilter, pincodeFilter, geoCoords, radiusKm)}
                  className="rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white"
                >
                  Apply Location
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
