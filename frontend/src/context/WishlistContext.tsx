import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  Heart,
  LogIn,
  MapPin,
  Package,
  Search,
  Sparkles,
  Trash2,
  TrendingDown,
  UserPlus,
  X,
} from 'lucide-react';
import { marketplaceApi } from '../api/marketplace.api';
import { sellerApi } from '../api/seller.api';
import { useAuth } from './AuthContext';
import { hasUserRole } from '../types/auth.types';
import { resolveMediaUrl } from '../utils/mediaUrl';
import type { ListingItem } from '../types/seller.types';

export type WishlistListingEntry = ListingItem & {
  previousPrice?: number | null;
  priceDropAt?: string | null;
};

interface WishlistToastItem {
  id: number;
  tone: 'added' | 'removed' | 'error';
  title: string;
  subtitle?: string;
}

interface WishlistContextValue {
  items: WishlistListingEntry[];
  wishlistCount: number;
  loading: boolean;
  initialized: boolean;
  popupOpen: boolean;
  isWishlisted: (listingId?: string) => boolean;
  openWishlistPopup: () => void;
  closeWishlistPopup: () => void;
  refreshWishlist: () => Promise<void>;
  toggleWishlist: (
    listing: Pick<ListingItem, '_id' | 'title'> & Partial<WishlistListingEntry>
  ) => Promise<{ favourited: boolean; favouritesCount: number } | null>;
}

const WishlistContext = createContext<WishlistContextValue | undefined>(undefined);

let nextToastId = 1;
let inflightWishlistPromise: Promise<WishlistListingEntry[]> | null = null;

function fetchWishlistOnce(): Promise<WishlistListingEntry[]> {
  if (!inflightWishlistPromise) {
    inflightWishlistPromise = marketplaceApi
      .getWishlist()
      .then((res) => (res.data?.data?.items || []) as WishlistListingEntry[])
      .finally(() => {
        inflightWishlistPromise = null;
      });
  }
  return inflightWishlistPromise;
}

