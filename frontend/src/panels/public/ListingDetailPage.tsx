import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import QRCode from 'qrcode';
import {
  ArrowLeft,
  BadgeCheck,
  CheckCircle2,
  Flag,
  GitCompare,
  Handshake,
  Heart,
  MapPin,
  MessageSquare,
  QrCode,
  Share2,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Star,
  Store,
  Tag,
  Truck,
  X,
} from 'lucide-react';
import { deliveryApi } from '../../api/delivery.api';
import { sellerApi } from '../../api/seller.api';
import { marketplaceApi } from '../../api/marketplace.api';
import { useAuth } from '../../context/AuthContext';
import { useCompare } from '../../context/CompareContext';
import { useWishlist } from '../../context/WishlistContext';
import { ProductCard } from '../../components/public/ProductCard';
import { ListingDetailSkeleton } from '../../components/common/SkeletonLoader';
import { openRazorpayCheckout } from '../../utils/razorpayCheckout';
import { resolveMediaUrl } from '../../utils/mediaUrl';
import { usePageMeta } from '../../utils/usePageMeta';
import { prefetchRoute } from '../../utils/routeLoaders';
import type {
  DeliveryVehicleConfig,
  DeliveryVehicleType,
  ListingItem,
} from '../../types/seller.types';

export function ListingDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { isAuthenticated } = useAuth();
  const { isCompared, toggleCompare } = useCompare();
  const { initialized: wishlistInitialized, isWishlisted, toggleWishlist } = useWishlist();

  const [listing, setListing] = useState<ListingItem | null>(null);
  const [similarData, setSimilarData] = useState<{
    similar: ListingItem[];
    alternatives: ListingItem[];
  }>({ similar: [], alternatives: [] });
  const [sellerStoreUsername, setSellerStoreUsername] = useState<string | null>(null);
  const [isOwner, setIsOwner] = useState(false);
  const [isFavourited, setIsFavourited] = useState(false);
  const [activeImgIdx, setActiveImgIdx] = useState(0);
  const [imgFailed, setImgFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [enquiryText, setEnquiryText] = useState('');
  const [sendingEnquiry, setSendingEnquiry] = useState(false);
  const [placingOrder, setPlacingOrder] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<'COD' | 'UPI_ESCROW' | 'RAZORPAY'>('COD');
  const [deliveryVehicles, setDeliveryVehicles] = useState<DeliveryVehicleConfig[]>([]);
  const [preferredVehicle, setPreferredVehicle] = useState<DeliveryVehicleType>('TWO_WHEELER');
  const [lastPlacedOrderId, setLastPlacedOrderId] = useState('');
  const [feedback, setFeedback] = useState('');

  // Offer state
  const [offerModalOpen, setOfferModalOpen] = useState(false);
  const [offerPrice, setOfferPrice] = useState('');
  const [offerNote, setOfferNote] = useState('');
  const [submittingOffer, setSubmittingOffer] = useState(false);

  // Coupon state
  const [couponCode, setCouponCode] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<{
    code: string;
    discountAmount: number;
    finalAmount: number;
  } | null>(null);

  // Share QR & Review state
  const [qrUrl, setQrUrl] = useState('');
  const [rating, setRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');

  useEffect(() => {
    setImgFailed(false);
  }, [id, activeImgIdx]);

  useEffect(() => {
    prefetchRoute('/buyer/messages');
    prefetchRoute('/buyer/delivery');
  }, []);

  useEffect(() => {
    if (!id) return;
    let active = true;
    setLoading(true);
    setError('');

    Promise.allSettled([
      sellerApi.getListingById(id),
      deliveryApi.getVehiclesAndConfig(),
      marketplaceApi.getSimilarListings(id),
    ])
      .then(([listingRes, vehiclesRes, similarRes]) => {
        if (!active) return;

        if (listingRes.status !== 'fulfilled') {
          setError('Listing not found or no longer active.');
          return;
        }

        const d = listingRes.value.data.data;
        setListing(d.listing);
        setSellerStoreUsername(d.sellerStoreUsername || null);
        setIsOwner(d.isOwner);
        setIsFavourited(d.isFavourited);
        setOfferPrice(String(Math.round(d.listing.price * 0.9)));

        if (vehiclesRes.status === 'fulfilled') {
          const vList = vehiclesRes.value.data.data.vehicles || [];
          setDeliveryVehicles(vList);
          const itemWeight = Number(
            (d.listing as { shippingWeightKg?: number | null }).shippingWeightKg || 0
          );
          const firstFit =
            vList.find((v) => !itemWeight || v.maxWeightKg >= itemWeight) || vList[0];
          if (firstFit) setPreferredVehicle(firstFit.type);
        }

        if (similarRes.status === 'fulfilled') {
          setSimilarData({
            similar: similarRes.value.data.data.similar || [],
            alternatives: similarRes.value.data.data.alternatives || [],
          });
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [id]);

  usePageMeta({
    title: listing ? `${listing.seoTitle || listing.title} · SWAYYSL` : 'Listing Details · SWAYYSL',
    description: listing?.seoDescription || listing?.description?.slice(0, 150) || 'Verified listing on SWAYYSL.',
  });

  const activeFavourited =
    isAuthenticated && listing && wishlistInitialized ? isWishlisted(listing._id) : isFavourited;

  const handleToggleFavourite = async () => {
    if (!listing) return;
    const res = await toggleWishlist(listing);
    if (res) {
      setIsFavourited(res.favourited);
      setListing((prev) =>
        prev ? { ...prev, favouritesCount: res.favouritesCount } : prev
      );
    }
  };

  const handleSendEnquiry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAuthenticated) {
      navigate('/login');
      return;
    }
    if (!id) return;
    setSendingEnquiry(true);
    setError('');
    try {
      const res = await sellerApi.sendListingEnquiry(
        id,
        enquiryText.trim() || `Hi! I'm interested in "${listing?.title}". Is it available?`
      );
      const convId = res.data.data?.conversation?._id;
      setEnquiryText('');
      navigate(convId ? `/buyer/messages?conversation=${convId}` : '/buyer/messages');
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Could not send enquiry.';
      setError(msg);
    } finally {
      setSendingEnquiry(false);
    }
  };

  const handleMakeOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAuthenticated) {
      navigate('/login');
      return;
    }
    if (!id) return;
    setSubmittingOffer(true);
    setError('');
    try {
      await sellerApi.submitOffer({
        listingId: id,
        offeredPrice: Number(offerPrice),
        note: offerNote,
      });
      setOfferModalOpen(false);
      setOfferNote('');
      setFeedback('Offer submitted to seller! Track negotiation inside Buyer Hub.');
    } catch (err: unknown) {
      setError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
          'Could not submit offer.'
      );
    } finally {
      setSubmittingOffer(false);
    }
  };

  const handleApplyCoupon = async () => {
    if (!isAuthenticated || !id || !listing || !couponCode.trim()) return;
    setError('');
    try {
      const res = await sellerApi.validateCoupon({
        listingId: id,
        code: couponCode.trim().toUpperCase(),
        orderAmount: listing.price,
      });
      setAppliedCoupon(res.data.data);
      setFeedback(`Coupon ${res.data.data.code} applied (-₹${res.data.data.discountAmount})!`);
    } catch (err: unknown) {
      setAppliedCoupon(null);
      setError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
          'Invalid coupon.'
      );
    }
  };

  const handlePlaceOrder = async (redirectToDelivery = false) => {
    if (!isAuthenticated) {
      navigate('/login');
      return;
    }
    if (!id) return;
    setPlacingOrder(true);
    setError('');
    try {
      const res = await sellerApi.placeListingOrder(id, {
        quantity: 1,
        paymentMethod,
        ...(appliedCoupon ? { couponCode: appliedCoupon.code } : {}),
      });
      const createdOrder = res.data.data.order;
      setLastPlacedOrderId(createdOrder._id);

      if (paymentMethod === 'RAZORPAY') {
        const initRes = await sellerApi.initiateOrderPayment(createdOrder._id);
        const init = initRes.data.data;
        if (init.razorpayConfigured && init.razorpayKeyId && init.providerOrderId) {
          await new Promise<void>((resolve, reject) => {
            openRazorpayCheckout({
              keyId: init.razorpayKeyId!,
              orderId: init.providerOrderId!,
              amountInRupees: init.amount,
              currency: init.currency || 'INR',
              description: `${listing?.title || 'SWAYYSL Item'} — Order #${createdOrder.orderNumber}`,
              onSuccess: async (resp) => {
                try {
                  await sellerApi.verifyOrderPayment(createdOrder._id, {
                    razorpayOrderId: resp.razorpay_order_id,
                    razorpayPaymentId: resp.razorpay_payment_id,
                    razorpaySignature: resp.razorpay_signature,
                  });
                  resolve();
                } catch (verifyErr) {
                  reject(verifyErr);
                }
              },
              onFailure: (reason) => reject(new Error(reason)),
            }).catch(reject);
          });
          if (redirectToDelivery) {
            navigate(`/buyer/delivery?orderId=${createdOrder._id}&vehicle=${preferredVehicle}`);
            return;
          }
          setFeedback(`Payment verified! Order ${createdOrder.orderNumber} is now CONFIRMED.`);
          return;
        }
        if (redirectToDelivery) {
          navigate(`/buyer/delivery?orderId=${createdOrder._id}&vehicle=${preferredVehicle}`);
          return;
        }
        setFeedback(
          `Order ${createdOrder.orderNumber} created in Pending Payment (${init.message || 'complete payment under Buyer Orders once gateway keys are configured'}).`
        );
        return;
      }

      if (redirectToDelivery) {
        navigate(`/buyer/delivery?orderId=${createdOrder._id}&vehicle=${preferredVehicle}`);
        return;
      }
      setFeedback(
        `Order ${createdOrder.orderNumber} placed (${paymentMethod === 'COD' ? 'Pay on Delivery / Pickup' : 'Payment Pending Verification'})! You can choose your SWAYYSL delivery vehicle now.`
      );
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } }; message?: string })?.response?.data
          ?.message ||
        (err as { message?: string })?.message ||
        'Order could not be placed.';
      setError(msg);
    } finally {
      setPlacingOrder(false);
    }
  };

  const handleShareQr = async () => {
    try {
      if (id) sellerApi.trackListingMetric(id, { type: 'share' }).catch(() => {});
      const dataUrl = await QRCode.toDataURL(window.location.href, { width: 240, margin: 2 });
      setQrUrl(dataUrl);
    } catch {
      setError('Could not generate QR code for this listing.');
    }
  };

  const handleReportFakeListing = async () => {
    if (!isAuthenticated || !id) {
      navigate('/login');
      return;
    }
    try {
      await marketplaceApi.reportListing(id, {
        reportType: 'FAKE_PRODUCT',
        description: `Buyer reported listing "${listing?.title}" for moderation review.`,
      });
      setFeedback('Listing reported cleanly to SWAYYSL Trust & Safety.');
    } catch (err: unknown) {
      setError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
          'Report already submitted or failed.'
      );
    }
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAuthenticated || !listing) return;
    const sellerUserId =
      typeof listing.sellerId === 'string' ? listing.sellerId : listing.sellerId._id;
    setError('');
    try {
      await sellerApi.submitSellerReview({
        sellerId: sellerUserId,
        listingId: listing._id,
        rating,
        comment: reviewComment,
      });
      setReviewComment('');
      setFeedback('Thank you! Your verified seller review was submitted.');
    } catch (err: unknown) {
      setError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
          'Review submission failed.'
      );
    }
  };

  if (loading) {
    return <ListingDetailSkeleton />;
  }

  if (!listing) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 text-center">
        <p className="text-lg font-bold text-[var(--color-text)]">{error || 'Listing unavailable'}</p>
        <Link to="/" className="btn-primary mt-4 inline-flex rounded-full px-5 py-2.5 text-xs font-semibold">
          Back to Marketplace
        </Link>
      </div>
    );
  }

  const images = listing.images || [];
  const activeImg = images[activeImgIdx] || images[0];
  const sellerName =
    listing.sellerProfileId?.displayName ||
    (typeof listing.sellerId === 'object' ? listing.sellerId.name : 'SWAYYSL Seller');
  const isReserved = listing.inventoryStatus === 'RESERVED';

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <div className="flex items-center justify-between">
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--color-primary)] hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Listings
        </Link>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => toggleCompare(listing._id)}
            className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold ${
              isCompared(listing._id) ? 'bg-emerald-600 text-white' : 'btn-soft'
            }`}
          >
            <GitCompare className="h-3.5 w-3.5" /> {isCompared(listing._id) ? 'In Compare' : 'Compare'}
          </button>
          <button
            type="button"
            onClick={handleShareQr}
            className="btn-soft inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold"
          >
            <Share2 className="h-3.5 w-3.5" /> Share / QR
          </button>
          {!isOwner && (
            <button
              type="button"
              onClick={handleReportFakeListing}
              className="rounded-full border border-[var(--color-border)] px-3 py-1.5 text-xs font-semibold text-[var(--color-text-muted)] hover:text-red-600"
            >
              <Flag className="inline h-3.5 w-3.5" /> Report
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="mt-4 rounded-xl border border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] px-4 py-3 text-sm text-[var(--color-danger-text)]">
          {error}
        </div>
      )}
      {feedback && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--color-success-border)] bg-[var(--color-success-bg)] px-4 py-3 text-sm text-[var(--color-success-text)]">
          <span>{feedback}</span>
          {lastPlacedOrderId && (
            <Link
              to={`/buyer/delivery?orderId=${lastPlacedOrderId}&vehicle=${preferredVehicle}`}
              className="inline-flex items-center gap-1.5 rounded-full bg-orange-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-orange-700"
            >
              <Truck className="h-3.5 w-3.5" /> Choose Gadi &amp; Book Delivery -&gt;
            </Link>
          )}
        </div>
      )}

      <div className="mt-5 grid gap-8 lg:grid-cols-12">
        {/* Media Gallery */}
        <div className="space-y-3 lg:col-span-7">
          <div className="market-card overflow-hidden p-2">
            <div className="aspect-[4/3] overflow-hidden rounded-xl bg-[var(--color-surface-soft)]">
              {activeImg && !imgFailed ? (
                <img
                  src={resolveMediaUrl(activeImg.url)}
                  alt={listing.title}
                  onError={() => setImgFailed(true)}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full items-center justify-center text-sm text-[var(--color-text-muted)]">
                  No image provided
                </div>
              )}
            </div>
          </div>

          {images.length > 1 && (
            <div className="flex gap-2 overflow-x-auto pb-1">
              {images.map((img, i) => (
                <button
                  key={`${img.url}-${i}`}
                  type="button"
                  onClick={() => setActiveImgIdx(i)}
                  className={`h-16 w-20 shrink-0 overflow-hidden rounded-xl border ${
                    i === activeImgIdx ? 'border-[var(--color-primary)] ring-2 ring-[var(--color-primary)]/30' : 'border-[var(--color-border)]'
                  }`}
                >
                  <img src={resolveMediaUrl(img.url)} alt="" className="h-full w-full object-cover" />
                </button>
              ))}
            </div>
          )}

          {listing.videoUrl && (
            <div className="market-card overflow-hidden p-3">
              <video
                src={resolveMediaUrl(listing.videoUrl)}
                controls
                className="max-h-72 w-full rounded-xl bg-black"
              />
            </div>
          )}

          {/* Description & Specs */}
          <div className="market-card space-y-4 p-6">
            <h2 className="font-serif-display text-lg font-bold text-[var(--color-text)]">
              Product Details
            </h2>
            <p className="whitespace-pre-line text-sm leading-relaxed text-[var(--color-text-muted)]">
              {listing.description}
            </p>

            <div className="grid grid-cols-2 gap-3 pt-2 text-xs sm:grid-cols-3">
              {listing.brand && (
                <div className="rounded-xl bg-[var(--color-surface-soft)] p-3">
                  <span className="text-[var(--color-text-subtle)]">Brand</span>
                  <p className="font-bold text-[var(--color-text)]">{listing.brand}</p>
                </div>
              )}
              {listing.model && (
                <div className="rounded-xl bg-[var(--color-surface-soft)] p-3">
                  <span className="text-[var(--color-text-subtle)]">Model</span>
                  <p className="font-bold text-[var(--color-text)]">{listing.model}</p>
                </div>
              )}
              <div className="rounded-xl bg-[var(--color-surface-soft)] p-3">
                <span className="text-[var(--color-text-subtle)]">Condition</span>
                <p className="font-bold text-[var(--color-text)]">{listing.condition}</p>
              </div>
              {Object.entries(listing.specifications || {})
                .filter(([, v]) => v !== '')
                .map(([k, v]) => (
                  <div key={k} className="rounded-xl bg-[var(--color-surface-soft)] p-3">
                    <span className="capitalize text-[var(--color-text-subtle)]">{k}</span>
                    <p className="font-bold text-[var(--color-text)]">{String(v)}</p>
                  </div>
                ))}
            </div>
          </div>
        </div>

        {/* Right Info, Offer, Enquiry & Order Column */}
        <div className="space-y-5 lg:col-span-5">
          <div className="market-card space-y-4 p-6">
            <div className="flex items-center justify-between gap-2">
              <div className="flex flex-wrap gap-2">
                <span className="rounded-full bg-[var(--color-surface-soft)] px-3 py-1 text-xs font-bold text-[var(--color-primary)]">
                  {listing.category}
                </span>
                {isReserved && (
                  <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-800">
                    Reserved
                  </span>
                )}
                {listing.activePromotion?.planTitle && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-800">
                    <Sparkles className="h-3 w-3" /> {listing.activePromotion.planTitle}
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={handleToggleFavourite}
                aria-label="Toggle wishlist"
                title={activeFavourited ? 'Remove from wishlist' : 'Save to wishlist'}
                className={`flex h-9 w-9 items-center justify-center rounded-full border transition ${
                  activeFavourited
                    ? 'border-[var(--color-primary)] bg-[var(--color-surface-soft)] text-[var(--color-primary)]'
                    : 'border-[var(--color-border)] text-[var(--color-text-muted)]'
                }`}
              >
                <Heart className={`h-4 w-4 ${activeFavourited ? 'fill-current' : ''}`} />
              </button>
            </div>

            <h1 className="font-serif-display text-2xl font-bold text-[var(--color-text)]">
              {listing.title}
            </h1>

            <div className="flex items-baseline gap-2.5">
              <span className="text-3xl font-extrabold text-[var(--color-primary)]">
                ₹{(appliedCoupon ? appliedCoupon.finalAmount : listing.price).toLocaleString('en-IN')}
              </span>
              {(appliedCoupon || listing.originalPrice) && (
                <span className="text-sm text-[var(--color-text-subtle)] line-through">
                  ₹{(appliedCoupon ? listing.price : listing.originalPrice || 0).toLocaleString('en-IN')}
                </span>
              )}
              <span className="rounded-full border border-[var(--color-border)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--color-text-muted)]">
                {listing.priceType}
              </span>
            </div>

            <div className="flex items-center gap-1.5 text-xs text-[var(--color-text-muted)]">
              <MapPin className="h-4 w-4 text-[var(--color-primary)]" />
              <span>
                {[listing.location?.area, listing.location?.city, listing.location?.state]
                  .filter(Boolean)
                  .join(', ')}
              </span>
            </div>

            {!isOwner && listing.status === 'ACTIVE' && (
              <>
                <form
                  onSubmit={handleSendEnquiry}
                  className="space-y-3 border-t border-[var(--color-border)] pt-4"
                >
                  <label className="block text-xs font-bold uppercase tracking-wider text-[var(--color-text-muted)]">
                    Chat &amp; Negotiate with Seller
                  </label>
                  <textarea
                    rows={2}
                    value={enquiryText}
                    onChange={(e) => setEnquiryText(e.target.value)}
                    placeholder="Ask about availability, pickup details..."
                    className="market-input w-full rounded-xl p-3 text-sm"
                  />
                  <div className="grid gap-2 sm:grid-cols-2">
                    <button
                      type="submit"
                      disabled={sendingEnquiry}
                      onMouseEnter={() => prefetchRoute('/buyer/messages')}
                      className="btn-primary inline-flex items-center justify-center gap-1.5 rounded-full py-2.5 text-xs font-semibold"
                    >
                      <MessageSquare className="h-4 w-4" />
                      <span>{sendingEnquiry ? 'Opening Chat...' : 'Chat Now'}</span>
                    </button>
                    {(listing.negotiable || listing.priceType === 'Negotiable') && !isReserved && (
                      <button
                        type="button"
                        onClick={() => setOfferModalOpen(true)}
                        className="btn-soft inline-flex items-center justify-center gap-1.5 rounded-full py-2.5 text-xs font-bold"
                      >
                        <Handshake className="h-4 w-4 text-[var(--color-primary)]" />
                        <span>Make Price Offer</span>
                      </button>
                    )}
                  </div>
                </form>

                {listing.checkoutEnabled && !isReserved && (
                  <div className="space-y-2.5 border-t border-[var(--color-border)] pt-3">
                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <Tag className="absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--color-text-subtle)]" />
                        <input
                          type="text"
                          value={couponCode}
                          onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                          placeholder="Promo code (optional)"
                          className="market-input w-full rounded-xl py-2 pr-3 pl-8 text-xs uppercase"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={handleApplyCoupon}
                        className="btn-soft rounded-xl px-3 py-2 text-xs font-bold"
                      >
                        Apply
                      </button>
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-semibold text-[var(--color-text-muted)]">
                        Payment Option
                      </label>
                      <select
                        value={paymentMethod}
                        onChange={(e) => setPaymentMethod(e.target.value as 'COD' | 'UPI_ESCROW' | 'RAZORPAY')}
                        aria-label="Payment Method"
                        className="market-input w-full rounded-xl px-3 py-2 text-xs font-semibold"
                      >
                        <option value="COD">Cash on Delivery / Local Pickup</option>
                        <option value="UPI_ESCROW">UPI Direct Transfer (Manual Verification)</option>
                        <option value="RAZORPAY">Online Razorpay (Requires Server Keys)</option>
                      </select>
                    </div>

                    <button
                      type="button"
                      disabled={placingOrder}
                      onClick={() => handlePlaceOrder(false)}
                      className="btn-soft inline-flex w-full items-center justify-center gap-2 rounded-full py-2.5 text-sm font-semibold"
                    >
                      <ShoppingBag className="h-4 w-4 text-[var(--color-primary)]" />
                      <span>{placingOrder ? 'Placing Order...' : 'Place Order via Platform Checkout'}</span>
                    </button>

                    {deliveryVehicles.length > 0 && (
                      <div className="mt-3 rounded-2xl border border-orange-200/80 bg-orange-50/40 p-3.5 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <p className="flex items-center gap-1.5 text-xs font-extrabold text-slate-900">
                            <Truck className="h-3.5 w-3.5 text-orange-600" />
                            SWAYYSL Delivery · Choose Your Vehicle
                          </p>
                          <span className="text-[10px] font-bold text-orange-700">Gadi Passand Karein</span>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          {deliveryVehicles.map((v) => {
                            const itemWeight = Number(listing.shippingWeightKg || 0);
                            const fitsWeight = !itemWeight || v.maxWeightKg >= itemWeight;
                            const active = preferredVehicle === v.type;
                            return (
                              <button
                                key={v.type}
                                type="button"
                                disabled={!fitsWeight}
                                onClick={() => setPreferredVehicle(v.type)}
                                className={`rounded-xl border p-2 text-left transition ${
                                  !fitsWeight
                                    ? 'cursor-not-allowed border-slate-200 bg-slate-100 opacity-50'
                                    : active
                                      ? 'border-orange-600 bg-white ring-2 ring-orange-500/20'
                                      : 'border-slate-200 bg-white/80 hover:border-orange-300'
                                }`}
                              >
                                <div className="flex items-center gap-2">
                                  <img
                                    src={v.imageUrl}
                                    alt={v.name}
                                    className="h-8 w-11 rounded bg-orange-50 object-contain p-0.5"
                                  />
                                  <div className="min-w-0">
                                    <p className="truncate text-[11px] font-bold text-slate-900">{v.name}</p>
                                    <p className="text-[10px] text-slate-500">
                                      ₹{v.baseFare} + ₹{v.perKmRate}/km · {v.maxWeightKg}kg
                                    </p>
                                  </div>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                        <button
                          type="button"
                          disabled={placingOrder}
                          onClick={() => handlePlaceOrder(true)}
                          className="inline-flex w-full items-center justify-center gap-1.5 rounded-full bg-orange-600 px-4 py-2 text-xs font-extrabold text-white shadow-xs transition hover:bg-orange-700 disabled:opacity-60"
                        >
                          <Truck className="h-3.5 w-3.5" />
                          Order &amp; Book{' '}
                          {deliveryVehicles.find((v) => v.type === preferredVehicle)?.name || 'Vehicle'} Delivery
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </>
            )}

            {isOwner && (
              <Link
                to={`/seller/edit-ad/${listing._id}`}
                className="btn-soft block rounded-full py-2.5 text-center text-xs font-semibold"
              >
                Manage This Listing in Seller Studio
              </Link>
            )}
          </div>

          {/* Seller Storefront Card */}
          <div className="market-card space-y-3 p-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-bold text-[var(--color-text)]">{sellerName}</p>
                <p className="text-xs text-[var(--color-text-muted)]">
                  {listing.sellerProfileId?.city || listing.location?.city}
                </p>
              </div>
              <div className="flex items-center gap-1 rounded-full bg-[var(--color-surface-soft)] px-3 py-1 text-xs font-bold text-[var(--color-primary)]">
                <Star className="h-3.5 w-3.5 fill-current" />
                <span>
                  {listing.sellerProfileId?.ratingAverage
                    ? listing.sellerProfileId.ratingAverage.toFixed(1)
                    : 'New'}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 text-[11px]">
              {listing.sellerProfileId?.emailVerified && (
                <span className="inline-flex items-center gap-1 text-emerald-700">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Email Verified
                </span>
              )}
              {(listing.sellerProfileId?.isVerifiedSeller ||
                listing.sellerProfileId?.kycStatus === 'verified') && (
                <span className="inline-flex items-center gap-1 text-emerald-700">
                  <BadgeCheck className="h-3.5 w-3.5" /> KYC Verified Seller
                </span>
              )}
              <span className="inline-flex items-center gap-1 text-[var(--color-text-muted)]">
                <ShieldCheck className="h-3.5 w-3.5 text-[var(--color-primary)]" /> Private chat
                enabled
              </span>
            </div>

            {sellerStoreUsername && (
              <Link
                to={`/seller/${sellerStoreUsername}`}
                className="btn-soft inline-flex w-full items-center justify-center gap-1.5 rounded-full py-2 text-xs font-bold"
              >
                <Store className="h-3.5 w-3.5 text-[var(--color-primary)]" />
                <span>Visit @{sellerStoreUsername} Storefront</span>
              </Link>
            )}

            {listing.sellerProfileId?.phone && (
              <p className="text-xs font-semibold text-[var(--color-text)]">
                Contact: {listing.sellerProfileId.phone}
              </p>
            )}

            {!isOwner && isAuthenticated && (
              <form
                onSubmit={handleSubmitReview}
                className="space-y-2 border-t border-[var(--color-border)] pt-3"
              >
                <p className="text-xs font-bold text-[var(--color-text)]">
                  Verified Buyer Review (Post-Order / Accepted Offer)
                </p>
                <div className="flex items-center gap-2">
                  <select
                    value={rating}
                    onChange={(e) => setRating(Number(e.target.value))}
                    className="market-input rounded-lg px-2 py-1 text-xs"
                  >
                    {[5, 4, 3, 2, 1].map((n) => (
                      <option key={n} value={n}>
                        {n} ★
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={reviewComment}
                    onChange={(e) => setReviewComment(e.target.value)}
                    required
                    minLength={4}
                    placeholder="Share verified experience..."
                    className="market-input flex-1 rounded-lg px-2.5 py-1 text-xs"
                  />
                  <button
                    type="submit"
                    className="btn-primary rounded-lg px-3 py-1 text-xs font-semibold"
                  >
                    Rate
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>

      {/* Similar & Alternative Products */}
      {(similarData.similar.length > 0 || similarData.alternatives.length > 0) && (
        <div className="mt-10 space-y-6">
          {similarData.similar.length > 0 && (
            <div>
              <h2 className="font-serif-display mb-4 text-xl font-bold text-[var(--color-text)]">
                Similar Products Nearby
              </h2>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {similarData.similar.map((sim) => (
                  <ProductCard key={sim._id} item={sim} />
                ))}
              </div>
            </div>
          )}
          {similarData.alternatives.length > 0 && (
            <div>
              <h2 className="font-serif-display mb-4 text-xl font-bold text-[var(--color-text)]">
                Budget-Friendly Alternatives
              </h2>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {similarData.alternatives.map((alt) => (
                  <ProductCard key={alt._id} item={alt} />
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Make Offer Modal */}
      {offerModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form onSubmit={handleMakeOffer} className="market-card w-full max-w-md space-y-4 p-6">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-[var(--color-text)]">Submit Price Offer</h3>
              <button type="button" onClick={() => setOfferModalOpen(false)}>
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="text-xs text-[var(--color-text-muted)]">
              Asking price: ₹{listing.price.toLocaleString('en-IN')}. Valid for 48 hours.
            </p>
            <div>
              <label className="block text-xs font-bold">Your Offer Amount (₹)</label>
              <input
                type="number"
                min={1}
                value={offerPrice}
                onChange={(e) => setOfferPrice(e.target.value)}
                required
                className="market-input mt-1 w-full rounded-xl px-3.5 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold">Optional Note</label>
              <textarea
                rows={2}
                value={offerNote}
                onChange={(e) => setOfferNote(e.target.value)}
                placeholder="e.g. Ready for immediate pickup today"
                className="market-input mt-1 w-full rounded-xl p-2.5 text-xs"
              />
            </div>
            <button
              type="submit"
              disabled={submittingOffer}
              className="btn-primary w-full rounded-full py-2.5 text-xs font-bold"
            >
              {submittingOffer ? 'Submitting Offer...' : 'Send Offer to Seller'}
            </button>
          </form>
        </div>
      )}

      {/* Share / QR Modal */}
      {qrUrl && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="market-card w-full max-w-xs space-y-3 p-5 text-center">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1 text-xs font-bold">
                <QrCode className="h-4 w-4 text-[var(--color-primary)]" /> Listing QR Code
              </span>
              <button type="button" onClick={() => setQrUrl('')}>
                <X className="h-4 w-4" />
              </button>
            </div>
            <img src={qrUrl} alt="Listing QR" className="mx-auto h-48 w-48 rounded-xl border p-2" />
            <a
              href={qrUrl}
              download={`swayysl-listing-${listing._id}.png`}
              className="btn-primary block rounded-full py-2 text-xs font-bold"
            >
              Download PNG
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
