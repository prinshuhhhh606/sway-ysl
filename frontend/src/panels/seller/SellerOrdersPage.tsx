import { useCallback, useEffect, useState } from 'react';
import { FileText, Package, Shield, Truck, X } from 'lucide-react';
import { sellerApi } from '../../api/seller.api';
import { resolveMediaUrl } from '../../utils/mediaUrl';
import { CardListSkeleton } from '../../components/common/SkeletonLoader';
import type { InvoiceData, OrderItem, OrderStatus } from '../../types/seller.types';

const ORDER_TABS: Array<{ key: string; label: string }> = [
  { key: 'ALL', label: 'All Orders' },
  { key: 'CONFIRMED', label: 'Confirmed' },
  { key: 'AWAITING_DELIVERY_SELECTION', label: 'Awaiting Delivery' },
  { key: 'PENDING_PAYMENT', label: 'Pending Payment' },
  { key: 'NEW', label: 'New Orders' },
  { key: 'ACCEPTED', label: 'Accepted' },
  { key: 'PROCESSING', label: 'Processing' },
  { key: 'READY_FOR_PICKUP', label: 'Ready for Pickup' },
  { key: 'SHIPPED', label: 'Shipped' },
  { key: 'OUT_FOR_DELIVERY', label: 'Out for Delivery' },
  { key: 'DELIVERED', label: 'Delivered' },
  { key: 'CANCELLED', label: 'Cancelled' },
  { key: 'REJECTED', label: 'Rejected' },
  { key: 'RETURN_REQUESTED', label: 'Return / Refund' },
];

