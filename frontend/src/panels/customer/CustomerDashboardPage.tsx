import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  BadgeCheck,
  Bell,
  CheckCircle2,
  Eye,
  Headphones,
  Heart,
  MessageCircle,
  MessageSquare,
  Package,
  Search,
  ShoppingBag,
  Store,
  Tag,
  Zap,
} from 'lucide-react';
import { authApi } from '../../api/auth.api';
import { useAuth } from '../../context/AuthContext';
import { useWishlist } from '../../context/WishlistContext';
import { isApprovedSellerUser } from '../../types/auth.types';
import { useSellerSocket } from '../../context/SellerSocketContext';
import { usePageMeta } from '../../utils/usePageMeta';
import { resolveMediaUrl } from '../../utils/mediaUrl';
import { SkeletonBlock } from '../../components/common/SkeletonLoader';
import { RoleSwitcher } from '../../components/common/RoleSwitcher';
import {
  EmptyStateCard,
  ErrorRetryBanner,
  extractApiError,
} from '../../components/customer/CustomerUi';
import type {
  ConversationItem,
  ListingItem,
  NotificationItem,
  OfferItem,
  OrderItem,
} from '../../types/seller.types';

function formatInr(value: number | undefined | null): string {
  return `₹${Number(value || 0).toLocaleString('en-IN')}`;
}

