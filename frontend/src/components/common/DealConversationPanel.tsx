import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, Handshake, ShoppingBag, X } from 'lucide-react';
import { dealsApi } from '../../api/deals.api';
import { sellerApi } from '../../api/seller.api';
import { useSellerSocket } from '../../context/SellerSocketContext';
import { resolveMediaUrl } from '../../utils/mediaUrl';
import { extractApiError } from '../customer/CustomerUi';
import type { ConversationItem, DealItem, DealStatus, OfferItem } from '../../types/seller.types';

function getDealStatus(deal: DealItem): DealStatus {
  if (deal.status) return deal.status;
  if (deal.completionStatus === 'COMPLETED') return 'COMPLETED';
  if (deal.completionStatus === 'CANCELLED') return 'CANCELLED';
  if (deal.completionStatus === 'SELLER_CONFIRMED') return 'SELLER_CONFIRMED';
  return 'CONFIRMED';
}

function statusStyle(status: DealStatus) {
  if (
    status === 'SELLER_CONFIRMED' ||
    status === 'CUSTOMER_PROCEEDING' ||
    status === 'ORDER_CREATED' ||
    status === 'PAYMENT_PENDING' ||
    status === 'PAYMENT_CONFIRMED' ||
    status === 'CONFIRMED' ||
    status === 'COMPLETED'
  ) {
    return 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300';
  }
  if (status === 'REJECTED' || status === 'CANCELLED') {
    return 'bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-[var(--color-text-muted)]';
  }
  return 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300';
}

