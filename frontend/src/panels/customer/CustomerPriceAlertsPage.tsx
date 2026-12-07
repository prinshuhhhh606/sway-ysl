import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, BellOff, BellRing, Check, Edit3, Package, Plus, Trash2, TrendingDown, X } from 'lucide-react';
import { marketplaceApi, type PriceAlertItem } from '../../api/marketplace.api';
import { usePageMeta } from '../../utils/usePageMeta';
import { resolveMediaUrl } from '../../utils/mediaUrl';
import { SkeletonBlock } from '../../components/common/SkeletonLoader';
import {
  ConfirmModal,
  EmptyStateCard,
  ErrorRetryBanner,
  StatusBadge,
  extractApiError,
  useCustomerToast,
} from '../../components/customer/CustomerUi';
import type { ListingItem } from '../../types/seller.types';

export function CustomerPriceAlertsPage() {
  usePageMeta({
    title: 'Price Alerts · SWAYYSL',
    description: 'Track target prices on wishlisted and viewed listings with automatic drop notifications.',
  });

  const { pushToast } = useCustomerToast();
  const [alerts, setAlerts] = useState<PriceAlertItem[]>([]);
  const [wishlistItems, setWishlistItems] = useState<ListingItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [selectedListingId, setSelectedListingId] = useState('');
  const [targetPrice, setTargetPrice] = useState('');
  const [creating, setCreating] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editPrice, setEditPrice] = useState('');

  const [deleteTarget, setDeleteTarget] = useState<PriceAlertItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadAlerts = useCallback(async () => {
    setError('');
    try {
      const [alertRes, wishRes] = await Promise.all([
        marketplaceApi.getPriceAlerts(),
        marketplaceApi.getWishlist(),
      ]);
      const alertList = alertRes.data.data.alerts || [];
      const wishList = wishRes.data.data.items || [];
      setAlerts(alertList);
      setWishlistItems(wishList);
      if (!selectedListingId && wishList.length > 0) {
        setSelectedListingId(wishList[0]._id);
        setTargetPrice(String(Math.max(1, Math.round(wishList[0].price * 0.9))));
      }
    } catch (err) {
      setError(extractApiError(err, 'Unable to load price alerts.'));
    } finally {
      setLoading(false);
    }
  }, [selectedListingId]);

  useEffect(() => {
    loadAlerts();
  }, [loadAlerts]);

  const handleListingSelect = (id: string) => {
    setSelectedListingId(id);
    const found = wishlistItems.find((w) => w._id === id);
    if (found) {
      setTargetPrice(String(Math.max(1, Math.round(found.price * 0.9))));
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedListingId) {
      pushToast('Select a saved listing to create a price alert.', 'error');
      return;
    }
    const price = Number(targetPrice);
    if (!price || price < 1) {
      pushToast('Enter a valid target price of at least ₹1.', 'error');
      return;
    }
    setCreating(true);
    try {
      await marketplaceApi.createPriceAlert({ listingId: selectedListingId, targetPrice: price });
      pushToast('Price drop alert saved.');
      await loadAlerts();
    } catch (err) {
      pushToast(extractApiError(err, 'Could not create price alert.'), 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleToggleEnabled = async (alert: PriceAlertItem) => {
    try {
      await marketplaceApi.updatePriceAlert(alert._id, { enabled: !alert.enabled });
      pushToast(!alert.enabled ? 'Price alert enabled.' : 'Price alert paused.', 'info');
      await loadAlerts();
    } catch (err) {
      pushToast(extractApiError(err, 'Could not update alert status.'), 'error');
    }
  };

  const handleSaveEditPrice = async (alertId: string) => {
    const num = Number(editPrice);
    if (!num || num < 1) {
      pushToast('Enter a valid target price.', 'error');
      return;
    }
    try {
      await marketplaceApi.updatePriceAlert(alertId, { targetPrice: num });
      setEditingId(null);
      pushToast('Target price updated.');
      await loadAlerts();
    } catch (err) {
      pushToast(extractApiError(err, 'Could not update target price.'), 'error');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await marketplaceApi.deletePriceAlert(deleteTarget._id);
      setAlerts((prev) => prev.filter((a) => a._id !== deleteTarget._id));
      pushToast('Price alert deleted.');
      setDeleteTarget(null);
    } catch (err) {
      pushToast(extractApiError(err, 'Could not delete price alert.'), 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="customer-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-lg font-bold text-slate-900">Price Drop Alerts</h1>
            <p className="text-xs text-slate-500">
              Set your target budget on wishlisted products and receive notifications when sellers lower their price.
            </p>
          </div>
          <Link to="/buyer/wishlist" className="customer-btn-secondary rounded-xl px-3 py-2 text-xs font-semibold">
            Manage Wishlist
          </Link>
        </div>

        {wishlistItems.length > 0 && (
          <form onSubmit={handleCreate} className="mt-5 grid gap-3 sm:grid-cols-4">
            <select
              value={selectedListingId}
              onChange={(e) => handleListingSelect(e.target.value)}
              className="customer-input rounded-xl px-3 py-2.5 text-xs sm:col-span-2"
            >
              {wishlistItems.map((item) => (
                <option key={item._id} value={item._id}>
                  {item.title} (Now ₹{item.price.toLocaleString('en-IN')})
                </option>
              ))}
            </select>
            <input
              type="number"
              min={1}
              required
              value={targetPrice}
              onChange={(e) => setTargetPrice(e.target.value)}
              placeholder="Target price (₹)"
              className="customer-input rounded-xl px-3.5 py-2.5 text-xs"
            />
            <button
              type="submit"
              disabled={creating}
              className="customer-btn-primary inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-semibold disabled:opacity-60"
            >
              <Plus className="h-4 w-4" />
              {creating ? 'Saving...' : 'Set Price Alert'}
            </button>
          </form>
        )}
      </div>

      {error && <ErrorRetryBanner message={error} onRetry={loadAlerts} />}

      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="customer-card p-5">
              <SkeletonBlock theme="customer" className="h-14 w-full" />
            </div>
          ))}
        </div>
      ) : alerts.length === 0 ? (
        <EmptyStateCard
          icon={BellRing}
          title="No price alerts configured yet."
          subtitle={
            wishlistItems.length > 0
              ? 'Select a listing above to monitor price drops automatically.'
              : 'Save listings to your wishlist first to set target price alerts.'
          }
          actionLabel={wishlistItems.length === 0 ? 'Browse Marketplace' : undefined}
          actionTo={wishlistItems.length === 0 ? '/' : undefined}
        />
      ) : (
        <div className="space-y-3">
          {alerts.map((alert) => {
            const listing = alert.listingId;
            const currentPrice = listing?.price ?? alert.initialPrice;
            const reached = currentPrice <= alert.targetPrice;
            const img = listing?.images?.[0]?.url;

            return (
              <div
                key={alert._id}
                className="customer-card flex flex-wrap items-center justify-between gap-4 p-4 sm:p-5"
              >
                <div className="flex min-w-0 flex-1 items-center gap-3.5">
                  <div className="h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-slate-100">
                    {img ? (
                      <img
                        src={resolveMediaUrl(img)}
                        alt={listing?.title || alert.listingTitle}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-slate-400">
                        <Package className="h-5 w-5" />
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {listing?._id ? (
                        <Link
                          to={`/listings/${listing._id}`}
                          className="truncate text-sm font-bold text-slate-900 hover:text-rose-600"
                        >
                          {listing.title || alert.listingTitle}
                        </Link>
                      ) : (
                        <span className="truncate text-sm font-bold text-slate-900">
                          {alert.listingTitle}
                        </span>
                      )}
                      {reached ? (
                        <StatusBadge label="Target Reached" tone="success" />
                      ) : (
                        <StatusBadge
                          label={alert.enabled ? 'Monitoring' : 'Paused'}
                          tone={alert.enabled ? 'rose' : 'neutral'}
                        />
                      )}
                    </div>

                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                      <span>Current: ₹{currentPrice.toLocaleString('en-IN')}</span>
                      <span>·</span>
                      {editingId === alert._id ? (
                        <span className="inline-flex items-center gap-1.5">
                          <span>Target ₹</span>
                          <input
                            type="number"
                            min={1}
                            value={editPrice}
                            onChange={(e) => setEditPrice(e.target.value)}
                            className="customer-input w-24 rounded-lg px-2 py-1 text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => handleSaveEditPrice(alert._id)}
                            className="customer-btn-primary rounded-lg p-1 text-white"
                          >
                            <Check className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="customer-btn-secondary rounded-lg p-1"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 font-semibold text-slate-800">
                          <TrendingDown className="h-3.5 w-3.5 text-emerald-600" />
                          Target: ₹{alert.targetPrice.toLocaleString('en-IN')}
                        </span>
                      )}
                      {alert.triggeredAt && alert.triggeredPrice && (
                        <>
                          <span>·</span>
                          <span className="text-emerald-700">
                            Triggered at ₹{alert.triggeredPrice.toLocaleString('en-IN')}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleToggleEnabled(alert)}
                    className="customer-btn-secondary inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold"
                  >
                    {alert.enabled ? (
                      <>
                        <Bell className="h-3.5 w-3.5 text-rose-600" /> Active
                      </>
                    ) : (
                      <>
                        <BellOff className="h-3.5 w-3.5 text-slate-400" /> Paused
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingId(alert._id);
                      setEditPrice(String(alert.targetPrice));
                    }}
                    title="Edit target price"
                    className="customer-btn-secondary rounded-xl p-2 text-slate-600"
                  >
                    <Edit3 className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(alert)}
                    title="Delete price alert"
                    className="rounded-xl border border-slate-200 p-2 text-slate-500 transition hover:border-red-200 hover:bg-red-50 hover:text-red-600"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete Price Alert"
        description={`Remove price alert for "${deleteTarget?.listingTitle || ''}"?`}
        confirmLabel="Delete Alert"
        loading={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
