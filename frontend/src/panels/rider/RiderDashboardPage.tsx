import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  BadgeCheck,
  Bike,
  CheckCircle2,
  Clock,
  Compass,
  IndianRupee,
  KeyRound,
  MapPin,
  Navigation,
  Power,
  RefreshCw,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { deliveryApi } from '../../api/delivery.api';
import { useSellerSocket } from '../../context/SellerSocketContext';
import { usePageMeta } from '../../utils/usePageMeta';
import type {
  DeliveryBookingItem,
  DeliveryBoyItem,
  RejectedAssignmentItem,
} from '../../types/seller.types';

export function RiderDashboardPage() {
  usePageMeta({
    title: 'Rider Dispatch & Delivery Portal · SWAYYSL',
    description: 'Manage online availability, accept or reject nearby deliveries, verify Pickup & Delivery OTPs, and track earnings.',
  });

  const { onLogisticsDeliveryUpdated } = useSellerSocket();
  const [rider, setRider] = useState<DeliveryBoyItem | null>(null);
  const [requests, setRequests] = useState<DeliveryBookingItem[]>([]);
  const [activeDeliveries, setActiveDeliveries] = useState<DeliveryBookingItem[]>([]);
  const [history, setHistory] = useState<DeliveryBookingItem[]>([]);
  const [rejectedAssignments, setRejectedAssignments] = useState<RejectedAssignmentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [busyId, setBusyId] = useState('');
  const [togglingOnline, setTogglingOnline] = useState(false);
  const [pickupOtpInputs, setPickupOtpInputs] = useState<Record<string, string>>({});
  const [deliveryOtpInputs, setDeliveryOtpInputs] = useState<Record<string, string>>({});
  const [rejectReasons, setRejectReasons] = useState<Record<string, string>>({});
  const [failReasons, setFailReasons] = useState<Record<string, string>>({});
  const [gpsLat, setGpsLat] = useState('');
  const [gpsLng, setGpsLng] = useState('');

  const loadDashboard = useCallback(async () => {
    setError('');
    try {
      const res = await deliveryApi.getRiderProfile();
      const d = res.data.data;
      setRider(d.rider);
      setRequests(d.pendingRequests || []);
      setActiveDeliveries(d.activeDeliveries || []);
      setHistory(d.history || []);
      setRejectedAssignments(d.rejectedAssignments || []);
      if (d.rider?.currentLocation?.lat && d.rider?.currentLocation?.lng) {
        setGpsLat(String(d.rider.currentLocation.lat));
        setGpsLng(String(d.rider.currentLocation.lng));
      }
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Could not load rider portal.';
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    const unsub = onLogisticsDeliveryUpdated((ev) => {
      if (ev.eventType !== 'delivery:location' && ev.eventType !== 'delivery:location-updated') {
        loadDashboard();
      }
    });
    return unsub;
  }, [loadDashboard, onLogisticsDeliveryUpdated]);

  // Publish real device GPS while an online rider has an active delivery.
  // A throttled watch avoids flooding the API while keeping customer tracking current.
  useEffect(() => {
    if (!rider?.isOnline || activeDeliveries.length === 0 || !navigator.geolocation) return;

    let lastSentAt = 0;
    const watchId = navigator.geolocation.watchPosition(
      (position) => {
        const now = Date.now();
        if (now - lastSentAt < 10000) return;
        lastSentAt = now;
        const lat = Number(position.coords.latitude.toFixed(6));
        const lng = Number(position.coords.longitude.toFixed(6));
        setGpsLat(String(lat));
        setGpsLng(String(lng));
        for (const delivery of activeDeliveries) {
          deliveryApi
            .updateLiveLocation(delivery._id, {
              lat,
              lng,
              speedKmH: Math.max(0, Number(((position.coords.speed || 0) * 3.6).toFixed(1))),
            })
            .catch(() => {});
        }
      },
      () => setError('Live GPS access was denied. Enable location access to share delivery tracking.'),
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 }
    );

    return () => navigator.geolocation.clearWatch(watchId);
  }, [activeDeliveries, rider?.isOnline]);

  const handleToggleOnline = async () => {
    if (!rider) return;
    setTogglingOnline(true);
    setError('');
    setNotice('');
    try {
      const nextOnline = !rider.isOnline;
      let lat = gpsLat ? Number(gpsLat) : undefined;
      let lng = gpsLng ? Number(gpsLng) : undefined;
      if (nextOnline) {
        if (!navigator.geolocation) throw new Error('This device does not support GPS location.');
        const position = await new Promise<GeolocationPosition>((resolve, reject) => {
          navigator.geolocation.getCurrentPosition(resolve, reject, {
            enableHighAccuracy: true,
            maximumAge: 5000,
            timeout: 15000,
          });
        });
        lat = Number(position.coords.latitude.toFixed(6));
        lng = Number(position.coords.longitude.toFixed(6));
        setGpsLat(String(lat));
        setGpsLng(String(lng));
      }
      const res = await deliveryApi.toggleRiderAvailability({
        isOnline: nextOnline,
        lat,
        lng,
      });
      setRider(res.data.data.rider);
      setNotice(nextOnline ? 'You are now ONLINE and eligible for nearby dispatch requests.' : 'You are now OFFLINE.');
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        ((err as GeolocationPositionError)?.code
          ? 'Location permission is required to go online.'
          : err instanceof Error
            ? err.message
            : 'Could not toggle availability.');
      setError(msg);
    } finally {
      setTogglingOnline(false);
    }
  };

  const runAction = async (deliveryId: string, fn: () => Promise<void>, okMessage: string) => {
    setBusyId(deliveryId);
    setError('');
    setNotice('');
    try {
      await fn();
      setNotice(okMessage);
      await loadDashboard();
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Action failed.';
      setError(msg);
    } finally {
      setBusyId('');
    }
  };

  const handleBroadcastCurrentGps = (deliveryId: string) => {
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          const lat = Number(pos.coords.latitude.toFixed(6));
          const lng = Number(pos.coords.longitude.toFixed(6));
          setGpsLat(String(lat));
          setGpsLng(String(lng));
          await runAction(
            deliveryId,
            async () => {
              await deliveryApi.updateLiveLocation(deliveryId, {
                lat,
                lng,
                speedKmH: Math.max(0, Number(((pos.coords.speed || 0) * 3.6).toFixed(1))),
              });
            },
            'Live GPS location broadcasted to buyer tracking room.'
          );
        },
        async () => {
          setError('Live GPS access was denied. No location was sent.');
        }
      );
    } else {
      setError('This device does not support GPS location. No location was sent.');
    }
  };

  if (loading) {
    return (
      <div className="rounded-3xl border border-slate-200 bg-white p-10 text-center text-xs text-slate-500">
        Loading Rider Portal...
      </div>
    );
  }

  if (!rider) {
    return (
      <div className="rounded-3xl border border-slate-200 bg-white p-10 text-center space-y-4">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-orange-100 text-orange-600">
          <Bike className="h-7 w-7" />
        </div>
        <h1 className="text-xl font-extrabold text-slate-900">Become a SWAYYSL Delivery Partner</h1>
        <p className="mx-auto max-w-md text-xs leading-relaxed text-slate-500">
          Register your Two-Wheeler, Three-Wheeler, Mini Pickup, or Cargo Vehicle along with your license KYC to start accepting local marketplace delivery bookings.
        </p>
        <Link
          to="/rider/register"
          className="inline-flex items-center gap-2 rounded-full bg-orange-600 px-6 py-3 text-xs font-extrabold text-white shadow-sm hover:bg-orange-700"
        >
          Register Vehicle &amp; KYC -&gt;
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-8">
      {/* Rider Status Header */}
      <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-orange-50 px-3 py-1 text-xs font-bold text-orange-700">
                <Bike className="h-3.5 w-3.5" /> {rider.vehicleType.replace(/_/g, ' ')}
              </span>
              <span className="rounded-full bg-slate-100 px-3 py-1 font-mono text-xs font-bold text-slate-700">
                {rider.registrationNumber}
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-bold ${
                  rider.verificationStatus === 'APPROVED'
                    ? 'bg-emerald-100 text-emerald-700'
                    : 'bg-amber-100 text-amber-800'
                }`}
              >
                {rider.verificationStatus === 'APPROVED' ? (
                  <BadgeCheck className="h-3.5 w-3.5" />
                ) : (
                  <ShieldAlert className="h-3.5 w-3.5" />
                )}
                KYC: {rider.verificationStatus}
              </span>
            </div>
            <h1 className="mt-2 text-2xl font-extrabold text-slate-900">
              Welcome, {rider.fullName}
            </h1>
            <p className="mt-1 text-xs text-slate-500">
              Max Payload: {rider.maxWeightKg} kg · Zones: {(rider.serviceZones || [rider.city]).join(', ')}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={togglingOnline || rider.verificationStatus !== 'APPROVED'}
              onClick={handleToggleOnline}
              className={`inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-xs font-extrabold transition disabled:opacity-50 ${
                rider.isOnline
                  ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                  : 'bg-zinc-900 text-white hover:bg-zinc-800'
              }`}
            >
              <Power className="h-4 w-4" />
              {rider.isOnline ? 'ONLINE · Go Offline' : 'OFFLINE · Go Online'}
            </button>
            <button
              type="button"
              onClick={loadDashboard}
              className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Refresh
            </button>
          </div>
        </div>

        {/* Metrics */}
        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="rounded-2xl bg-slate-50 p-3.5">
            <p className="text-[11px] font-semibold text-slate-500">New Invitations</p>
            <p className="mt-1 text-xl font-extrabold text-orange-700">{requests.length}</p>
          </div>
          <div className="rounded-2xl bg-slate-50 p-3.5">
            <p className="text-[11px] font-semibold text-slate-500">Active Job</p>
            <p className="mt-1 text-xl font-extrabold text-slate-900">{activeDeliveries.length}</p>
          </div>
          <div className="rounded-2xl bg-slate-50 p-3.5">
            <p className="text-[11px] font-semibold text-slate-500">Completed Trips</p>
            <p className="mt-1 text-xl font-extrabold text-emerald-700">
              {(rider as DeliveryBoyItem & { completedDeliveries?: number }).completedDeliveries ??
                rider.completedDeliveriesCount ??
                0}
            </p>
          </div>
          <div className="rounded-2xl bg-rose-50/70 p-3.5">
            <p className="text-[11px] font-semibold text-rose-700">Rejected Assignments</p>
            <p className="mt-1 text-xl font-extrabold text-rose-900">{rejectedAssignments.length}</p>
          </div>
          <div className="rounded-2xl bg-emerald-50 p-3.5">
            <p className="text-[11px] font-semibold text-emerald-700">Total Rider Earnings</p>
            <p className="mt-1 flex items-center text-xl font-extrabold text-emerald-900">
              <IndianRupee className="h-4 w-4" />
              {Number(rider.totalEarnings || 0).toLocaleString('en-IN')}
            </p>
          </div>
        </div>
      </div>

      {rider.verificationStatus !== 'APPROVED' && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-900">
          <span>
            <strong>Approval Required:</strong> Your rider KYC status is <strong>{rider.verificationStatus}</strong>. Only Admin-verified riders can go Online and receive delivery requests.
            {rider.rejectionReason ? ` Reason: ${rider.rejectionReason}` : ''}
          </span>
          <Link to="/rider/register" className="font-bold underline">
            Update Vehicle / KYC Docs
          </Link>
        </div>
      )}

      {error && (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-xs font-semibold text-red-700">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-xs font-semibold text-emerald-800">
          {notice}
        </div>
      )}

      {/* Incoming Dispatch Requests */}
      <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
        <h2 className="text-base font-extrabold text-slate-900">
          Incoming Delivery Requests ({requests.length})
        </h2>
        {requests.length === 0 ? (
          <p className="text-xs text-slate-500">
            No pending dispatch requests right now. Stay Online to receive nearby requests matching {rider.vehicleType.replace(/_/g, ' ')}.
          </p>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {requests.map((reqItem) => {
              const orderRef =
                typeof reqItem.orderId === 'object' && reqItem.orderId?.orderNumber
                  ? reqItem.orderId.orderNumber
                  : reqItem.bookingNumber;
              const sellerName =
                typeof reqItem.sellerId === 'object' && reqItem.sellerId?.name
                  ? reqItem.sellerId.name
                  : reqItem.pickup.contactName;
              const customerName =
                typeof reqItem.buyerId === 'object' && reqItem.buyerId?.name
                  ? reqItem.buyerId.name
                  : reqItem.dropoff.fullName;
              return (
              <div key={reqItem._id} className="rounded-2xl border border-orange-200 bg-orange-50/50 p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="mb-1 flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center gap-1 rounded-full bg-orange-600 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-white">
                        <Clock className="h-3 w-3" /> New Delivery Assignment
                      </span>
                      <span className="rounded-full bg-white px-2.5 py-0.5 text-[10px] font-bold text-slate-700 border border-orange-200">
                        {(reqItem.approvedVehicle || reqItem.vehicleType).replace(/_/g, ' ')}
                      </span>
                    </div>
                    <p className="text-sm font-extrabold text-slate-900">
                      {reqItem.bookingNumber} · Order #{orderRef}
                    </p>
                    <p className="text-xs font-semibold text-orange-700">
                      {typeof reqItem.listingId === 'object' ? reqItem.listingId?.title : 'Delivery Item'}
                    </p>
                  </div>
                  <span className="rounded-full bg-zinc-900 px-2.5 py-0.5 text-[11px] font-bold text-white">
                    {reqItem.quotation.distanceKm} km · ~{reqItem.quotation.estimatedMinutes} min
                  </span>
                </div>

                <div className="space-y-1 text-xs text-slate-700">
                  <p>
                    <strong>Seller:</strong> {sellerName} · <strong>Pickup:</strong> {reqItem.pickup.addressLine},{' '}
                    {reqItem.pickup.city}
                  </p>
                  <p>
                    <strong>Customer:</strong> {customerName} · <strong>Drop-off:</strong> {reqItem.dropoff.addressLine},{' '}
                    {reqItem.dropoff.city}
                  </p>
                  {reqItem.packageSpecs?.weightKg ? (
                    <p className="text-[11px] text-slate-600">
                      Load: <strong>{reqItem.packageSpecs.weightKg} kg</strong> ({reqItem.packageSpecs.lengthCm}×
                      {reqItem.packageSpecs.widthCm}×{reqItem.packageSpecs.heightCm} cm)
                      {reqItem.preferredDeliveryTime ? ` · Slot: ${reqItem.preferredDeliveryTime}` : ''}
                    </p>
                  ) : null}
                  {reqItem.sellerReadyAt && (
                    <p className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800">
                      Seller Ready for Pickup
                    </p>
                  )}
                  <p className="font-bold text-emerald-700">
                    Your Est. Payout: ₹
                    {Math.round(reqItem.quotation.deliveryTotal * 0.85).toLocaleString('en-IN')}
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busyId === reqItem._id}
                    onClick={() =>
                      runAction(
                        reqItem._id,
                        async () => {
                          await deliveryApi.acceptRequest(reqItem._id);
                        },
                        `Accepted ${reqItem.bookingNumber}! Head to Seller pickup point and collect Pickup OTP.`
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" /> ACCEPT ASSIGNMENT
                  </button>
                  <input
                    value={rejectReasons[reqItem._id] || ''}
                    onChange={(e) =>
                      setRejectReasons((p) => ({ ...p, [reqItem._id]: e.target.value }))
                    }
                    placeholder="Decline reason (required, min 3 chars)"
                    className="flex-1 min-w-[120px] rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    disabled={busyId === reqItem._id || (rejectReasons[reqItem._id] || '').trim().length < 3}
                    onClick={() =>
                      runAction(
                        reqItem._id,
                        async () => {
                          await deliveryApi.rejectRequest(reqItem._id, rejectReasons[reqItem._id].trim());
                        },
                        `Declined ${reqItem.bookingNumber}; seller notified to assign another Delivery Boy.`
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-full border border-red-200 bg-white px-3.5 py-2 text-xs font-bold text-red-600 hover:bg-red-50 disabled:opacity-60"
                  >
                    <XCircle className="h-3.5 w-3.5" /> REJECT ASSIGNMENT
                  </button>
                </div>
              </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Active Assigned Delivery Execution Console */}
      <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-extrabold text-slate-900">
            Active Assigned Deliveries ({activeDeliveries.length})
          </h2>
          <div className="flex items-center gap-2 text-xs">
            <input
              value={gpsLat}
              onChange={(e) => setGpsLat(e.target.value)}
              placeholder="Lat"
              className="w-24 rounded-lg border border-slate-200 px-2 py-1 font-mono text-xs"
            />
            <input
              value={gpsLng}
              onChange={(e) => setGpsLng(e.target.value)}
              placeholder="Lng"
              className="w-24 rounded-lg border border-slate-200 px-2 py-1 font-mono text-xs"
            />
          </div>
        </div>

        {activeDeliveries.length === 0 ? (
          <p className="text-xs text-slate-500">No active deliveries in progress.</p>
        ) : (
          <div className="space-y-4">
            {activeDeliveries.map((d) => (
              <div key={d._id} className="rounded-2xl border border-slate-200 bg-slate-50/80 p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-extrabold text-slate-900">{d.bookingNumber}</span>
                      <span className="rounded-full bg-orange-100 px-3 py-0.5 text-[11px] font-bold text-orange-800">
                        {d.status.replace(/_/g, ' ')}
                      </span>
                      {d.sellerReadyAt && (
                        <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                          Seller Packed &amp; Ready
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs font-semibold text-slate-700">
                      {typeof d.listingId === 'object' ? d.listingId?.title : 'Order Item'} · {d.quotation.distanceKm} km
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2 text-xs">
                    {d.pickup.lat && d.pickup.lng && (
                      <a
                        href={`https://www.google.com/maps/dir/?api=1&destination=${d.pickup.lat},${d.pickup.lng}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-3 py-1.5 font-bold text-slate-700 hover:bg-slate-100"
                      >
                        <Navigation className="h-3.5 w-3.5 text-orange-600" /> Navigate Pickup
                      </a>
                    )}
                    {d.dropoff.lat && d.dropoff.lng && (
                      <a
                        href={`https://www.google.com/maps/dir/?api=1&destination=${d.dropoff.lat},${d.dropoff.lng}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-3 py-1.5 font-bold text-slate-700 hover:bg-slate-100"
                      >
                        <MapPin className="h-3.5 w-3.5 text-emerald-600" /> Navigate Drop-off
                      </a>
                    )}
                    <button
                      type="button"
                      disabled={busyId === d._id}
                      onClick={() => handleBroadcastCurrentGps(d._id)}
                      className="inline-flex items-center gap-1 rounded-full border border-orange-200 bg-orange-50 px-3 py-1.5 font-bold text-orange-700"
                    >
                      <Compass className="h-3.5 w-3.5" /> Broadcast GPS
                    </button>
                  </div>
                </div>

                <div className="grid gap-3 text-xs sm:grid-cols-2">
                  <div className="rounded-xl bg-white p-3">
                    <p className="font-bold text-slate-800">Pickup Address (Seller: {d.pickup.contactName})</p>
                    <p className="mt-0.5 text-slate-600">
                      {d.pickup.addressLine}, {d.pickup.city} {d.pickup.pincode}
                    </p>
                    <p className="text-[11px] text-slate-500">Contact: {d.pickup.maskedPhone}</p>
                  </div>
                  <div className="rounded-xl bg-white p-3">
                    <p className="font-bold text-slate-800">Drop-off Address (Receiver: {d.dropoff.fullName})</p>
                    <p className="mt-0.5 text-slate-600">
                      {d.dropoff.addressLine}, {d.dropoff.city} {d.dropoff.pincode}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Contact: {d.dropoff.maskedPhone} {d.instructions ? `· Note: ${d.instructions}` : ''}
                    </p>
                  </div>
                </div>

                {/* Stage-specific Controls */}
                <div className="flex flex-wrap items-center gap-3 border-t border-slate-200 pt-3">
                  {['ASSIGNMENT_ACCEPTED', 'RIDER_ACCEPTED'].includes(d.status) && (
                    <button
                      type="button"
                      disabled={busyId === d._id}
                      onClick={() =>
                        runAction(
                          d._id,
                          async () => {
                              await deliveryApi.markReachedPickup(d._id, {
                                lat: Number(gpsLat) || undefined,
                                lng: Number(gpsLng) || undefined,
                              });
                            },
                            'Marked arrived at Seller pickup! Ask Seller to view or verify Pickup OTP.'
                          )
                        }
                        className="rounded-full bg-zinc-900 px-4 py-2 text-xs font-bold text-white hover:bg-zinc-800 disabled:opacity-60"
                      >
                        Confirm Arrival &amp; Request Pickup OTP
                      </button>
                  )}

                  {['ASSIGNMENT_ACCEPTED', 'RIDER_ACCEPTED', 'PICKUP_PENDING', 'REACHED_PICKUP'].includes(d.status) && (
                    <div className="flex flex-wrap items-center gap-2">
                      <KeyRound className="h-4 w-4 text-orange-600" />
                      <input
                        value={pickupOtpInputs[d._id] || ''}
                        onChange={(e) =>
                          setPickupOtpInputs((p) => ({ ...p, [d._id]: e.target.value }))
                        }
                        placeholder="Seller Pickup OTP"
                        className="w-36 rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs"
                      />
                      <button
                        type="button"
                        disabled={busyId === d._id}
                        onClick={() =>
                          runAction(
                            d._id,
                            async () => {
                              await deliveryApi.confirmPickupOtp(d._id, {
                                otp: pickupOtpInputs[d._id] || '',
                                lat: Number(gpsLat) || undefined,
                                lng: Number(gpsLng) || undefined,
                              });
                            },
                            'Pickup OTP verified! Product marked PICKED_UP and Delivery OTP sent to buyer.'
                          )
                        }
                        className="rounded-full bg-orange-600 px-4 py-2 text-xs font-bold text-white hover:bg-orange-700 disabled:opacity-60"
                      >
                        Confirm Pickup (Verify OTP)
                      </button>
                    </div>
                  )}

                  {d.status === 'PICKED_UP' && (
                    <button
                      type="button"
                      disabled={busyId === d._id}
                      onClick={() =>
                        runAction(
                          d._id,
                          async () => {
                            await deliveryApi.markInTransit(d._id, {
                              status: 'OUT_FOR_DELIVERY',
                              lat: Number(gpsLat) || undefined,
                              lng: Number(gpsLng) || undefined,
                            });
                          },
                          'Status updated to OUT_FOR_DELIVERY.'
                        )
                      }
                      className="rounded-full bg-zinc-900 px-4 py-2 text-xs font-bold text-white hover:bg-zinc-800 disabled:opacity-60"
                    >
                      Start Delivery (Out for Delivery)
                    </button>
                  )}

                  {['PICKED_UP', 'OUT_FOR_DELIVERY', 'IN_TRANSIT'].includes(d.status) && (
                    <button
                      type="button"
                      disabled={busyId === d._id}
                      onClick={() =>
                        runAction(
                          d._id,
                          async () => {
                            await deliveryApi.markInTransit(d._id, {
                              status: 'REACHED_CUSTOMER_LOCATION',
                              lat: Number(gpsLat) || undefined,
                              lng: Number(gpsLng) || undefined,
                            });
                          },
                          'Marked arrived at Customer location.'
                        )
                      }
                      className="rounded-full border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-800 hover:bg-slate-100 disabled:opacity-60"
                    >
                      Arrived at Customer Location
                    </button>
                  )}

                  {['PICKED_UP', 'OUT_FOR_DELIVERY', 'IN_TRANSIT', 'REACHED_CUSTOMER_LOCATION', 'REACHED_DESTINATION'].includes(d.status) && (
                    <div className="flex flex-wrap items-center gap-2">
                      <KeyRound className="h-4 w-4 text-emerald-600" />
                      <input
                        value={deliveryOtpInputs[d._id] || ''}
                        onChange={(e) =>
                          setDeliveryOtpInputs((p) => ({ ...p, [d._id]: e.target.value }))
                        }
                        placeholder="Customer Delivery OTP"
                        className="w-40 rounded-xl border border-emerald-300 bg-white px-3 py-2 font-mono text-xs"
                      />
                      <button
                        type="button"
                        disabled={busyId === d._id}
                        onClick={() =>
                          runAction(
                            d._id,
                            async () => {
                              await deliveryApi.verifyDeliveryOtp(d._id, {
                                otp: deliveryOtpInputs[d._id] || '',
                                proofNote: 'Handed over in good condition',
                                lat: Number(gpsLat) || undefined,
                                lng: Number(gpsLng) || undefined,
                              });
                            },
                            'Customer Delivery OTP verified! Order marked DELIVERED.'
                          )
                        }
                        className="rounded-full bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
                      >
                        Mark as Delivered (Verify OTP)
                      </button>
                    </div>
                  )}

                  {/* Failure Report */}
                  <div className="ml-auto flex flex-wrap items-center gap-2">
                    <input
                      value={failReasons[d._id] || ''}
                      onChange={(e) =>
                        setFailReasons((p) => ({ ...p, [d._id]: e.target.value }))
                      }
                      placeholder="Issue / unreachable reason"
                      className="w-40 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs"
                    />
                    <button
                      type="button"
                      disabled={busyId === d._id || !(failReasons[d._id] || '').trim()}
                      onClick={() =>
                        runAction(
                          d._id,
                          async () => {
                            await deliveryApi.markFailed(d._id, failReasons[d._id]);
                          },
                          'Reported delivery issue cleanly.'
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-full border border-red-200 bg-white px-3 py-1.5 text-xs font-bold text-red-600 hover:bg-red-50 disabled:opacity-40"
                    >
                      <AlertTriangle className="h-3.5 w-3.5" /> Report Failed
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Rejected Assignments Log */}
      <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xs space-y-3">
        <h2 className="text-base font-extrabold text-slate-900">
          Rejected Assignments ({rejectedAssignments.length})
        </h2>
        {rejectedAssignments.length === 0 ? (
          <p className="text-xs text-slate-500">No rejected delivery assignments recorded.</p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {rejectedAssignments.map((rej) => (
              <div
                key={rej._id}
                className="rounded-2xl border border-rose-200 bg-rose-50/50 p-4 text-xs space-y-1"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-extrabold text-slate-900">
                    {rej.bookingNumber}
                    {rej.orderNumber ? ` · Order #${rej.orderNumber}` : ''}
                  </span>
                  <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-[10px] font-bold text-rose-700">
                    REJECTED · {rej.vehicleType.replace(/_/g, ' ')}
                  </span>
                </div>
                <p className="font-semibold text-slate-800">{rej.listingTitle}</p>
                <p className="text-slate-600">
                  {rej.sellerName} ({rej.pickupCity || 'Pickup'}) {'->'} {rej.buyerName} ({rej.dropoffCity || 'Drop-off'})
                </p>
                <p className="text-rose-800">
                  <strong>Reason:</strong> {rej.rejectionReason || 'Declined by delivery partner'}
                </p>
                {rej.rejectedAt && (
                  <p className="text-[11px] text-slate-500">
                    Declined on {new Date(rej.rejectedAt).toLocaleString('en-IN')}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Earnings & Completed Trip History */}
      <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xs">
        <h2 className="mb-4 text-base font-extrabold text-slate-900">
          Delivery History &amp; Earnings ({history.length})
        </h2>
        {history.length === 0 ? (
          <p className="text-xs text-slate-500">No completed or closed deliveries yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-3">Booking</th>
                  <th className="py-2 pr-3">Route</th>
                  <th className="py-2 pr-3">Distance</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 text-right">Your Earning</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {history.map((h) => (
                  <tr key={h._id}>
                    <td className="py-2.5 pr-3 font-bold text-slate-800">{h.bookingNumber}</td>
                    <td className="py-2.5 pr-3 text-slate-600">
                      {h.pickup.city} {'->'} {h.dropoff.city}
                    </td>
                    <td className="py-2.5 pr-3">{h.quotation.distanceKm} km</td>
                    <td className="py-2.5 pr-3 font-semibold">{h.status}</td>
                    <td className="py-2.5 text-right font-extrabold text-emerald-700">
                      ₹{Number(h.riderEarning || 0).toLocaleString('en-IN')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