export function DealConversationPanel({
  conversation,
  currentUser,
  offers = [],
  onDealsChange,
}: {
  conversation: ConversationItem;
  currentUser: { id: string; name?: string } | null;
  offers?: OfferItem[];
  onDealsChange?: (deals: DealItem[]) => void;
}) {
  const { connected, onDealUpdated } = useSellerSocket();
  const navigate = useNavigate();
  const [deals, setDeals] = useState<DealItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState('');
  const [proceedingOffer, setProceedingOffer] = useState(false);
  const [proceedingDealId, setProceedingDealId] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [agreedPrice, setAgreedPrice] = useState('');
  const [error, setError] = useState('');
  const [modalError, setModalError] = useState('');
  const actionLock = useRef(false);

  const listingSellerId =
    typeof conversation.listing?.sellerId === 'string' ? conversation.listing.sellerId : '';
  const isBuyer =
    conversation.roleInConversation === 'buyer' ||
    (conversation.roleInConversation !== 'seller' &&
      Boolean(currentUser?.id && listingSellerId && listingSellerId !== currentUser.id));
  const currentRole = isBuyer ? 'BUYER' : 'SELLER';
  const buyerName = isBuyer ? currentUser?.name || 'Buyer' : conversation.otherUser?.name || 'Buyer';
  const sellerName = isBuyer ? conversation.otherUser?.name || 'Seller' : currentUser?.name || 'Seller';
  const acceptedOffer = useMemo(
    () => offers.find((offer) => offer.status === 'ACCEPTED'),
    [offers]
  );
  const activeDeal = deals.find((deal) =>
    [
      'NEGOTIATING',
      'PENDING_CONFIRMATION',
      'SELLER_CONFIRMED',
      'CUSTOMER_PROCEEDING',
      'ORDER_CREATED',
      'PAYMENT_PENDING',
      'PAYMENT_CONFIRMED',
      'CONFIRMED',
    ].includes(getDealStatus(deal))
  );
  const confirmedDeal = deals.find((deal) =>
    [
      'SELLER_CONFIRMED',
      'CUSTOMER_PROCEEDING',
      'ORDER_CREATED',
      'PAYMENT_PENDING',
      'PAYMENT_CONFIRMED',
      'CONFIRMED',
    ].includes(getDealStatus(deal))
  );
  const isPendingStatus = (status: DealStatus) =>
    status === 'NEGOTIATING' || status === 'PENDING_CONFIRMATION';

  const loadDeals = useCallback(async () => {
    try {
      const response = await dealsApi.getConversationDeals(conversation._id);
      const list = response.data.data.deals || [];
      setDeals(list);
      onDealsChange?.(list);
      setError('');
    } catch (loadError) {
      setError(extractApiError(loadError, 'Could not load deal confirmations.'));
    } finally {
      setLoading(false);
    }
  }, [conversation._id, onDealsChange]);

  useEffect(() => {
    setLoading(true);
    loadDeals();
  }, [loadDeals]);

  useEffect(() => {
    const unsubscribe = onDealUpdated((update) => {
      if (update.conversationId === conversation._id) loadDeals();
    });
    return unsubscribe;
  }, [conversation._id, loadDeals, onDealUpdated]);

  useEffect(() => {
    if (connected) loadDeals();
  }, [connected, loadDeals]);

  const openRequestModal = () => {
    const suggestedPrice = acceptedOffer
      ? acceptedOffer.counterPrice || acceptedOffer.offeredPrice
      : conversation.listing.price;
    setAgreedPrice(String(suggestedPrice || ''));
    setError('');
    setModalError('');
    setModalOpen(true);
  };

  const requestConfirmation = async () => {
    if (actionLock.current) return;
    const price = Number(agreedPrice);
    if (!Number.isFinite(price) || price < 1) {
      setModalError('Enter a valid agreed price (at least ₹1).');
      return;
    }
    actionLock.current = true;
    setSubmitting('create');
    setError('');
    setModalError('');
    try {
      const acceptedOfferPrice = acceptedOffer
        ? Number(acceptedOffer.counterPrice || acceptedOffer.offeredPrice)
        : 0;
      await dealsApi.createDeal({
        listingId: conversation.listing._id,
        conversationId: conversation._id,
        finalAgreedPrice: price,
        ...(acceptedOffer && acceptedOfferPrice === price ? { offerId: acceptedOffer._id } : {}),
      });
      setModalOpen(false);
      await loadDeals();
    } catch (requestError) {
      const msg = extractApiError(requestError, 'Could not request deal confirmation.');
      setModalError(msg);
      void loadDeals();
    } finally {
      actionLock.current = false;
      setSubmitting('');
    }
  };

  const respond = async (
    deal: DealItem,
    decision: 'accept' | 'seller-confirm' | 'reject' | 'cancel' | 'complete'
  ) => {
    if (actionLock.current) return;
    actionLock.current = true;
    setSubmitting(deal._id);
    setError('');
    try {
      if (decision === 'accept') await dealsApi.acceptDeal(deal._id, deal.finalAgreedPrice);
      if (decision === 'seller-confirm')
        await dealsApi.confirmSellerDeal(deal._id, deal.finalAgreedPrice);
      if (decision === 'reject') await dealsApi.rejectDeal(deal._id);
      if (decision === 'cancel') await dealsApi.cancelDeal(deal._id);
      if (decision === 'complete') await dealsApi.confirmCompletion(deal._id);
      await loadDeals();
    } catch (actionError) {
      setError(extractApiError(actionError, 'Could not update this deal.'));
    } finally {
      actionLock.current = false;
      setSubmitting('');
    }
  };

  const canStart = Boolean(
    conversation.listing?._id &&
      conversation.listing.status === 'ACTIVE' &&
      !activeDeal &&
      !conversation.isBlocked
  );

  const handleProceedToBuy = async () => {
    if (!acceptedOffer || proceedingOffer || actionLock.current) return;
    actionLock.current = true;
    setProceedingOffer(true);
    setError('');
    try {
      const res = await sellerApi.createOrderFromOffer(acceptedOffer._id);
      const orderId = res.data.data.order?._id;
      navigate(orderId ? `/buyer/delivery?orderId=${orderId}` : '/buyer/delivery');
    } catch (proceedError) {
      setError(extractApiError(proceedError, 'Could not initialize order checkout from accepted offer.'));
    } finally {
      actionLock.current = false;
      setProceedingOffer(false);
    }
  };

  const handleProceedToBuyDeal = async (deal: DealItem) => {
    if (proceedingDealId || actionLock.current) return;
    actionLock.current = true;
    setProceedingDealId(deal._id);
    setError('');
    try {
      const res = await sellerApi.createOrderFromDeal(deal._id);
      const orderId = res.data.data.order?._id;
      navigate(orderId ? `/buyer/delivery?orderId=${orderId}` : '/buyer/delivery');
    } catch (proceedError) {
      setError(extractApiError(proceedError, 'Could not proceed to buy for this confirmed deal.'));
      void loadDeals();
    } finally {
      actionLock.current = false;
      setProceedingDealId('');
    }
  };

  const canProceedHeader = isBuyer && (Boolean(confirmedDeal) || Boolean(acceptedOffer));
  const headerPrice = confirmedDeal
    ? confirmedDeal.finalAgreedPrice
    : acceptedOffer
      ? Number(acceptedOffer.counterPrice || acceptedOffer.offeredPrice)
      : 0;

  return (
    <section className="border-b border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3 text-[var(--color-text)]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-xs font-bold text-slate-800">Deal confirmation</h3>
          <p className="mt-0.5 text-[11px] text-slate-500">
            Confirm the agreed price explicitly. Chat messages do not confirm a deal.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canProceedHeader && (
            <button
              type="button"
              disabled={proceedingOffer || Boolean(proceedingDealId)}
              onClick={() =>
                confirmedDeal ? void handleProceedToBuyDeal(confirmedDeal) : void handleProceedToBuy()
              }
              className="inline-flex items-center gap-1.5 rounded-xl bg-orange-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-orange-700 disabled:opacity-60"
            >
              <ShoppingBag className="h-3.5 w-3.5" />
              {proceedingOffer || Boolean(proceedingDealId)
                        ? 'Creating Order...'
                : `Proceed to Buy (₹${Number(headerPrice).toLocaleString('en-IN')})`}
            </button>
          )}
          {canStart && (
            <button
              type="button"
              onClick={openRequestModal}
              className="customer-btn-primary inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold"
            >
              <Handshake className="h-3.5 w-3.5" />
              Confirm Deal
            </button>
          )}
        </div>
      </div>

      {error && <p role="alert" className="mt-2 text-xs font-medium text-rose-600">{error}</p>}

      {!loading && deals.length > 0 && (
        <div className="mt-3 space-y-2">
          {deals.slice(0, 3).map((deal) => {
            const status = getDealStatus(deal);
            const initiatedByMe = deal.initiatedByRole === currentRole;
            const completionConfirmedByMe = isBuyer
              ? Boolean(deal.buyerCompletedAt)
              : Boolean(deal.sellerCompletedAt);
            const completionConfirmedByOther = isBuyer
              ? Boolean(deal.sellerCompletedAt)
              : Boolean(deal.buyerCompletedAt);

            return (
              <article
                key={deal._id}
                className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-soft)]/55 p-3 dark:bg-[var(--color-surface-input)]"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-800">
                      {status === 'SELLER_CONFIRMED' || status === 'CONFIRMED'
                        ? 'Seller Confirmed Deal!'
                        : 'Deal request'}
                    </p>
                    <p className="mt-1 text-[11px] text-slate-600">
                      Product: {conversation.listing.title}
                    </p>
                    <p className="text-[11px] text-slate-600">
                      Agreed Price: ₹{deal.finalAgreedPrice.toLocaleString('en-IN')}
                    </p>
                    <p className="text-[11px] text-slate-600">
                      Buyer: {buyerName} · Seller: {sellerName}
                    </p>
                    {isPendingStatus(status) && (
                      <p className="mt-1 text-[11px] text-amber-700">
                        {initiatedByMe
                          ? 'Waiting for the other participant to accept or reject.'
                          : 'Review the proposed price and choose whether to accept.'}
                      </p>
                    )}
                    {(status === 'SELLER_CONFIRMED' || status === 'CONFIRMED') && (
                      <p className="mt-1 text-[11px] text-emerald-700">
                        Status: SELLER_CONFIRMED
                        {completionConfirmedByOther && !completionConfirmedByMe
                          ? ' · The other participant confirmed completion; please confirm after the exchange.'
                          : ''}
                        {completionConfirmedByMe && !completionConfirmedByOther
                          ? ' · Your completion confirmation is recorded.'
                          : ''}
                      </p>
                    )}
                    {status === 'REJECTED' && (
                      <p className="mt-1 text-[11px] text-slate-500">Status: REJECTED</p>
                    )}
                    {status === 'CANCELLED' && (
                      <p className="mt-1 text-[11px] text-slate-500">Status: CANCELLED</p>
                    )}
                    {status === 'COMPLETED' && (
                      <p className="mt-1 text-[11px] text-emerald-700">Status: COMPLETED</p>
                    )}
                  </div>
                  <span className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-bold ${statusStyle(status)}`}>
                    {status.replace(/_/g, ' ')}
                  </span>
                </div>

                {isPendingStatus(status) &&
                  currentRole === 'BUYER' &&
                  deal.initiatedByRole === 'SELLER' &&
                  !deal.buyerConfirmedAt && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={Boolean(submitting)}
                      onClick={() => respond(deal, 'accept')}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-semibold text-white disabled:opacity-50"
                    >
                      <Check className="h-3 w-3" />
                      {submitting === deal._id ? 'Working…' : 'Accept Deal'}
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(submitting)}
                      onClick={() => respond(deal, 'reject')}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-700 disabled:opacity-50"
                    >
                      <X className="h-3 w-3" /> Reject Deal
                    </button>
                  </div>
                )}
                {isPendingStatus(status) &&
                  currentRole === 'SELLER' &&
                  !deal.sellerConfirmedAt &&
                  (deal.initiatedByRole === 'BUYER' || Boolean(deal.buyerConfirmedAt)) && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={Boolean(submitting)}
                        onClick={() => respond(deal, 'seller-confirm')}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-semibold text-white disabled:opacity-50"
                      >
                        <Check className="h-3 w-3" />
                        {submitting === deal._id ? 'Confirming…' : 'Confirm Deal'}
                      </button>
                    </div>
                  )}
                {isPendingStatus(status) && initiatedByMe && (
                  <button
                    type="button"
                    disabled={Boolean(submitting)}
                    onClick={() => respond(deal, 'cancel')}
                    className="mt-3 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-600 disabled:opacity-50"
                  >
                    Cancel request
                  </button>
                )}
                {(status === 'SELLER_CONFIRMED' ||
                  status === 'CUSTOMER_PROCEEDING' ||
                  status === 'ORDER_CREATED' ||
                  status === 'PAYMENT_PENDING' ||
                  status === 'PAYMENT_CONFIRMED' ||
                  status === 'CONFIRMED') && (
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {isBuyer && (
                      <button
                        type="button"
                      disabled={proceedingOffer || Boolean(proceedingDealId)}
                        onClick={() => void handleProceedToBuyDeal(deal)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-orange-600 px-3.5 py-1.5 text-[11px] font-bold text-white shadow-xs transition hover:bg-orange-700 disabled:opacity-50"
                      >
                        <ShoppingBag className="h-3.5 w-3.5" />
                        {proceedingOffer || proceedingDealId === deal._id
                          ? 'Creating Order…'
                          : deal.orderId
                            ? 'Proceed to Buy / Delivery'
                            : 'Proceed to Buy'}
                      </button>
                    )}
                    {!deal.orderId && !completionConfirmedByMe && (
                      <button
                        type="button"
                        disabled={Boolean(submitting)}
                        onClick={() => respond(deal, 'complete')}
                        className="rounded-lg border border-emerald-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-emerald-700 disabled:opacity-50"
                      >
                        {submitting === deal._id ? 'Working…' : 'Confirm completion'}
                      </button>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {modalOpen && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/50 p-4"
          onClick={() => {
            if (submitting !== 'create') setModalOpen(false);
          }}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="deal-confirm-title"
            onClick={(event) => event.stopPropagation()}
            onSubmit={(event) => {
              event.preventDefault();
              void requestConfirmation();
            }}
            className="w-full max-w-md rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 text-[var(--color-text)] shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="deal-confirm-title" className="text-base font-bold text-slate-900">
                  Confirm Deal
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  The other participant must explicitly accept this exact price.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close confirmation"
                disabled={submitting === 'create'}
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 flex gap-3 rounded-xl bg-slate-50 p-3">
              {conversation.listing.images?.[0]?.url && (
                <img
                  src={resolveMediaUrl(conversation.listing.images[0].url)}
                  alt={conversation.listing.title}
                  className="h-14 w-14 rounded-lg object-cover"
                />
              )}
              <div className="min-w-0 text-xs">
                <p className="truncate font-bold text-slate-800">{conversation.listing.title}</p>
                <p className="mt-1 text-slate-600">Seller: {sellerName}</p>
                <p className="text-slate-600">Buyer: {buyerName}</p>
              </div>
            </div>
            <label className="mt-4 block text-xs font-semibold text-slate-700">
              Agreed price (₹)
              <input
                type="number"
                min="1"
                step="any"
                required
                value={agreedPrice}
                onChange={(event) => {
                  setAgreedPrice(event.target.value);
                  if (modalError) setModalError('');
                }}
                className="customer-input mt-1 w-full rounded-xl px-3 py-2 text-sm"
              />
            </label>
            <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
              Are you sure you want to confirm this deal for ₹
              {Number(agreedPrice || 0).toLocaleString('en-IN')}?
            </p>
            {modalError && (
              <p
                role="alert"
                className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700"
              >
                {modalError}
              </p>
            )}
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                disabled={submitting === 'create'}
                onClick={() => setModalOpen(false)}
                className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 disabled:opacity-50"
              >
                Go back
              </button>
              <button
                type="submit"
                disabled={submitting === 'create'}
                className="inline-flex items-center justify-center rounded-xl bg-gradient-to-r from-[#ff4d8d] to-[#e91e63] px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:brightness-105 disabled:opacity-50"
              >
                {submitting === 'create' ? 'Sending…' : 'Send confirmation request'}
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
