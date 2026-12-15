import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Award, GitCompare, Package, Trash2, X } from 'lucide-react';
import { useCompare } from '../../context/CompareContext';
import { marketplaceApi } from '../../api/marketplace.api';
import { resolveMediaUrl } from '../../utils/mediaUrl';
import { usePageMeta } from '../../utils/usePageMeta';
import { CompareSkeleton } from '../../components/common/SkeletonLoader';
import type { ListingItem } from '../../types/seller.types';

export function ComparePage() {
  usePageMeta({
    title: 'Compare Products · SWAYYSL',
    description: 'Side-by-side price, condition, seller rating and specification comparison across up to 4 listings.',
  });

  const { compareIds, removeFromCompare, clearCompare } = useCompare();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [data, setData] = useState<{
    items: ListingItem[];
    specKeys: string[];
    differingKeys: string[];
    bestValueListingId: string | null;
  }>({ items: [], specKeys: [], differingKeys: [], bestValueListingId: null });

  useEffect(() => {
    if (compareIds.length === 0) {
      setData({ items: [], specKeys: [], differingKeys: [], bestValueListingId: null });
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    marketplaceApi
      .compareListings(compareIds)
      .then((res) => setData(res.data.data))
      .catch(() => setError('Could not load product comparison details.'))
      .finally(() => setLoading(false));
  }, [compareIds]);

  const diffSet = new Set(data.differingKeys);

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-10 sm:px-6">
      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
          {error}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-serif-display flex items-center gap-2 text-3xl font-bold text-[var(--color-text)]">
            <GitCompare className="h-7 w-7 text-[var(--color-primary)]" /> Compare Products ({data.items.length}/4)
          </h1>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">
            Differences between prices, specifications, seller ratings, and locations are highlighted automatically.
          </p>
        </div>
        <div className="flex gap-2">
          <Link to="/" className="btn-soft rounded-full px-4 py-2 text-xs font-semibold">
            + Add More Products
          </Link>
          {data.items.length > 0 && (
            <button
              type="button"
              onClick={clearCompare}
              className="inline-flex items-center gap-1 rounded-full border border-red-200 bg-red-50 px-4 py-2 text-xs font-semibold text-red-700"
            >
              <Trash2 className="h-3.5 w-3.5" /> Clear All
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <CompareSkeleton />
      ) : data.items.length === 0 ? (
        <div className="market-card flex flex-col items-center p-12 text-center">
          <GitCompare className="h-12 w-12 text-[var(--color-primary)]" />
          <h2 className="font-serif-display mt-3 text-xl font-bold">No Products Selected</h2>
          <p className="mt-1 max-w-md text-xs text-[var(--color-text-muted)]">
            Tap the compare icon on up to 4 listings across search results or product pages to inspect prices and specs side by side.
          </p>
          <Link to="/" className="btn-primary mt-5 rounded-full px-5 py-2.5 text-xs font-bold">
            Browse Marketplace
          </Link>
        </div>
      ) : (
        <div className="market-card overflow-x-auto p-4 sm:p-6">
          <table className="w-full min-w-[680px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--color-border)]">
                <th className="w-44 py-3 pr-4 align-top font-bold uppercase tracking-wider text-[var(--color-text-muted)]">
                  Product
                </th>
                {data.items.map((item) => {
                  const cover = item.images?.find((img) => img.isCover) || item.images?.[0];
                  const isBestValue = data.bestValueListingId === item._id;
                  return (
                    <th key={item._id} className="min-w-[180px] px-3 py-3 align-top">
                      <div className="relative rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface-input)] p-3">
                        <button
                          type="button"
                          onClick={() => removeFromCompare(item._id)}
                          aria-label="Remove from comparison"
                          className="absolute top-2 right-2 flex h-6 w-6 items-center justify-center rounded-full bg-white text-slate-600 shadow hover:text-red-600"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                        <div className="aspect-[4/3] overflow-hidden rounded-xl bg-[var(--color-surface-soft)]">
                          {cover ? (
                            <img
                              src={resolveMediaUrl(cover.url)}
                              alt={item.title}
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="flex h-full items-center justify-center">
                              <Package className="h-6 w-6" />
                            </div>
                          )}
                        </div>
                        {isBestValue && (
                          <span className="mt-2 inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                            <Award className="h-3 w-3" /> Lowest Price Value
                          </span>
                        )}
                        <Link
                          to={`/listings/${item._id}`}
                          className="mt-2 block text-sm font-bold text-[var(--color-text)] hover:text-[var(--color-primary)]"
                        >
                          {item.title}
                        </Link>
                      </div>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--color-border)]">
              <tr className={diffSet.has('price') ? 'bg-amber-50/40 dark:bg-amber-900/10' : ''}>
                <td className="py-3 pr-4 font-bold">Price</td>
                {data.items.map((i) => (
                  <td key={i._id} className="px-3 py-3 text-sm font-extrabold text-[var(--color-primary)]">
                    ₹{i.price.toLocaleString('en-IN')}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-3 pr-4 font-bold">Category</td>
                {data.items.map((i) => (
                  <td key={i._id} className="px-3 py-3">{i.category}</td>
                ))}
              </tr>
              <tr className={diffSet.has('brand') ? 'bg-amber-50/40 dark:bg-amber-900/10' : ''}>
                <td className="py-3 pr-4 font-bold">Brand / Model</td>
                {data.items.map((i) => (
                  <td key={i._id} className="px-3 py-3">
                    {[i.brand, i.model].filter(Boolean).join(' · ') || '—'}
                  </td>
                ))}
              </tr>
              <tr className={diffSet.has('condition') ? 'bg-amber-50/40 dark:bg-amber-900/10' : ''}>
                <td className="py-3 pr-4 font-bold">Condition</td>
                {data.items.map((i) => (
                  <td key={i._id} className="px-3 py-3 font-semibold">{i.condition}</td>
                ))}
              </tr>
              <tr className={diffSet.has('city') ? 'bg-amber-50/40 dark:bg-amber-900/10' : ''}>
                <td className="py-3 pr-4 font-bold">Location</td>
                {data.items.map((i) => (
                  <td key={i._id} className="px-3 py-3">{i.location?.city || 'India'}</td>
                ))}
              </tr>
              <tr>
                <td className="py-3 pr-4 font-bold">Seller Rating</td>
                {data.items.map((i) => (
                  <td key={i._id} className="px-3 py-3">
                    {i.sellerProfileId?.ratingAverage
                      ? `${i.sellerProfileId.ratingAverage.toFixed(1)}★ (${i.sellerProfileId.ratingCount})`
                      : 'No ratings yet'}
                  </td>
                ))}
              </tr>
              {data.specKeys.map((key) => (
                <tr key={key} className={diffSet.has(`spec:${key}`) ? 'bg-amber-50/40 dark:bg-amber-900/10' : ''}>
                  <td className="py-3 pr-4 font-bold capitalize">{key}</td>
                  {data.items.map((i) => (
                    <td key={i._id} className="px-3 py-3">
                      {String(i.specifications?.[key] ?? '—')}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
