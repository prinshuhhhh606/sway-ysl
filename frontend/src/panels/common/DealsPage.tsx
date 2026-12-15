import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Handshake, MessageSquare, Package, ShoppingBag } from 'lucide-react';
import { dealsApi } from '../../api/deals.api';
import { sellerApi } from '../../api/seller.api';
import { useSellerSocket } from '../../context/SellerSocketContext';
import { resolveMediaUrl } from '../../utils/mediaUrl';
import { extractApiError } from '../../components/customer/CustomerUi';
import type { DealItem, DealStatus } from '../../types/seller.types';

type DealsPageMode = 'buyer' | 'seller';
type DealFilter = 'ALL' | DealStatus;

function resolveStatus(deal: DealItem): DealStatus {
  if (deal.status) return deal.status;
  if (deal.completionStatus === 'COMPLETED') return 'COMPLETED';
  if (deal.completionStatus === 'CANCELLED') return 'CANCELLED';
  return 'CONFIRMED';
}

function getListing(deal: DealItem) {
  return typeof deal.listingId === 'string' ? null : deal.listingId;
}

function getParticipantName(participant: DealItem['buyerId']): string {
  return typeof participant === 'string' ? 'Marketplace member' : participant.name || 'Marketplace member';
}

function getStatusStyle(status: DealStatus) {
  if (status === 'CONFIRMED' || status === 'COMPLETED') {
    return 'bg-emerald-50 text-emerald-700 ring-emerald-200';
  }
  if (status === 'PENDING_CONFIRMATION') return 'bg-amber-50 text-amber-700 ring-amber-200';
  return 'bg-slate-100 text-slate-600 ring-slate-200';
}

