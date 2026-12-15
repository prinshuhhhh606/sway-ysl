import { Link } from 'react-router-dom';
import { BadgeCheck, Eye, GitCompare, Heart, MapPin, Package, TrendingDown } from 'lucide-react';
import { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useCompare } from '../../context/CompareContext';
import { useWishlist } from '../../context/WishlistContext';
import { resolveMediaUrl } from '../../utils/mediaUrl';
import { prefetchRoute } from '../../utils/routeLoaders';
import type { ListingItem } from '../../types/seller.types';

interface ProductCardProps {
  item: ListingItem & {
    distanceKm?: number;
    previousPrice?: number | null;
    priceDropAt?: string | null;
  };
  onQuickView?: (item: ListingItem) => void;
  initialFavourited?: boolean;
  onWishlistChange?: () => void;
}

export function ProductCard({
  item,
  onQuickView,
  initialFavourited = false,
  onWishlistChange,
}: ProductCardProps) {
  const { isAuthenticated } = useAuth();
  const { isCompared, toggleCompare } = useCompare();
  const { initialized: wishlistInitialized, isWishlisted, toggleWishlist } = useWishlist();

  const [compareToast, setCompareToast] = useState('');
  const [imgFailed, setImgFailed] = useState(false);

  const favourited = isAuthenticated
    ? wishlistInitialized
      ? isWishlisted(item._id)
      : initialFavourited
    : false;

  const cover = item.images?.find((img) => img.isCover) || item.images?.[0];
  const compared = isCompared(item._id);
  const isVerified = Boolean(
    item.sellerProfileId?.isVerifiedSeller || item.sellerProfileId?.kycStatus === 'verified'
  );
  const hasDrop = Boolean(item.previousPrice && item.previousPrice > item.price);

  const handleWishlist = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const res = await toggleWishlist(item);
    if (res) {
      onWishlistChange?.();
    }
  };

  const handleCompare = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const res = toggleCompare(item._id);
    if (!res.added && res.message) {
      setCompareToast(res.message);
      setTimeout(() => setCompareToast(''), 2500);
    }
  };

  return (
    <div className="market-card group relative flex flex-col overflow-hidden p-3 transition hover:-translate-y-1 hover:border-[var(--color-primary)]">
      <Link
        to={`/listings/${item._id}`}
        onMouseEnter={() => prefetchRoute('/listings/preview')}
        onFocus={() => prefetchRoute('/listings/preview')}
        className="block flex-1"
      >
        <div className="relative aspect-[4/3] overflow-hidden rounded-xl bg-[var(--color-surface-soft)]">
          {cover && !imgFailed ? (
            <img
              src={resolveMediaUrl(cover.url)}
              alt={item.title}
              loading="lazy"
              decoding="async"
              onError={() => setImgFailed(true)}
              className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
            />
          ) : (
            <div className="flex h-full items-center justify-center text-[var(--color-text-subtle)]">
              <Package className="h-8 w-8" />
            </div>
          )}

          {/* Top Left Badges */}
          <div className="absolute top-2 left-2 flex flex-wrap gap-1">
            {item.status === 'SOLD' && (
              <span className="rounded-full bg-slate-900/90 px-2.5 py-0.5 text-[10px] font-bold text-white">
                SOLD
              </span>
            )}
            {item.activePromotion?.planTitle && item.status === 'ACTIVE' && (
              <span className="rounded-full bg-orange-500 px-2.5 py-0.5 text-[10px] font-bold text-white shadow">
                {item.activePromotion.planTitle}
              </span>
            )}
            <span className="rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-bold text-slate-800 backdrop-blur-xs">
              {item.condition}
            </span>
          </div>

          {/* Top Right Action Icons */}
          <div className="absolute top-2 right-2 flex flex-col gap-1.5">
            <button
              type="button"
              onClick={handleWishlist}
              aria-label="Toggle wishlist"
              title="Save to wishlist"
              className={`flex h-7 w-7 items-center justify-center rounded-full shadow transition ${
                favourited
                  ? 'bg-[#e91e63] text-white'
                  : 'bg-white/90 text-slate-700 hover:text-[#e91e63]'
              }`}
            >
              <Heart className={`h-3.5 w-3.5 ${favourited ? 'fill-current' : ''}`} />
            </button>
            <button
              type="button"
              onClick={handleCompare}
              aria-label="Compare product"
              title={compared ? 'Remove from compare' : 'Add to compare (max 4)'}
              className={`flex h-7 w-7 items-center justify-center rounded-full shadow transition ${
                compared
                  ? 'bg-emerald-600 text-white'
                  : 'bg-white/90 text-slate-700 hover:text-emerald-600'
              }`}
            >
              <GitCompare className="h-3.5 w-3.5" />
            </button>
            {onQuickView && (
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onQuickView(item);
                }}
                aria-label="Quick view product"
                title="Quick view"
                className="flex h-7 w-7 items-center justify-center rounded-full bg-white/90 text-slate-700 shadow transition hover:text-slate-900"
              >
                <Eye className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="mt-3 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <p className="text-base font-extrabold text-[var(--color-primary)]">
              ₹{item.price.toLocaleString('en-IN')}
            </p>
            {hasDrop && (
              <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                <TrendingDown className="h-3 w-3" /> Drop
              </span>
            )}
          </div>

          <p className="truncate text-sm font-bold text-[var(--color-text)] group-hover:text-[var(--color-primary)]">
            {item.title}
          </p>

          <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--color-text-muted)]">
            <span className="inline-flex items-center gap-1 truncate">
              <MapPin className="h-3 w-3 shrink-0" />
              {item.location?.city || 'India'}
              {item.distanceKm !== undefined ? ` (${item.distanceKm}km)` : ''}
            </span>
            {isVerified && (
              <span
                title="Verified Seller"
                className="inline-flex shrink-0 items-center gap-0.5 font-semibold text-emerald-700"
              >
                <BadgeCheck className="h-3.5 w-3.5" /> Verified
              </span>
            )}
          </div>
        </div>
      </Link>

      {compareToast && (
        <p className="mt-2 rounded-lg bg-amber-50 px-2 py-1 text-[10px] font-semibold text-amber-800">
          {compareToast}
        </p>
      )}
    </div>
  );
}
