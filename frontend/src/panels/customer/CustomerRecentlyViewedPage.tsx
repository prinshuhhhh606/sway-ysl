import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Clock, Heart, MapPin, Package, Search } from 'lucide-react';
import { marketplaceApi } from '../../api/marketplace.api';
import { sellerApi } from '../../api/seller.api';
import { useWishlist } from '../../context/WishlistContext';
import { usePageMeta } from '../../utils/usePageMeta';
import { resolveMediaUrl } from '../../utils/mediaUrl';
import { ListingGridSkeleton } from '../../components/common/SkeletonLoader';
import {
  EmptyStateCard,
  ErrorRetryBanner,
  StatusBadge,
  extractApiError,
  useCustomerToast,
} from '../../components/customer/CustomerUi';
import type { ListingItem } from '../../types/seller.types';

export function CustomerRecentlyViewedPage() {
  usePageMeta({
    title: 'Recently Viewed · SWAYYSL',
    description: 'Revisit products and searches you explored recently on SWAYYSL.',
  });

  const { pushToast } = useCustomerToast();
  const { refreshWishlist } = useWishlist();
  const [recentlyViewed, setRecentlyViewed] = useState<Array<{ listingId: ListingItem; viewedAt: string }>>([]);
  const [searchHistory, setSearchHistory] = useState<
    Array<{ query: string; category: string; city: string; searchedAt: string }>
  >([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadActivity = useCallback(async () => {
    setError('');
    try {
      const res = await marketplaceApi.getActivity();
      const history = res.data.data.history;
      setRecentlyViewed((history?.recentlyViewed || []).filter((r) => r.listingId));
      setSearchHistory(history?.searchHistory || []);
    } catch (err) {
      setError(extractApiError(err, 'Unable to load your browsing history.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadActivity();
  }, [loadActivity]);

  const handleSaveItem = async (listingId: string) => {
    try {
      const res = await sellerApi.toggleFavourite(listingId);
      void refreshWishlist();
      pushToast(res.data.data.favourited ? 'Saved to your wishlist.' : 'Removed from wishlist.');
    } catch (err) {
      pushToast(extractApiError(err, 'Could not update wishlist.'), 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="customer-card flex flex-wrap items-center justify-between gap-3 p-5">
        <div>
          <h1 className="text-lg font-bold text-slate-900">Recently Viewed</h1>
          <p className="text-xs text-slate-500">
            Quickly pick up where you left off across viewed items and recent queries.
          </p>
        </div>
        <Link to="/" className="customer-btn-secondary rounded-xl px-3.5 py-2 text-xs font-semibold">
          Browse Marketplace
        </Link>
      </div>

      {error && <ErrorRetryBanner message={error} onRetry={loadActivity} />}

      {searchHistory.length > 0 && (
        <div className="customer-card p-5">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">Recent Searches</h2>
          <div className="mt-3 flex flex-wrap gap-2">
            {searchHistory.slice(0, 10).map((s, idx) => {
              const params = new URLSearchParams();
              if (s.query) params.set('q', s.query);
              if (s.category && s.category !== 'ALL') params.set('category', s.category);
              if (s.city) params.set('city', s.city);
              return (
                <Link
                  key={`${s.query}-${idx}`}
                  to={`/?${params.toString()}`}
                  className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
                >
                  <Search className="h-3 w-3 text-slate-400" />
                  <span>{s.query || s.category || 'Search'}</span>
                  {s.city && <span className="text-slate-400">· {s.city}</span>}
                </Link>
              );
            })}
          </div>
        </div>
      )}

      {loading ? (
        <ListingGridSkeleton count={8} theme="customer" />
      ) : recentlyViewed.length === 0 ? (
        <EmptyStateCard
          icon={Clock}
          title="No recently viewed listings."
          subtitle="Any listing detail page you open in the marketplace will be logged here automatically."
          actionLabel="Explore Marketplace"
          actionTo="/"
        />
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {recentlyViewed.map((entry) => {
            const item = entry.listingId;
            if (!item) return null;
            const img = item.images?.[0]?.url;
            return (
              <div key={`${item._id}-${entry.viewedAt}`} className="customer-card flex flex-col overflow-hidden">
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
                  <div className="absolute top-2.5 right-2.5">
                    <StatusBadge
                      label={item.condition}
                      tone={item.status === 'ACTIVE' ? 'neutral' : 'warning'}
                    />
                  </div>
                </Link>
                <div className="flex flex-1 flex-col p-4">
                  <Link
                    to={`/listings/${item._id}`}
                    className="line-clamp-1 text-sm font-bold text-slate-900 hover:text-rose-600"
                  >
                    {item.title}
                  </Link>
                  <p className="mt-1 text-base font-bold text-slate-900">
                    ₹{Number(item.price || 0).toLocaleString('en-IN')}
                  </p>
                  <p className="mt-1 flex items-center gap-1 text-xs text-slate-500">
                    <MapPin className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{item.location?.city || 'India'}</span>
                  </p>
                  <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-3 text-xs">
                    <span className="text-slate-400">
                      Viewed {new Date(entry.viewedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleSaveItem(item._id)}
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1 font-semibold text-rose-600 hover:bg-rose-50"
                    >
                      <Heart className="h-3.5 w-3.5" /> Save
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