export function DealsPage({ mode }: { mode: DealsPageMode }) {
  const { connected, onDealUpdated } = useSellerSocket();
  const navigate = useNavigate();
  const [deals, setDeals] = useState<DealItem[]>([]);
  const [filter, setFilter] = useState<DealFilter>('ALL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [proceedingId, setProceedingId] = useState('');
  const proceedingLock = useRef(false);

  const loadDeals = useCallback(async () => {
    setError('');
    try {
      const response =
        mode === 'buyer' ? await dealsApi.getBuyerDeals() : await dealsApi.getSellerDeals();
      setDeals(response.data.data.deals || []);
    } catch (loadError) {
      setError(
        loadError instanceof Error ? loadError.message : 'Could not load your deal confirmations.'
      );
    } finally {
      setLoading(false);
    }
  }, [mode]);

  useEffect(() => {
    loadDeals();
  }, [loadDeals]);

  useEffect(() => {
    const unsubscribe = onDealUpdated(() => loadDeals());
    return unsubscribe;
  }, [loadDeals, onDealUpdated]);

  useEffect(() => {
    if (connected) loadDeals();
  }, [connected, loadDeals]);

  const filteredDeals = useMemo(
    () => deals.filter((deal) => filter === 'ALL' || resolveStatus(deal) === filter),
    [deals, filter]
  );
  const counts = useMemo(
    () =>
      deals.reduce(
        (result, deal) => {
          result[resolveStatus(deal)] += 1;
          return result;
        },
        {
          PENDING_CONFIRMATION: 0,
          CONFIRMED: 0,
          REJECTED: 0,
          CANCELLED: 0,
          COMPLETED: 0,
        } as Record<DealStatus, number>
      ),
    [deals]
  );
  const title = mode === 'buyer' ? 'My Direct Deals' : 'Buyer Direct Deals';
  const chatPath = mode === 'buyer' ? '/buyer/messages' : '/seller/messages';

  return (
    <div className="space-y-5">
      <header className="customer-card flex flex-wrap items-center justify-between gap-3 p-5">
        <div>
          <div className="flex items-center gap-2">
            <Handshake className="h-5 w-5 text-rose-600" />
            <h1 className="text-xl font-bold text-slate-900">{title}</h1>
          </div>
          <p className="mt-1 text-sm text-slate-500">
            Review proposed prices, confirmation status, and completed direct deals.
          </p>
        </div>
        <Link
          to={mode === 'buyer' ? '/buyer/messages' : '/seller/messages'}
          className="customer-btn-primary inline-flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold"
        >
          <MessageSquare className="h-4 w-4" /> Open messages
        </Link>
      </header>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        {(
          [
            ['PENDING_CONFIRMATION', 'Pending'],
            ['CONFIRMED', 'Confirmed'],
            ['REJECTED', 'Rejected'],
            ['CANCELLED', 'Cancelled'],
            ['COMPLETED', 'Completed'],
          ] as Array<[DealStatus, string]>
        ).map(([status, label]) => (
          <button
            type="button"
            key={status}
            onClick={() => setFilter(filter === status ? 'ALL' : status)}
            className={`customer-card p-3 text-left transition ${
              filter === status ? 'ring-2 ring-rose-300' : 'hover:border-rose-200'
            }`}
          >
            <span className="block text-[11px] font-semibold text-slate-500">{label}</span>
            <span className="mt-1 block text-xl font-bold text-slate-900">{counts[status]}</span>
          </button>
        ))}
      </div>

      <div className="customer-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 p-4">
          <h2 className="text-sm font-bold text-slate-800">
            {filter === 'ALL' ? 'All deals' : filter.replace(/_/g, ' ')}
          </h2>
          <select
            value={filter}
            onChange={(event) => setFilter(event.target.value as DealFilter)}
            className="customer-input rounded-lg px-2.5 py-1.5 text-xs"
            aria-label="Filter deals by status"
          >
            <option value="ALL">All statuses</option>
            <option value="PENDING_CONFIRMATION">Pending confirmation</option>
            <option value="CONFIRMED">Confirmed</option>
            <option value="REJECTED">Rejected</option>
            <option value="CANCELLED">Cancelled</option>
            <option value="COMPLETED">Completed</option>
          </select>
        </div>

        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading deals…</div>
        ) : error ? (
          <div role="alert" className="p-8 text-center text-sm font-medium text-rose-600">
            {error}
            <button type="button" onClick={loadDeals} className="ml-2 underline">
              Retry
            </button>
          </div>
        ) : filteredDeals.length === 0 ? (
          <div className="p-10 text-center">
            <Package className="mx-auto h-8 w-8 text-slate-300" />
            <p className="mt-2 text-sm font-semibold text-slate-700">No deals in this status.</p>
            <p className="mt-1 text-xs text-slate-500">
              Confirmations started from product conversations will appear here.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredDeals.map((deal) => {
              const listing = getListing(deal);
              const status = resolveStatus(deal);
              const otherParticipant =
                mode === 'buyer' ? getParticipantName(deal.sellerId) : getParticipantName(deal.buyerId);
              const conversationId =
                typeof deal.conversationId === 'string' ? deal.conversationId : '';
              return (
                <article key={deal._id} className="flex flex-wrap items-center gap-4 p-4">
                  {listing?.images?.[0]?.url ? (
                    <img
                      src={resolveMediaUrl(listing.images[0].url)}
                      alt={listing.title}
                      className="h-16 w-16 rounded-xl object-cover"
                    />
                  ) : (
                    <div className="flex h-16 w-16 items-center justify-center rounded-xl bg-slate-100">
                      <Package className="h-5 w-5 text-slate-400" />
                    </div>
                  )}
                  <div className="min-w-[180px] flex-1">
                    <h3 className="text-sm font-bold text-slate-800">
                      {listing?.title || 'Marketplace listing'}
                    </h3>
                    <p className="mt-1 text-xs text-slate-600">
                      Agreed price: ₹{deal.finalAgreedPrice.toLocaleString('en-IN')}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500">With {otherParticipant}</p>
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      {new Date(deal.createdAt).toLocaleDateString('en-IN')}
                    </p>
                  </div>
                  <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ring-1 ${getStatusStyle(status)}`}>
                    {status.replace(/_/g, ' ')}
                  </span>
                  {mode === 'buyer' && status === 'CONFIRMED' && (
                    <button
                      type="button"
                      disabled={Boolean(proceedingId)}
                      onClick={async () => {
                        if (proceedingLock.current) return;
                        proceedingLock.current = true;
                        setProceedingId(deal._id);
                        setError('');
                        try {
                          const res = await sellerApi.createOrderFromDeal(deal._id);
                          const orderId = res.data.data.order?._id;
                          navigate(
                            orderId ? `/buyer/delivery?orderId=${orderId}` : '/buyer/delivery'
                          );
                        } catch (err) {
                          setError(extractApiError(err, 'Could not proceed to buy.'));
                        } finally {
                          proceedingLock.current = false;
                          setProceedingId('');
                        }
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-orange-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-orange-700 disabled:opacity-60"
                    >
                      <ShoppingBag className="h-3.5 w-3.5" />
                      {proceedingId === deal._id ? 'Creating Order...' : 'Proceed to Buy'}
                    </button>
                  )}
                  {conversationId && (
                    <Link
                      to={`${chatPath}?conversation=${encodeURIComponent(conversationId)}`}
                      className="customer-btn-secondary rounded-xl px-3 py-2 text-xs font-semibold"
                    >
                      View chat
                    </Link>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
