import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  CheckCircle2,
  ExternalLink,
  FileText,
  Package,
  Printer,
  RotateCcw,
  Search,
  ShieldAlert,
  ShoppingBag,
  Star,
  Truck,
  X,
} from 'lucide-react';
import { sellerApi } from '../../api/seller.api';
import { marketplaceApi } from '../../api/marketplace.api';
import { usePageMeta } from '../../utils/usePageMeta';
import { resolveMediaUrl } from '../../utils/mediaUrl';
import { SkeletonBlock } from '../../components/common/SkeletonLoader';
import {
  EmptyStateCard,
  ErrorRetryBanner,
  StatusBadge,
  extractApiError,
  useCustomerToast,
} from '../../components/customer/CustomerUi';
import type { InvoiceData, OrderItem } from '../../types/seller.types';

const STATUS_TABS = ['ALL', 'NEW', 'ACCEPTED', 'PROCESSING', 'SHIPPED', 'DELIVERED', 'CANCELLED', 'RETURN_REQUESTED'];

function statusTone(status: string): 'neutral' | 'success' | 'warning' | 'danger' | 'rose' {
  if (status === 'DELIVERED') return 'success';
  if (status === 'SHIPPED' || status === 'PROCESSING' || status === 'ACCEPTED') return 'rose';
  if (status === 'NEW' || status === 'RETURN_REQUESTED') return 'warning';
  if (status === 'CANCELLED' || status === 'REJECTED') return 'danger';
  return 'neutral';
}

