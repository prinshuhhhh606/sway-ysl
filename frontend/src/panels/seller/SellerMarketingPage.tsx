import { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Megaphone,
  Plus,
  QrCode,
  Search,
  Share2,
  Tag,
  Trash2,
} from 'lucide-react';
import { sellerApi } from '../../api/seller.api';
import { resolveMediaUrl } from '../../utils/mediaUrl';
import type {
  ListingItem,
  SellerCampaignItem,
  SellerCouponItem,
  SellerStoreItem,
} from '../../types/seller.types';

export function SellerMarketingPage() {
  const [activeTab, setActiveTab] = useState<'share' | 'coupons' | 'campaigns' | 'seo'>('share');
  const [listings, setListings] = useState<ListingItem[]>([]);
  const [store, setStore] = useState<SellerStoreItem | null>(null);
  const [coupons, setCoupons] = useState<SellerCouponItem[]>([]);
  const [campaigns, setCampaigns] = useState<SellerCampaignItem[]>([]);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  // Share & QR state
  const [selectedListingId, setSelectedListingId] = useState('');
  const [qrUrl, setQrUrl] = useState('');

  // Coupon form
  const [code, setCode] = useState('');
  const [couponTitle, setCouponTitle] = useState('');
  const [discountType, setDiscountType] = useState<'PERCENT' | 'FLAT'>('PERCENT');
  const [discountValue, setDiscountValue] = useState('10');
  const [minOrderAmount, setMinOrderAmount] = useState('500');
  const [expiresAt, setExpiresAt] = useState(
    new Date(Date.now() + 14 * 24 * 3600 * 1000).toISOString().slice(0, 10)
  );

  // Campaign form
  const [campaignName, setCampaignName] = useState('');
  const [channel, setChannel] = useState<SellerCampaignItem['channel']>('WHATSAPP');

  // SEO edit form
  const [seoListingId, setSeoListingId] = useState('');
  const [seoTitle, setSeoTitle] = useState('');
  const [seoDescription, setSeoDescription] = useState('');
  const [seoTags, setSeoTags] = useState('');

  const loadAll = useCallback(async () => {
    setError('');
    try {
      const [lstRes, stRes, cpRes, cmpRes] = await Promise.all([
        sellerApi.getMyListings({ status: 'ACTIVE', limit: 50 }),
        sellerApi.getMyStoreSettings().catch(() => null),
        sellerApi.getCoupons(),
        sellerApi.getCampaigns(),
      ]);
      const list = lstRes.data.data.items || [];
      setListings(list);
      if (!selectedListingId && list[0]) {
        setSelectedListingId(list[0]._id);
        setSeoListingId(list[0]._id);
        setSeoTitle(list[0].seoTitle || list[0].title);
        setSeoDescription(list[0].seoDescription || list[0].description.slice(0, 160));
        setSeoTags((list[0].tags || []).join(', '));
      }
      if (stRes?.data?.data?.store) setStore(stRes.data.data.store);
      setCoupons(cpRes.data.data.coupons || []);
      setCampaigns(cmpRes.data.data.campaigns || []);
    } catch {
      setError('Could not load marketing tools data.');
    }
  }, [selectedListingId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const selectedListing = listings.find((l) => l._id === selectedListingId) || listings[0];
  const shareUrl = selectedListing
    ? `${window.location.origin}/listings/${selectedListing._id}`
    : store?.username
      ? `${window.location.origin}/seller/${store.username}`
      : window.location.origin;

  useEffect(() => {
    QRCode.toDataURL(shareUrl, { width: 240, margin: 2 }).then(setQrUrl).catch(() => {});
  }, [shareUrl]);

  const handleTrackShare = async (platform: 'whatsapp' | 'facebook' | 'copy' | 'qr') => {
    if (selectedListing) {
      sellerApi
        .trackListingMetric(selectedListing._id, {
          type: platform === 'qr' ? 'qr_scan' : 'share',
        })
        .catch(() => {});
    }
    if (platform === 'copy') {
      navigator.clipboard?.writeText(shareUrl);
      setFeedback('Listing URL copied to clipboard!');
    } else if (platform === 'whatsapp') {
      const msg = encodeURIComponent(
        `Check out "${selectedListing?.title || store?.storeName}" on SWAYYSL for ₹${
          selectedListing?.price?.toLocaleString('en-IN') || ''
        }: ${shareUrl}`
      );
      window.open(`https://wa.me/?text=${msg}`, '_blank', 'noopener,noreferrer');
    } else if (platform === 'facebook') {
      window.open(
        `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}`,
        '_blank',
        'noopener,noreferrer'
      );
    }
    setTimeout(() => setFeedback(''), 3000);
  };

  const handleCreateCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await sellerApi.createCoupon({
        code: code.trim().toUpperCase(),
        title: couponTitle,
        discountType,
        discountValue: Number(discountValue),
        minOrderAmount: Number(minOrderAmount) || 0,
        expiresAt: new Date(expiresAt).toISOString(),
      });
      setCode('');
      setCouponTitle('');
      setFeedback('Promotional coupon created!');
      await loadAll();
    } catch (err: unknown) {
      setError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
          'Could not create promotional coupon.'
      );
    }
  };

  const handleCreateCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await sellerApi.createCampaign({
        campaignName,
        channel,
        listingId: selectedListing?._id || null,
      });
      setCampaignName('');
      setFeedback('Marketing campaign tracking link created!');
      await loadAll();
    } catch (err: unknown) {
      setError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
          'Could not create campaign link.'
      );
    }
  };

  const handleSaveSeo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!seoListingId) return;
    setError('');
    try {
      await sellerApi.updateListingSeo(seoListingId, {
        seoTitle,
        seoDescription,
        tags: seoTags
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
      });
      setFeedback('Listing SEO metadata updated!');
      await loadAll();
    } catch (err: unknown) {
      setError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
          'Could not save SEO metadata.'
      );
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-gray-900">Social Sharing, QR &amp; Marketing</h2>
        <p className="text-sm text-slate-500">
          Share product cards &amp; QR codes, launch discount coupons, track campaigns, and tune SEO.
        </p>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
          {error}
        </div>
      )}

      {feedback && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-700">
          <CheckCircle2 className="h-4 w-4" /> {feedback}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {(
          [
            ['share', 'Share & QR Generator'],
            ['coupons', 'Promo Coupons'],
            ['campaigns', 'Campaign Analytics'],
            ['seo', 'SEO Optimizer'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setActiveTab(k)}
            className={`rounded-xl border px-4 py-2 text-xs font-bold ${
              activeTab === k
                ? 'border-orange-500 bg-orange-500 text-white'
                : 'border-slate-200 bg-white text-slate-700'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {activeTab === 'share' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="seller-card space-y-5 p-6 lg:col-span-7">
            <div>
              <label className="block text-xs font-bold text-gray-800">
                Select Listing to Share (or Storefront)
              </label>
              <select
                value={selectedListingId}
                onChange={(e) => setSelectedListingId(e.target.value)}
                className="seller-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm"
              >
                {listings.map((l) => (
                  <option key={l._id} value={l._id}>
                    {l.title} (₹{l.price.toLocaleString('en-IN')})
                  </option>
                ))}
                {!listings.length && <option value="">My Storefront</option>}
              </select>
            </div>

            {selectedListing && (
              <div className="flex items-center gap-4 rounded-2xl border border-slate-200 bg-slate-50 p-4">
                {selectedListing.images?.[0] && (
                  <img
                    src={resolveMediaUrl(selectedListing.images[0].url)}
                    alt={selectedListing.title}
                    className="h-20 w-20 rounded-xl object-cover"
                  />
                )}
                <div className="min-w-0">
                  <p className="text-xs font-bold text-orange-600">Social Link Preview</p>
                  <h4 className="truncate text-sm font-bold text-gray-900">
                    {selectedListing.seoTitle || selectedListing.title}
                  </h4>
                  <p className="line-clamp-2 text-xs text-slate-500">
                    {selectedListing.seoDescription || selectedListing.description}
                  </p>
                  <p className="mt-1 text-xs font-bold text-gray-800">
                    Shares tracked: {selectedListing.shareClicksCount || 0}
                  </p>
                </div>
              </div>
            )}

            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={() => handleTrackShare('whatsapp')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-emerald-700"
              >
                <Share2 className="h-3.5 w-3.5" /> Share on WhatsApp
              </button>
              <button
                type="button"
                onClick={() => handleTrackShare('facebook')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-blue-700"
              >
                <ExternalLink className="h-3.5 w-3.5" /> Share on Facebook
              </button>
              <button
                type="button"
                onClick={() => {
                  const caption = `${selectedListing?.title || store?.storeName} - Only ₹${
                    selectedListing?.price?.toLocaleString('en-IN') || ''
                  } on SWAYYSL! Link: ${shareUrl}`;
                  navigator.clipboard?.writeText(caption);
                  setFeedback('Instagram-ready caption & link copied!');
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-pink-600 to-amber-500 px-4 py-2.5 text-xs font-bold text-white"
              >
                Instagram Story Caption
              </button>
              <button
                type="button"
                onClick={() => handleTrackShare('copy')}
                className="seller-btn-secondary inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-bold"
              >
                <Copy className="h-3.5 w-3.5" /> Copy URL
              </button>
            </div>
          </div>

          <div className="seller-card flex flex-col items-center justify-center space-y-4 p-6 text-center lg:col-span-5">
            <h3 className="inline-flex items-center gap-1.5 text-base font-bold text-gray-900">
              <QrCode className="h-4 w-4 text-orange-500" /> Listing QR Code
            </h3>
            {qrUrl && (
              <img
                src={qrUrl}
                alt="QR Code"
                className="h-52 w-52 rounded-2xl border border-slate-200 p-2"
              />
            )}
            <a
              href={qrUrl}
              download={`swayysl-qr-${selectedListing?._id || 'store'}.png`}
              onClick={() => handleTrackShare('qr')}
              className="seller-btn-primary inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-xs font-bold"
            >
              <Download className="h-4 w-4" /> Download PNG QR Code
            </a>
          </div>
        </div>
      )}

      {activeTab === 'coupons' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <form onSubmit={handleCreateCoupon} className="seller-card space-y-4 p-6 lg:col-span-5">
            <h3 className="inline-flex items-center gap-2 text-base font-bold text-gray-900">
              <Tag className="h-4 w-4 text-orange-500" /> Create Discount Coupon
            </h3>
            <input
              type="text"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              required
              placeholder="Coupon Code (e.g. SAVE500)"
              className="seller-input w-full rounded-xl px-3.5 py-2 text-sm uppercase"
            />
            <input
              type="text"
              value={couponTitle}
              onChange={(e) => setCouponTitle(e.target.value)}
              placeholder="Promo headline"
              className="seller-input w-full rounded-xl px-3.5 py-2 text-sm"
            />
            <div className="grid grid-cols-2 gap-3">
              <select
                value={discountType}
                onChange={(e) => setDiscountType(e.target.value as 'PERCENT' | 'FLAT')}
                className="seller-input rounded-xl px-3 py-2 text-xs font-semibold"
              >
                <option value="PERCENT">Percentage (%)</option>
                <option value="FLAT">Flat Discount (₹)</option>
              </select>
              <input
                type="number"
                value={discountValue}
                onChange={(e) => setDiscountValue(e.target.value)}
                required
                min={1}
                placeholder="Value"
                className="seller-input rounded-xl px-3 py-2 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <input
                type="number"
                value={minOrderAmount}
                onChange={(e) => setMinOrderAmount(e.target.value)}
                placeholder="Min order ₹"
                className="seller-input rounded-xl px-3 py-2 text-xs"
              />
              <input
                type="date"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
                required
                className="seller-input rounded-xl px-3 py-2 text-xs"
              />
            </div>
            <button type="submit" className="seller-btn-primary inline-flex w-full items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-bold">
              <Plus className="h-4 w-4" /> Create Coupon
            </button>
          </form>

          <div className="seller-card space-y-3 p-6 lg:col-span-7">
            <h3 className="text-base font-bold text-gray-900">Active &amp; Past Coupons</h3>
            {coupons.length === 0 ? (
              <p className="text-xs text-slate-500">No promotional coupons created yet.</p>
            ) : (
              coupons.map((cp) => (
                <div key={cp._id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-3.5">
                  <div>
                    <span className="rounded-lg bg-orange-50 px-2.5 py-1 font-mono text-xs font-extrabold text-orange-700">
                      {cp.code}
                    </span>
                    <p className="mt-1 text-xs font-semibold text-gray-900">
                      {cp.discountType === 'PERCENT'
                        ? `${cp.discountValue}% off`
                        : `₹${cp.discountValue} flat off`}{' '}
                      · Min ₹{cp.minOrderAmount} · Used {cp.usedCount}/{cp.maxUses}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        sellerApi
                          .toggleCoupon(cp._id)
                          .then(loadAll)
                          .catch(() => setError('Could not update coupon status.'))
                      }
                      className={`rounded-lg px-2.5 py-1 text-xs font-bold ${
                        cp.isActive
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {cp.isActive ? 'Active' : 'Paused'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        sellerApi
                          .deleteCoupon(cp._id)
                          .then(loadAll)
                          .catch(() => setError('Could not delete coupon.'))
                      }
                      className="rounded-lg p-1.5 text-red-500 hover:bg-red-50"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {activeTab === 'campaigns' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <form onSubmit={handleCreateCampaign} className="seller-card space-y-4 p-6 lg:col-span-4">
            <h3 className="inline-flex items-center gap-2 text-base font-bold text-gray-900">
              <Megaphone className="h-4 w-4 text-orange-500" /> Track Campaign Link
            </h3>
            <input
              type="text"
              value={campaignName}
              onChange={(e) => setCampaignName(e.target.value)}
              required
              placeholder="e.g. Weekend WhatsApp Broadcast"
              className="seller-input w-full rounded-xl px-3.5 py-2 text-sm"
            />
            <select
              value={channel}
              onChange={(e) => setChannel(e.target.value as SellerCampaignItem['channel'])}
              className="seller-input w-full rounded-xl px-3.5 py-2 text-xs font-semibold"
            >
              <option value="WHATSAPP">WhatsApp</option>
              <option value="FACEBOOK">Facebook</option>
              <option value="INSTAGRAM">Instagram</option>
              <option value="QR_CODE">QR Flyer</option>
              <option value="STOREFRONT">Storefront Banner</option>
            </select>
            <button type="submit" className="seller-btn-primary w-full rounded-xl py-2.5 text-xs font-bold">
              Create Tracked Campaign
            </button>
          </form>

          <div className="seller-card space-y-3 p-6 lg:col-span-8">
            <h3 className="text-base font-bold text-gray-900">Campaign Performance</h3>
            {campaigns.length === 0 ? (
              <p className="text-xs text-slate-500">No tracked campaigns created yet.</p>
            ) : (
              campaigns.map((cmp) => {
                const targetUrl = cmp.listingId
                  ? `${window.location.origin}/listings/${cmp.listingId._id}?utm_source=${cmp.channel.toLowerCase()}&campaign=${cmp._id}`
                  : `${window.location.origin}/seller/${store?.username || ''}?campaign=${cmp._id}`;
                return (
                  <div key={cmp._id} className="rounded-xl border border-slate-200 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="rounded-full bg-orange-50 px-2.5 py-0.5 text-[10px] font-bold text-orange-700">
                          {cmp.channel}
                        </span>
                        <h4 className="mt-1 text-sm font-bold text-gray-900">{cmp.campaignName}</h4>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(targetUrl);
                          setFeedback('Campaign UTM link copied!');
                        }}
                        className="seller-btn-secondary inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold"
                      >
                        <Copy className="h-3.5 w-3.5" /> Copy UTM URL
                      </button>
                    </div>
                    <p className="mt-2 text-xs text-slate-500">
                      Clicks: <strong>{cmp.clicks}</strong> · Shares: <strong>{cmp.shareCount}</strong> ·
                      QR Scans: <strong>{cmp.qrScans}</strong>
                    </p>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {activeTab === 'seo' && (
        <form onSubmit={handleSaveSeo} className="seller-card space-y-4 p-6">
          <h3 className="inline-flex items-center gap-2 text-base font-bold text-gray-900">
            <Search className="h-4 w-4 text-orange-500" /> Listing Search &amp; SEO Optimizer
          </h3>
          <div>
            <label className="block text-xs font-bold text-gray-700">Choose Listing</label>
            <select
              value={seoListingId}
              onChange={(e) => {
                setSeoListingId(e.target.value);
                const found = listings.find((l) => l._id === e.target.value);
                if (found) {
                  setSeoTitle(found.seoTitle || found.title);
                  setSeoDescription(found.seoDescription || found.description.slice(0, 160));
                  setSeoTags((found.tags || []).join(', '));
                }
              }}
              className="seller-input mt-1 w-full rounded-xl px-3.5 py-2 text-sm"
            >
              {listings.map((l) => (
                <option key={l._id} value={l._id}>
                  {l.title} (Quality: {l.qualityScore ?? 0}%)
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold text-gray-700">SEO Title</label>
            <input
              type="text"
              value={seoTitle}
              onChange={(e) => setSeoTitle(e.target.value)}
              className="seller-input mt-1 w-full rounded-xl px-3.5 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-gray-700">SEO Meta Description</label>
            <textarea
              rows={3}
              value={seoDescription}
              onChange={(e) => setSeoDescription(e.target.value)}
              className="seller-input mt-1 w-full rounded-xl px-3.5 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-gray-700">Tags (comma separated)</label>
            <input
              type="text"
              value={seoTags}
              onChange={(e) => setSeoTags(e.target.value)}
              className="seller-input mt-1 w-full rounded-xl px-3.5 py-2 text-sm"
            />
          </div>
          <button type="submit" className="seller-btn-primary rounded-xl px-5 py-2.5 text-xs font-bold">
            Save SEO Settings
          </button>
        </form>
      )}
    </div>
  );
}
