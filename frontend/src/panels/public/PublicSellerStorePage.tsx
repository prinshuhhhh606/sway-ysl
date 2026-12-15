import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import QRCode from 'qrcode';
import {
  BadgeCheck,
  Calendar,
  Flag,
  MapPin,
  MessageSquare,
  QrCode,
  Search,
  Share2,
  ShieldCheck,
  Star,
  Store,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { sellerApi } from '../../api/seller.api';
import { useAuth } from '../../context/AuthContext';
import { resolveMediaUrl } from '../../utils/mediaUrl';
import { StoreFrontSkeleton } from '../../components/common/SkeletonLoader';
import type { ListingItem, SellerReviewItem, SellerStoreItem } from '../../types/seller.types';

export function PublicSellerStorePage() {
  const { username = '' } = useParams();
  const navigate = useNavigate();
  const { isAuthenticated } = useAuth();

  const [store, setStore] = useState<SellerStoreItem | null>(null);
  const [activeListings, setActiveListings] = useState<ListingItem[]>([]);
  const [soldListings, setSoldListings] = useState<ListingItem[]>([]);
  const [featuredProducts, setFeaturedProducts] = useState<ListingItem[]>([]);
  const [reviews, setReviews] = useState<SellerReviewItem[]>([]);
  const [categories, setCategories] = useState<string[]>([]);

  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [sortBy, setSortBy] = useState('featured');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  const [contactOpen, setContactOpen] = useState(false);
  const [contactMsg, setContactMsg] = useState('');
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState('');

  const loadStore = useCallback(async () => {
    if (!username) return;
    setLoading(true);
    setError('');
    try {
      const res = await sellerApi.getPublicStore(username, {
        q: searchQuery.trim() || undefined,
        category: categoryFilter,
        sort: sortBy,
      });
      const d = res.data.data;
      setStore(d.store);
      setActiveListings(d.activeListings || []);
      setSoldListings(d.soldListings || []);
      setFeaturedProducts(d.featuredProducts || []);
      setReviews(d.reviews || []);
      setCategories(d.categories || []);
    } catch {
      setError('Storefront not found or currently unavailable.');
    } finally {
      setLoading(false);
    }
  }, [username, searchQuery, categoryFilter, sortBy]);

  useEffect(() => {
    const t = setTimeout(loadStore, 200);
    return () => clearTimeout(t);
  }, [loadStore]);

  const handleFollow = async () => {
    if (!isAuthenticated) {
      navigate('/login');
      return;
    }
    try {
      const res = await sellerApi.toggleFollowStore(username);
      setStore((prev) =>
        prev
          ? {
              ...prev,
              isFollowing: res.data.data.following,
              followersCount: res.data.data.followersCount,
            }
          : prev
      );
    } catch {
      setFeedback('Could not update follow status.');
    }
  };

  const handleContactSeller = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAuthenticated) {
      navigate('/login');
      return;
    }
    try {
      await sellerApi.contactStore(username, contactMsg);
      setContactOpen(false);
      setContactMsg('');
      setFeedback('Your enquiry was sent to the seller!');
      setTimeout(() => setFeedback(''), 3000);
    } catch {
      setFeedback('Could not send message to this storefront.');
    }
  };

  const handleReportSeller = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAuthenticated) {
      navigate('/login');
      return;
    }
    try {
      await sellerApi.reportStore(username, reportReason);
      setReportOpen(false);
      setReportReason('');
      setFeedback('Store report submitted for moderation review.');
      setTimeout(() => setFeedback(''), 3000);
    } catch {
      setFeedback('Could not submit store report.');
    }
  };

  const openShareQr = async () => {
    try {
      const shareUrl = window.location.href;
      const dataUrl = await QRCode.toDataURL(shareUrl, { width: 260, margin: 2 });
      setQrDataUrl(dataUrl);
    } catch {
      setFeedback('Could not generate store QR code.');
    }
  };

  if (loading && !store) {
    return <StoreFrontSkeleton />;
  }

  if (error || !store) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center">
        <Store className="mx-auto h-12 w-12 text-slate-300" />
        <h1 className="mt-4 text-xl font-bold text-[var(--color-text)]">{error || 'Store Not Found'}</h1>
        <Link to="/" className="btn-primary mt-5 inline-flex rounded-full px-5 py-2.5 text-xs font-bold">
          Back to Marketplace
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-8 sm:px-6">
      {/* Store Banner & Profile Card */}
      <div className="market-card overflow-hidden">
        <div className="h-44 w-full bg-gradient-to-r from-orange-500 via-amber-500 to-rose-500 sm:h-56">
          {store.bannerUrl && (
            <img
              src={resolveMediaUrl(store.bannerUrl)}
              alt={`${store.storeName} banner`}
              className="h-full w-full object-cover"
            />
          )}
        </div>

        <div className="p-6">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-end">
              <div className="-mt-16 flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-2xl border-4 border-white bg-white shadow-md">
                {store.logoUrl ? (
                  <img
                    src={resolveMediaUrl(store.logoUrl)}
                    alt={store.storeName}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <Store className="h-10 w-10 text-orange-500" />
                )}
              </div>

              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="font-serif-display text-2xl font-bold text-[var(--color-text)]">
                    {store.storeName}
                  </h1>
                  {(store.verification?.isVerifiedSeller || store.verification?.kycVerified) && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-bold text-emerald-700">
                      <BadgeCheck className="h-3.5 w-3.5" /> Verified Seller
                    </span>
                  )}
                  {store.verification?.businessVerified && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-orange-50 px-2.5 py-0.5 text-xs font-bold text-orange-700">
                      <ShieldCheck className="h-3.5 w-3.5" /> Verified Business
                    </span>
                  )}
                </div>

                <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                  @{store.username} · {store.followersCount ?? 0} followers ·{' '}
                  {store.location?.city
                    ? `${store.location.city}, ${store.location.state || ''}`
                    : 'India'}{' '}
                  ·{' '}
                  <span className="inline-flex items-center gap-1">
                    <Calendar className="h-3 w-3" /> Member since{' '}
                    {store.memberSince ? new Date(store.memberSince).getFullYear() : '2025'}
                  </span>
                </p>

                <div className="mt-2 flex flex-wrap items-center gap-3 text-xs">
                  <span className="inline-flex items-center gap-1 font-bold text-amber-600">
                    <Star className="h-3.5 w-3.5 fill-current" />
                    {store.ratingAverage ? store.ratingAverage.toFixed(1) : 'New'} ({store.ratingCount || 0}{' '}
                    reviews)
                  </span>
                  {store.publicPhone && (
                    <span className="font-semibold text-[var(--color-text)]">
                      Phone: {store.publicPhone}
                    </span>
                  )}
                  {store.publicEmail && (
                    <span className="font-semibold text-[var(--color-text)]">
                      Email: {store.publicEmail}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleFollow}
                className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold ${
                  store.isFollowing ? 'btn-soft' : 'btn-primary'
                }`}
              >
                {store.isFollowing ? (
                  <>
                    <UserCheck className="h-3.5 w-3.5" /> Following
                  </>
                ) : (
                  <>
                    <UserPlus className="h-3.5 w-3.5" /> Follow Store
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => setContactOpen(true)}
                className="btn-soft inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold"
              >
                <MessageSquare className="h-3.5 w-3.5" /> Contact Seller
              </button>
              <button
                type="button"
                onClick={openShareQr}
                className="btn-soft inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold"
              >
                <Share2 className="h-3.5 w-3.5" /> Share / QR
              </button>
              <button
                type="button"
                onClick={() => setReportOpen(true)}
                className="rounded-full border border-[var(--color-border)] px-3 py-2 text-xs font-semibold text-[var(--color-text-muted)] hover:text-red-600"
              >
                <Flag className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {store.description && (
            <p className="mt-4 max-w-3xl text-sm leading-relaxed text-[var(--color-text-muted)]">
              {store.description}
            </p>
          )}
        </div>
      </div>

      {feedback && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-medium text-emerald-800">
          {feedback}
        </div>
      )}

      {/* Featured Products */}
      {featuredProducts.length > 0 && (
        <div className="space-y-3">
          <h2 className="font-serif-display text-lg font-bold text-[var(--color-text)]">
            Featured Products
          </h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {featuredProducts.map((item) => {
              const cover = item.images?.find((i) => i.isCover) || item.images?.[0];
              return (
                <Link key={item._id} to={`/listings/${item._id}`} className="market-card overflow-hidden p-3">
                  <div className="aspect-[4/3] overflow-hidden rounded-xl bg-slate-100">
                    {cover && (
                      <img
                        src={resolveMediaUrl(cover.url)}
                        alt={item.title}
                        className="h-full w-full object-cover"
                      />
                    )}
                  </div>
                  <p className="mt-2 truncate text-sm font-bold text-[var(--color-text)]">
                    {item.title}
                  </p>
                  <p className="text-base font-extrabold text-[var(--color-primary)]">
                    ₹{item.price.toLocaleString('en-IN')}
                  </p>
                </Link>
              );
            })}
          </div>
        </div>
      )}

      {/* Store Search, Category & Sort */}
      <div className="market-card flex flex-wrap items-center gap-3 p-4">
        <div className="relative min-w-[200px] flex-1">
          <Search className="absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--color-text-subtle)]" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={`Search in ${store.storeName}...`}
            className="market-input w-full rounded-xl py-2 pr-3 pl-10 text-sm"
          />
        </div>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="market-input rounded-xl px-3 py-2 text-xs font-semibold"
        >
          <option value="ALL">All Categories</option>
          {categories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <select
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value)}
          className="market-input rounded-xl px-3 py-2 text-xs font-semibold"
        >
          <option value="featured">Featured</option>
          <option value="newest">Newest</option>
          <option value="price_asc">Price: Low to High</option>
          <option value="price_desc">Price: High to Low</option>
        </select>
      </div>

      {/* Active Listings */}
      <div className="space-y-4">
        <h2 className="font-serif-display text-xl font-bold text-[var(--color-text)]">
          Active Listings ({activeListings.length})
        </h2>
        {activeListings.length === 0 ? (
          <div className="market-card p-10 text-center text-sm text-[var(--color-text-muted)]">
            No active listings match your current search.
          </div>
        ) : (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {activeListings.map((item) => {
              const cover = item.images?.find((i) => i.isCover) || item.images?.[0];
              return (
                <Link
                  key={item._id}
                  to={`/listings/${item._id}`}
                  className="market-card flex flex-col overflow-hidden transition hover:-translate-y-0.5"
                >
                  <div className="aspect-[4/3] bg-slate-100">
                    {cover && (
                      <img
                        src={resolveMediaUrl(cover.url)}
                        alt={item.title}
                        className="h-full w-full object-cover"
                      />
                    )}
                  </div>
                  <div className="flex flex-1 flex-col justify-between p-4">
                    <div>
                      <span className="text-[11px] font-bold text-[var(--color-primary)]">
                        {item.category}
                      </span>
                      <h3 className="mt-1 line-clamp-1 text-base font-bold text-[var(--color-text)]">
                        {item.title}
                      </h3>
                    </div>
                    <div className="mt-3 flex items-center justify-between">
                      <span className="text-lg font-extrabold text-[var(--color-primary)]">
                        ₹{item.price.toLocaleString('en-IN')}
                      </span>
                      <span className="inline-flex items-center gap-1 text-xs text-[var(--color-text-muted)]">
                        <MapPin className="h-3 w-3" /> {item.location?.city}
                      </span>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </div>

      {/* Opt-In Sold Listings Showcase */}
      {store.showSoldListings && soldListings.length > 0 && (
        <div className="space-y-3">
          <h2 className="font-serif-display text-lg font-bold text-[var(--color-text)]">
            Recently Sold ({soldListings.length})
          </h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {soldListings.map((item) => (
              <div key={item._id} className="market-card p-3 opacity-80">
                <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-bold">
                  SOLD
                </span>
                <p className="mt-2 truncate text-sm font-bold text-[var(--color-text)]">
                  {item.title}
                </p>
                <p className="text-xs text-[var(--color-text-muted)]">
                  ₹{item.price.toLocaleString('en-IN')}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Store Reviews */}
      <div className="market-card space-y-4 p-6">
        <h2 className="font-serif-display text-lg font-bold text-[var(--color-text)]">
          Verified Buyer Reviews ({reviews.length})
        </h2>
        {reviews.length === 0 ? (
          <p className="text-sm text-[var(--color-text-muted)]">No buyer reviews yet.</p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {reviews.map((rev) => (
              <div key={rev._id} className="rounded-xl border border-[var(--color-border)] p-4">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-[var(--color-text)]">
                    {rev.buyerId?.name || 'Verified Buyer'}
                  </span>
                  <span className="font-bold text-amber-600">{rev.rating} ★</span>
                </div>
                {rev.isVerifiedTransaction && (
                  <span className="mt-1 inline-block rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                    Verified Transaction
                  </span>
                )}
                <p className="mt-2 text-xs text-[var(--color-text-muted)]">{rev.comment}</p>
                {rev.sellerResponse && (
                  <div className="mt-2 rounded-lg bg-[var(--color-surface-soft)] p-2.5 text-xs">
                    <strong>Seller Reply:</strong> {rev.sellerResponse}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Contact Seller Modal */}
      {contactOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="market-card w-full max-w-md space-y-4 p-6">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-[var(--color-text)]">Contact {store.storeName}</h3>
              <button type="button" onClick={() => setContactOpen(false)}>
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleContactSeller} className="space-y-3">
              <textarea
                rows={3}
                value={contactMsg}
                onChange={(e) => setContactMsg(e.target.value)}
                required
                placeholder="Ask about availability, custom bundles, or store visit..."
                className="market-input w-full rounded-xl p-3 text-sm"
              />
              <button type="submit" className="btn-primary w-full rounded-full py-2.5 text-xs font-bold">
                Send Store Enquiry
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Share & QR Modal */}
      {qrDataUrl && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="market-card w-full max-w-sm space-y-4 p-6 text-center">
            <div className="flex items-center justify-between">
              <h3 className="inline-flex items-center gap-1.5 font-bold text-[var(--color-text)]">
                <QrCode className="h-4 w-4 text-[var(--color-primary)]" /> Share Store QR
              </h3>
              <button type="button" onClick={() => setQrDataUrl('')}>
                <X className="h-5 w-5" />
              </button>
            </div>
            <img src={qrDataUrl} alt="Store QR Code" className="mx-auto h-52 w-52 rounded-xl border p-2" />
            <div className="flex justify-center gap-2">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(window.location.href);
                  setFeedback('Storefront URL copied!');
                }}
                className="btn-soft rounded-full px-4 py-2 text-xs font-bold"
              >
                Copy Link
              </button>
              <a
                href={qrDataUrl}
                download={`swayysl-store-${store.username}-qr.png`}
                className="btn-primary rounded-full px-4 py-2 text-xs font-bold"
              >
                Download QR
              </a>
            </div>
          </div>
        </div>
      )}

      {/* Report Store Modal */}
      {reportOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="market-card w-full max-w-md space-y-4 p-6">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-[var(--color-text)]">Report Storefront</h3>
              <button type="button" onClick={() => setReportOpen(false)}>
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleReportSeller} className="space-y-3">
              <textarea
                rows={3}
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                required
                minLength={5}
                placeholder="Describe policy concern, counterfeit listings, or harassment..."
                className="market-input w-full rounded-xl p-3 text-sm"
              />
              <button type="submit" className="w-full rounded-full bg-red-600 py-2.5 text-xs font-bold text-white">
                Submit Report
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
