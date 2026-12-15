import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  BellRing,
  Heart,
  MapPin,
  MessageSquare,
  Package,
  Search,
  Trash2,
  TrendingDown,
  X,
} from 'lucide-react';
import { marketplaceApi } from '../../api/marketplace.api';
import { sellerApi } from '../../api/seller.api';
import { useAuth } from '../../context/AuthContext';
import { useWishlist } from '../../context/WishlistContext';
import { usePageMeta } from '../../utils/usePageMeta';
import { resolveMediaUrl } from '../../utils/mediaUrl';
import { ListingGridSkeleton } from '../../components/common/SkeletonLoader';
import {
  ConfirmModal,
  EmptyStateCard,
  ErrorRetryBanner,
  StatusBadge,
  extractApiError,
  useCustomerToast,
} from '../../components/customer/CustomerUi';
import type { ListingItem } from '../../types/seller.types';

type WishlistEntry = ListingItem & { previousPrice?: number; priceDropAt?: string };

function getListingSellerId(item: WishlistEntry) {
  return typeof item.sellerId === 'string' ? item.sellerId : item.sellerId?._id;
}

export function CustomerWishlistPage() {
  usePageMeta({
    title: 'Saved Wishlist · SWAYYSL',
    description: 'Manage your saved marketplace items, price drop indicators, and seller chats.',
  });

  const navigate = useNavigate();
  const { user } = useAuth();
  const { pushToast } = useCustomerToast();
  const { refreshWishlist } = useWishlist();

  const [items, setItems] = useState<WishlistEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [priceDropsOnly, setPriceDropsOnly] = useState(false);

  const [removeTarget, setRemoveTarget] = useState<WishlistEntry | null>(null);
  const [removing, setRemoving] = useState(false);

  const [alertTarget, setAlertTarget] = useState<WishlistEntry | null>(null);
  const [alertPrice, setAlertPrice] = useState('');
  const [savingAlert, setSavingAlert] = useState(false);

  const loadWishlist = useCallback(async () => {
    setError('');
    try {
      const res = await marketplaceApi.getWishlist();
      setItems(res.data.data.items || []);
    } catch (err) {
      setError(extractApiError(err, 'Unable to load your saved wishlist.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadWishlist();
  }, [loadWishlist]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (priceDropsOnly && !(item.previousPrice && item.previousPrice > item.price)) {
        return false;
      }
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.category?.toLowerCase().includes(q) ||
        item.location?.city?.toLowerCase().includes(q)
      );
    });
  }, [items, query, priceDropsOnly]);

  const handleConfirmRemove = async () => {
    if (!removeTarget) return;
    setRemoving(true);
    try {
      await sellerApi.toggleFavourite(removeTarget._id);
      setItems((prev) => prev.filter((item) => item._id !== removeTarget._id));
      void refreshWishlist();
      pushToast(`Removed "${removeTarget.title}" from your wishlist.`);
      setRemoveTarget(null);
    } catch (err) {
      pushToast(extractApiError(err, 'Could not remove wishlist item.'), 'error');
    } finally {
      setRemoving(false);
    }
  };

  const handleChatSeller = async (item: WishlistEntry) => {
    if (getListingSellerId(item) === user?.id) {
      navigate(`/seller/edit-ad/${item._id}`);
      return;
    }

    try {
      const res = await sellerApi.sendListingEnquiry(
        item._id,
        `Hi! I saved "${item.title}" in my wishlist and would like to know if it is still available.`
      );
      const convId = res.data.data.conversation?._id;
      navigate(convId ? `/buyer/messages?conversation=${convId}` : '/buyer/messages');
    } catch (err) {
      pushToast(extractApiError(err, 'Could not start seller conversation.'), 'error');
    }
  };

  const handleCreatePriceAlert = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!alertTarget) return;
    const numeric = Number(alertPrice);
    if (!numeric || numeric < 1) {
      pushToast('Enter a valid target price of at least ₹1.', 'error');
      return;
    }
    setSavingAlert(true);
    try {
      await marketplaceApi.createPriceAlert({
        listingId: alertTarget._id,
        targetPrice: numeric,
      });
      pushToast(`Price alert set for "${alertTarget.title}" at ₹${numeric.toLocaleString('en-IN')}.`);
      setAlertTarget(null);
      setAlertPrice('');
    } catch (err) {
      pushToast(extractApiError(err, 'Could not create price alert.'), 'error');
    } finally {
      setSavingAlert(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="customer-card flex flex-wrap items-center justify-between gap-4 p-5">
        <div>
          <h1 className="text-lg font-bold text-slate-900">Saved Wishlist</h1>
          <p className="text-xs text-slate-500">
            Keep track of shortlisted products, price drops, and start instant seller chats.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search wishlist..."
              className="customer-input rounded-xl py-2 pr-3 pl-8 text-xs"
            />
          </div>
          <button
            type="button"
            onClick={() => setPriceDropsOnly((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
              priceDropsOnly
                ? 'border-[var(--color-primary)] bg-[var(--color-surface-soft)] text-[var(--color-primary)]'
                : 'border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-muted)] hover:bg-[var(--color-surface-soft)]/50'
            }`}
          >
            <TrendingDown className="h-3.5 w-3.5" /> Price Drops
          </button>
          <Link to="/buyer/price-alerts" className="customer-btn-secondary rounded-xl px-3 py-2 text-xs font-semibold">
            View Alerts
          </Link>
        </div>
      </div>

      {error && <ErrorRetryBanner message={error} onRetry={loadWishlist} />}

      {loading ? (
        <ListingGridSkeleton count={8} theme="customer" />
      ) : filtered.length === 0 ? (
        <EmptyStateCard
          icon={Heart}
          title={items.length === 0 ? 'Your wishlist is empty.' : 'No wishlist items match your filter.'}
          subtitle={
            items.length === 0
              ? 'Save any listing from the marketplace to monitor price drops and revisit it anytime.'
              : 'Try clearing the search term or turning off the price-drop filter.'
          }
          actionLabel={items.length === 0 ? 'Explore Marketplace' : 'Reset Filters'}
          actionTo={items.length === 0 ? '/' : undefined}
          onAction={
            items.length === 0
              ? undefined
              : () => {
                  setQuery('');
                  setPriceDropsOnly(false);
                }
          }
        />
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {filtered.map((item) => {
            const img = item.images?.[0]?.url;
            const hasDrop = Boolean(item.previousPrice && item.previousPrice > item.price);
            return (
              <div key={item._id} className="customer-card flex flex-col overflow-hidden">
                <Link
                  to={`/listings/${item._id}`}
                  className="relative aspect-[4/3] w-full overflow-hidden bg-slate-100"
                >
                  {img ? (
                    <img
                      src={resolveMediaUrl(img)}
                      alt={item.title}
                      loading="lazy"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-slate-400">
                      <Package className="h-8 w-8" />
                    </div>
                  )}
                  <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5">
                    {hasDrop && <StatusBadge label="Price Drop" tone="success" />}
                    <StatusBadge
                      label={item.status}
                      tone={item.status === 'ACTIVE' ? 'neutral' : 'warning'}
                    />
                  </div>
                </Link>

                <div className="flex flex-1 flex-col p-4">
                  <Link
                    to={`/listings/${item._id}`}
                    className="line-clamp-2 text-sm font-bold text-slate-900 hover:text-rose-600"
                  >
                    {item.title}
                  </Link>
                  <div className="mt-1.5 flex items-baseline gap-2">
                    <span className="text-base font-bold text-slate-900">
                      ₹{item.price.toLocaleString('en-IN')}
                    </span>
                    {hasDrop && item.previousPrice && (
                      <span className="text-xs text-slate-400 line-through">
                        ₹{item.previousPrice.toLocaleString('en-IN')}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 flex items-center gap-1 text-xs text-slate-500">
                    <MapPin className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{item.location?.city || 'India'}</span>
                  </p>

                  <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                    <button
                      type="button"
                      onClick={() => handleChatSeller(item)}
                      className="customer-btn-primary inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold"
                    >
                      {getListingSellerId(item) === user?.id ? (
                        <>
                          <Package className="h-3.5 w-3.5" /> Manage
                        </>
                      ) : (
                        <>
                          <MessageSquare className="h-3.5 w-3.5" /> Chat
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAlertTarget(item);
                        setAlertPrice(String(Math.max(1, Math.round(item.price * 0.9))));
                      }}
                      title="Set price drop alert"
                      className="customer-btn-secondary inline-flex items-center justify-center rounded-xl p-2 text-xs"
                    >
                      <BellRing className="h-4 w-4 text-rose-600" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setRemoveTarget(item)}
                      title="Remove from wishlist"
                      className="inline-flex items-center justify-center rounded-xl border border-slate-200 p-2 text-slate-500 transition hover:border-red-200 hover:bg-red-50 hover:text-red-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Set Price Alert Modal */}
      {alertTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/50 p-4"
        >
          <form onSubmit={handleCreatePriceAlert} className="customer-card w-full max-w-md space-y-4 p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">Create Price Drop Alert</h3>
                <p className="mt-1 text-xs text-slate-500">
                  Get notified automatically if <strong>{alertTarget.title}</strong> drops to your target price.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAlertTarget(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                Target Price (Current: ₹{alertTarget.price.toLocaleString('en-IN')})
              </label>
              <input
                type="number"
                min={1}
                required
                value={alertPrice}
                onChange={(e) => setAlertPrice(e.target.value)}
                className="customer-input w-full rounded-xl px-3.5 py-2.5 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAlertTarget(null)}
                className="customer-btn-secondary rounded-xl px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingAlert}
                className="customer-btn-primary rounded-xl px-4 py-2 text-xs font-semibold disabled:opacity-60"
              >
                {savingAlert ? 'Saving...' : 'Save Alert'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmModal
        open={Boolean(removeTarget)}
        title="Remove from Wishlist"
        description={`Remove "${removeTarget?.title || ''}" from your saved wishlist?`}
        confirmLabel="Remove"
        loading={removing}
        onConfirm={handleConfirmRemove}
        onCancel={() => setRemoveTarget(null)}
      />
    </div>
  );
}