export function WishlistProvider({ children }: { children: ReactNode }) {
  const { user, isAuthenticated } = useAuth();
  const location = useLocation();

  const [items, setItems] = useState<WishlistListingEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [initialized, setInitialized] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [popupOpen, setPopupOpen] = useState(false);
  const [guestPromptListing, setGuestPromptListing] = useState<string>('');
  const [popupQuery, setPopupQuery] = useState('');
  const [busyIds, setBusyIds] = useState<Record<string, boolean>>({});
  const [toasts, setToasts] = useState<WishlistToastItem[]>([]);

  const toastTimersRef = useRef<Record<number, number>>({});

  const dismissToast = useCallback((id: number) => {
    const timer = toastTimersRef.current[id];
    if (timer) {
      window.clearTimeout(timer);
      delete toastTimersRef.current[id];
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushWishlistToast = useCallback(
    (tone: WishlistToastItem['tone'], title: string, subtitle?: string) => {
      const id = nextToastId++;
      setToasts((prev) => [...prev.slice(-2), { id, tone, title, subtitle }]);
      toastTimersRef.current[id] = window.setTimeout(() => {
        dismissToast(id);
      }, 3800);
    },
    [dismissToast]
  );

  useEffect(() => {
    return () => {
      Object.values(toastTimersRef.current).forEach((timer) => window.clearTimeout(timer));
    };
  }, []);

  const refreshWishlist = useCallback(async () => {
    if (!isAuthenticated || !user) {
      setItems([]);
      setLoadError('');
      setInitialized(false);
      return;
    }
    setLoading(true);
    setLoadError('');
    try {
      const nextItems = await fetchWishlistOnce();
      setItems(nextItems);
      setInitialized(true);
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Could not load wishlist right now.';
      setLoadError(msg);
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated, user]);

  useEffect(() => {
    let active = true;
    if (!isAuthenticated || !user) {
      setItems([]);
      setLoadError('');
      setLoading(false);
      setInitialized(false);
      return;
    }
    setGuestPromptListing('');
    setLoading(true);
    setLoadError('');
    fetchWishlistOnce()
      .then((nextItems) => {
        if (!active) return;
        setItems(nextItems);
        setInitialized(true);
      })
      .catch((err: unknown) => {
        if (!active) return;
        const msg =
          (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
          'Could not load wishlist right now.';
        setLoadError(msg);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [isAuthenticated, user?.id]);

  // Close popup smoothly when route changes
  useEffect(() => {
    setPopupOpen(false);
  }, [location.pathname, location.search]);

  // Close popup on Escape key
  useEffect(() => {
    if (!popupOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPopupOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [popupOpen]);

  const wishlistIdSet = useMemo(() => new Set(items.map((item) => item._id)), [items]);

  const isWishlisted = useCallback(
    (listingId?: string) => (listingId ? wishlistIdSet.has(listingId) : false),
    [wishlistIdSet]
  );

  const openWishlistPopup = useCallback(() => {
    setGuestPromptListing('');
    setPopupOpen(true);
    if (isAuthenticated && user) {
      void refreshWishlist();
    }
  }, [isAuthenticated, user, refreshWishlist]);

  const closeWishlistPopup = useCallback(() => {
    setPopupOpen(false);
    setGuestPromptListing('');
  }, []);

  const toggleWishlist = useCallback(
    async (listing: Pick<ListingItem, '_id' | 'title'> & Partial<WishlistListingEntry>) => {
      if (!listing?._id) return null;

      if (!isAuthenticated || !user) {
        setGuestPromptListing(listing.title || 'this item');
        setPopupOpen(true);
        return null;
      }

      if (busyIds[listing._id]) return null;
      setBusyIds((prev) => ({ ...prev, [listing._id]: true }));

      try {
        const res = await sellerApi.toggleFavourite(listing._id);
        const { favourited, favouritesCount } = res.data.data;

        if (favourited) {
          pushWishlistToast('added', 'Added to Wishlist', listing.title);
          setItems((prev) => {
            if (prev.some((entry) => entry._id === listing._id)) return prev;
            return [{ ...(listing as WishlistListingEntry) }, ...prev];
          });
          // Sync full populated seller/price metadata quietly in background
          void marketplaceApi
            .getWishlist()
            .then((wishRes) => {
              const latest = (wishRes.data?.data?.items || []) as WishlistListingEntry[];
              setItems(latest);
            })
            .catch(() => {});
        } else {
          pushWishlistToast('removed', 'Removed from Wishlist', listing.title);
          setItems((prev) => prev.filter((entry) => entry._id !== listing._id));
        }

        return { favourited, favouritesCount };
      } catch (err: unknown) {
        const msg =
          (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
          'Could not update wishlist.';
        pushWishlistToast('error', 'Wishlist action failed', msg);
        return null;
      } finally {
        setBusyIds((prev) => {
          const next = { ...prev };
          delete next[listing._id];
          return next;
        });
      }
    },
    [isAuthenticated, user, busyIds, pushWishlistToast]
  );

  const filteredPopupItems = useMemo(() => {
    const q = popupQuery.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (entry) =>
        entry.title?.toLowerCase().includes(q) ||
        entry.category?.toLowerCase().includes(q) ||
        entry.location?.city?.toLowerCase().includes(q)
    );
  }, [items, popupQuery]);

  const canOpenBuyerWishlist = hasUserRole(user, 'BUYER');

  return (
    <WishlistContext.Provider
      value={{
        items,
        wishlistCount: items.length,
        loading,
        initialized,
        popupOpen,
        isWishlisted,
        openWishlistPopup,
        closeWishlistPopup,
        refreshWishlist,
        toggleWishlist,
      }}
    >
      {children}

      {/* Floating Wishlist Action Popup Toasts */}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="pointer-events-none fixed right-4 bottom-20 z-[85] flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-2 md:bottom-5"
        >
          {toasts.map((toast) => (
            <div
              key={toast.id}
              role="status"
              className={`pointer-events-auto flex items-start gap-3 rounded-2xl border p-3.5 shadow-2xl backdrop-blur-md transition-all ${
                toast.tone === 'error'
                  ? 'border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] text-[var(--color-danger-text)]'
                  : 'border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text)]'
              }`}
            >
              <div
                className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                  toast.tone === 'error'
                    ? 'bg-red-500/15 text-red-600'
                    : toast.tone === 'added'
                      ? 'bg-[var(--color-surface-soft)] text-[var(--color-primary)]'
                      : 'bg-slate-500/10 text-[var(--color-text-muted)]'
                }`}
              >
                {toast.tone === 'error' ? (
                  <AlertCircle className="h-4 w-4" />
                ) : (
                  <Heart
                    className={`h-4 w-4 ${toast.tone === 'added' ? 'fill-current' : ''}`}
                  />
                )}
              </div>

              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold leading-snug">{toast.title}</p>
                {toast.subtitle && (
                  <p className="mt-0.5 truncate text-[11px] text-[var(--color-text-muted)]">
                    {toast.subtitle}
                  </p>
                )}
                {toast.tone === 'added' && (
                  <button
                    type="button"
                    onClick={() => {
                      dismissToast(toast.id);
                      openWishlistPopup();
                    }}
                    className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-bold text-[var(--color-primary)] hover:underline"
                  >
                    <span>View Wishlist ({items.length})</span>
                    <ArrowRight className="h-3 w-3" />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                aria-label="Dismiss wishlist notification"
                className="rounded-lg p-1 text-[var(--color-text-muted)] hover:bg-[var(--color-surface-soft)] hover:text-[var(--color-text)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Global Wishlist Quick-View Popup Modal */}
      {popupOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="wishlist-popup-title"
          onClick={closeWishlistPopup}
          className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="market-card flex max-h-[86vh] w-full max-w-lg flex-col overflow-hidden bg-[var(--color-surface)] text-[var(--color-text)] shadow-2xl"
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between gap-3 border-b border-[var(--color-border)] bg-[linear-gradient(120deg,var(--color-hero-from),var(--color-surface))] px-5 py-4">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[var(--color-surface)] text-[var(--color-primary)] shadow-xs">
                  <Heart className="h-5 w-5 fill-current" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h2 id="wishlist-popup-title" className="font-serif-display text-lg font-bold">
                      My Wishlist
                    </h2>
                    {isAuthenticated && (
                      <span className="rounded-full bg-[var(--color-primary)] px-2 py-0.5 text-[10px] font-bold text-white">
                        {items.length}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-[var(--color-text-muted)]">
                    Saved marketplace finds &amp; quick comparisons
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={closeWishlistPopup}
                aria-label="Close wishlist popup"
                className="rounded-xl p-1.5 text-[var(--color-text-muted)] transition hover:bg-[var(--color-surface-soft)] hover:text-[var(--color-text)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Search bar when list has >= 3 items */}
            {isAuthenticated && items.length >= 3 && (
              <div className="border-b border-[var(--color-border)] px-5 py-2.5">
                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--color-text-subtle)]" />
                  <input
                    type="text"
                    value={popupQuery}
                    onChange={(e) => setPopupQuery(e.target.value)}
                    placeholder="Filter your saved products..."
                    className="market-input w-full rounded-xl py-2 pr-3 pl-8 text-xs"
                  />
                </div>
              </div>
            )}

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto px-5 py-4">
              {!isAuthenticated ? (
                <div className="flex flex-col items-center py-8 text-center">
                  <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--color-surface-soft)] text-[var(--color-primary)]">
                    <Sparkles className="h-7 w-7" />
                  </div>
                  <h3 className="font-serif-display mt-4 text-base font-bold">
                    Sign in to use Wishlist
                  </h3>
                  <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-[var(--color-text-muted)]">
                    {guestPromptListing
                      ? `Log in to save "${guestPromptListing}" to your wishlist and track instant price drops.`
                      : 'Save favourite listings across devices and get notified when sellers drop prices.'}
                  </p>
                  <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                    <Link
                      to="/login"
                      onClick={closeWishlistPopup}
                      className="btn-primary inline-flex items-center gap-1.5 rounded-full px-5 py-2 text-xs font-bold"
                    >
                      <LogIn className="h-3.5 w-3.5" /> Sign In
                    </Link>
                    <Link
                      to="/register"
                      onClick={closeWishlistPopup}
                      className="btn-soft inline-flex items-center gap-1.5 rounded-full px-5 py-2 text-xs font-bold"
                    >
                      <UserPlus className="h-3.5 w-3.5" /> Create Account
                    </Link>
                  </div>
                </div>
              ) : loading && items.length === 0 ? (
                <div className="space-y-3 py-2">
                  {[1, 2, 3].map((n) => (
                    <div
                      key={n}
                      className="flex animate-pulse items-center gap-3 rounded-2xl border border-[var(--color-border)] p-3"
                    >
                      <div className="h-16 w-20 shrink-0 rounded-xl bg-[var(--color-surface-soft)]" />
                      <div className="flex-1 space-y-2">
                        <div className="h-3.5 w-2/3 rounded bg-[var(--color-surface-soft)]" />
                        <div className="h-3 w-1/3 rounded bg-[var(--color-surface-soft)]" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : loadError ? (
                <div className="rounded-2xl border border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] p-4 text-center text-xs text-[var(--color-danger-text)]">
                  <p className="font-semibold">{loadError}</p>
                  <button
                    type="button"
                    onClick={() => void refreshWishlist()}
                    className="mt-3 rounded-full border border-[var(--color-danger-border)] bg-[var(--color-surface)] px-4 py-1.5 text-xs font-bold"
                  >
                    Retry
                  </button>
                </div>
              ) : filteredPopupItems.length === 0 ? (
                <div className="flex flex-col items-center py-8 text-center">
                  <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--color-surface-soft)] text-[var(--color-primary)]">
                    <Heart className="h-7 w-7" />
                  </div>
                  <h3 className="font-serif-display mt-4 text-base font-bold">
                    {items.length === 0 ? 'Your wishlist is empty' : 'No matching items'}
                  </h3>
                  <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-[var(--color-text-muted)]">
                    {items.length === 0
                      ? 'Tap the heart icon on any marketplace listing to save it here.'
                      : 'Try clearing your search filter to see all saved listings.'}
                  </p>
                  {items.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => setPopupQuery('')}
                      className="btn-soft mt-4 rounded-full px-4 py-2 text-xs font-bold"
                    >
                      Clear Filter
                    </button>
                  ) : (
                    <Link
                      to="/"
                      onClick={closeWishlistPopup}
                      className="btn-primary mt-4 inline-flex items-center gap-1.5 rounded-full px-5 py-2 text-xs font-bold"
                    >
                      Explore Marketplace <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  )}
                </div>
              ) : (
                <div className="space-y-2.5">
                  {filteredPopupItems.map((entry) => {
                    const cover = entry.images?.find((img) => img.isCover) || entry.images?.[0];
                    const hasDrop = Boolean(entry.previousPrice && entry.previousPrice > entry.price);
                    const removing = Boolean(busyIds[entry._id]);

                    return (
                      <div
                        key={entry._id}
                        className="flex items-center gap-3 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-2.5 transition hover:border-[var(--color-primary)]/60"
                      >
                        <Link
                          to={`/listings/${entry._id}`}
                          onClick={closeWishlistPopup}
                          className="relative h-16 w-20 shrink-0 overflow-hidden rounded-xl bg-[var(--color-surface-soft)]"
                        >
                          {cover?.url ? (
                            <img
                              src={resolveMediaUrl(cover.url)}
                              alt={entry.title}
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-[var(--color-text-subtle)]">
                              <Package className="h-5 w-5" />
                            </div>
                          )}
                        </Link>

                        <div className="min-w-0 flex-1">
                          <Link
                            to={`/listings/${entry._id}`}
                            onClick={closeWishlistPopup}
                            className="line-clamp-1 text-xs font-bold text-[var(--color-text)] hover:text-[var(--color-primary)]"
                          >
                            {entry.title}
                          </Link>

                          <div className="mt-1 flex flex-wrap items-center gap-1.5">
                            <span className="text-sm font-extrabold text-[var(--color-primary)]">
                              ₹{Number(entry.price || 0).toLocaleString('en-IN')}
                            </span>
                            {hasDrop && entry.previousPrice && (
                              <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">
                                <TrendingDown className="h-2.5 w-2.5" /> Drop
                              </span>
                            )}
                            {entry.status && entry.status !== 'ACTIVE' && (
                              <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                                {entry.status}
                              </span>
                            )}
                          </div>

                          <p className="mt-0.5 flex items-center gap-1 text-[11px] text-[var(--color-text-muted)]">
                            <MapPin className="h-3 w-3 shrink-0" />
                            <span className="truncate">{entry.location?.city || 'India'}</span>
                          </p>
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          <Link
                            to={`/listings/${entry._id}`}
                            onClick={closeWishlistPopup}
                            className="btn-soft rounded-xl px-2.5 py-1.5 text-[11px] font-bold"
                          >
                            View
                          </Link>
                          <button
                            type="button"
                            disabled={removing}
                            onClick={() => void toggleWishlist(entry)}
                            aria-label={`Remove ${entry.title} from wishlist`}
                            title="Remove from wishlist"
                            className="rounded-xl border border-[var(--color-border)] p-1.5 text-[var(--color-text-muted)] transition hover:border-red-300 hover:bg-red-50 hover:text-red-600 disabled:opacity-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--color-border)] bg-[var(--color-surface-soft)]/35 px-5 py-3">
              <button
                type="button"
                onClick={closeWishlistPopup}
                className="btn-soft rounded-full px-4 py-2 text-xs font-bold"
              >
                Continue Browsing
              </button>
              {isAuthenticated && canOpenBuyerWishlist && (
                <Link
                  to="/buyer/wishlist"
                  onClick={closeWishlistPopup}
                  className="btn-primary inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold"
                >
                  <span>Full Wishlist &amp; Alerts</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              )}
            </div>
          </div>
        </div>
      )}
    </WishlistContext.Provider>
  );
}

export function useWishlist() {
  const ctx = useContext(WishlistContext);
  if (!ctx) {
    throw new Error('useWishlist must be used inside WishlistProvider');
  }
  return ctx;
}
