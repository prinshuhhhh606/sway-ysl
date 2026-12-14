import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BadgeCheck,
  CheckCircle2,
  Clock,
  KeyRound,
  Lock,
  Navigation,
  PackageCheck,
  RefreshCw,
  ShoppingBag,
  Truck,
  UserCheck,
} from 'lucide-react';
import { deliveryApi } from '../../api/delivery.api';
import { sellerApi } from '../../api/seller.api';
import { useSellerSocket } from '../../context/SellerSocketContext';
import { usePageMeta } from '../../utils/usePageMeta';
import type { DeliveryBookingItem, OrderItem } from '../../types/seller.types';

function badgeColor(status: string): string {
  if (status === 'DELIVERED' || status === 'PICKED_UP') {
    return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  }
  if (['CANCELLED', 'FAILED', 'REFUNDED'].includes(status)) {
    return 'bg-red-50 text-red-700 border-red-200';
  }
  if (['RIDER_ACCEPTED', 'REACHED_PICKUP', 'IN_TRANSIT', 'REACHED_DESTINATION'].includes(status)) {
    return 'bg-orange-50 text-orange-700 border-orange-200';
  }
  return 'bg-amber-50 text-amber-800 border-amber-200';
}

export function SellerDeliveriesPage() {
  usePageMeta({
    title: 'Seller Pickups & Deliveries · SWAYYSL',
    description: 'Track assigned riders, Pickup OTP handovers, confirmed orders awaiting delivery, and completed shipments.',
  });

  const { onLogisticsDeliveryUpdated } = useSellerSocket();
  const [deliveries, setDeliveries] = useState<DeliveryBookingItem[]>([]);
  const [orders, setOrders] = useState<OrderItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<'ACTIVE' | 'AWAITING_CUSTOMER' | 'COMPLETED'>('ACTIVE');

  const loadData = useCallback(async () => {
    setError('');
    try {
      const [delRes, ordRes] = await Promise.all([
        deliveryApi.getSellerDeliveries(),
        sellerApi.getSellerOrders(),
      ]);
      setDeliveries(delRes.data.data.deliveries || []);
      setOrders(ordRes.data.data.items || []);
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Could not load seller deliveries.';
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    const unsub = onLogisticsDeliveryUpdated(() => {
      loadData();
    });
    return unsub;
  }, [loadData, onLogisticsDeliveryUpdated]);

  const activeDeliveries = useMemo(
    () => deliveries.filter((d) => !['DELIVERED', 'CANCELLED', 'REFUNDED', 'FAILED'].includes(d.status)),
    [deliveries]
  );
  const completedDeliveries = useMemo(
    () => deliveries.filter((d) => ['DELIVERED', 'CANCELLED', 'REFUNDED', 'FAILED'].includes(d.status)),
    [deliveries]
  );
  const awaitingOrders = useMemo(
    () =>
      orders.filter(
        (o) =>
          o.status === 'AWAITING_DELIVERY_SELECTION' ||
          (!o.deliveryId && ['CONFIRMED', 'NEW', 'ACCEPTED'].includes(o.status))
      ),
    [orders]
  );

  const visibleDeliveries = tab === 'ACTIVE' ? activeDeliveries : completedDeliveries;

  return (
    <div className="space-y-6 pb-8">
      {/* Top Header */}
      <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="inline-flex items-center gap-1.5 rounded-full bg-orange-50 px-3 py-1 text-xs font-bold text-orange-700">
              <Truck className="h-3.5 w-3.5" /> Seller Logistics &amp; Pickup Handover
            </p>
            <h1 className="mt-2 text-2xl font-extrabold text-slate-900">
              Pickup Schedules, Assigned Riders &amp; OTP Verification
            </h1>
            <p className="mt-1 text-xs text-slate-500">
              Verify the assigned SWAYYSL rider using the Pickup OTP below before handing over sold items. Negotiated product prices are locked against post-confirmation edits.
            </p>
          </div>
          <button
            type="button"
            onClick={loadData}
            className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
        </div>

        {/* Summary KPI Strip */}
        <div className="mt-5 grid gap-3 sm:grid-cols-4">
          <div className="rounded-2xl border border-slate-100 bg-slate-50 p-3.5">
            <p className="text-[11px] font-semibold text-slate-500">Active Pickups &amp; Transit</p>
            <p className="mt-1 text-xl font-extrabold text-slate-900">{activeDeliveries.length}</p>
          </div>
          <div className="rounded-2xl border border-amber-100 bg-amber-50/70 p-3.5">
            <p className="text-[11px] font-semibold text-amber-700">Awaiting Customer Method</p>
            <p className="mt-1 text-xl font-extrabold text-amber-900">{awaitingOrders.length}</p>
          </div>
          <div className="rounded-2xl border border-emerald-100 bg-emerald-50/70 p-3.5">
            <p className="text-[11px] font-semibold text-emerald-700">Completed Deliveries</p>
            <p className="mt-1 text-xl font-extrabold text-emerald-900">
              {completedDeliveries.filter((d) => d.status === 'DELIVERED').length}
            </p>
          </div>
          <div className="rounded-2xl border border-orange-100 bg-orange-50/70 p-3.5">
            <p className="text-[11px] font-semibold text-orange-700">Pickup OTP Pending</p>
            <p className="mt-1 text-xl font-extrabold text-orange-900">
              {deliveries.filter((d) => ['RIDER_ACCEPTED', 'REACHED_PICKUP'].includes(d.status)).length}
            </p>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            ['ACTIVE', `Active Riders & Pickups (${activeDeliveries.length})`],
            ['AWAITING_CUSTOMER', `Confirmed / Awaiting Method (${awaitingOrders.length})`],
            ['COMPLETED', `Completed & Closed (${completedDeliveries.length})`],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`rounded-full px-4 py-2 text-xs font-bold transition ${
              tab === key
                ? 'bg-slate-900 text-white shadow-xs'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {error && (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-xs font-semibold text-red-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="rounded-3xl border border-slate-200 bg-white p-10 text-center text-xs text-slate-500">
          Loading seller deliveries...
        </div>
      ) : tab === 'AWAITING_CUSTOMER' ? (
        awaitingOrders.length === 0 ? (
          <div className="rounded-3xl border border-slate-200 bg-white p-10 text-center text-xs text-slate-500">
            No confirmed or awaiting-method orders at the moment.
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {awaitingOrders.map((ord) => (
              <div key={ord._id} className="rounded-3xl border border-slate-200 bg-white p-5 shadow-xs space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-extrabold text-slate-900">
                      {ord.listingId?.title || ord.productSnapshot?.title}
                    </p>
                    <p className="text-xs text-slate-500">
                      Order #{ord.orderNumber} · Buyer: {ord.buyerId?.name}
                    </p>
                  </div>
                  <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${badgeColor(ord.status)}`}>
                    {ord.status.replace(/_/g, ' ')}
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-slate-50 px-3.5 py-2.5 text-xs">
                  <span className="inline-flex items-center gap-1 font-bold text-slate-800">
                    <Lock className="h-3.5 w-3.5 text-emerald-600" />
                    Locked Product Price: ₹{ord.itemPrice.toLocaleString('en-IN')}
                  </span>
                  <span className="font-semibold text-orange-700">
                    {ord.deliveryMethod ? ord.deliveryMethod.replace(/_/g, ' ') : 'Awaiting Selection'}
                  </span>
                </div>
                <Link
                  to="/seller/orders"
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-orange-600 hover:underline"
                >
                  <ShoppingBag className="h-3.5 w-3.5" /> Manage in Seller Orders -&gt;
                </Link>
              </div>
            ))}
          </div>
        )
      ) : visibleDeliveries.length === 0 ? (
        <div className="rounded-3xl border border-slate-200 bg-white p-10 text-center text-xs text-slate-500">
          {tab === 'ACTIVE'
            ? 'No active SWAYYSL delivery pickups scheduled yet.'
            : 'No completed or closed deliveries yet.'}
        </div>
      ) : (
        <div className="space-y-4">
          {visibleDeliveries.map((d) => {
            const riderObj = d.riderId && typeof d.riderId === 'object' ? d.riderId : null;
            return (
              <div key={d._id} className="rounded-3xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-extrabold text-slate-900">{d.bookingNumber}</span>
                      <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${badgeColor(d.status)}`}>
                        {d.status.replace(/_/g, ' ')}
                      </span>
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                        {d.vehicleType.replace(/_/g, ' ')} · {d.quotation.distanceKm} km
                      </span>
                    </div>
                    <p className="mt-1 text-xs font-semibold text-orange-700">
                      {typeof d.listingId === 'object' ? d.listingId?.title : 'Marketplace Item'} · Buyer:{' '}
                      {typeof d.buyerId === 'object' ? d.buyerId?.name : d.dropoff.fullName}
                    </p>
                  </div>

                  <div className="text-right text-xs">
                    <p className="inline-flex items-center gap-1 font-bold text-slate-900">
                      <Lock className="h-3 w-3 text-emerald-600" /> Locked Price: ₹
                      {d.quotation.productAmount.toLocaleString('en-IN')}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Buyer Paid Delivery: ₹{d.quotation.deliveryTotal.toLocaleString('en-IN')} ({d.paymentStatus})
                    </p>
                  </div>
                </div>

                <div className="grid gap-4 md:grid-cols-3">
                  {/* Seller Pickup OTP Verification Card */}
                  <div className="rounded-2xl border border-orange-200 bg-orange-50/60 p-4">
                    <p className="flex items-center gap-1.5 text-xs font-bold text-orange-900">
                      <KeyRound className="h-4 w-4 text-orange-600" /> Seller Handover Pickup OTP
                    </p>
                    {d.pickupOtp && ['RIDER_ACCEPTED', 'REACHED_PICKUP'].includes(d.status) ? (
                      <>
                        <p className="mt-2 inline-block rounded-xl bg-white px-4 py-1.5 font-mono text-xl font-black tracking-widest text-orange-700 shadow-xs">
                          {d.pickupOtp}
                        </p>
                        <p className="mt-2 text-[11px] text-orange-800">
                          Match rider name &amp; registration number, then share this OTP when handing over the package.
                        </p>
                      </>
                    ) : ['PICKED_UP', 'IN_TRANSIT', 'REACHED_DESTINATION', 'DELIVERED'].includes(d.status) ? (
                      <p className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-emerald-700">
                        <PackageCheck className="h-4 w-4" /> Handover Verified &amp; Picked Up
                      </p>
                    ) : (
                      <p className="mt-2 inline-flex items-center gap-1 text-xs text-slate-600">
                        <Clock className="h-3.5 w-3.5" /> OTP issues once a verified rider accepts this booking.
                      </p>
                    )}
                  </div>

                  {/* Assigned Rider */}
                  <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-xs">
                    <p className="flex items-center gap-1.5 font-bold text-slate-800">
                      <UserCheck className="h-4 w-4 text-emerald-600" /> Assigned Delivery Partner
                    </p>
                    {riderObj ? (
                      <div className="mt-2 space-y-1">
                        <p className="flex items-center gap-1 font-bold text-slate-900">
                          {riderObj.fullName}
                          <BadgeCheck className="h-3.5 w-3.5 text-emerald-600" />
                        </p>
                        <p className="text-slate-600">
                          {riderObj.vehicleModel || riderObj.vehicleType.replace(/_/g, ' ')} ·{' '}
                          <span className="font-mono font-bold">{riderObj.registrationNumber}</span>
                        </p>
                        <p className="text-slate-500">Est. Pickup ETA: ~{Math.min(45, d.quotation.estimatedMinutes)} mins</p>
                      </div>
                    ) : (
                      <p className="mt-2 text-slate-500">
                        Dispatching to nearest verified rider near {d.pickup.city}.
                      </p>
                    )}
                  </div>

                  {/* Route & Live Progress */}
                  <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-xs space-y-1.5">
                    <p className="flex items-center gap-1.5 font-bold text-slate-800">
                      <Navigation className="h-4 w-4 text-orange-600" /> Pickup &amp; Progress
                    </p>
                    <p className="text-slate-700">
                      <span className="font-semibold">Pickup:</span> {d.pickup.addressLine}, {d.pickup.city}
                    </p>
                    <p className="text-slate-700">
                      <span className="font-semibold">Dropoff:</span> {d.dropoff.city} ({d.dropoff.pincode || 'Zone'})
                    </p>
                    {d.status === 'DELIVERED' && (
                      <p className="inline-flex items-center gap-1 font-bold text-emerald-700">
                        <CheckCircle2 className="h-3.5 w-3.5" /> Customer OTP Confirmed Delivered
                      </p>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
