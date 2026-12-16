import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  BadgeCheck,
  CheckCircle2,
  Eye,
  MapPin,
  RefreshCw,
  ShieldAlert,
  Truck,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import { deliveryApi } from '../../api/delivery.api';
import { apiClient } from '../../api/axiosInstance';
import { hasAdminPermission } from '../../utils/adminPermissions';
import type {
  DeliveryBookingItem,
  DeliveryBoyItem,
  DeliveryPricingConfig,
  DeliveryRequestItem,
  DeliveryVehicleConfig,
} from '../../types/seller.types';

export function AdminDeliverySection({
  onNotify,
  permissions,
}: {
  onNotify: (msg: string, isError?: boolean) => void;
  permissions: string[];
}) {
  const canWrite =
    !permissions.includes('READ_ONLY') &&
    hasAdminPermission(
      permissions,
      'ALL',
      'MANAGE_DELIVERIES',
      'MANAGE_ORDERS_REFUNDS',
      'MANAGE_USERS',
      'VERIFY_SELLERS'
    );

  const [searchParams] = useSearchParams();
  const initialTab = (searchParams.get('tab') || '').toUpperCase();
  const [subTab, setSubTab] = useState<'BOOKINGS' | 'REQUESTS' | 'RIDERS' | 'VEHICLES' | 'ZONES'>(
    initialTab === 'RIDERS' || initialTab === 'VEHICLES' || initialTab === 'ZONES' || initialTab === 'REQUESTS'
      ? (initialTab as 'RIDERS' | 'VEHICLES' | 'ZONES' | 'REQUESTS')
      : 'RIDERS'
  );

  useEffect(() => {
    const t = (searchParams.get('tab') || '').toUpperCase();
    if (t === 'BOOKINGS' || t === 'REQUESTS' || t === 'RIDERS' || t === 'VEHICLES' || t === 'ZONES') {
      setSubTab(t);
    }
  }, [searchParams]);
  const [deliveries, setDeliveries] = useState<DeliveryBookingItem[]>([]);
  const [deliveryRequests, setDeliveryRequests] = useState<DeliveryRequestItem[]>([]);
  const [summary, setSummary] = useState({
    total: 0,
    pendingAssignmentCount: 0,
    inTransitCount: 0,
    deliveredCount: 0,
    failedCount: 0,
  });
  const [analytics, setAnalytics] = useState<{
    deliveryRevenue: number;
    riderPayouts: number;
    approvedRiders: number;
    onlineRiders: number;
    pendingRiders: number;
  } | null>(null);
  const [riders, setRiders] = useState<DeliveryBoyItem[]>([]);
  const [vehicles, setVehicles] = useState<DeliveryVehicleConfig[]>([]);
  const [pricingConfig, setPricingConfig] = useState<DeliveryPricingConfig | null>(null);
  const [statusFilter, setStatusFilter] = useState('');
  const [riderFilter, setRiderFilter] = useState('');
  const [assignRiderByDelivery, setAssignRiderByDelivery] = useState<Record<string, string>>({});
  const [rejectReasons, setRejectReasons] = useState<Record<string, string>>({});
  const [citiesInput, setCitiesInput] = useState('');
  const [pincodesInput, setPincodesInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [kycPreview, setKycPreview] = useState<{
    url: string;
    mime: string;
    label: string;
  } | null>(null);

  const loadDeliveryModule = useCallback(async () => {
    setLoading(true);
    try {
      const [delRes, analyticsRes, riderRes, cfgRes, reqRes] = await Promise.all([
        deliveryApi.getAdminDeliveries(statusFilter ? { status: statusFilter } : undefined),
        deliveryApi.getAdminDeliveryAnalytics().catch(() => null),
        deliveryApi.getAdminRiders(riderFilter ? { verificationStatus: riderFilter } : undefined),
        deliveryApi.getAdminDeliveryConfig(),
        deliveryApi.getAdminDeliveryRequests().catch(() => null),
      ]);
      setDeliveries(delRes.data.data.deliveries || []);
      if (reqRes?.data?.data?.deliveryRequests) {
        setDeliveryRequests(reqRes.data.data.deliveryRequests);
      }
      setSummary(
        delRes.data.data.summary || {
          total: 0,
          pendingAssignmentCount: 0,
          inTransitCount: 0,
          deliveredCount: 0,
          failedCount: 0,
        }
      );
      if (analyticsRes?.data?.data) setAnalytics(analyticsRes.data.data);
      setRiders(riderRes.data.data.riders || []);
      setVehicles(cfgRes.data.data.vehicles || []);
      const pc = cfgRes.data.data.pricingConfig;
      setPricingConfig(pc);
      setCitiesInput((pc.serviceableCities || []).join(', '));
      setPincodesInput((pc.serviceablePincodes || []).join(', '));
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Could not load admin delivery module.';
      onNotify(msg, true);
    } finally {
      setLoading(false);
    }
  }, [onNotify, riderFilter, statusFilter]);

  useEffect(() => {
    loadDeliveryModule();
  }, [loadDeliveryModule]);

  const approvedRiders = riders.filter((r) => r.verificationStatus === 'APPROVED');

  const handleManualAssign = async (deliveryId: string) => {
    const riderId = assignRiderByDelivery[deliveryId];
    if (!riderId) {
      onNotify('Select an approved rider first.', true);
      return;
    }
    try {
      await deliveryApi.manualAssignRider(deliveryId, riderId, 'Admin manual dispatch');
      onNotify('Rider manually assigned and notified.');
      await loadDeliveryModule();
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Could not assign rider.';
      onNotify(msg, true);
    }
  };

  const handleVerifyRider = async (
    riderId: string,
    decision: 'APPROVED' | 'REJECTED' | 'SUSPENDED'
  ) => {
    try {
      await deliveryApi.verifyRiderByAdmin(
        riderId,
        decision,
        decision === 'APPROVED' ? '' : rejectReasons[riderId] || `${decision} by Admin`
      );
      onNotify(`Rider updated to ${decision}.`);
      await loadDeliveryModule();
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Could not update rider status.';
      onNotify(msg, true);
    }
  };

  const handleSaveVehicle = async (v: DeliveryVehicleConfig) => {
    try {
      await deliveryApi.updateVehicleConfigByAdmin(v.type, {
        maxWeightKg: Number(v.maxWeightKg),
        maxDimensionsCm: v.maxDimensionsCm,
        baseFare: Number(v.baseFare),
        perKmRate: Number(v.perKmRate),
        handlingCharge: Number(v.handlingCharge),
        minFare: Number(v.minFare),
        taxRate: Number(v.taxRate),
        supportedCities: v.supportedCities,
        isActive: v.isActive,
      });
      onNotify(`${v.name} tariff & capacity updated.`);
      await loadDeliveryModule();
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Could not update vehicle config.';
      onNotify(msg, true);
    }
  };

  const handleViewRiderKyc = async (riderId: string, fullName: string) => {
    try {
      const res = await apiClient.get(`/admin/riders/${riderId}/kyc-document`, {
        responseType: 'blob',
      });
      const blob = res.data as Blob;
      if (kycPreview?.url) URL.revokeObjectURL(kycPreview.url);
      setKycPreview({
        url: URL.createObjectURL(blob),
        mime: blob.type || 'application/octet-stream',
        label: `${fullName} — Rider KYC Document`,
      });
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'No uploaded KYC document found or insufficient permission.';
      onNotify(msg, true);
    }
  };

  const handleSavePricingPolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pricingConfig) return;
    try {
      const maxServiceDistanceKm = Number(
        pricingConfig.maxServiceDistanceKm ?? pricingConfig.maxDistanceKm ?? 150
      );
      await deliveryApi.updatePricingConfigByAdmin({
        ...pricingConfig,
        maxServiceDistanceKm,
        serviceableCities: citiesInput
          .split(',')
          .map((c) => c.trim())
          .filter(Boolean),
        serviceablePincodes: pincodesInput
          .split(',')
          .map((c) => c.trim())
          .filter(Boolean),
      });
      onNotify('Global delivery serviceability and pricing policy updated.');
      await loadDeliveryModule();
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Could not update pricing rules.';
      onNotify(msg, true);
    }
  };

  return (
    <div className="space-y-5">
      {/* KPI Header */}
      <div className="market-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="inline-flex items-center gap-1.5 text-xs font-bold text-orange-600">
              <Truck className="h-4 w-4" /> Delivery Partners, Bookings &amp; Tariff Control
            </p>
            <h2 className="mt-1 text-lg font-extrabold text-[var(--color-text)]">
              SWAYYSL Logistics Governance
            </h2>
          </div>
          <button
            type="button"
            onClick={loadDeliveryModule}
            className="btn-soft inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh Logistics
          </button>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-5 text-xs">
          <div className="rounded-xl bg-[var(--color-surface-soft)] p-3">
            <p className="text-[var(--color-text-muted)]">Total Bookings</p>
            <p className="mt-1 text-lg font-extrabold">{summary.total}</p>
          </div>
          <button
            type="button"
            onClick={() => {
              setStatusFilter('PENDING_ASSIGNMENT');
              setSubTab('BOOKINGS');
            }}
            className="rounded-xl bg-amber-500/10 p-3 text-left text-amber-800 transition hover:ring-1 hover:ring-amber-400 dark:text-amber-300"
          >
            <p>Needs Assignment (Queue)</p>
            <p className="mt-1 text-lg font-extrabold">{summary.pendingAssignmentCount}</p>
          </button>
          <div className="rounded-xl bg-orange-500/10 p-3 text-orange-800 dark:text-orange-300">
            <p>Active Transit</p>
            <p className="mt-1 text-lg font-extrabold">{summary.inTransitCount}</p>
          </div>
          <div className="rounded-xl bg-emerald-500/10 p-3 text-emerald-800 dark:text-emerald-300">
            <p>Delivered Revenue</p>
            <p className="mt-1 text-lg font-extrabold">
              ₹{Number(analytics?.deliveryRevenue || 0).toLocaleString('en-IN')}
            </p>
          </div>
          <div className="rounded-xl bg-sky-500/10 p-3 text-sky-800 dark:text-sky-300">
            <p>Verified / Online Riders</p>
            <p className="mt-1 text-lg font-extrabold">
              {analytics?.onlineRiders ?? 0} / {analytics?.approvedRiders ?? approvedRiders.length}
            </p>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          {(
            [
              ['BOOKINGS', `Delivery Bookings (${summary.total})`],
              ['REQUESTS', `Delivery Requests (${deliveryRequests.length})`],
              ['RIDERS', `Delivery Partners & KYC (${riders.length})`],
              ['VEHICLES', `Vehicle Fares & Capacity (${vehicles.length})`],
              ['ZONES', 'Service Zones & Rules'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setSubTab(key)}
              className={`rounded-full px-4 py-1.5 text-xs font-bold transition ${
                subTab === key ? 'btn-primary' : 'btn-soft'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="market-card p-8 text-center text-xs text-[var(--color-text-muted)]">
          Loading logistics console...
        </div>
      ) : subTab === 'BOOKINGS' ? (
        <div className="market-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold">All Delivery Bookings</h3>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1.5 text-xs"
            >
              <option value="">All Statuses</option>
              <option value="PENDING_ASSIGNMENT">PENDING_ASSIGNMENT (Manual Queue)</option>
              <option value="PAYMENT_PENDING">PAYMENT_PENDING</option>
              <option value="PAYMENT_COMPLETED">PAYMENT_COMPLETED</option>
              <option value="RIDER_ASSIGNED">RIDER_ASSIGNED</option>
              <option value="RIDER_ACCEPTED">RIDER_ACCEPTED</option>
              <option value="REACHED_PICKUP">REACHED_PICKUP</option>
              <option value="PICKED_UP">PICKED_UP</option>
              <option value="IN_TRANSIT">IN_TRANSIT</option>
              <option value="REACHED_DESTINATION">REACHED_DESTINATION</option>
              <option value="DELIVERED">DELIVERED</option>
              <option value="FAILED">FAILED</option>
              <option value="CANCELLED">CANCELLED</option>
              <option value="REFUND_PENDING">REFUND_PENDING</option>
              <option value="REFUNDED">REFUNDED</option>
            </select>
          </div>

          {deliveries.length === 0 ? (
            <p className="text-xs text-[var(--color-text-muted)]">No delivery bookings found for filter.</p>
          ) : (
            <div className="space-y-3">
              {deliveries.map((d) => {
                const riderObj = d.riderId && typeof d.riderId === 'object' ? d.riderId : null;
                return (
                  <div key={d._id} className="rounded-2xl border border-[var(--color-border)] p-4 text-xs space-y-2">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="font-extrabold">
                          {d.bookingNumber} · {d.vehicleType.replace(/_/g, ' ')} ·{' '}
                          <span className="text-orange-600">{d.status}</span>
                        </p>
                        <p className="text-[var(--color-text-muted)]">
                          {d.pickup.city} {'->'} {d.dropoff.city} ({d.quotation.distanceKm} km) · Delivery ₹
                          {d.quotation.deliveryTotal} ({d.paymentStatus})
                        </p>
                        <p className="text-[var(--color-text-muted)]">
                          Assigned Rider: {riderObj ? `${riderObj.fullName} (${riderObj.registrationNumber})` : 'Unassigned'}
                        </p>
                      </div>

                      {canWrite &&
                        ['PAYMENT_COMPLETED', 'PAYMENT_VERIFIED', 'PENDING_ASSIGNMENT', 'RIDER_ASSIGNED'].includes(d.status) && (() => {
                          const compatibleRiders = approvedRiders.filter(
                            (r) =>
                              r.vehicleType === d.vehicleType &&
                              (!d.packageSpecs?.weightKg || r.maxWeightKg >= d.packageSpecs.weightKg)
                          );
                          return (
                            <div className="flex flex-wrap items-center gap-2">
                              <select
                                value={assignRiderByDelivery[d._id] || ''}
                                onChange={(e) =>
                                  setAssignRiderByDelivery((p) => ({ ...p, [d._id]: e.target.value }))
                                }
                                className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 py-1.5 text-xs"
                              >
                                <option value="">
                                  Pick Eligible {d.vehicleType.replace(/_/g, ' ')} ({compatibleRiders.length})...
                                </option>
                                {compatibleRiders.map((r) => (
                                  <option key={r._id} value={r._id}>
                                    {r.fullName} ({r.maxWeightKg}kg · {r.city}
                                    {r.isOnline ? ' · Online' : ' · Offline'})
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                onClick={() => handleManualAssign(d._id)}
                                className="btn-primary rounded-full px-3.5 py-1.5 text-xs font-bold"
                              >
                                Assign Rider
                              </button>
                            </div>
                          );
                        })()}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : subTab === 'REQUESTS' ? (
        <div className="market-card p-5 space-y-3">
          <h3 className="text-sm font-bold">
            Customer Delivery Requests Across All 4 Methods ({deliveryRequests.length})
          </h3>
          {deliveryRequests.length === 0 ? (
            <p className="text-xs text-[var(--color-text-muted)]">No customer delivery requests found.</p>
          ) : (
            <div className="space-y-2.5 text-xs">
              {deliveryRequests.map((req) => (
                <div key={req._id} className="rounded-xl border border-[var(--color-border)] p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold">
                      Order #{req.orderReference} · {req.deliveryMethod.replace(/_/g, ' ')} (
                      {req.deliveryStatus.replace(/_/g, ' ')})
                    </span>
                    <span className="font-bold text-orange-600">
                      Delivery Charge: ₹{Number(req.deliveryCharge || 0).toLocaleString('en-IN')}
                    </span>
                  </div>
                  <p className="mt-1 text-[var(--color-text-muted)]">
                    Buyer: {typeof req.buyerId === 'object' ? req.buyerId?.name : 'Buyer'} · Seller:{' '}
                    {typeof req.sellerId === 'object' ? req.sellerId?.name : 'Seller'} · Speed:{' '}
                    {req.deliverySpeed || 'STANDARD'}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : subTab === 'RIDERS' ? (
        <div className="market-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold">Registered Delivery Partners</h3>
            <select
              value={riderFilter}
              onChange={(e) => setRiderFilter(e.target.value)}
              className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1.5 text-xs"
            >
              <option value="">All Rider Statuses</option>
              <option value="PENDING">PENDING</option>
              <option value="UNDER_REVIEW">UNDER_REVIEW</option>
              <option value="APPROVED">APPROVED</option>
              <option value="REJECTED">REJECTED</option>
              <option value="SUSPENDED">SUSPENDED</option>
            </select>
          </div>

          {riders.length === 0 ? (
            <p className="text-xs text-[var(--color-text-muted)]">No delivery partners match filter.</p>
          ) : (
            <div className="space-y-3">
              {riders.map((r) => (
                <div key={r._id} className="rounded-2xl border border-[var(--color-border)] p-4 text-xs space-y-2">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="flex items-center gap-1.5 font-extrabold">
                          <UserCheck className="h-4 w-4 text-orange-600" />
                          {r.fullName} ({r.registrationNumber}) ·{' '}
                          <span className="text-orange-600">{r.verificationStatus}</span>
                        </p>
                        {(r.isPreRegistrationRequest || !r.userId) && (
                          <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-bold text-amber-800">
                            Pre-Registration Request (Creates Account on Approve)
                          </span>
                        )}
                      </div>
                      <p className="text-[var(--color-text-muted)]">
                        {r.email} · {r.phone}
                      </p>
                      <p className="text-[var(--color-text-muted)]">
                        {r.vehicleType.replace(/_/g, ' ')} · Max {r.maxWeightKg} kg · Zones:{' '}
                        {(r.serviceZones || [r.city]).join(', ')} · {r.isOnline ? 'Online' : 'Offline'}
                      </p>
                      {(r.documents || []).length > 0 && (
                        <div className="mt-1 flex flex-wrap items-center gap-2">
                          <p className="text-[11px] text-emerald-700">
                            Docs:{' '}
                            {(r.documents || [])
                              .map((doc) => `${doc.documentType} ****${doc.documentLast4 || ''}`)
                              .join(', ')}
                          </p>
                          <button
                            type="button"
                            onClick={() => handleViewRiderKyc(r._id, r.fullName)}
                            className="inline-flex items-center gap-1 rounded-full border border-emerald-300 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100"
                          >
                            <Eye className="h-3 w-3" /> View KYC File
                          </button>
                        </div>
                      )}
                    </div>

                    {canWrite && (
                      <div className="flex flex-wrap items-center gap-2">
                        {r.verificationStatus !== 'APPROVED' && (
                          <button
                            type="button"
                            onClick={() => handleVerifyRider(r._id, 'APPROVED')}
                            className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white"
                          >
                            <BadgeCheck className="h-3.5 w-3.5" />{' '}
                            {!r.userId ? 'Approve & Register' : 'Approve'}
                          </button>
                        )}
                        <input
                          value={rejectReasons[r._id] || ''}
                          onChange={(e) =>
                            setRejectReasons((p) => ({ ...p, [r._id]: e.target.value }))
                          }
                          placeholder="Rejection / Suspend reason"
                          className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 py-1 text-xs"
                        />
                        {r.verificationStatus !== 'REJECTED' && (
                          <button
                            type="button"
                            onClick={() => handleVerifyRider(r._id, 'REJECTED')}
                            className="inline-flex items-center gap-1 rounded-full border border-red-200 px-3 py-1.5 text-xs font-bold text-red-600"
                          >
                            <XCircle className="h-3.5 w-3.5" /> Reject
                          </button>
                        )}
                        {r.verificationStatus === 'APPROVED' && (
                          <button
                            type="button"
                            onClick={() => handleVerifyRider(r._id, 'SUSPENDED')}
                            className="inline-flex items-center gap-1 rounded-full border border-amber-300 px-3 py-1.5 text-xs font-bold text-amber-700"
                          >
                            <ShieldAlert className="h-3.5 w-3.5" /> Suspend
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : subTab === 'VEHICLES' ? (
        <div className="grid gap-4 md:grid-cols-2">
          {vehicles.map((v, idx) => (
            <div key={v.type} className="market-card p-5 text-xs space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-sm font-extrabold">{v.name}</p>
                <label className="inline-flex items-center gap-1.5 font-semibold">
                  <input
                    type="checkbox"
                    checked={v.isActive}
                    disabled={!canWrite}
                    onChange={(e) =>
                      setVehicles((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, isActive: e.target.checked } : item))
                      )
                    }
                    className="accent-orange-600"
                  />
                  Active
                </label>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <label>
                  Base Fare (₹)
                  <input
                    type="number"
                    disabled={!canWrite}
                    value={v.baseFare}
                    onChange={(e) =>
                      setVehicles((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, baseFare: Number(e.target.value) } : item
                        )
                      )
                    }
                    className="mt-1 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 py-1.5"
                  />
                </label>
                <label>
                  Per KM (₹)
                  <input
                    type="number"
                    disabled={!canWrite}
                    value={v.perKmRate}
                    onChange={(e) =>
                      setVehicles((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, perKmRate: Number(e.target.value) } : item
                        )
                      )
                    }
                    className="mt-1 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 py-1.5"
                  />
                </label>
                <label>
                  Handling (₹)
                  <input
                    type="number"
                    disabled={!canWrite}
                    value={v.handlingCharge}
                    onChange={(e) =>
                      setVehicles((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, handlingCharge: Number(e.target.value) } : item
                        )
                      )
                    }
                    className="mt-1 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 py-1.5"
                  />
                </label>
                <label>
                  Max Weight (kg)
                  <input
                    type="number"
                    disabled={!canWrite}
                    value={v.maxWeightKg}
                    onChange={(e) =>
                      setVehicles((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, maxWeightKg: Number(e.target.value) } : item
                        )
                      )
                    }
                    className="mt-1 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 py-1.5"
                  />
                </label>
                <label>
                  Min Fare (₹)
                  <input
                    type="number"
                    disabled={!canWrite}
                    value={v.minFare}
                    onChange={(e) =>
                      setVehicles((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, minFare: Number(e.target.value) } : item
                        )
                      )
                    }
                    className="mt-1 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 py-1.5"
                  />
                </label>
                <label>
                  Tax Rate (0.05 = 5%)
                  <input
                    type="number"
                    step="0.01"
                    disabled={!canWrite}
                    value={v.taxRate}
                    onChange={(e) =>
                      setVehicles((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, taxRate: Number(e.target.value) } : item
                        )
                      )
                    }
                    className="mt-1 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 py-1.5"
                  />
                </label>
              </div>
              {canWrite && (
                <button
                  type="button"
                  onClick={() => handleSaveVehicle(v)}
                  className="btn-primary inline-flex items-center gap-1 rounded-full px-4 py-1.5 font-bold"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" /> Save {v.name}
                </button>
              )}
            </div>
          ))}
        </div>
      ) : (
        pricingConfig && (
          <form onSubmit={handleSavePricingPolicy} className="market-card p-5 text-xs space-y-4">
            <h3 className="flex items-center gap-1.5 text-sm font-bold">
              <MapPin className="h-4 w-4 text-orange-600" /> Serviceable Delivery Zones &amp; Policies
            </h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block">
                Serviceable Cities (comma-separated)
                <input
                  disabled={!canWrite}
                  value={citiesInput}
                  onChange={(e) => setCitiesInput(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2"
                />
              </label>
              <label className="block">
                Serviceable PIN Codes (optional comma-separated whitelist)
                <input
                  disabled={!canWrite}
                  value={pincodesInput}
                  onChange={(e) => setPincodesInput(e.target.value)}
                  placeholder="Leave empty for all PINs inside serviceable cities"
                  className="mt-1 w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2"
                />
              </label>
              <label className="block">
                Max Delivery Distance (km)
                <input
                  type="number"
                  disabled={!canWrite}
                  value={pricingConfig.maxServiceDistanceKm ?? pricingConfig.maxDistanceKm ?? 150}
                  onChange={(e) =>
                    setPricingConfig((p) =>
                      p
                        ? {
                            ...p,
                            maxServiceDistanceKm: Number(e.target.value),
                            maxDistanceKm: Number(e.target.value),
                          }
                        : p
                    )
                  }
                  className="mt-1 w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2"
                />
              </label>
              <label className="block">
                Rider Search Radius (km)
                <input
                  type="number"
                  disabled={!canWrite}
                  value={pricingConfig.riderSearchRadiusKm}
                  onChange={(e) =>
                    setPricingConfig((p) =>
                      p ? { ...p, riderSearchRadiusKm: Number(e.target.value) } : p
                    )
                  }
                  className="mt-1 w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2"
                />
              </label>
              <label className="block">
                Rider Accept Timeout (seconds)
                <input
                  type="number"
                  disabled={!canWrite}
                  value={pricingConfig.riderAssignmentTimeoutSeconds}
                  onChange={(e) =>
                    setPricingConfig((p) =>
                      p ? { ...p, riderAssignmentTimeoutSeconds: Number(e.target.value) } : p
                    )
                  }
                  className="mt-1 w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2"
                />
              </label>
              <label className="block">
                Platform Delivery Commission Rate (0.15 = 15%)
                <input
                  type="number"
                  step="0.01"
                  disabled={!canWrite}
                  value={pricingConfig.platformDeliveryFeeRate}
                  onChange={(e) =>
                    setPricingConfig((p) =>
                      p ? { ...p, platformDeliveryFeeRate: Number(e.target.value) } : p
                    )
                  }
                  className="mt-1 w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2"
                />
              </label>
            </div>
            <div className="flex flex-wrap gap-4 pt-1">
              <label className="inline-flex items-center gap-2 font-semibold">
                <input
                  type="checkbox"
                  disabled={!canWrite}
                  checked={pricingConfig.enforceServiceableZones}
                  onChange={(e) =>
                    setPricingConfig((p) =>
                      p ? { ...p, enforceServiceableZones: e.target.checked } : p
                    )
                  }
                  className="accent-orange-600"
                />
                Enforce Serviceable Zone Checks
              </label>
              <label className="inline-flex items-center gap-2 font-semibold">
                <input
                  type="checkbox"
                  disabled={!canWrite}
                  checked={pricingConfig.allowCodDelivery}
                  onChange={(e) =>
                    setPricingConfig((p) =>
                      p ? { ...p, allowCodDelivery: e.target.checked } : p
                    )
                  }
                  className="accent-orange-600"
                />
                Allow COD Delivery Booking
              </label>
            </div>
            {canWrite && (
              <button type="submit" className="btn-primary rounded-full px-5 py-2 font-bold">
                Save Delivery Zones &amp; Policies
              </button>
            )}
          </form>
        )
      )}

      {kycPreview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="market-card w-full max-w-2xl space-y-3 p-5">
            <div className="flex items-center justify-between border-b border-[var(--color-border)] pb-2">
              <h3 className="text-sm font-extrabold">{kycPreview.label}</h3>
              <button
                type="button"
                onClick={() => {
                  URL.revokeObjectURL(kycPreview.url);
                  setKycPreview(null);
                }}
                className="rounded-lg p-1 text-[var(--color-text-muted)] hover:bg-[var(--color-surface-soft)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {kycPreview.mime.startsWith('image/') ? (
              <img
                src={kycPreview.url}
                alt={kycPreview.label}
                className="max-h-[65vh] w-full rounded-xl object-contain"
              />
            ) : (
              <iframe
                src={kycPreview.url}
                title={kycPreview.label}
                className="h-[65vh] w-full rounded-xl border border-[var(--color-border)]"
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