export function CustomerOrdersPage({ view = 'orders' }: { view?: 'orders' | 'invoices' }) {
  usePageMeta({
    title: view === 'invoices' ? 'Invoices · SWAYYSL' : 'My Orders · SWAYYSL',
    description: 'Track order fulfillment, delivery status, returns, and downloadable purchase invoices.',
  });

  const { pushToast } = useCustomerToast();
  const [searchParams] = useSearchParams();

  const [orders, setOrders] = useState<OrderItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [query, setQuery] = useState('');

  // Invoice Modal
  const [invoice, setInvoice] = useState<InvoiceData | null>(null);
  const [loadingInvoice, setLoadingInvoice] = useState(false);

  // Cancel / Return action dialog with reason input
  const [actionOrder, setActionOrder] = useState<{
    order: OrderItem;
    kind: 'cancel' | 'return';
  } | null>(null);
  const [actionReason, setActionReason] = useState('');
  const [submittingAction, setSubmittingAction] = useState(false);

  const loadOrders = useCallback(async () => {
    setError('');
    try {
      const res = await sellerApi.getBuyerOrders();
      setOrders(res.data.data.orders || []);
    } catch (err) {
      setError(extractApiError(err, 'Unable to load your orders.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  const openInvoice = useCallback(
    async (orderId: string) => {
      setLoadingInvoice(true);
      try {
        const res = await sellerApi.getOrderInvoice(orderId);
        setInvoice(res.data.data.invoice);
      } catch (err) {
        pushToast(extractApiError(err, 'Unable to load invoice.'), 'error');
      } finally {
        setLoadingInvoice(false);
      }
    },
    [pushToast]
  );

  // Auto-open invoice if navigated with ?order=ORDER_ID in Invoices view
  useEffect(() => {
    const orderParam = searchParams.get('order');
    if (view === 'invoices' && orderParam) {
      openInvoice(orderParam);
    }
  }, [view, searchParams, openInvoice]);

  const filteredOrders = useMemo(() => {
    const q = query.trim().toLowerCase();
    return orders.filter((order) => {
      if (view === 'orders' && statusFilter !== 'ALL' && order.status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        order.orderNumber?.toLowerCase().includes(q) ||
        order.listingId?.title?.toLowerCase().includes(q)
      );
    });
  }, [orders, statusFilter, query, view]);

  const handleOrderAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actionOrder) return;
    if (actionReason.trim().length < 5) {
      pushToast('Please provide a clear reason (at least 5 characters).', 'error');
      return;
    }
    setSubmittingAction(true);
    try {
      if (actionOrder.kind === 'cancel') {
        await marketplaceApi.cancelBuyerOrder(actionOrder.order._id, actionReason.trim());
        pushToast(`Order #${actionOrder.order.orderNumber} cancelled.`);
      } else {
        await marketplaceApi.requestOrderReturn(actionOrder.order._id, actionReason.trim());
        pushToast(`Return request submitted for #${actionOrder.order.orderNumber}.`);
      }
      setActionOrder(null);
      setActionReason('');
      await loadOrders();
    } catch (err) {
      pushToast(extractApiError(err, 'Could not complete order request.'), 'error');
    } finally {
      setSubmittingAction(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="customer-card flex flex-wrap items-center justify-between gap-4 p-5">
        <div>
          <h1 className="text-lg font-bold text-slate-900">
            {view === 'invoices' ? 'Invoices & Payment Receipts' : 'My Orders'}
          </h1>
          <p className="text-xs text-slate-500">
            {view === 'invoices'
              ? 'Access itemized SWAYYSL GST receipts and fee breakdowns for every purchase.'
              : 'Monitor shipment updates, invoices, cancellations, and post-delivery returns.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Order # or item title..."
              className="customer-input rounded-xl py-2 pr-3 pl-8 text-xs"
            />
          </div>
          <Link
            to={view === 'invoices' ? '/buyer/orders' : '/buyer/invoices'}
            className="customer-btn-secondary rounded-xl px-3.5 py-2 text-xs font-semibold"
          >
            {view === 'invoices' ? 'View Orders' : 'All Invoices'}
          </Link>
        </div>
      </div>

      {view === 'orders' && (
        <div className="flex flex-wrap gap-2">
          {STATUS_TABS.map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setStatusFilter(tab)}
              className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${
                statusFilter === tab
                  ? 'border-rose-200 bg-rose-50 text-rose-700'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              {tab.replace(/_/g, ' ')}
            </button>
          ))}
        </div>
      )}

      {error && <ErrorRetryBanner message={error} onRetry={loadOrders} />}

      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="customer-card p-5">
              <SkeletonBlock theme="customer" className="h-24 w-full" />
            </div>
          ))}
        </div>
      ) : filteredOrders.length === 0 ? (
        <EmptyStateCard
          icon={view === 'invoices' ? FileText : ShoppingBag}
          title={orders.length === 0 ? 'No orders placed yet.' : 'No orders match your filter.'}
          subtitle="Completed purchases from SWAYYSL checkout will appear here along with invoices and shipment updates."
          actionLabel={orders.length === 0 ? 'Explore Marketplace' : 'Reset Filters'}
          actionTo={orders.length === 0 ? '/' : undefined}
          onAction={
            orders.length === 0
              ? undefined
              : () => {
                  setStatusFilter('ALL');
                  setQuery('');
                }
          }
        />
      ) : (
        <div className="space-y-4">
          {filteredOrders.map((order) => {
            const img = order.listingId?.images?.[0]?.url;
            const canCancel = order.status === 'NEW' || order.status === 'ACCEPTED';
            const canReturn = order.status === 'DELIVERED';
            return (
              <div key={order._id} className="customer-card p-5">
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
                  <div className="flex min-w-0 items-center gap-3.5">
                    <div className="h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-slate-100">
                      {img ? (
                        <img
                          src={resolveMediaUrl(img)}
                          alt={order.listingId?.title || 'Order item'}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-slate-400">
                          <Package className="h-5 w-5" />
                        </div>
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-bold text-slate-400">#{order.orderNumber}</span>
                        <StatusBadge
                          label={order.status.replace(/_/g, ' ')}
                          tone={statusTone(order.status)}
                        />
                        <StatusBadge
                          label={`Payment: ${order.paymentStatus}`}
                          tone={order.paymentStatus === 'PAID' ? 'success' : 'neutral'}
                        />
                      </div>
                      <Link
                        to={order.listingId?._id ? `/listings/${order.listingId._id}` : '/buyer/orders'}
                        className="mt-1 block truncate text-sm font-bold text-slate-900 hover:text-rose-600"
                      >
                        {order.listingId?.title || 'Marketplace Product'}
                      </Link>
                      <p className="mt-0.5 text-xs text-slate-500">
                        Qty: {order.quantity} · Ordered{' '}
                        {new Date(order.createdAt).toLocaleDateString('en-IN', {
                          day: 'numeric',
                          month: 'short',
                          year: 'numeric',
                        })}{' '}
                        · {order.paymentMethod}
                      </p>
                    </div>
                  </div>

                  <div className="text-right">
                    <p className="text-base font-bold text-slate-900">
                      ₹{Number(order.totalAmount || 0).toLocaleString('en-IN')}
                    </p>
                    {order.platformFee > 0 && (
                      <p className="text-[11px] text-slate-400">
                        Includes ₹{order.platformFee.toLocaleString('en-IN')} fee
                      </p>
                    )}
                  </div>
                </div>

                {/* Shipping & Tracking summary */}
                {view === 'orders' && (
                  <div className="mt-3.5 grid gap-3 text-xs text-slate-600 sm:grid-cols-2">
                    <div className="rounded-xl bg-slate-50 p-3">
                      <p className="font-semibold text-slate-800">Shipping Address</p>
                      <p className="mt-1">
                        {order.shippingAddress?.fullName} · {order.shippingAddress?.maskedPhone}
                      </p>
                      <p className="text-slate-500">
                        {order.shippingAddress?.line1}, {order.shippingAddress?.city},{' '}
                        {order.shippingAddress?.state} - {order.shippingAddress?.pincode}
                      </p>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-3">
                      <p className="flex items-center gap-1.5 font-semibold text-slate-800">
                        <Truck className="h-3.5 w-3.5 text-rose-600" /> Delivery Status
                      </p>
                      {order.tracking?.trackingNumber ? (
                        <div className="mt-1 space-y-0.5">
                          <p>
                            {order.tracking.carrier || 'Carrier'} · Tracking:{' '}
                            <strong>{order.tracking.trackingNumber}</strong>
                          </p>
                          {order.tracking.trackingUrl && (
                            <a
                              href={order.tracking.trackingUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 font-semibold text-rose-600 hover:underline"
                            >
                              Track Shipment <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </div>
                      ) : (
                        <p className="mt-1 text-slate-500">
                          {order.status === 'DELIVERED'
                            ? 'Delivered to recipient.'
                            : 'Seller will update shipment tracking upon dispatch.'}
                        </p>
                      )}
                    </div>
                  </div>
                )}

                {/* Actions */}
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {!['CANCELLED', 'REJECTED', 'REFUNDED', 'DELIVERED'].includes(order.status) && (
                      <Link
                        to={
                          order.deliveryId
                            ? `/buyer/delivery?booking=${order.deliveryId}`
                            : `/buyer/delivery?orderId=${order._id}`
                        }
                        className="inline-flex items-center gap-1.5 rounded-xl bg-orange-600 px-3 py-2 text-xs font-bold text-white transition hover:bg-orange-700"
                      >
                        <Truck className="h-3.5 w-3.5" />
                        {order.deliveryId ? 'Track SWAYYSL Delivery' : 'Choose Gadi & Book Delivery'}
                      </Link>
                    )}
                    <button
                      type="button"
                      onClick={() => openInvoice(order._id)}
                      className="customer-btn-secondary inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold"
                    >
                      <FileText className="h-3.5 w-3.5 text-rose-600" /> View Invoice
                    </button>
                    {order.status === 'DELIVERED' && (
                      <Link
                        to="/buyer/reviews"
                        className="customer-btn-secondary inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold"
                      >
                        <Star className="h-3.5 w-3.5 text-amber-500" /> Write Review
                      </Link>
                    )}
                    <Link
                      to={`/buyer/disputes?orderId=${order._id}`}
                      className="customer-btn-secondary inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold"
                    >
                      <ShieldAlert className="h-3.5 w-3.5 text-slate-500" /> Need Help
                    </Link>
                  </div>

                  <div className="flex items-center gap-2">
                    {canCancel && (
                      <button
                        type="button"
                        onClick={() => {
                          setActionOrder({ order, kind: 'cancel' });
                          setActionReason('');
                        }}
                        className="rounded-xl border border-red-200 px-3 py-2 text-xs font-semibold text-red-600 transition hover:bg-red-50"
                      >
                        Cancel Order
                      </button>
                    )}
                    {canReturn && (
                      <button
                        type="button"
                        onClick={() => {
                          setActionOrder({ order, kind: 'return' });
                          setActionReason('');
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200 px-3 py-2 text-xs font-semibold text-amber-800 transition hover:bg-amber-50"
                      >
                        <RotateCcw className="h-3.5 w-3.5" /> Request Return
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Invoice Viewer Modal */}
      {(loadingInvoice || invoice) && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/50 p-4"
        >
          <div className="customer-card max-h-[90vh] w-full max-w-lg overflow-y-auto p-6">
            {loadingInvoice || !invoice ? (
              <div className="space-y-3">
                <SkeletonBlock theme="customer" className="h-6 w-40" />
                <SkeletonBlock theme="customer" className="h-32 w-full" />
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-start justify-between border-b border-slate-100 pb-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                      <h3 className="text-base font-bold text-slate-900">Tax / Purchase Invoice</h3>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {invoice.invoiceNumber} · Order #{invoice.orderNumber}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setInvoice(null)}
                    className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="grid gap-3 rounded-xl bg-slate-50 p-3.5 text-xs sm:grid-cols-2">
                  <div>
                    <p className="font-semibold text-slate-500">Billed By (Seller)</p>
                    <p className="mt-0.5 font-bold text-slate-900">{invoice.sellerName}</p>
                    {invoice.sellerGstNumber && (
                      <p className="text-slate-600">GSTIN: {invoice.sellerGstNumber}</p>
                    )}
                    {invoice.sellerAddress && <p className="text-slate-500">{invoice.sellerAddress}</p>}
                  </div>
                  <div>
                    <p className="font-semibold text-slate-500">Billed To (Customer)</p>
                    <p className="mt-0.5 font-bold text-slate-900">{invoice.buyerName}</p>
                    <p className="text-slate-500">
                      {invoice.buyerCity}, {invoice.buyerState} - {invoice.buyerPincode}
                    </p>
                  </div>
                </div>

                <div className="space-y-2 rounded-xl border border-slate-200 p-4 text-xs">
                  <div className="flex justify-between font-semibold text-slate-900">
                    <span>
                      {invoice.itemTitle} × {invoice.quantity}
                    </span>
                    <span>₹{(invoice.itemPrice * invoice.quantity).toLocaleString('en-IN')}</span>
                  </div>
                  <div className="flex justify-between text-slate-500">
                    <span>Platform Fee</span>
                    <span>₹{invoice.platformFee.toLocaleString('en-IN')}</span>
                  </div>
                  <div className="flex justify-between border-t border-slate-100 pt-2 text-sm font-bold text-slate-900">
                    <span>Total Paid</span>
                    <span>₹{invoice.totalPaidByBuyer.toLocaleString('en-IN')}</span>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Payment Method: {invoice.paymentMethod} · Status: {invoice.paymentStatus} · Issued{' '}
                    {new Date(invoice.issuedAt).toLocaleDateString('en-IN')}
                  </p>
                </div>

                <div className="flex justify-end gap-2 print:hidden">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="customer-btn-secondary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold"
                  >
                    <Printer className="h-3.5 w-3.5" /> Print / Save PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => setInvoice(null)}
                    className="customer-btn-primary rounded-xl px-4 py-2 text-xs font-semibold"
                  >
                    Close
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Cancel / Return Reason Modal */}
      {actionOrder && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/50 p-4"
        >
          <form onSubmit={handleOrderAction} className="customer-card w-full max-w-md space-y-4 p-6">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {actionOrder.kind === 'cancel' ? 'Cancel Order' : 'Request Return & Refund'}
                </h3>
                <p className="mt-1 text-xs text-slate-500">
                  Order #{actionOrder.order.orderNumber} · {actionOrder.order.listingId?.title}
                </p>
              </div>
              <button type="button" onClick={() => setActionOrder(null)} className="text-slate-400">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                {actionOrder.kind === 'cancel' ? 'Cancellation Reason' : 'Return Reason'}
              </label>
              <textarea
                rows={3}
                required
                value={actionReason}
                onChange={(e) => setActionReason(e.target.value)}
                placeholder="Provide reason for the seller and audit trail..."
                className="customer-input w-full rounded-xl px-3.5 py-2.5 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setActionOrder(null)}
                className="customer-btn-secondary rounded-xl px-4 py-2 text-xs font-semibold"
              >
                Keep Order
              </button>
              <button
                type="submit"
                disabled={submittingAction}
                className="rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
              >
                {submittingAction
                  ? 'Submitting...'
                  : actionOrder.kind === 'cancel'
                    ? 'Confirm Cancel'
                    : 'Submit Return'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