function formatShortRelative(iso?: string | null): string {
  if (!iso) return 'Recently';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Recently';
  const diffMs = Date.now() - d.getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

function pillClass(status: string): string {
  if (status === 'ACCEPTED' || status === 'DELIVERED') {
    return 'bg-[var(--color-success-bg)] text-[var(--color-success-text)] border border-[var(--color-success-border)]';
  }
  if (status === 'PENDING' || status === 'COUNTERED' || status === 'NEW' || status === 'RETURN_REQUESTED') {
    return 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border border-amber-300/60';
  }
  if (status === 'REJECTED' || status === 'EXPIRED' || status === 'CANCELLED') {
    return 'bg-[var(--color-danger-bg)] text-[var(--color-danger-text)] border border-[var(--color-danger-border)]';
  }
  return 'bg-[var(--color-surface-soft)] text-[var(--color-text-muted)] border border-[var(--color-border)]';
}

const LEGACY_TAB_MAP: Record<string, string> = {
  orders: '/buyer/orders',
  invoices: '/buyer/invoices',
  chats: '/buyer/messages',
  messages: '/buyer/messages',
  offers: '/buyer/offers',
  disputes: '/buyer/disputes',
  notifications: '/buyer/notifications',
  wishlist: '/buyer/wishlist',
};

const BUYER_DASH_SNAP_PREFIX = 'swayysl_buyer_dash_snap_v1_';

interface BuyerDashboardSnapshot {
  summary: Record<string, number>;
  conversations: ConversationItem[];
  offers: OfferItem[];
  orders: OrderItem[];
  notifications: NotificationItem[];
  wishlist: ListingItem[];
  recentlyViewed: Array<{ listingId: ListingItem; viewedAt: string }>;
  recommendations: ListingItem[];
}

function readBuyerDashboardSnapshot(userId?: string): BuyerDashboardSnapshot | null {
  if (typeof window === 'undefined' || !userId) return null;
  try {
    const raw = window.sessionStorage.getItem(`${BUYER_DASH_SNAP_PREFIX}${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as BuyerDashboardSnapshot;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function writeBuyerDashboardSnapshot(userId: string | undefined, data: BuyerDashboardSnapshot) {
  if (typeof window === 'undefined' || !userId) return;
  try {
    window.sessionStorage.setItem(`${BUYER_DASH_SNAP_PREFIX}${userId}`, JSON.stringify(data));
  } catch {
    // Ignore sessionStorage quota issues
  }
}

export function CustomerDashboardPage() {
  usePageMeta({
    title: 'Customer Hub · SWAYYSL',
    description: 'Your personalized SWAYYSL buyer workspace for wishlist, chats, offers, orders, and alerts.',
  });

  const { user } = useAuth();
  const { wishlistCount } = useWishlist();
  const { unreadMessages, unreadNotifications, onIncomingMessage, onIncomingNotification, onOfferUpdated } =
    useSellerSocket();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  useEffect(() => {
    const legacyTab = (searchParams.get('tab') || '').toLowerCase();
    if (legacyTab && LEGACY_TAB_MAP[legacyTab]) {
      navigate(LEGACY_TAB_MAP[legacyTab], { replace: true });
    }
  }, [searchParams, navigate]);

  const initialSnapshot = useMemo(() => readBuyerDashboardSnapshot(user?.id), [user?.id]);

  const [loading, setLoading] = useState(() => !initialSnapshot);
  const [error, setError] = useState('');
  const [summary, setSummary] = useState<Record<string, number>>(() => initialSnapshot?.summary || {});
  const [conversations, setConversations] = useState<ConversationItem[]>(
    () => initialSnapshot?.conversations || []
  );
  const [offers, setOffers] = useState<OfferItem[]>(() => initialSnapshot?.offers || []);
  const [orders, setOrders] = useState<OrderItem[]>(() => initialSnapshot?.orders || []);
  const [notifications, setNotifications] = useState<NotificationItem[]>(
    () => initialSnapshot?.notifications || []
  );
  const [wishlist, setWishlist] = useState<ListingItem[]>(() => initialSnapshot?.wishlist || []);
  const [recentlyViewed, setRecentlyViewed] = useState<Array<{ listingId: ListingItem; viewedAt: string }>>(
    () => initialSnapshot?.recentlyViewed || []
  );
  const [recommendations, setRecommendations] = useState<ListingItem[]>(
    () => initialSnapshot?.recommendations || []
  );

  const socketRefreshTimerRef = useRef<number | null>(null);

  const loadDashboard = useCallback(
    async (options?: { skipCache?: boolean }) => {
      setError('');
      try {
        const city = user?.preferredLocation?.city || user?.location?.city || undefined;
        const res = await authApi.getBuyerDashboard({
          full: true,
          city,
          skipCache: options?.skipCache,
        });

        const payload = res.data.data;
        const nextSummary = payload.summary || {};
        const ov = payload.overview;

        const nextConversations = ov?.conversations || [];
        const nextOffers = ov?.offers || [];
        const nextOrders = ov?.orders || [];
        const nextNotifications = ov?.notifications || [];
        const nextWishlist = ov?.wishlist || [];
        const nextRecentlyViewed = (ov?.recentlyViewed || []).filter((r) => Boolean(r?.listingId));
        const nextRecommendations = (ov?.recommendations || []).slice(0, 6);

        setSummary(nextSummary);
        if (ov) {
          setConversations(nextConversations);
          setOffers(nextOffers);
          setOrders(nextOrders);
          setNotifications(nextNotifications);
          setWishlist(nextWishlist);
          setRecentlyViewed(nextRecentlyViewed);
          setRecommendations(nextRecommendations);
          writeBuyerDashboardSnapshot(user?.id, {
            summary: nextSummary,
            conversations: nextConversations,
            offers: nextOffers,
            orders: nextOrders,
            notifications: nextNotifications,
            wishlist: nextWishlist,
            recentlyViewed: nextRecentlyViewed,
            recommendations: nextRecommendations,
          });
        }
      } catch (err) {
        setError(extractApiError(err, 'Unable to load your dashboard metrics right now.'));
      } finally {
        setLoading(false);
      }
    },
    [user?.id, user?.preferredLocation?.city, user?.location?.city]
  );

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    const scheduleBackgroundRefresh = () => {
      if (socketRefreshTimerRef.current) {
        window.clearTimeout(socketRefreshTimerRef.current);
      }
      socketRefreshTimerRef.current = window.setTimeout(() => {
        void loadDashboard({ skipCache: true });
      }, 350);
    };

    const unsubMsg = onIncomingMessage(scheduleBackgroundRefresh);
    const unsubNotif = onIncomingNotification(scheduleBackgroundRefresh);
    const unsubOffer = onOfferUpdated(scheduleBackgroundRefresh);
    return () => {
      if (socketRefreshTimerRef.current) {
        window.clearTimeout(socketRefreshTimerRef.current);
      }
      unsubMsg();
      unsubNotif();
      unsubOffer();
    };
  }, [onIncomingMessage, onIncomingNotification, onOfferUpdated, loadDashboard]);

  const recentActivity = useMemo(() => {
    const events: Array<{
      id: string;
      kind: 'wishlist' | 'chat' | 'offer' | 'order' | 'notification';
      label: string;
      at: string;
      to: string;
    }> = [];

    wishlist.slice(0, 2).forEach((item) => {
      events.push({
        id: `wish-${item._id}`,
        kind: 'wishlist',
        label: `Added to wishlist: ${item.title}`,
        at: item.updatedAt || item.createdAt,
        to: `/listings/${item._id}`,
      });
    });

    offers.slice(0, 2).forEach((offer) => {
      events.push({
        id: `offer-${offer._id}`,
        kind: 'offer',
        label: `Price offer ${offer.status.toLowerCase()} for ${offer.listingId?.title || 'Listing'}`,
        at: offer.respondedAt || offer.createdAt,
        to: '/buyer/offers',
      });
    });

    orders.slice(0, 2).forEach((order) => {
      events.push({
        id: `order-${order._id}`,
        kind: 'order',
        label: `Order #${order.orderNumber} ${order.status.toLowerCase().replace(/_/g, ' ')}`,
        at: order.createdAt,
        to: '/buyer/orders',
      });
    });

    conversations.slice(0, 2).forEach((conv) => {
      events.push({
        id: `conv-${conv._id}`,
        kind: 'chat',
        label: `Chat with ${conv.otherUser?.name || 'Seller'}: ${conv.lastMessageText || conv.listing?.title}`,
        at: conv.lastMessageAt,
        to: `/buyer/messages?conversation=${conv._id}`,
      });
    });

    notifications.slice(0, 2).forEach((n) => {
      events.push({
        id: `notif-${n._id}`,
        kind: 'notification',
        label: n.title,
        at: n.createdAt,
        to: n.link || '/buyer/notifications',
      });
    });

    return events
      .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
      .slice(0, 4);
  }, [wishlist, offers, orders, conversations, notifications]);

  const firstName = user?.name ? user.name.trim().split(/\s+/)[0] : 'Customer';

  const statsCards = [
    {
      label: 'Wishlist',
      value: summary.favouritesCount ?? (wishlist.length || wishlistCount),
      to: '/buyer/wishlist',
      icon: Heart,
      iconBg: 'bg-[var(--color-surface-soft)] text-[var(--color-primary)]',
    },
    {
      label: 'My Chats',
      value: summary.activeChatsCount ?? (conversations.length || unreadMessages),
      to: '/buyer/messages',
      icon: MessageCircle,
      iconBg: 'bg-pink-500/10 text-[var(--color-primary)]',
    },
    {
      label: 'My Offers',
      value: summary.offersCount ?? offers.length,
      to: '/buyer/offers',
      icon: Tag,
      iconBg: 'bg-amber-500/12 text-amber-600 dark:text-amber-300',
    },
    {
      label: 'Notifications',
      value:
        summary.unreadNotificationsCount ??
        (notifications.length ? notifications.filter((n) => !n.isRead).length : unreadNotifications),
      to: '/buyer/notifications',
      icon: Bell,
      iconBg: 'bg-fuchsia-500/12 text-fuchsia-600 dark:text-fuchsia-300',
    },
  ];

  const quickActions = [
    {
      label: 'Explore Listings',
      to: '/',
      icon: Search,
      tile: 'border border-[var(--color-border)]/75 bg-[var(--color-surface-soft)]/55 hover:border-[var(--color-primary)] hover:bg-[var(--color-surface-soft)]',
      iconBg: 'text-[var(--color-primary)]',
    },
    {
      label: 'View Wishlist',
      to: '/buyer/wishlist',
      icon: Heart,
      tile: 'border border-[var(--color-border)]/75 bg-[var(--color-hero-from)]/55 hover:border-[var(--color-primary)] hover:bg-[var(--color-surface-soft)]',
      iconBg: 'text-[var(--color-primary)]',
    },
    {
      label: 'Continue Chats',
      to: '/buyer/messages',
      icon: MessageSquare,
      tile: 'border border-[var(--color-border)]/75 bg-[var(--color-surface-soft)]/55 hover:border-[var(--color-primary)] hover:bg-[var(--color-surface-soft)]',
      iconBg: 'text-fuchsia-600 dark:text-fuchsia-300',
    },
    {
      label: 'Track Orders',
      to: '/buyer/orders',
      icon: Tag,
      tile: 'border border-[var(--color-border)]/75 bg-[var(--color-hero-from)]/55 hover:border-[var(--color-primary)] hover:bg-[var(--color-surface-soft)]',
      iconBg: 'text-amber-600 dark:text-amber-300',
    },
    {
      label: isApprovedSellerUser(user) ? 'Seller Dashboard' : 'Become a Seller',
      to: isApprovedSellerUser(user) ? '/seller' : '/become-seller',
      icon: Store,
      tile: 'border border-[var(--color-border)]/75 bg-[var(--color-surface-soft)]/55 hover:border-[var(--color-primary)] hover:bg-[var(--color-surface-soft)]',
      iconBg: 'text-[var(--color-primary)]',
    },
  ];

  const displayViewedOrRecs: ListingItem[] = recentlyViewed.length > 0
    ? recentlyViewed.map((r) => r.listingId).slice(0, 6)
    : recommendations.slice(0, 6);

  return (
    <div className="space-y-5">
      {error && <ErrorRetryBanner message={error} onRetry={() => void loadDashboard({ skipCache: true })} />}
      {loading && !initialSnapshot && (
        <div className="flex items-center gap-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-3.5 py-2 text-xs text-[var(--color-text-muted)]">
          <SkeletonBlock theme="customer" className="h-3.5 w-3.5 rounded-full" />
          <span>Syncing your latest chats, offers, and recommendations…</span>
        </div>
      )}

      {/* Hero Welcome Banner matching SWAYYSL Website Silk Aesthetics */}
      <section className="relative overflow-hidden rounded-2xl border border-[var(--color-border)] bg-gradient-to-br from-[var(--color-hero-from)] via-[var(--color-surface)] to-[var(--color-hero-via)] px-5 py-6 shadow-[var(--shadow-card)] sm:px-7">
        {/* Subtle decorative skyline silhouette in brand rose */}
        <svg
          aria-hidden="true"
          viewBox="0 0 800 120"
          className="pointer-events-none absolute right-0 bottom-0 h-28 w-[640px] opacity-[0.07]"
          preserveAspectRatio="none"
        >
          <path
            d="M0,120 L0,85 L35,85 L35,55 L75,55 L75,90 L105,90 L105,40 L145,40 L145,75 L180,75 L180,30 L230,30 L230,85 L270,85 L270,45 L320,45 L320,90 L365,90 L365,20 L420,20 L420,80 L460,80 L460,50 L510,50 L510,95 L555,95 L555,35 L605,35 L605,82 L650,82 L650,55 L700,55 L700,88 L745,88 L745,42 L800,42 L800,120 Z"
            fill="currentColor"
            className="text-[var(--color-primary)]"
          />
        </svg>

        <div className="relative flex flex-wrap items-center justify-between gap-5">
          <div className="flex items-center gap-4">
            <div className="relative shrink-0">
              {user?.profileImage ? (
                <img
                  src={resolveMediaUrl(user.profileImage)}
                  alt={user.name}
                  className="h-16 w-16 rounded-full border-4 border-[var(--color-surface)] object-cover shadow-sm sm:h-[72px] sm:w-[72px]"
                />
              ) : (
                <div className="flex h-16 w-16 items-center justify-center rounded-full border-4 border-[var(--color-surface)] bg-[var(--color-surface-soft)] text-lg font-extrabold text-[var(--color-primary)] shadow-sm sm:h-[72px] sm:w-[72px]">
                  {firstName.slice(0, 2).toUpperCase()}
                </div>
              )}
              {user?.isVerified && (
                <span className="absolute right-0 bottom-0 flex h-6 w-6 items-center justify-center rounded-full border-2 border-[var(--color-surface)] bg-[var(--color-primary)] text-[var(--color-primary-text)] shadow-xs">
                  <BadgeCheck className="h-3.5 w-3.5" />
                </span>
              )}
            </div>

            <div>
              <h1 className="font-serif-display text-2xl font-bold tracking-tight text-[var(--color-text)] sm:text-3xl">
                Welcome back, {firstName}! <span aria-hidden="true">👋</span>
              </h1>
              <p className="mt-0.5 text-xs text-[var(--color-text-muted)] sm:text-[13px]">
                Your curated SWAYYSL marketplace activity at a glance.
              </p>
              <div className="mt-2.5">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-0.5 text-[11px] font-semibold ${
                    user?.isVerified
                      ? 'border-[var(--color-border)] bg-[var(--color-surface-soft)] text-[var(--color-primary)]'
                      : 'border-amber-300/60 bg-amber-500/12 text-amber-700 dark:text-amber-300'
                  }`}
                >
                  <BadgeCheck className="h-3.5 w-3.5" />
                  {user?.isVerified ? 'Verified Buyer Account' : 'Verification Pending'}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-5">
            <div className="max-w-[205px] space-y-2.5">
              <p className="text-xs leading-snug font-medium text-[var(--color-text-muted)]">
                Discover curated local deals or list your own items effortlessly.
              </p>
              <Link
                to="/"
                className="btn-primary inline-flex items-center gap-1.5 rounded-full px-5 py-2.5 text-xs font-semibold shadow-sm"
              >
                Explore Now <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            {/* Decorative SWAYYSL Rose Silk Bag Artwork */}
            <div className="hidden sm:block">
              <svg viewBox="0 0 96 96" className="h-24 w-24 drop-shadow-md" aria-hidden="true">
                <g transform="rotate(8 48 50)">
                  <path
                    d="M36 27v-4a12 12 0 0 1 24 0v4"
                    fill="none"
                    stroke="#880e4f"
                    strokeWidth="4"
                    strokeLinecap="round"
                  />
                  <rect x="20" y="25" width="56" height="54" rx="12" fill="url(#heroPinkBagGrad)" />
                  <defs>
                    <linearGradient id="heroPinkBagGrad" x1="20" y1="25" x2="76" y2="79" gradientUnits="userSpaceOnUse">
                      <stop offset="0%" stopColor="#ff4d8d" />
                      <stop offset="55%" stopColor="#e91e63" />
                      <stop offset="100%" stopColor="#b0104a" />
                    </linearGradient>
                  </defs>
                  <text
                    x="48"
                    y="61"
                    textAnchor="middle"
                    fill="#ffffff"
                    fontSize="28"
                    fontWeight="800"
                    fontFamily="Playfair Display, Georgia, serif"
                  >
                    S
                  </text>
                </g>
              </svg>
            </div>
          </div>
        </div>
      </section>

      <RoleSwitcher currentPanel="buyer" variant="card" />

      {/* Main 12-Col Grid (9 Cols Main + 3 Cols Promo/Support Rail) */}
      <div className="grid gap-5 xl:grid-cols-12">
        <div className="space-y-5 xl:col-span-9">
          {/* 4 KPI Cards */}
          <section aria-label="Overview statistics" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {statsCards.map((card) => {
              const Icon = card.icon;
              return (
                <Link
                  key={card.label}
                  to={card.to}
                  className="market-card group flex items-center justify-between gap-3 p-4 hover:-translate-y-0.5 hover:border-[var(--color-primary)]"
                >
                  <div className="flex items-center gap-3.5">
                    <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${card.iconBg}`}>
                      <Icon className="h-5 w-5" />
                    </span>
                    <div>
                      <p className="font-serif-display text-2xl font-bold tracking-tight text-[var(--color-text)]">
                        {card.value}
                      </p>
                      <p className="text-xs font-medium text-[var(--color-text-muted)]">{card.label}</p>
                    </div>
                  </div>
                  <span className="self-end inline-flex items-center gap-0.5 text-[11px] font-semibold text-[var(--color-text-subtle)] transition group-hover:text-[var(--color-primary)]">
                    View <ArrowRight className="h-3 w-3" />
                  </span>
                </Link>
              );
            })}
          </section>

          {/* Quick Actions */}
          <section className="market-card p-5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Zap className="h-4 w-4 fill-[var(--color-primary)] text-[var(--color-primary)]" />
                <h2 className="font-serif-display text-base font-bold text-[var(--color-text)]">Quick Actions</h2>
              </div>
              <Link to="/" className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--color-primary)] hover:underline">
                Explore more <ArrowRight className="h-3 w-3" />
              </Link>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
              {quickActions.map((qa) => {
                const Icon = qa.icon;
                return (
                  <Link
                    key={qa.label}
                    to={qa.to}
                    className={`flex flex-col items-center justify-center gap-2 rounded-2xl px-3 py-4 text-center transition ${qa.tile}`}
                  >
                    <span className="flex h-10 w-10 items-center justify-center rounded-full border border-[var(--color-border)] bg-[var(--color-surface)] shadow-2xs">
                      <Icon className={`h-4 w-4 ${qa.iconBg}`} />
                    </span>
                    <span className="text-xs font-bold text-[var(--color-text)]">{qa.label}</span>
                  </Link>
                );
              })}
            </div>
          </section>

          {/* 3-Column Middle Row: Recent Seller Chats | My Offers | My Orders */}
          <div className="grid gap-4 md:grid-cols-3">
            {/* Recent Seller Chats */}
            <section className="market-card flex flex-col p-4">
              <div className="flex items-center justify-between gap-2 pb-3">
                <div className="flex items-center gap-2">
                  <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-[var(--color-surface-soft)] text-[var(--color-primary)]">
                    <MessageSquare className="h-3.5 w-3.5" />
                  </span>
                  <h2 className="font-serif-display text-sm font-bold text-[var(--color-text)]">Recent Seller Chats</h2>
                </div>
                <Link
                  to="/buyer/messages"
                  className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[var(--color-primary)] hover:underline"
                >
                  View all <ArrowRight className="h-3 w-3" />
                </Link>
              </div>

              <div className="flex-1 divide-y divide-[var(--color-border)]/70">
                {conversations.length === 0 ? (
                  <EmptyStateCard
                    icon={MessageSquare}
                    title="No conversations yet."
                    subtitle="Contact sellers to start your first conversation."
                    actionLabel="Explore Marketplace"
                    actionTo="/"
                  />
                ) : (
                  conversations.slice(0, 3).map((conv) => {
                    const thumb = conv.listing?.images?.[0]?.url;
                    return (
                      <Link
                        key={conv._id}
                        to={`/buyer/messages?conversation=${conv._id}`}
                        className="flex items-center justify-between gap-2.5 rounded-xl px-1.5 py-2.5 transition hover:bg-[var(--color-surface-soft)]/50"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <div className="h-10 w-10 shrink-0 overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-soft)]">
                            {thumb ? (
                              <img
                                src={resolveMediaUrl(thumb)}
                                alt={conv.listing?.title || 'Product'}
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center text-[var(--color-text-subtle)]">
                                <Package className="h-4 w-4" />
                              </div>
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-xs font-bold text-[var(--color-text)]">
                              {conv.otherUser?.name || 'Seller'}
                            </p>
                            <p className="truncate text-[11px] text-[var(--color-text-muted)]">
                              {conv.lastMessageText || conv.listing?.title || 'Message'}
                            </p>
                          </div>
                        </div>

                        <div className="flex shrink-0 flex-col items-end gap-1">
                          <span className="text-[10px] text-[var(--color-text-subtle)]">
                            {formatShortRelative(conv.lastMessageAt)}
                          </span>
                          {conv.unreadCount > 0 && (
                            <span className="flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[var(--color-primary)] px-1 text-[10px] font-bold text-[var(--color-primary-text)]">
                              {conv.unreadCount}
                            </span>
                          )}
                        </div>
                      </Link>
                    );
                  })
                )}
              </div>
            </section>

            {/* My Offers */}
            <section className="market-card flex flex-col p-4">
              <div className="flex items-center justify-between gap-2 pb-3">
                <div className="flex items-center gap-2">
                  <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-amber-500/12 text-amber-600 dark:text-amber-300">
                    <Tag className="h-3.5 w-3.5" />
                  </span>
                  <h2 className="font-serif-display text-sm font-bold text-[var(--color-text)]">My Offers</h2>
                </div>
                <Link
                  to="/buyer/offers"
                  className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[var(--color-primary)] hover:underline"
                >
                  View all <ArrowRight className="h-3 w-3" />
                </Link>
              </div>

              <div className="flex-1 divide-y divide-[var(--color-border)]/70">
                {offers.length === 0 ? (
                  <EmptyStateCard
                    icon={Tag}
                    title="No price offers yet."
                    subtitle="Make an offer on any negotiable listing."
                  />
                ) : (
                  offers.slice(0, 3).map((offer) => {
                    const img = offer.listingId?.images?.[0]?.url;
                    return (
                      <Link
                        key={offer._id}
                        to="/buyer/offers"
                        className="flex items-center justify-between gap-2.5 rounded-xl px-1.5 py-2.5 transition hover:bg-[var(--color-surface-soft)]/50"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <div className="h-10 w-10 shrink-0 overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-soft)]">
                            {img ? (
                              <img
                                src={resolveMediaUrl(img)}
                                alt={offer.listingId?.title || 'Offer item'}
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center text-[var(--color-text-subtle)]">
                                <Package className="h-4 w-4" />
                              </div>
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-xs font-bold text-[var(--color-text)]">
                              {offer.listingId?.title || 'Listing'}
                            </p>
                            <p className="truncate text-[11px] text-[var(--color-text-muted)]">
                              {formatInr(offer.originalListingPrice)} →{' '}
                              <span className="font-semibold text-[var(--color-primary)]">
                                {formatInr(offer.offeredPrice)}
                              </span>
                            </p>
                          </div>
                        </div>

                        <div className="flex shrink-0 flex-col items-end gap-1">
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${pillClass(offer.status)}`}>
                            {offer.status.charAt(0) + offer.status.slice(1).toLowerCase()}
                          </span>
                          <span className="text-[10px] text-[var(--color-text-subtle)]">
                            {formatShortRelative(offer.createdAt)}
                          </span>
                        </div>
                      </Link>
                    );
                  })
                )}
              </div>
            </section>

            {/* My Orders */}
            <section className="market-card flex flex-col p-4">
              <div className="flex items-center justify-between gap-2 pb-3">
                <div className="flex items-center gap-2">
                  <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-[var(--color-surface-soft)] text-[var(--color-primary)]">
                    <ShoppingBag className="h-3.5 w-3.5" />
                  </span>
                  <h2 className="font-serif-display text-sm font-bold text-[var(--color-text)]">My Orders</h2>
                </div>
                <Link
                  to="/buyer/orders"
                  className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[var(--color-primary)] hover:underline"
                >
                  View all <ArrowRight className="h-3 w-3" />
                </Link>
              </div>

              <div className="flex-1 divide-y divide-[var(--color-border)]/70">
                {orders.length === 0 ? (
                  <EmptyStateCard
                    icon={ShoppingBag}
                    title="No orders yet."
                    subtitle="Purchases and invoices will appear here."
                  />
                ) : (
                  orders.slice(0, 3).map((order) => {
                    const img = order.listingId?.images?.[0]?.url;
                    return (
                      <Link
                        key={order._id}
                        to="/buyer/orders"
                        className="flex items-center justify-between gap-2.5 rounded-xl px-1.5 py-2.5 transition hover:bg-[var(--color-surface-soft)]/50"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <div className="h-10 w-10 shrink-0 overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-soft)]">
                            {img ? (
                              <img
                                src={resolveMediaUrl(img)}
                                alt={order.listingId?.title || 'Order item'}
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center text-[var(--color-text-subtle)]">
                                <Package className="h-4 w-4" />
                              </div>
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-xs font-bold text-[var(--color-text)]">
                              {order.listingId?.title || `Order #${order.orderNumber}`}
                            </p>
                            <p className="text-[11px] font-semibold text-[var(--color-text-muted)]">
                              {formatInr(order.totalAmount)}
                            </p>
                            <span
                              className={`mt-1 inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold ${pillClass(
                                order.status
                              )}`}
                            >
                              {order.status.replace(/_/g, ' ')}
                            </span>
                          </div>
                        </div>

                        <span className="shrink-0 self-start text-[10px] text-[var(--color-text-subtle)]">
                          {new Date(order.createdAt).toLocaleDateString('en-IN', {
                            day: 'numeric',
                            month: 'short',
                            year: 'numeric',
                          })}
                        </span>
                      </Link>
                    );
                  })
                )}
              </div>
            </section>
          </div>

          {/* Bottom Row: Recently Viewed / Recommendations + Recent Activity */}
          <div className="grid gap-4 lg:grid-cols-12">
            <section className="market-card p-4 lg:col-span-7">
              <div className="flex items-center justify-between gap-2 pb-3">
                <div className="flex items-center gap-2">
                  <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-[var(--color-surface-soft)] text-[var(--color-primary)]">
                    <Eye className="h-3.5 w-3.5" />
                  </span>
                  <h2 className="font-serif-display text-sm font-bold text-[var(--color-text)]">
                    {recentlyViewed.length > 0 ? 'Recently Viewed' : 'Recommended For You'}
                  </h2>
                </div>
                <Link
                  to={recentlyViewed.length > 0 ? '/buyer/recently-viewed' : '/'}
                  className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[var(--color-primary)] hover:underline"
                >
                  View all <ArrowRight className="h-3 w-3" />
                </Link>
              </div>

              {displayViewedOrRecs.length === 0 ? (
                <EmptyStateCard
                  icon={Eye}
                  title="No viewed listings yet."
                  subtitle="Products you view in the marketplace will appear here."
                  actionLabel="Explore Marketplace"
                  actionTo="/"
                />
              ) : (
                <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-5">
                  {displayViewedOrRecs.slice(0, 5).map((item) => {
                    const img = item.images?.[0]?.url;
                    return (
                      <Link
                        key={item._id}
                        to={`/listings/${item._id}`}
                        title={`${item.title} · ${formatInr(item.price)}`}
                        className="group overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-input)] p-1.5 transition hover:border-[var(--color-primary)] hover:bg-[var(--color-surface)] hover:shadow-sm"
                      >
                        <div className="aspect-square w-full overflow-hidden rounded-lg bg-[var(--color-surface-soft)]">
                          {img ? (
                            <img
                              src={resolveMediaUrl(img)}
                              alt={item.title}
                              loading="lazy"
                              className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-[var(--color-text-subtle)]">
                              <Package className="h-5 w-5" />
                            </div>
                          )}
                        </div>
                        <p className="mt-1.5 truncate text-[10px] font-medium text-[var(--color-text)]">
                          {item.title}
                        </p>
                        <p className="truncate text-[11px] font-bold text-[var(--color-primary)]">
                          {formatInr(item.price)}
                        </p>
                      </Link>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="market-card p-4 lg:col-span-5">
              <div className="flex items-center justify-between gap-2 pb-3">
                <div className="flex items-center gap-2">
                  <Activity className="h-4 w-4 text-[var(--color-primary)]" />
                  <h2 className="font-serif-display text-sm font-bold text-[var(--color-text)]">Recent Activity</h2>
                </div>
                <Link to="/buyer/notifications" className="text-[11px] font-semibold text-[var(--color-primary)] hover:underline">
                  Log
                </Link>
              </div>

              {recentActivity.length === 0 ? (
                <EmptyStateCard
                  icon={Activity}
                  title="No recent activity."
                  subtitle="Your wishlist saves, offers, chats, and order events appear here."
                />
              ) : (
                <div className="space-y-2.5">
                  {recentActivity.map((ev) => {
                    const badge =
                      ev.kind === 'wishlist'
                        ? { Icon: Heart, cls: 'bg-[var(--color-surface-soft)] text-[var(--color-primary)]' }
                        : ev.kind === 'offer'
                          ? { Icon: Tag, cls: 'bg-amber-500/12 text-amber-600 dark:text-amber-300' }
                          : ev.kind === 'order'
                            ? { Icon: CheckCircle2, cls: 'bg-[var(--color-success-bg)] text-[var(--color-success-text)]' }
                            : { Icon: MessageSquare, cls: 'bg-fuchsia-500/12 text-fuchsia-600 dark:text-fuchsia-300' };
                    const Icon = badge.Icon;
                    return (
                      <Link
                        key={ev.id}
                        to={ev.to}
                        className="flex items-center justify-between gap-2.5 rounded-xl px-1.5 py-1 transition hover:bg-[var(--color-surface-soft)]/50"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span
                            className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${badge.cls}`}
                          >
                            <Icon className="h-3 w-3" />
                          </span>
                          <span className="truncate text-xs font-medium text-[var(--color-text)]">{ev.label}</span>
                        </div>
                        <span className="shrink-0 text-[10px] text-[var(--color-text-subtle)]">
                          {formatShortRelative(ev.at)}
                        </span>
                      </Link>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        </div>

        {/* Right Promo & Support Rail */}
        <aside className="space-y-5 xl:col-span-3">
          {/* Website-Matched Plum & Rose Sell Card */}
          <div className="relative flex min-h-[295px] flex-col justify-between overflow-hidden rounded-2xl bg-gradient-to-br from-[#2b0918] via-[#5c0d31] to-[#880e4f] p-5 text-white ring-1 ring-[#f5a3c7]/25 shadow-[var(--shadow-card)]">
            <div>
              <h2 className="font-serif-display text-xl font-bold tracking-tight">
                {isApprovedSellerUser(user) ? 'Seller Studio Ready' : 'Sell on SWAYYSL'}
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-pink-100/90">
                {user?.sellerStatus === 'PENDING_VERIFICATION'
                  ? 'Your seller application is under review. Check verification status anytime.'
                  : user?.sellerStatus === 'REJECTED'
                    ? 'Your previous seller application needs updates. Review the reason and reapply.'
                    : user?.sellerStatus === 'SUSPENDED' || user?.sellerStatus === 'BLOCKED'
                      ? 'Your seller account privileges are currently paused. View details.'
                      : isApprovedSellerUser(user)
                        ? 'Switch directly to your Seller Dashboard to manage listings, offers, and orders.'
                        : 'Turn your unused items into cash using your same SWAYYSL customer account!'}
              </p>
              <div className="mt-4">
                <RoleSwitcher currentPanel="buyer" variant="header" />
              </div>
            </div>

            {/* Decorative Shop-on-Phone & Pink S Bag Artwork */}
            <div className="mt-4 flex justify-end">
              <svg viewBox="0 0 180 120" className="h-28 w-44" aria-hidden="true">
                <g transform="translate(46, 8) rotate(-4)">
                  <rect x="12" y="14" width="76" height="96" rx="12" fill="#241321" stroke="#f5a3c7" strokeOpacity="0.45" strokeWidth="2.5" />
                  <rect x="18" y="22" width="64" height="80" rx="7" fill="#fff3f8" />
                  {/* Striped Storefront Awning */}
                  <path d="M4 22 L18 6 L82 6 L96 22 Z" fill="#e91e63" />
                  <path d="M22 6 L34 6 L30 22 L18 22 Z" fill="#ffffff" />
                  <path d="M46 6 L58 6 L56 22 L44 22 Z" fill="#ffffff" />
                  <path d="M70 6 L82 6 L84 22 L72 22 Z" fill="#ffffff" />
                  {/* Bag inside store screen */}
                  <path
                    d="M42 46 v-3 a8 8 0 0 1 16 0 v3"
                    fill="none"
                    stroke="#880e4f"
                    strokeWidth="2.5"
                  />
                  <rect x="33" y="45" width="34" height="34" rx="7" fill="#e91e63" />
                  <text
                    x="50"
                    y="68"
                    textAnchor="middle"
                    fill="#ffffff"
                    fontSize="18"
                    fontWeight="800"
                    fontFamily="Playfair Display, Georgia, serif"
                  >
                    S
                  </text>
                </g>
              </svg>
            </div>
          </div>

          {/* Blush Silk Support Card */}
          <div className="rounded-2xl border border-[var(--color-border)] bg-gradient-to-br from-[var(--color-hero-from)] to-[var(--color-surface)] p-5 text-center shadow-[var(--shadow-card)]">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-primary)] shadow-2xs">
              <Headphones className="h-6 w-6" />
            </div>
            <h3 className="font-serif-display mt-3 text-base font-bold text-[var(--color-text)]">Need Help?</h3>
            <p className="mt-1 text-xs leading-relaxed text-[var(--color-text-muted)]">
              Our support team is here for you 24/7.
            </p>
            <Link
              to="/buyer/disputes"
              className="btn-soft mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-full px-4 py-2.5 text-xs font-bold"
            >
              Contact Support <ArrowRight className="h-3.5 w-3.5 text-[var(--color-primary)]" />
            </Link>
          </div>
        </aside>
      </div>
    </div>
  );
}
