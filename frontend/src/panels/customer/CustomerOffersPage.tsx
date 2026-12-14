import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Check, Handshake, MessageSquare, Package, Plus, ShoppingBag, Undo2, X } from 'lucide-react';
import { sellerApi } from '../../api/seller.api';
import { marketplaceApi } from '../../api/marketplace.api';
import { useSellerSocket } from '../../context/SellerSocketContext';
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
import type { ListingItem, OfferItem } from '../../types/seller.types';

const STATUS_FILTERS = ['ALL', 'PENDING', 'COUNTERED', 'ACCEPTED', 'REJECTED', 'EXPIRED', 'WITHDRAWN'];

function offerTone(status: string): 'neutral' | 'success' | 'warning' | 'danger' | 'rose' {
  if (status === 'ACCEPTED') return 'success';
  if (status === 'PENDING' || status === 'COUNTERED') return 'warning';
  if (status === 'REJECTED' || status === 'EXPIRED') return 'danger';
  return 'neutral';
}

export function CustomerOffersPage() {
  usePageMeta({
    title: 'Price Offers · SWAYYSL',
    description: 'Manage your submitted offers, respond to seller counters, and jump into negotiations.',
  });

  const navigate = useNavigate();
  const { pushToast } = useCustomerToast();
  const { onOfferUpdated } = useSellerSocket();

  const [offers, setOffers] = useState<OfferItem[]>([]);
  const [wishlist, setWishlist] = useState<ListingItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');

  // New Offer Modal (from wishlist listings)
  const [createOpen, setCreateOpen] = useState(false);
  const [selectedListingId, setSelectedListingId] = useState('');
  const [offeredPrice, setOfferedPrice] = useState('');
  const [note, setNote] = useState('');
  const [creating, setCreating] = useState(false);

  const [confirmAction, setConfirmAction] = useState<{
    offer: OfferItem;
    kind: 'accept' | 'reject' | 'withdraw';
  } | null>(null);
  const [processing, setProcessing] = useState(false);
  const [busyId, setBusyId] = useState('');

  const loadOffers = useCallback(async () => {
    setError('');
    try {
      const [offerRes, wishRes] = await Promise.all([
        sellerApi.getBuyerOffers(),
        marketplaceApi.getWishlist(),
      ]);
      setOffers(offerRes.data.data.offers || []);
      const wishActive = (wishRes.data.data.items || []).filter((w) => w.status === 'ACTIVE');
      setWishlist(wishActive);
      if (!selectedListingId && wishActive.length > 0) {
        setSelectedListingId(wishActive[0]._id);
        setOfferedPrice(String(Math.max(1, Math.round(wishActive[0].price * 0.9))));
      }
    } catch (err) {
      setError(extractApiError(err, 'Unable to load your price offers.'));
    } finally {
      setLoading(false);
    }
  }, [selectedListingId]);

  useEffect(() => {
    loadOffers();
  }, [loadOffers]);

  useEffect(() => {
    return onOfferUpdated(() => {
      loadOffers();
    });
  }, [onOfferUpdated, loadOffers]);

  const filtered = useMemo(() => {
    if (statusFilter === 'ALL') return offers;
    return offers.filter((o) => o.status === statusFilter);
  }, [offers, statusFilter]);

  const handleConfirmAction = async () => {
    if (!confirmAction) return;
    setProcessing(true);
    try {
      const { offer, kind } = confirmAction;
      if (kind === 'accept') {
        await sellerApi.acceptOffer(offer._id);
        pushToast('Counter-offer accepted! Coordinate checkout or meetup in chat.');
      } else if (kind === 'reject') {
        await sellerApi.rejectOffer(offer._id, 'Buyer declined counter-offer');
        pushToast('Counter-offer declined.', 'info');
      } else {
        await sellerApi.withdrawOffer(offer._id);
        pushToast('Pending offer withdrawn.', 'info');
      }
      setConfirmAction(null);
      await loadOffers();
    } catch (err) {
      pushToast(extractApiError(err, 'Could not update offer.'), 'error');
    } finally {
      setProcessing(false);
    }
  };

  const handleCreateOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    const numeric = Number(offeredPrice);
    if (!selectedListingId || !numeric || numeric < 1) {
      pushToast('Select a listing and enter a valid offer amount.', 'error');
      return;
    }
    setCreating(true);
    try {
      await sellerApi.submitOffer({
        listingId: selectedListingId,
        offeredPrice: numeric,
        note: note.trim() || undefined,
      });
      pushToast('Price offer sent to seller.');
      setCreateOpen(false);
      setNote('');
      await loadOffers();
    } catch (err) {
      pushToast(extractApiError(err, 'Could not submit price offer.'), 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleOpenChat = async (offer: OfferItem) => {
    if (offer.conversationId) {
      navigate(`/buyer/messages?conversation=${offer.conversationId}`);
      return;
    }
    if (!offer.listingId?._id) {
      navigate('/buyer/messages');
      return;
    }
    try {
      const res = await sellerApi.sendListingEnquiry(
        offer.listingId._id,
        `Following up on my offer of ₹${offer.offeredPrice.toLocaleString('en-IN')}.`
      );
      const cid = res.data.data.conversation?._id;
      navigate(cid ? `/buyer/messages?conversation=${cid}` : '/buyer/messages');
    } catch (err) {
      pushToast(extractApiError(err, 'Could not open seller conversation.'), 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="customer-card flex flex-wrap items-center justify-between gap-4 p-5">
        <div>
          <h1 className="text-lg font-bold text-slate-900">Price Offers</h1>
          <p className="text-xs text-slate-500">
            Track submitted negotiations, counter-offers from sellers, and accepted deals.
          </p>
        </div>
        {wishlist.length > 0 && (
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="customer-btn-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold"
          >
            <Plus className="h-4 w-4" /> New Offer
          </button>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        {STATUS_FILTERS.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setStatusFilter(s)}
            className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${
              statusFilter === s
                ? 'border-rose-200 bg-rose-50 text-rose-700'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            {s}
          </button>
        ))}
      </div>

      {error && <ErrorRetryBanner message={error} onRetry={loadOffers} />}

      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="customer-card p-5">
              <SkeletonBlock theme="customer" className="h-20 w-full" />
            </div>
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <EmptyStateCard
          icon={Handshake}
          title={offers.length === 0 ? 'No price offers yet.' : 'No offers match this status.'}
          subtitle="Make a price offer from any negotiable marketplace listing or from your wishlist."
          actionLabel={offers.length === 0 ? 'Explore Listings' : 'Show All Offers'}
          actionTo={offers.length === 0 ? '/' : undefined}
          onAction={offers.length === 0 ? undefined : () => setStatusFilter('ALL')}
        />
      ) : (
        <div className="space-y-3">
          {filtered.map((offer) => {
            const img = offer.listingId?.images?.[0]?.url;
            const sellerName =
              typeof offer.sellerId === 'object' && offer.sellerId?.name
                ? offer.sellerId.name
                : 'Seller';
            return (
              <div
                key={offer._id}
                className="customer-card flex flex-wrap items-center justify-between gap-4 p-4 sm:p-5"
              >
                <div className="flex min-w-0 flex-1 items-center gap-3.5">
                  <div className="h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-slate-100">
                    {img ? (
                      <img
                        src={resolveMediaUrl(img)}
                        alt={offer.listingId?.title || 'Product'}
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
                      {offer.listingId?._id ? (
                        <Link
                          to={`/listings/${offer.listingId._id}`}
                          className="truncate text-sm font-bold text-slate-900 hover:text-rose-600"
                        >
                          {offer.listingId.title}
                        </Link>
                      ) : (
                        <span className="text-sm font-bold text-slate-900">Marketplace Listing</span>
                      )}
                      <StatusBadge label={offer.status} tone={offerTone(offer.status)} />
                    </div>

                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                      <span>Seller: {sellerName}</span>
                      <span>·</span>
                      <span>Listed: ₹{Number(offer.originalListingPrice || 0).toLocaleString('en-IN')}</span>
                      <span>·</span>
                      <span className="font-semibold text-slate-900">
                        Your Offer: ₹{Number(offer.offeredPrice || 0).toLocaleString('en-IN')}
                      </span>
                      {offer.counterPrice ? (
                        <>
                          <span>·</span>
                          <span className="font-bold text-rose-600">
                            Counter: ₹{offer.counterPrice.toLocaleString('en-IN')}
                          </span>
                        </>
                      ) : null}
                      <span>·</span>
                      <span>
                        Created {new Date(offer.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                      </span>
                    </div>

                    {(offer.note || offer.sellerNote) && (
                      <p className="mt-1 text-[11px] text-slate-500">
                        {offer.sellerNote ? `Seller note: "${offer.sellerNote}"` : `Your note: "${offer.note}"`}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {offer.status === 'COUNTERED' && (
                    <>
                      <button
                        type="button"
                        onClick={() => setConfirmAction({ offer, kind: 'accept' })}
                        className="customer-btn-primary inline-flex items-center gap-1 rounded-xl px-3 py-2 text-xs font-semibold"
                      >
                        <Check className="h-3.5 w-3.5" /> Accept ₹{offer.counterPrice?.toLocaleString('en-IN')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmAction({ offer, kind: 'reject' })}
                        className="rounded-xl border border-red-200 px-3 py-2 text-xs font-semibold text-red-600 hover:bg-red-50"
                      >
                        Decline
                      </button>
                    </>
                  )}
                  {offer.status === 'ACCEPTED' && (
                    <button
                      type="button"
                      disabled={busyId === offer._id}
                      onClick={async () => {
                        setBusyId(offer._id);
                        try {
                          const res = await sellerApi.createOrderFromOffer(offer._id);
                          const ordId = res.data.data.order?._id;
                          pushToast('Negotiated price locked! Select delivery method next.');
                          navigate(ordId ? `/buyer/delivery?orderId=${ordId}` : '/buyer/delivery');
                        } catch (err) {
                          pushToast(extractApiError(err, 'Could not proceed to delivery booking.'), 'error');
                        } finally {
                          setBusyId('');
                        }
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-orange-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-orange-700 disabled:opacity-60"
                    >
                      <ShoppingBag className="h-3.5 w-3.5" /> Proceed to Buy
                    </button>
                  )}
                  {offer.status === 'PENDING' && (
                    <button
                      type="button"
                      onClick={() => setConfirmAction({ offer, kind: 'withdraw' })}
                      className="customer-btn-secondary inline-flex items-center gap-1 rounded-xl px-3 py-2 text-xs font-semibold"
                    >
                      <Undo2 className="h-3.5 w-3.5" /> Withdraw
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleOpenChat(offer)}
                    className="customer-btn-secondary inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold"
                  >
                    <MessageSquare className="h-3.5 w-3.5 text-rose-600" /> View Conversation
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* New Offer Modal */}
      {createOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/50 p-4"
        >
          <form onSubmit={handleCreateOffer} className="customer-card w-full max-w-md space-y-4 p-6">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">Submit Price Offer</h3>
                <p className="mt-0.5 text-xs text-slate-500">Pick an active saved item and propose your price.</p>
              </div>
              <button type="button" onClick={() => setCreateOpen(false)} className="text-slate-400">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Saved Listing</label>
              <select
                value={selectedListingId}
                onChange={(e) => {
                  const id = e.target.value;
                  setSelectedListingId(id);
                  const found = wishlist.find((w) => w._id === id);
                  if (found) setOfferedPrice(String(Math.max(1, Math.round(found.price * 0.9))));
                }}
                className="customer-input w-full rounded-xl px-3 py-2.5 text-xs"
              >
                {wishlist.map((w) => (
                  <option key={w._id} value={w._id}>
                    {w.title} (₹{w.price.toLocaleString('en-IN')})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Offer Amount (₹)</label>
              <input
                type="number"
                min={1}
                required
                value={offeredPrice}
                onChange={(e) => setOfferedPrice(e.target.value)}
                className="customer-input w-full rounded-xl px-3.5 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Note for Seller (optional)</label>
              <textarea
                rows={2}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Can complete payment or pickup today..."
                className="customer-input w-full rounded-xl px-3.5 py-2 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="customer-btn-secondary rounded-xl px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creating}
                className="customer-btn-primary rounded-xl px-4 py-2 text-xs font-semibold disabled:opacity-60"
              >
                {creating ? 'Sending...' : 'Submit Offer'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmModal
        open={Boolean(confirmAction)}
        title={
          confirmAction?.kind === 'accept'
            ? 'Accept Counter-Offer'
            : confirmAction?.kind === 'reject'
              ? 'Decline Counter-Offer'
              : 'Withdraw Pending Offer'
        }
        description={
          confirmAction?.kind === 'accept'
            ? `Accept seller's counter price of ₹${Number(
                confirmAction.offer.counterPrice || confirmAction.offer.offeredPrice
              ).toLocaleString('en-IN')}?`
            : confirmAction?.kind === 'reject'
              ? 'Decline this counter-offer from the seller?'
              : 'Withdraw your pending offer for this listing?'
        }
        confirmLabel={
          confirmAction?.kind === 'accept'
            ? 'Accept Offer'
            : confirmAction?.kind === 'reject'
              ? 'Decline'
              : 'Withdraw'
        }
        danger={confirmAction?.kind !== 'accept'}
        loading={processing}
        onConfirm={handleConfirmAction}
        onCancel={() => setConfirmAction(null)}
      />
    </div>
  );
}
