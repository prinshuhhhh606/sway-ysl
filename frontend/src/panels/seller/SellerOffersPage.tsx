import { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeftRight,
  Bookmark,
  CheckCircle2,
  Clock,
  Handshake,
  Unlock,
  XCircle,
} from 'lucide-react';
import { sellerApi } from '../../api/seller.api';
import { useSellerSocket } from '../../context/SellerSocketContext';
import { resolveMediaUrl } from '../../utils/mediaUrl';
import { CardListSkeleton } from '../../components/common/SkeletonLoader';
import type { OfferItem, ReservationItem } from '../../types/seller.types';

const TABS = ['ALL', 'PENDING', 'COUNTERED', 'ACCEPTED', 'REJECTED', 'EXPIRED', 'RESERVATIONS'];

export function SellerOffersPage() {
  const { onOfferUpdated } = useSellerSocket();
  const [activeTab, setActiveTab] = useState('ALL');
  const [offers, setOffers] = useState<OfferItem[]>([]);
  const [reservations, setReservations] = useState<ReservationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState('');

  const [counterTarget, setCounterTarget] = useState<OfferItem | null>(null);
  const [counterPrice, setCounterPrice] = useState('');
  const [counterNote, setCounterNote] = useState('');
  const [reserveOnAccept, setReserveOnAccept] = useState(true);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [offerRes, resRes] = await Promise.all([
        sellerApi.getSellerOffers({
          status: activeTab === 'RESERVATIONS' ? 'ALL' : activeTab,
        }),
        sellerApi.getSellerReservations(),
      ]);
      setOffers(offerRes.data.data.offers || []);
      setReservations(resRes.data.data.reservations || []);
    } finally {
      setLoading(false);
    }
  }, [activeTab]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    return onOfferUpdated(() => {
      loadData();
    });
  }, [onOfferUpdated, loadData]);

  const handleAction = async (fn: () => Promise<unknown>, okMsg: string) => {
    setFeedback('');
    try {
      await fn();
      setFeedback(okMsg);
      await loadData();
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Offer update failed.';
      setFeedback(msg);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-gray-900">Buyer Offers &amp; Reservations</h2>
        <p className="text-sm text-slate-500">
          Review buyer price negotiations, send counter-offers, and manage reserved inventory locks.
        </p>
      </div>

      {feedback && (
        <div className="rounded-xl border border-orange-200 bg-orange-50 px-4 py-2.5 text-sm font-medium text-orange-800">
          {feedback}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2 overflow-x-auto pb-1">
          {TABS.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setActiveTab(t)}
              className={`rounded-xl border px-3.5 py-2 text-xs font-semibold ${
                activeTab === t
                  ? 'border-orange-500 bg-orange-500 text-white'
                  : 'border-slate-200 bg-white text-slate-600'
              }`}
            >
              {t}
            </button>
          ))}
        </div>

        <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700">
          <input
            type="checkbox"
            checked={reserveOnAccept}
            onChange={(e) => setReserveOnAccept(e.target.checked)}
            className="h-3.5 w-3.5 accent-orange-600"
          />
          <span>Auto-reserve item when accepting an offer</span>
        </label>
      </div>

      {loading ? (
        <CardListSkeleton rows={4} theme="seller" />
      ) : activeTab === 'RESERVATIONS' ? (
        <div className="space-y-3">
          {reservations.length === 0 ? (
            <div className="seller-card p-10 text-center text-sm text-slate-500">
              No active or past listing reservations found.
            </div>
          ) : (
            reservations.map((r) => (
              <div
                key={r._id}
                className="seller-card flex flex-wrap items-center justify-between gap-4 p-4"
              >
                <div>
                  <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                    {r.status}
                  </span>
                  <h4 className="mt-1 text-sm font-bold text-gray-900">
                    {r.listingId?.title || 'Listing'}
                  </h4>
                  <p className="text-xs text-slate-500">
                    Qty: {r.quantity} · Expires: {new Date(r.expiresAt).toLocaleString()}
                    {r.buyerId?.name ? ` · Reserved for ${r.buyerId.name}` : ''}
                  </p>
                  {r.note && <p className="mt-1 text-xs text-slate-600">{r.note}</p>}
                </div>

                {r.status === 'ACTIVE' && (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        handleAction(
                          () => sellerApi.extendReservation(r._id, 24),
                          'Reservation extended by 24 hours.'
                        )
                      }
                      className="seller-btn-secondary inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold"
                    >
                      Extend 24h
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleAction(
                          () => sellerApi.releaseReservation(r._id),
                          'Reservation released back to Available stock.'
                        )
                      }
                      className="seller-btn-secondary inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold"
                    >
                      <Unlock className="h-3.5 w-3.5" /> Release Hold
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      ) : offers.length === 0 ? (
        <div className="seller-card p-10 text-center">
          <Handshake className="mx-auto h-10 w-10 text-slate-300" />
          <p className="mt-3 text-sm font-bold text-gray-900">No offers in this status</p>
        </div>
      ) : (
        <div className="space-y-4">
          {offers.map((offer) => {
            const cover =
              offer.listingId?.images?.find((i) => i.isCover) || offer.listingId?.images?.[0];
            return (
              <div key={offer._id} className="seller-card space-y-3 p-5">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-3.5">
                    {cover ? (
                      <img
                        src={resolveMediaUrl(cover.url)}
                        alt={offer.listingId?.title}
                        className="h-16 w-16 rounded-xl object-cover"
                      />
                    ) : (
                      <div className="flex h-16 w-16 items-center justify-center rounded-xl bg-slate-100 text-slate-400">
                        <Bookmark className="h-5 w-5" />
                      </div>
                    )}
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-full bg-orange-50 px-2.5 py-0.5 text-[11px] font-bold text-orange-700">
                          {offer.status}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                          <Clock className="h-3 w-3" /> Expires{' '}
                          {new Date(offer.expiresAt).toLocaleString()}
                        </span>
                      </div>
                      <h4 className="mt-1 text-base font-bold text-gray-900">
                        {offer.listingId?.title}
                      </h4>
                      <p className="text-xs text-slate-600">
                        Buyer: <strong>{offer.buyerId?.name}</strong> (
                        {offer.buyerId?.location?.city || 'Local'}) · Asking ₹
                        {offer.originalListingPrice.toLocaleString('en-IN')}
                      </p>
                    </div>
                  </div>

                  <div className="text-left sm:text-right">
                    <p className="text-xs text-slate-500">Buyer Offer</p>
                    <p className="text-xl font-extrabold text-orange-600">
                      ₹{offer.offeredPrice.toLocaleString('en-IN')}
                    </p>
                    {offer.counterPrice && (
                      <p className="text-xs font-bold text-indigo-700">
                        Countered: ₹{offer.counterPrice.toLocaleString('en-IN')}
                      </p>
                    )}
                  </div>
                </div>

                {offer.note && (
                  <p className="rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-700">
                    <strong>Buyer Note:</strong> {offer.note}
                  </p>
                )}

                {offer.history?.length > 0 && (
                  <div className="flex flex-wrap gap-2 text-[11px] text-slate-500">
                    {offer.history.map((h, i) => (
                      <span
                        key={i}
                        className="rounded-lg border border-slate-200 bg-white px-2 py-1"
                      >
                        {h.actorRole}: {h.action}
                        {h.price ? ` (₹${h.price.toLocaleString('en-IN')})` : ''}
                      </span>
                    ))}
                  </div>
                )}

                {offer.status === 'PENDING' && (
                  <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-3">
                    <button
                      type="button"
                      onClick={() =>
                        handleAction(
                          () => sellerApi.acceptOffer(offer._id, { reserveListing: reserveOnAccept }),
                          'Offer accepted! Buyer notified.'
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> Accept Offer
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCounterTarget(offer);
                        setCounterPrice(String(Math.round((offer.originalListingPrice + offer.offeredPrice) / 2)));
                        setCounterNote('');
                      }}
                      className="seller-btn-primary inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold"
                    >
                      <ArrowLeftRight className="h-3.5 w-3.5" /> Counter Offer
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleAction(
                          () => sellerApi.rejectOffer(offer._id, 'Price below minimum target'),
                          'Offer rejected.'
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-bold text-red-700 hover:bg-red-100"
                    >
                      <XCircle className="h-3.5 w-3.5" /> Reject
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Counter Offer Modal */}
      {counterTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="seller-card w-full max-w-md space-y-4 p-6">
            <h3 className="text-lg font-bold text-gray-900">Send Counter-Offer</h3>
            <p className="text-xs text-slate-500">
              Buyer offered ₹{counterTarget.offeredPrice.toLocaleString('en-IN')} on{' '}
              <strong>{counterTarget.listingId?.title}</strong>.
            </p>
            <div>
              <label className="block text-xs font-semibold text-gray-700">
                Counter Price (₹)
              </label>
              <input
                type="number"
                value={counterPrice}
                onChange={(e) => setCounterPrice(e.target.value)}
                className="seller-input mt-1 w-full rounded-xl px-3.5 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700">Note for Buyer</label>
              <textarea
                rows={2}
                value={counterNote}
                onChange={(e) => setCounterNote(e.target.value)}
                placeholder="e.g. Final price including charger & carry sleeve"
                className="seller-input mt-1 w-full rounded-xl px-3.5 py-2 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCounterTarget(null)}
                className="seller-btn-secondary rounded-xl px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const oid = counterTarget._id;
                  setCounterTarget(null);
                  handleAction(
                    () =>
                      sellerApi.counterOffer(oid, {
                        counterPrice: Number(counterPrice),
                        note: counterNote,
                      }),
                    'Counter-offer sent to buyer!'
                  );
                }}
                className="seller-btn-primary rounded-xl px-4 py-2 text-xs font-bold"
              >
                Send Counter-Offer
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
