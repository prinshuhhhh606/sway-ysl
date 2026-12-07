import { useCallback, useEffect, useMemo, useState } from 'react';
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
import { marketplaceApi } from '../../api/marketplace.api';
import { sellerApi } from '../../api/seller.api';
import { useAuth } from '../../context/AuthContext';
import { useSellerSocket } from '../../context/SellerSocketContext';
import { usePageMeta } from '../../utils/usePageMeta';
import { resolveMediaUrl } from '../../utils/mediaUrl';
import { SkeletonBlock } from '../../components/common/SkeletonLoader';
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
    return 'bg-emerald-50 text-emerald-700 border border-emerald-200/70';
  }
  if (status === 'PENDING' || status === 'COUNTERED' || status === 'NEW' || status === 'RETURN_REQUESTED') {
    return 'bg-amber-50 text-amber-700 border border-amber-200/70';
  }
  if (status === 'REJECTED' || status === 'EXPIRED' || status === 'CANCELLED') {
    return 'bg-red-50 text-red-700 border border-red-200/70';
  }
  return 'bg-slate-100 text-slate-700 border border-slate-200/70';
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

export function CustomerDashboardPage() {
  usePageMeta({
    title: 'Customer Hub · SWAYYSL',
    description: 'Your personalized SWAYYSL buyer workspace for wishlist, chats, offers, orders, and alerts.',
  });

  const { user } = useAuth();
  const { onIncomingMessage, onIncomingNotification, onOfferUpdated } = useSellerSocket();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  useEffect(() => {
    const legacyTab = (searchParams.get('tab') || '').toLowerCase();
    if (legacyTab && LEGACY_TAB_MAP[legacyTab]) {
      navigate(LEGACY_TAB_MAP[legacyTab], { replace: true });
    }
  }, [searchParams, navigate]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [summary, setSummary] = useState<Record<string, number>>({});
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [offers, setOffers] = useState<OfferItem[]>([]);
  const [orders, setOrders] = useState<OrderItem[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [wishlist, setWishlist] = useState<ListingItem[]>([]);
  const [recentlyViewed, setRecentlyViewed] = useState<Array<{ listingId: ListingItem; viewedAt: string }>>([]);
  const [recommendations, setRecommendations] = useState<ListingItem[]>([]);

  const loadDashboard = useCallback(async () => {
    setError('');
    try {
      const city = user?.preferredLocation?.city || user?.location?.city || undefined;
      const results = await Promise.allSettled([
        authApi.getBuyerDashboard(),
        sellerApi.getConversations({ role: 'buyer' }),
        sellerApi.getBuyerOffers(),
        sellerApi.getBuyerOrders(),
        sellerApi.getNotifications('ALL'),
        marketplaceApi.getWishlist(),
        marketplaceApi.getActivity(),
        marketplaceApi.discover(city ? { city } : undefined),
      ]);

      const [dashRes, convRes, offerRes, orderRes, notifRes, wishRes, actRes, discRes] = results;

      if (dashRes.status === 'fulfilled') setSummary(dashRes.value.data.data.summary || {});
      if (convRes.status === 'fulfilled') setConversations(convRes.value.data.data.conversations || []);
      if (offerRes.status === 'fulfilled') setOffers(offerRes.value.data.data.offers || []);
      if (orderRes.status === 'fulfilled') setOrders(orderRes.value.data.data.orders || []);
      if (notifRes.status === 'fulfilled') setNotifications(notifRes.value.data.data.items || []);
      if (wishRes.status === 'fulfilled') setWishlist(wishRes.value.data.data.items || []);
      if (actRes.status === 'fulfilled') {
        setRecentlyViewed((actRes.value.data.data.history?.recentlyViewed || []).filter((r) => r.listingId));
      }
      if (discRes.status === 'fulfilled') {
        const d = discRes.value.data.data;
        const recs = d.recommendedForYou?.length
          ? d.recommendedForYou
          : d.trending?.length
            ? d.trending
            : d.newlyAdded || [];
        setRecommendations(recs.slice(0, 6));
      }

      if (results.every((r) => r.status === 'rejected')) {
        setError('Unable to load your dashboard metrics right now.');
      }
    } catch (err) {
      setError(extractApiError(err, 'Unable to load your dashboard metrics right now.'));
    } finally {
      setLoading(false);
    }
  }, [user?.preferredLocation?.city, user?.location?.city]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    const unsubMsg = onIncomingMessage(() => loadDashboard());
    const unsubNotif = onIncomingNotification(() => loadDashboard());
    const unsubOffer = onOfferUpdated(() => loadDashboard());
    return () => {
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
      value: summary.favouritesCount ?? wishlist.length,
      to: '/buyer/wishlist',
      icon: Heart,
      iconBg: 'bg-rose-50 text-rose-500',
    },
    {
      label: 'My Chats',
      value: summary.activeChatsCount ?? conversations.length,
      to: '/buyer/messages',
      icon: MessageCircle,
      iconBg: 'bg-blue-50 text-blue-600',
    },
    {
      label: 'My Offers',
      value: summary.offersCount ?? offers.length,
      to: '/buyer/offers',
      icon: Tag,
      iconBg: 'bg-amber-50 text-amber-500',
    },
    {
      label: 'Notifications',
      value: summary.unreadNotificationsCount ?? notifications.filter((n) => !n.isRead).length,
      to: '/buyer/notifications',
      icon: Bell,
      iconBg: 'bg-purple-50 text-purple-600',
    },
  ];

  const quickActions = [
    { label: 'Explore Listings', to: '/', icon: Search, tile: 'bg-[#eefaf4] hover:bg-[#e1f5eb]', iconBg: 'text-emerald-600' },
    { label: 'View Wishlist', to: '/buyer/wishlist', icon: Heart, tile: 'bg-[#fdf1f6] hover:bg-[#fbe3ee]', iconBg: 'text-rose-500' },
    { label: 'Continue Chats', to: '/buyer/messages', icon: MessageSquare, tile: 'bg-[#ebf9f5] hover:bg-[#dbf3ec]', iconBg: 'text-emerald-600' },
    { label: 'Track Orders', to: '/buyer/orders', icon: Tag, tile: 'bg-[#fff5ec] hover:bg-[#ffead7]', iconBg: 'text-orange-500' },
    { label: 'Seller Studio', to: '/seller', icon: Store, tile: 'bg-[#f1f3ff] hover:bg-[#e5e9ff]', iconBg: 'text-indigo-500' },
  ];

  const displayViewedOrRecs: ListingItem[] = recentlyViewed.length > 0
    ? recentlyViewed.map((r) => r.listingId).slice(0, 6)
    : recommendations.slice(0, 6);

  if (loading) {
    return (
      <div className="space-y-5" role="status" aria-label="Loading customer dashboard">
        <SkeletonBlock theme="customer" className="h-32 w-full rounded-2xl" />
        <div className="grid gap-5 xl:grid-cols-12">
          <div className="space-y-5 xl:col-span-9">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="customer-card p-5">
                  <SkeletonBlock theme="customer" className="h-16 w-full" />
                </div>
              ))}
            </div>
            <SkeletonBlock theme="customer" className="h-36 w-full rounded-2xl" />
            <div className="grid gap-4 md:grid-cols-3">
              {Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="customer-card p-4">
                  <SkeletonBlock theme="customer" className="h-44 w-full" />
                </div>
              ))}
            </div>
          </div>
          <div className="space-y-5 xl:col-span-3">
            <SkeletonBlock theme="customer" className="h-72 w-full rounded-2xl" />
            <SkeletonBlock theme="customer" className="h-44 w-full rounded-2xl" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {error && <ErrorRetryBanner message={error} onRetry={loadDashboard} />}

      {/* Hero Welcome Banner matching uploaded visual design */}
      <section className="relative overflow-hidden rounded-2xl border border-slate-200/80 bg-gradient-to-r from-[#ffffff] via-[#f1f7fe] to-[#dcf2eb] px-5 py-5 shadow-[0_2px_14px_rgba(15,23,42,0.03)] sm:px-7">
        {/* Subtle decorative skyline silhouette */}
        <svg
          aria-hidden="true"
          viewBox="0 0 800 120"
          className="pointer-events-none absolute right-0 bottom-0 h-28 w-[640px] opacity-[0.07]"
          preserveAspectRatio="none"
        >
          <path
            d="M0,120 L0,85 L35,85 L35,55 L75,55 L75,90 L105,90 L105,40 L145,40 L145,75 L180,75 L180,30 L230,30 L230,85 L270,85 L270,45 L320,45 L320,90 L365,90 L365,20 L420,20 L420,80 L460,80 L460,50 L510,50 L510,95 L555,95 L555,35 L605,35 L605,82 L650,82 L650,55 L700,55 L700,88 L745,88 L745,42 L800,42 L800,120 Z"
            fill="#0b3b2c"
          />
        </svg>

        <div className="relative flex flex-wrap items-center justify-between gap-5">
          <div className="flex items-center gap-4">
            <div className="relative shrink-0">
              {user?.profileImage ? (
                <img
                  src={resolveMediaUrl(user.profileImage)}
                  alt={user.name}
                  className="h-16 w-16 rounded-full border-4 border-white object-cover shadow-sm sm:h-[72px] sm:w-[72px]"
                />
              ) : (
                <div className="flex h-16 w-16 items-center justify-center rounded-full border-4 border-white bg-emerald-100 text-lg font-extrabold text-emerald-700 shadow-sm sm:h-[72px] sm:w-[72px]">
                  {firstName.slice(0, 2).toUpperCase()}
                </div>
              )}
              {user?.isVerified && (
                <span className="absolute right-0 bottom-0 flex h-6 w-6 items-center justify-center rounded-full border-2 border-white bg-[#109b63] text-white shadow-xs">
                  <BadgeCheck className="h-3.5 w-3.5" />
                </span>
              )}
            </div>

            <div>
              <h1 className="text-xl font-extrabold tracking-tight text-slate-900 sm:text-2xl">
                Welcome back, {firstName}! <span aria-hidden="true">👋</span>
              </h1>
              <p className="mt-0.5 text-xs text-slate-600 sm:text-[13px]">
                Your marketplace activity at a glance.
              </p>
              <div className="mt-2">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                    user?.isVerified
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                      : 'border-amber-200 bg-amber-50 text-amber-800'
                  }`}
                >
                  <BadgeCheck className="h-3.5 w-3.5" />
                  {user?.isVerified ? 'Verified Account' : 'Verification Pending'}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-5">
            <div className="max-w-[190px] space-y-2.5">
              <p className="text-xs leading-snug font-medium text-slate-700">
                Discover amazing deals or sell your stuff easily!
              </p>
              <Link
                to="/"
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0d3b2b] px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-[#08281c]"
              >
                Explore Now <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            {/* Decorative SWAYYSL Emerald Bag Artwork */}
            <div className="hidden sm:block">
              <svg viewBox="0 0 96 96" className="h-24 w-24 drop-shadow-md" aria-hidden="true">
                <g transform="rotate(8 48 50)">
                  <path
                    d="M36 27v-4a12 12 0 0 1 24 0v4"
                    fill="none"
                    stroke="#0d543b"
                    strokeWidth="4"
                    strokeLinecap="round"
                  />
                  <rect x="20" y="25" width="56" height="54" rx="11" fill="url(#heroBagGrad)" />
                  <defs>
                    <linearGradient id="heroBagGrad" x1="20" y1="25" x2="76" y2="79" gradientUnits="userSpaceOnUse">
                      <stop offset="0%" stopColor="#16b97b" />
                      <stop offset="100%" stopColor="#096f49" />
                    </linearGradient>
                  </defs>
                  <text
                    x="48"
                    y="61"
                    textAnchor="middle"
                    fill="#ffffff"
                    fontSize="28"
                    fontWeight="800"
                    fontFamily="Inter, system-ui, sans-serif"
                  >
                    S
                  </text>
                </g>
              </svg>
            </div>
          </div>
        </div>
      </section>

      {/* Main 12-Col Grid matching Reference Layout (9 Cols Main + 3 Cols Promo/Support Rail) */}
      <div className="grid gap-5 xl:grid-cols-12">
        <div className="space-y-5 xl:col-span-9">
          {/* 4 Pastel KPI Cards */}
          <section aria-label="Overview statistics" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {statsCards.map((card) => {
              const Icon = card.icon;
              return (
                <Link
                  key={card.label}
                  to={card.to}
                  className="customer-card group flex items-center justify-between gap-3 p-4 hover:border-slate-300"
                >
                  <div className="flex items-center gap-3.5">
                    <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${card.iconBg}`}>
                      <Icon className="h-5 w-5" />
                    </span>
                    <div>
                      <p className="text-2xl font-extrabold tracking-tight text-slate-900">
                        {card.value}
                      </p>
                      <p className="text-xs font-medium text-slate-500">{card.label}</p>
                    </div>
                  </div>
                  <span className="self-end inline-flex items-center gap-0.5 text-[11px] font-semibold text-slate-400 transition group-hover:text-[#109b63]">
                    View <ArrowRight className="h-3 w-3" />
                  </span>
                </Link>
              );
            })}
          </section>

          {/* Quick Actions */}
          <section className="customer-card p-5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Zap className="h-4 w-4 text-amber-500 fill-amber-400" />
                <h2 className="text-sm font-bold text-slate-900">Quick Actions</h2>
              </div>
              <Link to="/" className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-[#109b63]">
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
                    <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white shadow-xs">
                      <Icon className={`h-4 w-4 ${qa.iconBg}`} />
                    </span>
                    <span className="text-xs font-bold text-slate-800">{qa.label}</span>
                  </Link>
                );
              })}
            </div>
          </section>

          {/* 3-Column Middle Row: Recent Seller Chats | My Offers | My Orders */}
          <div className="grid gap-4 md:grid-cols-3">
            {/* Recent Seller Chats */}
            <section className="customer-card flex flex-col p-4">
              <div className="flex items-center justify-between gap-2 pb-3">
                <div className="flex items-center gap-2">
                  <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
                    <MessageSquare className="h-3.5 w-3.5" />
                  </span>
                  <h2 className="text-xs font-bold text-slate-900">Recent Seller Chats</h2>
                </div>
                <Link
                  to="/buyer/messages"
                  className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#109b63] hover:underline"
                >
                  View all <ArrowRight className="h-3 w-3" />
                </Link>
              </div>

              <div className="flex-1 divide-y divide-slate-100">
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
                        className="flex items-center justify-between gap-2.5 py-2.5 transition hover:bg-slate-50/70 rounded-lg px-1"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <div className="h-10 w-10 shrink-0 overflow-hidden rounded-xl bg-slate-100">
                            {thumb ? (
                              <img
                                src={resolveMediaUrl(thumb)}
                                alt={conv.listing?.title || 'Product'}
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center text-slate-400">
                                <Package className="h-4 w-4" />
                              </div>
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-xs font-bold text-slate-900">
                              {conv.otherUser?.name || 'Seller'}
                            </p>
                            <p className="truncate text-[11px] text-slate-500">
                              {conv.lastMessageText || conv.listing?.title || 'Message'}
                            </p>
                          </div>
                        </div>

                        <div className="flex shrink-0 flex-col items-end gap-1">
                          <span className="text-[10px] text-slate-400">
                            {formatShortRelative(conv.lastMessageAt)}
                          </span>
                          {conv.unreadCount > 0 && (
                            <span className="flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#109b63] px-1 text-[10px] font-bold text-white">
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
            <section className="customer-card flex flex-col p-4">
              <div className="flex items-center justify-between gap-2 pb-3">
                <div className="flex items-center gap-2">
                  <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-amber-50 text-amber-600">
                    <Tag className="h-3.5 w-3.5" />
                  </span>
                  <h2 className="text-xs font-bold text-slate-900">My Offers</h2>
                </div>
                <Link
                  to="/buyer/offers"
                  className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#109b63] hover:underline"
                >
                  View all <ArrowRight className="h-3 w-3" />
                </Link>
              </div>

              <div className="flex-1 divide-y divide-slate-100">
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
                        className="flex items-center justify-between gap-2.5 py-2.5 transition hover:bg-slate-50/70 rounded-lg px-1"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <div className="h-10 w-10 shrink-0 overflow-hidden rounded-xl bg-slate-100">
                            {img ? (
                              <img
                                src={resolveMediaUrl(img)}
                                alt={offer.listingId?.title || 'Offer item'}
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center text-slate-400">
                                <Package className="h-4 w-4" />
                              </div>
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-xs font-bold text-slate-900">
                              {offer.listingId?.title || 'Listing'}
                            </p>
                            <p className="truncate text-[11px] text-slate-500">
                              {formatInr(offer.originalListingPrice)} →{' '}
                              <span className="font-semibold text-slate-900">
                                {formatInr(offer.offeredPrice)}
                              </span>
                            </p>
                          </div>
                        </div>

                        <div className="flex shrink-0 flex-col items-end gap-1">
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${pillClass(offer.status)}`}>
                            {offer.status.charAt(0) + offer.status.slice(1).toLowerCase()}
                          </span>
                          <span className="text-[10px] text-slate-400">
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
            <section className="customer-card flex flex-col p-4">
              <div className="flex items-center justify-between gap-2 pb-3">
                <div className="flex items-center gap-2">
                  <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
                    <ShoppingBag className="h-3.5 w-3.5" />
                  </span>
                  <h2 className="text-xs font-bold text-slate-900">My Orders</h2>
                </div>
                <Link
                  to="/buyer/orders"
                  className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#109b63] hover:underline"
                >
                  View all <ArrowRight className="h-3 w-3" />
                </Link>
              </div>

              <div className="flex-1 divide-y divide-slate-100">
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
                        className="flex items-center justify-between gap-2.5 py-2.5 transition hover:bg-slate-50/70 rounded-lg px-1"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <div className="h-10 w-10 shrink-0 overflow-hidden rounded-xl bg-slate-100">
                            {img ? (
                              <img
                                src={resolveMediaUrl(img)}
                                alt={order.listingId?.title || 'Order item'}
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center text-slate-400">
                                <Package className="h-4 w-4" />
                              </div>
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-xs font-bold text-slate-900">
                              {order.listingId?.title || `Order #${order.orderNumber}`}
                            </p>
                            <p className="text-[11px] font-semibold text-slate-700">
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

                        <span className="shrink-0 self-start text-[10px] text-slate-400">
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
            <section className="customer-card p-4 lg:col-span-7">
              <div className="flex items-center justify-between gap-2 pb-3">
                <div className="flex items-center gap-2">
                  <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
                    <Eye className="h-3.5 w-3.5" />
                  </span>
                  <h2 className="text-xs font-bold text-slate-900">
                    {recentlyViewed.length > 0 ? 'Recently Viewed' : 'Recommended For You'}
                  </h2>
                </div>
                <Link
                  to={recentlyViewed.length > 0 ? '/buyer/recently-viewed' : '/'}
                  className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#109b63] hover:underline"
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
                        className="group overflow-hidden rounded-xl border border-slate-100 bg-slate-50/70 p-1.5 transition hover:border-emerald-200 hover:bg-white hover:shadow-sm"
                      >
                        <div className="aspect-square w-full overflow-hidden rounded-lg bg-white">
                          {img ? (
                            <img
                              src={resolveMediaUrl(img)}
                              alt={item.title}
                              loading="lazy"
                              className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-slate-300">
                              <Package className="h-5 w-5" />
                            </div>
                          )}
                        </div>
                        <p className="mt-1.5 truncate text-[10px] font-semibold text-slate-700">
                          {formatInr(item.price)}
                        </p>
                      </Link>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="customer-card p-4 lg:col-span-5">
              <div className="flex items-center justify-between gap-2 pb-3">
                <div className="flex items-center gap-2">
                  <Activity className="h-4 w-4 text-slate-600" />
                  <h2 className="text-xs font-bold text-slate-900">Recent Activity</h2>
                </div>
                <Link to="/buyer/notifications" className="text-[11px] font-semibold text-slate-400 hover:text-[#109b63]">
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
                        ? { Icon: Heart, cls: 'bg-rose-50 text-rose-500' }
                        : ev.kind === 'offer'
                          ? { Icon: Tag, cls: 'bg-amber-50 text-amber-500' }
                          : ev.kind === 'order'
                            ? { Icon: CheckCircle2, cls: 'bg-emerald-50 text-emerald-600' }
                            : { Icon: MessageSquare, cls: 'bg-blue-50 text-blue-600' };
                    const Icon = badge.Icon;
                    return (
                      <Link
                        key={ev.id}
                        to={ev.to}
                        className="flex items-center justify-between gap-2.5 rounded-xl px-1.5 py-1 transition hover:bg-slate-50"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span
                            className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${badge.cls}`}
                          >
                            <Icon className="h-3 w-3" />
                          </span>
                          <span className="truncate text-xs font-medium text-slate-700">{ev.label}</span>
                        </div>
                        <span className="shrink-0 text-[10px] text-slate-400">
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
          {/* Dark Emerald Sell Card */}
          <div className="relative flex min-h-[295px] flex-col justify-between overflow-hidden rounded-2xl bg-gradient-to-br from-[#0b261d] via-[#113d2e] to-[#0a4a33] p-5 text-white shadow-sm">
            <div>
              <h2 className="text-xl font-extrabold tracking-tight">Sell on SWAYYSL</h2>
              <p className="mt-1 text-xs leading-relaxed text-emerald-100/90">
                Turn your unused items into cash!
              </p>
              <Link
                to="/seller/post-ad"
                className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs font-bold text-slate-900 shadow-sm transition hover:bg-emerald-50"
              >
                Start Selling <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            {/* Decorative Shop-on-Phone & Emerald S Bag Artwork */}
            <div className="mt-4 flex justify-end">
              <svg viewBox="0 0 180 120" className="h-28 w-44" aria-hidden="true">
                <g transform="translate(46, 8) rotate(-4)">
                  <rect x="12" y="14" width="76" height="96" rx="12" fill="#0f172a" stroke="#334155" strokeWidth="3" />
                  <rect x="18" y="22" width="64" height="80" rx="7" fill="#f8fafc" />
                  {/* Striped Storefront Awning */}
                  <path d="M4 22 L18 6 L82 6 L96 22 Z" fill="#dc2626" />
                  <path d="M22 6 L34 6 L30 22 L18 22 Z" fill="#ffffff" />
                  <path d="M46 6 L58 6 L56 22 L44 22 Z" fill="#ffffff" />
                  <path d="M70 6 L82 6 L84 22 L72 22 Z" fill="#ffffff" />
                  {/* Bag inside store screen */}
                  <path
                    d="M42 46 v-3 a8 8 0 0 1 16 0 v3"
                    fill="none"
                    stroke="#0d543b"
                    strokeWidth="2.5"
                  />
                  <rect x="33" y="45" width="34" height="34" rx="6" fill="#12a36b" />
                  <text
                    x="50"
                    y="68"
                    textAnchor="middle"
                    fill="#ffffff"
                    fontSize="18"
                    fontWeight="800"
                    fontFamily="Inter, system-ui, sans-serif"
                  >
                    S
                  </text>
                </g>
              </svg>
            </div>
          </div>

          {/* Mint Support Card */}
          <div className="rounded-2xl border border-emerald-200/70 bg-gradient-to-br from-[#e2f5ec] to-[#d5f0e3] p-5 text-center shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-white text-[#109b63] shadow-xs">
              <Headphones className="h-6 w-6" />
            </div>
            <h3 className="mt-3 text-base font-extrabold text-slate-900">Need Help?</h3>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">
              Our support team is here for you 24/7.
            </p>
            <Link
              to="/buyer/disputes"
              className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-900 shadow-xs transition hover:bg-emerald-50"
            >
              Contact Support <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </aside>
      </div>
    </div>
  );
}