export function SellerOrdersPage() {
  const [orders, setOrders] = useState<OrderItem[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [activeTab, setActiveTab] = useState('ALL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  const [shipTarget, setShipTarget] = useState<OrderItem | null>(null);
  const [carrier, setCarrier] = useState('Delhivery');
  const [trackingNumber, setTrackingNumber] = useState('');
  const [trackingUrl, setTrackingUrl] = useState('');

  const [invoice, setInvoice] = useState<InvoiceData | null>(null);

  const loadOrders = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await sellerApi.getSellerOrders(activeTab);
      setOrders(res.data.data.items || []);
      setCounts(res.data.data.counts || {});
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Could not load seller orders.';
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, [activeTab]);

  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  const updateStatus = async (
    orderId: string,
    status: OrderStatus,
    extra: { reason?: string; carrier?: string; trackingNumber?: string; trackingUrl?: string } = {}
  ) => {
    try {
      await sellerApi.updateOrderStatus(orderId, { status, ...extra });
      setFeedback(`Order updated to ${status}.`);
      await loadOrders();
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Could not update order.';
      setFeedback(msg);
    }
  };

  const handleOpenInvoice = async (orderId: string) => {
    setError('');
    try {
      const res = await sellerApi.getOrderInvoice(orderId);
      setInvoice(res.data.data.invoice);
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Could not load invoice details.';
      setFeedback(msg);
    }
  };

  const handleDownloadInvoice = () => {
    if (!invoice) return;
    const text = [
      `SWAYYSL TAX / MARKETPLACE INVOICE`,
      `Invoice No: ${invoice.invoiceNumber}`,
      `Order No: ${invoice.orderNumber}`,
      `Date: ${new Date(invoice.issuedAt).toLocaleString('en-IN')}`,
      `------------------------------------`,
      `Seller: ${invoice.sellerName}`,
      `Buyer: ${invoice.buyerName} (${invoice.buyerCity}, ${invoice.buyerState} - ${invoice.buyerPincode})`,
      `Item: ${invoice.itemTitle} (Qty: ${invoice.quantity})`,
      `Item Price: ₹${invoice.itemPrice.toLocaleString('en-IN')}`,
      `Platform Fee: ₹${invoice.platformFee.toLocaleString('en-IN')}`,
      `Net Seller Payout: ₹${invoice.netSellerAmount.toLocaleString('en-IN')}`,
      `Payment Method: ${invoice.paymentMethod} (${invoice.paymentStatus})`,
      `Order Status: ${invoice.orderStatus}`,
    ].join('\n');

    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${invoice.invoiceNumber}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-gray-900">Orders &amp; Transactions</h2>
        <p className="text-sm text-slate-500">
          Manage platform checkout orders, shipment tracking, returns, and invoices.
        </p>
      </div>

      {error && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-medium text-red-700">
          <span>{error}</span>
          <button
            type="button"
            onClick={loadOrders}
            className="rounded-lg bg-red-600 px-3 py-1 text-xs font-bold text-white"
          >
            Retry
          </button>
        </div>
      )}

      {feedback && (
        <div className="rounded-xl border border-orange-200 bg-orange-50 px-4 py-2.5 text-sm font-medium text-orange-800">
          {feedback}
        </div>
      )}

      <div className="flex gap-2 overflow-x-auto pb-1">
        {ORDER_TABS.map((tab) => {
          const active = activeTab === tab.key;
          const badge =
            tab.key === 'RETURN_REQUESTED'
              ? (counts.RETURN_REQUESTED ?? 0) + (counts.REFUNDED ?? 0)
              : (counts[tab.key] ?? 0);
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`inline-flex shrink-0 items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold ${
                active
                  ? 'border-orange-500 bg-orange-500 text-white'
                  : 'border-slate-200 bg-white text-slate-600 hover:border-orange-300'
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                  active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-700'
                }`}
              >
                {badge}
              </span>
            </button>
          );
        })}
      </div>

      {loading ? (
        <CardListSkeleton rows={5} theme="seller" />
      ) : orders.length === 0 ? (
        <div className="seller-card p-10 text-center">
          <Package className="mx-auto h-10 w-10 text-slate-300" />
          <p className="mt-3 text-base font-bold text-gray-900">No orders in this tab</p>
          <p className="mt-1 text-xs text-slate-500">
            Checkout-enabled listings will generate orders here when buyers purchase.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {orders.map((ord) => (
            <div key={ord._id} className="seller-card space-y-4 p-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="font-mono text-sm font-bold text-gray-900">{ord.orderNumber}</span>
                  <span className="rounded-full bg-orange-50 px-2.5 py-0.5 text-xs font-bold text-orange-700">
                    {ord.status}
                  </span>
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                    Payment: {ord.paymentStatus} ({ord.paymentMethod})
                  </span>
                </div>
                <span className="text-xs text-slate-500">
                  {new Date(ord.createdAt).toLocaleString('en-IN')}
                </span>
              </div>

              <div className="grid gap-4 md:grid-cols-12">
                <div className="flex items-center gap-3 md:col-span-6">
                  {ord.listingId?.images?.[0] && (
                    <img
                      src={resolveMediaUrl(ord.listingId.images[0].url)}
                      alt={ord.listingId.title}
                      className="h-16 w-16 rounded-xl object-cover"
                    />
                  )}
                  <div>
                    <p className="text-sm font-bold text-gray-900">{ord.listingId?.title}</p>
                    <p className="text-xs text-slate-500">
                      Qty: {ord.quantity} · Item: ₹{ord.itemPrice.toLocaleString('en-IN')} · Fee: ₹{ord.platformFee.toLocaleString('en-IN')}
                    </p>
                    <p className="text-sm font-extrabold text-orange-600">
                      Total: ₹{ord.totalAmount.toLocaleString('en-IN')}
                    </p>
                  </div>
                </div>

                <div className="space-y-1 text-xs text-slate-600 md:col-span-6">
                  <p className="flex items-center gap-1 font-bold text-gray-900">
                    <Shield className="h-3.5 w-3.5 text-orange-500" />
                    Buyer: {ord.shippingAddress?.fullName}
                  </p>
                  <p>
                    Location: {[ord.shippingAddress?.city, ord.shippingAddress?.state, ord.shippingAddress?.pincode].filter(Boolean).join(', ')}
                  </p>
                  <p>Privacy-Protected Contact: {ord.shippingAddress?.maskedPhone}</p>
                  {ord.tracking?.trackingNumber && (
                    <p className="font-semibold text-emerald-700">
                      Tracking: {ord.tracking.carrier} · {ord.tracking.trackingNumber}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => handleOpenInvoice(ord._id)}
                  className="seller-btn-secondary inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold"
                >
                  <FileText className="h-3.5 w-3.5" /> Invoice
                </button>

                <div className="flex flex-wrap gap-2">
                  {ord.status === 'NEW' && (
                    <>
                      <button
                        type="button"
                        onClick={() => updateStatus(ord._id, 'ACCEPTED')}
                        className="seller-btn-primary rounded-xl px-3.5 py-1.5 text-xs font-bold"
                      >
                        Accept Order
                      </button>
                      <button
                        type="button"
                        onClick={() => updateStatus(ord._id, 'REJECTED', { reason: 'Item unavailable' })}
                        className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-1.5 text-xs font-semibold text-red-700"
                      >
                        Reject
                      </button>
                    </>
                  )}
                  {ord.status === 'CONFIRMED' && (
                    <>
                      <button
                        type="button"
                        onClick={() => updateStatus(ord._id, 'PROCESSING')}
                        className="seller-btn-primary rounded-xl px-3.5 py-1.5 text-xs font-bold"
                      >
                        Mark Processing
                      </button>
                      <button
                        type="button"
                        onClick={() => updateStatus(ord._id, 'READY_FOR_PICKUP')}
                        className="seller-btn-secondary rounded-xl px-3.5 py-1.5 text-xs font-bold"
                      >
                        Ready for Pickup
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShipTarget(ord);
                          setTrackingNumber(`TRK${Date.now().toString().slice(-7)}`);
                        }}
                        className="seller-btn-secondary inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold"
                      >
                        <Truck className="h-3.5 w-3.5" /> Ship with Tracking
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateStatus(ord._id, 'CANCELLED', { reason: 'Cancelled by seller' })
                        }
                        className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-1.5 text-xs font-semibold text-red-700"
                      >
                        Cancel Order
                      </button>
                    </>
                  )}
                  {ord.status === 'ACCEPTED' && (
                    <button
                      type="button"
                      onClick={() => updateStatus(ord._id, 'PROCESSING')}
                      className="seller-btn-primary rounded-xl px-3.5 py-1.5 text-xs font-bold"
                    >
                      Mark Processing
                    </button>
                  )}
                  {ord.status === 'PROCESSING' && (
                    <>
                      <button
                        type="button"
                        onClick={() => updateStatus(ord._id, 'READY_FOR_PICKUP')}
                        className="seller-btn-secondary rounded-xl px-3.5 py-1.5 text-xs font-bold"
                      >
                        Ready for Pickup
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShipTarget(ord);
                          setTrackingNumber(`TRK${Date.now().toString().slice(-7)}`);
                        }}
                        className="seller-btn-primary inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold"
                      >
                        <Truck className="h-3.5 w-3.5" /> Ship with Tracking
                      </button>
                    </>
                  )}
                  {ord.status === 'READY_FOR_PICKUP' && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setShipTarget(ord);
                          setTrackingNumber(`TRK${Date.now().toString().slice(-7)}`);
                        }}
                        className="seller-btn-secondary inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold"
                      >
                        <Truck className="h-3.5 w-3.5" /> Mark Dispatched
                      </button>
                      {ord.deliveryMethod === 'SELLER_DELIVERY' && (
                        <button
                          type="button"
                          onClick={() => updateStatus(ord._id, 'DELIVERED')}
                          className="rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                        >
                          Mark Delivered
                        </button>
                      )}
                    </>
                  )}
                  {ord.status === 'SHIPPED' &&
                    (ord.deliveryMethod === 'SWAYYSL_DELIVERY' && ord.deliveryId ? (
                      <span className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700">
                        Managed via SWAYYSL Delivery OTP
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => updateStatus(ord._id, 'DELIVERED')}
                        className="rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                      >
                        Mark Delivered
                      </button>
                    ))}
                  {ord.status === 'RETURN_REQUESTED' && (
                    <button
                      type="button"
                      onClick={() => updateStatus(ord._id, 'REFUNDED', { reason: 'Return approved & refunded' })}
                      className="rounded-xl bg-amber-600 px-3.5 py-1.5 text-xs font-bold text-white"
                    >
                      Approve Refund
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Ship Tracking Modal */}
      {shipTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="seller-card w-full max-w-md space-y-4 p-6">
            <h3 className="text-lg font-bold text-gray-900">Add Shipment Tracking</h3>
            <div>
              <label className="block text-xs font-semibold text-gray-800">Courier Partner</label>
              <input
                type="text"
                value={carrier}
                onChange={(e) => setCarrier(e.target.value)}
                className="seller-input mt-1 w-full rounded-xl px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-800">Tracking Number</label>
              <input
                type="text"
                value={trackingNumber}
                onChange={(e) => setTrackingNumber(e.target.value)}
                className="seller-input mt-1 w-full rounded-xl px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-800">Tracking URL (optional)</label>
              <input
                type="text"
                value={trackingUrl}
                onChange={(e) => setTrackingUrl(e.target.value)}
                placeholder="https://track.example.com/..."
                className="seller-input mt-1 w-full rounded-xl px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShipTarget(null)}
                className="seller-btn-secondary rounded-xl px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const id = shipTarget._id;
                  setShipTarget(null);
                  updateStatus(id, 'SHIPPED', { carrier, trackingNumber, trackingUrl });
                }}
                className="seller-btn-primary rounded-xl px-4 py-2 text-xs font-bold"
              >
                Confirm Shipment
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Invoice Modal */}
      {invoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="seller-card w-full max-w-lg space-y-4 p-6">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-lg font-bold text-gray-900">{invoice.invoiceNumber}</h3>
                <p className="text-xs text-slate-500">Order {invoice.orderNumber}</p>
              </div>
              <button
                type="button"
                onClick={() => setInvoice(null)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-2 text-sm text-slate-700">
              <p><strong>Seller:</strong> {invoice.sellerName}</p>
              <p><strong>Buyer:</strong> {invoice.buyerName} ({invoice.buyerCity}, {invoice.buyerState})</p>
              <p><strong>Item:</strong> {invoice.itemTitle} × {invoice.quantity}</p>
              <div className="rounded-xl bg-slate-50 p-3 space-y-1 text-xs">
                <div className="flex justify-between"><span>Item Price</span><span>₹{invoice.itemPrice.toLocaleString('en-IN')}</span></div>
                <div className="flex justify-between"><span>Platform Commission (2%)</span><span>- ₹{invoice.platformFee.toLocaleString('en-IN')}</span></div>
                <div className="flex justify-between border-t border-slate-200 pt-1.5 text-sm font-bold text-gray-900">
                  <span>Net Seller Earnings</span><span>₹{invoice.netSellerAmount.toLocaleString('en-IN')}</span>
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={handleDownloadInvoice}
                className="seller-btn-primary rounded-xl px-4 py-2 text-xs font-bold"
              >
                Download Invoice
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
