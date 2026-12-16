import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BadgeCheck,
  ChevronLeft,
  ChevronRight,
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
import { clearFrontendApiCache } from '../../api/axiosInstance';
import { deliveryApi } from '../../api/delivery.api';
import { useAuth } from '../../context/AuthContext';
import { useSellerSocket } from '../../context/SellerSocketContext';
import { SkeletonBlock } from '../../components/common/SkeletonLoader';
import { usePageMeta } from '../../utils/usePageMeta';
import type {
  AlternativeVehicleSuggestion,
  DeliveryBookingItem,
  DeliveryRequestItem,
  DeliveryVehicleType,
  EligibleRiderSummary,
  OrderItem,
  SellerDeliveryDashboardCounts,
  SellerDeliveryDashboardResponse,
  SellerDeliveryTab,
} from '../../types/seller.types';

const PAGE_LIMIT = 12;
const SELLER_DEL_DASH_SNAP_PREFIX = 'swayysl_seller_del_dash_v1_';

const EMPTY_COUNTS: SellerDeliveryDashboardCounts = {
  awaitingAssignment: 0,
  activeDeliveries: 0,
  pickupOtpPending: 0,
  pendingRequests: 0,
  awaitingCustomerMethod: 0,
  completedDeliveries: 0,
  completedDeliveredSuccess: 0,
};

function readDeliveryDashSnapshot(userId?: string): SellerDeliveryDashboardResponse | null {
  if (typeof window === 'undefined' || !userId) return null;
  try {
    const raw = window.sessionStorage.getItem(`${SELLER_DEL_DASH_SNAP_PREFIX}${userId}`);
    return raw ? (JSON.parse(raw) as SellerDeliveryDashboardResponse) : null;
  } catch {
    return null;
  }
}

function writeDeliveryDashSnapshot(userId: string | undefined, data: SellerDeliveryDashboardResponse) {
  if (typeof window === 'undefined' || !userId) return;
  try {
    window.sessionStorage.setItem(`${SELLER_DEL_DASH_SNAP_PREFIX}${userId}`, JSON.stringify(data));
  } catch {
    // Ignore storage quota issues
  }
}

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

  const { user } = useAuth();
  const { onLogisticsDeliveryUpdated } = useSellerSocket();
  const initialSnapshot = useMemo(() => readDeliveryDashSnapshot(user?.id), [user?.id]);

  const [tab, setTab] = useState<SellerDeliveryTab>('AWAITING_ASSIGNMENT');
  const [pageByTab, setPageByTab] = useState<Record<SellerDeliveryTab, number>>({
    AWAITING_ASSIGNMENT: 1,
    ACTIVE: 1,
    REQUESTS: 1,
    AWAITING_CUSTOMER: 1,
    COMPLETED: 1,
  });

  const [counts, setCounts] = useState<SellerDeliveryDashboardCounts>(
    () => initialSnapshot?.counts || EMPTY_COUNTS
  );
  const [pagination, setPagination] = useState(
    () =>
      initialSnapshot?.pagination || {
        page: 1,
        limit: PAGE_LIMIT,
        total: 0,
        totalPages: 1,
        hasNext: false,
        hasPrev: false,
      }
  );
  const [awaitingRequestItems, setAwaitingRequestItems] = useState<DeliveryRequestItem[]>(
    () => initialSnapshot?.awaitingRequestItems || []
  );
  const [awaitingBookingItems, setAwaitingBookingItems] = useState<DeliveryBookingItem[]>(
    () => initialSnapshot?.awaitingBookingItems || []
  );
  const [deliveries, setDeliveries] = useState<DeliveryBookingItem[]>(
    () => initialSnapshot?.deliveries || []
  );
  const [deliveryRequests, setDeliveryRequests] = useState<DeliveryRequestItem[]>(
    () => initialSnapshot?.deliveryRequests || []
  );
  const [awaitingOrders, setAwaitingOrders] = useState<OrderItem[]>(
    () => initialSnapshot?.awaitingOrders || []
  );

  const [loading, setLoading] = useState(() => !initialSnapshot);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  const tabCacheRef = useRef<Map<string, SellerDeliveryDashboardResponse>>(new Map());
  const inflightTabRef = useRef<Map<string, Promise<SellerDeliveryDashboardResponse>>>(new Map());
  const activeTabRef = useRef<{ tab: SellerDeliveryTab; page: number }>({
    tab: 'AWAITING_ASSIGNMENT',
    page: 1,
  });
  activeTabRef.current = { tab, page: pageByTab[tab] };

  useEffect(() => {
    if (initialSnapshot) {
      tabCacheRef.current.set(
        `${initialSnapshot.tab}:${initialSnapshot.pagination?.page || 1}`,
        initialSnapshot
      );
    }
  }, [initialSnapshot]);

  const [feeInputs, setFeeInputs] = useState<Record<string, string>>({});
  const [etaDaysInputs, setEtaDaysInputs] = useState<Record<string, string>>({});
  const [counterForms, setCounterForms] = useState<
    Record<string, { meetingLocation: string; proposedDate: string; proposedTime: string }>
  >({});
  const [otpInputs, setOtpInputs] = useState<Record<string, string>>({});
  const [rejectInputs, setRejectInputs] = useState<Record<string, string>>({});
  const [sellerRejectReasons, setSellerRejectReasons] = useState<Record<string, string>>({});
  const [proposeNotes, setProposeNotes] = useState<Record<string, string>>({});
  const [eligibleRidersMap, setEligibleRidersMap] = useState<
    Record<
      string,
      {
        loading?: boolean;
        eligibleRiders: EligibleRiderSummary[];
        compatibleAlternativeVehicles: AlternativeVehicleSuggestion[];
      }
    >
  >({});
  const [selectedRiderByDelivery, setSelectedRiderByDelivery] = useState<
    Record<string, EligibleRiderSummary | null>
  >({});
  const [eligibleRidersByRequest, setEligibleRidersByRequest] = useState<
    Record<
      string,
      {
        loading?: boolean;
        eligibleRiders: EligibleRiderSummary[];
        compatibleAlternativeVehicles: AlternativeVehicleSuggestion[];
      }
    >
  >({});
  const [selectedRiderByRequest, setSelectedRiderByRequest] = useState<
    Record<string, EligibleRiderSummary | null>
  >({});
  const [sellerPickupOtpInputs, setSellerPickupOtpInputs] = useState<Record<string, string>>({});
  const [busyReqId, setBusyReqId] = useState('');

  const applyDashboardPayload = useCallback(
    (payload: SellerDeliveryDashboardResponse) => {
      setCounts(payload.counts || EMPTY_COUNTS);
      if (payload.pagination) {
        setPagination(payload.pagination);
      }
      if (payload.tab === 'AWAITING_ASSIGNMENT') {
        setAwaitingRequestItems(payload.awaitingRequestItems || []);
        setAwaitingBookingItems(payload.awaitingBookingItems || []);
      } else if (payload.tab === 'ACTIVE' || payload.tab === 'COMPLETED') {
        setDeliveries(payload.deliveries || []);
      } else if (payload.tab === 'REQUESTS') {
        setDeliveryRequests(payload.deliveryRequests || []);
      } else if (payload.tab === 'AWAITING_CUSTOMER') {
        setAwaitingOrders(payload.awaitingOrders || []);
      }
      if (payload.tab === 'AWAITING_ASSIGNMENT' && (payload.pagination?.page || 1) === 1) {
        writeDeliveryDashSnapshot(user?.id, payload);
      }
    },
    [user?.id]
  );

  const fetchTabSlice = useCallback(
    async (
      targetTab: SellerDeliveryTab,
      targetPage: number,
      forceRefresh = false
    ): Promise<SellerDeliveryDashboardResponse> => {
      const cacheKey = `${targetTab}:${targetPage}`;
      if (!forceRefresh) {
        const memHit = tabCacheRef.current.get(cacheKey);
        if (memHit) return memHit;
      }

      const existingInflight = !forceRefresh ? inflightTabRef.current.get(cacheKey) : undefined;
      if (existingInflight) return existingInflight;

      const reqPromise = deliveryApi
        .getSellerDeliveryDashboard({ tab: targetTab, page: targetPage, limit: PAGE_LIMIT })
        .then((res) => {
          const payload = res.data.data;
          tabCacheRef.current.set(cacheKey, payload);
          return payload;
        })
        .finally(() => {
          inflightTabRef.current.delete(cacheKey);
        });

      inflightTabRef.current.set(cacheKey, reqPromise);
      return reqPromise;
    },
    []
  );

  const prefetchTab = useCallback(
    (targetTab: SellerDeliveryTab) => {
      const targetPage = pageByTab[targetTab] || 1;
      const cacheKey = `${targetTab}:${targetPage}`;
      if (tabCacheRef.current.has(cacheKey) || inflightTabRef.current.has(cacheKey)) return;
      void fetchTabSlice(targetTab, targetPage, false).catch(() => {});
    },
    [fetchTabSlice, pageByTab]
  );

  const loadData = useCallback(
    async (opts?: {
      targetTab?: SellerDeliveryTab;
      targetPage?: number;
      background?: boolean;
      forceRefresh?: boolean;
    }) => {
      const targetTab = opts?.targetTab || activeTabRef.current.tab;
      const targetPage = opts?.targetPage || activeTabRef.current.page;
      const cacheKey = `${targetTab}:${targetPage}`;

      if (opts?.forceRefresh) {
        clearFrontendApiCache('/delivery/seller/dashboard');
        tabCacheRef.current.clear();
      }

      const hasCached = !opts?.forceRefresh && tabCacheRef.current.has(cacheKey);
      if (hasCached) {
        applyDashboardPayload(tabCacheRef.current.get(cacheKey)!);
        setLoading(false);
        if (!opts?.background) return;
      } else if (opts?.background) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }

      setError('');
      try {
        const payload = await fetchTabSlice(targetTab, targetPage, Boolean(opts?.forceRefresh));
        if (
          activeTabRef.current.tab === targetTab &&
          activeTabRef.current.page === targetPage
        ) {
          applyDashboardPayload(payload);
        }
      } catch (err: unknown) {
        const msg =
          (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
          'Could not load seller deliveries.';
        if (!hasCached) setError(msg);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [applyDashboardPayload, fetchTabSlice]
  );

  const handleAcceptRequest = async (req: DeliveryRequestItem, useCounter = false) => {
    setBusyReqId(req._id);
    setFeedback('');
    try {
      const counter = counterForms[req._id];
      const payload =
        req.deliveryMethod === 'SELLER_DELIVERY'
          ? {
              deliveryCharge: Number(feeInputs[req._id] ?? req.deliveryCharge ?? 0),
              estimatedDays: Number(etaDaysInputs[req._id] || 3),
            }
          : req.deliveryMethod === 'MUTUAL_ARRANGEMENT' && useCounter && counter
            ? {
                meetingLocation: counter.meetingLocation || req.mutualArrangement?.meetingLocation,
                proposedDate: counter.proposedDate || req.mutualArrangement?.proposedDate,
                proposedTime: counter.proposedTime || req.mutualArrangement?.proposedTime,
              }
            : {};
      await deliveryApi.acceptDeliveryRequest(req._id, payload);
      setFeedback(`Updated delivery request #${req.orderReference}.`);
      await loadData({ background: true, forceRefresh: true });
    } catch (err: unknown) {
      setError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
          'Could not accept delivery request.'
      );
    } finally {
      setBusyReqId('');
    }
  };

  const handleRejectRequest = async (req: DeliveryRequestItem) => {
    const reason = (rejectInputs[req._id] || 'Unavailable for selected delivery method').trim();
    setBusyReqId(req._id);
    try {
      await deliveryApi.rejectDeliveryRequest(req._id, reason);
      setFeedback(`Declined delivery request #${req.orderReference}.`);
      await loadData({ background: true, forceRefresh: true });
    } catch (err: unknown) {
      setError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
          'Could not reject delivery request.'
      );
    } finally {
      setBusyReqId('');
    }
  };

  const handleVerifyHandoverOtp = async (req: DeliveryRequestItem) => {
    const otp = (otpInputs[req._id] || '').trim();
    if (!/^[0-9]{6}$/.test(otp)) {
      setError('Enter the 6-digit handover OTP shown by the buyer.');
      return;
    }
    setBusyReqId(req._id);
    try {
      await deliveryApi.verifyHandoverOtp(req._id, otp);
      setFeedback(`Handover verified for #${req.orderReference}! Order marked Delivered.`);
      await loadData({ background: true, forceRefresh: true });
    } catch (err: unknown) {
      setError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
          'Invalid handover OTP.'
      );
    } finally {
      setBusyReqId('');
    }
  };

  const handleMarkReadyForPickup = async (deliveryId: string) => {
    setBusyReqId(deliveryId);
    setError('');
    setFeedback('');
    try {
      await deliveryApi.markSellerReadyForPickup(deliveryId, 'Product packed and ready for rider pickup');
      setFeedback('Marked Ready for Pickup! Assigned rider and customer have been notified.');
      await loadData({ background: true, forceRefresh: true });
    } catch (err: unknown) {
      setError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
          'Could not mark Ready for Pickup.'
      );
    } finally {
      setBusyReqId('');
    }
  };

  const handleSellerConfirmPickupOtp = async (deliveryId: string) => {
    const otp = (sellerPickupOtpInputs[deliveryId] || '').trim();
    if (!/^[0-9]{6}$/.test(otp)) {
      setError('Enter the 6-digit Pickup OTP to confirm handover.');
      return;
    }
    setBusyReqId(deliveryId);
    setError('');
    setFeedback('');
    try {
      await deliveryApi.sellerConfirmPickupOtp(deliveryId, { otp });
      setFeedback('Pickup OTP verified! Parcel marked PICKED_UP and in transit.');
      setSellerPickupOtpInputs((prev) => ({ ...prev, [deliveryId]: '' }));
      await loadData({ background: true, forceRefresh: true });
    } catch (err: unknown) {
      setError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
          'Could not verify pickup OTP.'
      );
    } finally {
      setBusyReqId('');
    }
  };

  const handleSellerAcceptDelivery = async (deliveryId: string) => {
    setBusyReqId(deliveryId);
    setError('');
    setFeedback('');
    try {
      await deliveryApi.sellerAcceptDelivery(deliveryId);
      setFeedback('Delivery request accepted! Select an eligible verified Delivery Boy below.');
      await Promise.all([
        loadData({ background: true, forceRefresh: true }),
        handleLoadEligibleRiders(deliveryId),
      ]);
    } catch (err: unknown) {
      setError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
          'Could not accept delivery request.'
      );
    } finally {
      setBusyReqId('');
    }
  };

  const handleSellerRejectDelivery = async (deliveryId: string) => {
    const reason = (sellerRejectReasons[deliveryId] || '').trim();
    if (reason.length < 3) {
      setError('Enter a mandatory reason (at least 3 characters) before declining.');
      return;
    }
    setBusyReqId(deliveryId);
    setError('');
    setFeedback('');
    try {
      await deliveryApi.sellerRejectDelivery(deliveryId, reason);
      setFeedback('Delivery request declined and customer notified.');
      await loadData({ background: true, forceRefresh: true });
    } catch (err: unknown) {
      setError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
          'Could not decline delivery request.'
      );
    } finally {
      setBusyReqId('');
    }
  };

  const handleLoadEligibleRiders = async (deliveryId: string) => {
    setEligibleRidersMap((prev) => ({
      ...prev,
      [deliveryId]: { ...(prev[deliveryId] || { eligibleRiders: [], compatibleAlternativeVehicles: [] }), loading: true },
    }));
    try {
      const res = await deliveryApi.getEligibleRidersForDelivery(deliveryId);
      const d = res.data.data;
      setEligibleRidersMap((prev) => ({
        ...prev,
        [deliveryId]: {
          loading: false,
          eligibleRiders: d.eligibleRiders || [],
          compatibleAlternativeVehicles: d.compatibleAlternativeVehicles || [],
        },
      }));
    } catch (err: unknown) {
      setEligibleRidersMap((prev) => ({
        ...prev,
        [deliveryId]: { eligibleRiders: [], compatibleAlternativeVehicles: [], loading: false },
      }));
      setError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
          'Could not load eligible delivery boys.'
      );
    }
  };

  const handleConfirmAssignRider = async (deliveryId: string, rider: EligibleRiderSummary) => {
    setBusyReqId(deliveryId);
    setError('');
    setFeedback('');
    try {
      await deliveryApi.sellerAssignRider(deliveryId, {
        riderId: rider._id,
        reason: `Assigned to verified partner ${rider.fullName}`,
      });
      setSelectedRiderByDelivery((prev) => ({ ...prev, [deliveryId]: null }));
      setFeedback(`Assigned ${rider.fullName} (${rider.registrationNumber})! Delivery Boy notified.`);
      await loadData({ background: true, forceRefresh: true });
    } catch (err: unknown) {
      setError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
          'Could not assign delivery boy.'
      );
    } finally {
      setBusyReqId('');
    }
  };

  const handleLoadEligibleRidersForRequest = async (requestId: string) => {
    setEligibleRidersByRequest((prev) => ({
      ...prev,
      [requestId]: {
        ...(prev[requestId] || { eligibleRiders: [], compatibleAlternativeVehicles: [] }),
        loading: true,
      },
    }));
    setError('');
    try {
      const res = await deliveryApi.getEligibleRidersForRequest(requestId);
      const d = res.data.data;
      setEligibleRidersByRequest((prev) => ({
        ...prev,
        [requestId]: {
          loading: false,
          eligibleRiders: d.eligibleRiders || [],
          compatibleAlternativeVehicles: d.compatibleAlternativeVehicles || [],
        },
      }));
    } catch (err: unknown) {
      setEligibleRidersByRequest((prev) => ({
        ...prev,
        [requestId]: { eligibleRiders: [], compatibleAlternativeVehicles: [], loading: false },
      }));
      setError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
          'Could not load eligible delivery boys for this request.'
      );
    }
  };

  const handleConfirmAssignRiderForRequest = async (
    requestId: string,
    rider: EligibleRiderSummary
  ) => {
    setBusyReqId(requestId);
    setError('');
    setFeedback('');
    try {
      await deliveryApi.assignRiderToRequest(requestId, {
        riderId: rider._id,
        reason: `Assigned by Seller to ${rider.fullName}`,
      });
      setSelectedRiderByRequest((prev) => ({ ...prev, [requestId]: null }));
      setFeedback(
        `Assigned ${rider.fullName} (${rider.registrationNumber})! Waiting for Delivery Boy Acceptance.`
      );
      await loadData({ background: true, forceRefresh: true });
    } catch (err: unknown) {
      setError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
          'Could not assign delivery boy to this request.'
      );
    } finally {
      setBusyReqId('');
    }
  };

  const handleProposeAlternativeVehicle = async (
    deliveryId: string,
    alternativeVehicleType: DeliveryVehicleType
  ) => {
    setBusyReqId(deliveryId);
    setError('');
    setFeedback('');
    try {
      await deliveryApi.proposeAlternativeVehicle(deliveryId, {
        alternativeVehicleType,
        note: proposeNotes[deliveryId] || `Requested vehicle unavailable nearby; proposing ${alternativeVehicleType.replace(/_/g, ' ')}`,
      });
      setFeedback('Alternative vehicle proposal sent to customer for approval.');
      await loadData({ background: true, forceRefresh: true });
    } catch (err: unknown) {
      setError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
          'Could not propose alternative vehicle.'
      );
    } finally {
      setBusyReqId('');
    }
  };

  const handleSelectTab = useCallback(
    (nextTab: SellerDeliveryTab) => {
      setTab(nextTab);
      const nextPage = pageByTab[nextTab] || 1;
      void loadData({ targetTab: nextTab, targetPage: nextPage, background: false });
    },
    [loadData, pageByTab]
  );

  const handlePageChange = useCallback(
    (nextPage: number) => {
      const clamped = Math.max(1, Math.min(pagination.totalPages || 1, nextPage));
      setPageByTab((prev) => ({ ...prev, [tab]: clamped }));
      void loadData({ targetTab: tab, targetPage: clamped, background: false });
    },
    [loadData, pagination.totalPages, tab]
  );

  useEffect(() => {
    void loadData({
      targetTab: 'AWAITING_ASSIGNMENT',
      targetPage: 1,
      background: Boolean(initialSnapshot),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  useEffect(() => {
    let timer: number | null = null;
    const unsub = onLogisticsDeliveryUpdated((ev) => {
      if (
        (ev.eventType === 'delivery:location' || ev.eventType === 'delivery:location-updated') &&
        ev.deliveryId
      ) {
        const patchLocation = (d: DeliveryBookingItem) =>
          d._id === ev.deliveryId
            ? {
                ...d,
                liveLocation: ev.liveLocation || d.liveLocation,
                estimatedArrivalAt: ev.estimatedArrivalAt ?? d.estimatedArrivalAt,
              }
            : d;
        setDeliveries((prev) => prev.map(patchLocation));
        setAwaitingBookingItems((prev) => prev.map(patchLocation));
        return;
      }
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        void loadData({ background: true, forceRefresh: true });
      }, 120);
    });
    return () => {
      if (timer) window.clearTimeout(timer);
      unsub();
    };
  }, [loadData, onLogisticsDeliveryUpdated]);

  const awaitingAssignmentCount = counts.awaitingAssignment;
  const activeCount = counts.activeDeliveries;
  const pickupOtpPendingCount = counts.pickupOtpPending;
  const pendingConfirmRequests = deliveryRequests;
  const awaitingCustomerCount = counts.awaitingCustomerMethod;
  const completedCount = counts.completedDeliveries;
  const completedDeliveredSuccessCount = counts.completedDeliveredSuccess;
  const visibleDeliveries = deliveries;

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
            disabled={refreshing}
            onClick={() => void loadData({ background: true, forceRefresh: true })}
            className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />{' '}
            {refreshing ? 'Syncing...' : 'Refresh'}
          </button>
        </div>

        {/* Summary KPI Strip */}
        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="rounded-2xl border border-orange-200 bg-orange-50/70 p-3.5">
            <p className="text-[11px] font-semibold text-orange-700">Awaiting Rider Assignment</p>
            <p className="mt-1 text-xl font-extrabold text-orange-950">{awaitingAssignmentCount}</p>
          </div>
          <div className="rounded-2xl border border-slate-100 bg-slate-50 p-3.5">
            <p className="text-[11px] font-semibold text-slate-500">Active Pickups &amp; Transit</p>
            <p className="mt-1 text-xl font-extrabold text-slate-900">{activeCount}</p>
          </div>
          <div className="rounded-2xl border border-amber-100 bg-amber-50/70 p-3.5">
            <p className="text-[11px] font-semibold text-amber-700">Pickup OTP Pending</p>
            <p className="mt-1 text-xl font-extrabold text-amber-900">{pickupOtpPendingCount}</p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-3.5">
            <p className="text-[11px] font-semibold text-slate-500">Awaiting Customer Method</p>
            <p className="mt-1 text-xl font-extrabold text-slate-900">{awaitingCustomerCount}</p>
          </div>
          <div className="rounded-2xl border border-emerald-100 bg-emerald-50/70 p-3.5">
            <p className="text-[11px] font-semibold text-emerald-700">Completed Deliveries</p>
            <p className="mt-1 text-xl font-extrabold text-emerald-900">
              {completedDeliveredSuccessCount}
            </p>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            ['AWAITING_ASSIGNMENT', `Awaiting Rider Assignment (${awaitingAssignmentCount})`],
            ['ACTIVE', `Active Riders & Pickups (${activeCount})`],
            ['REQUESTS', `Delivery & Pickup Confirmations (${counts.pendingRequests})`],
            ['AWAITING_CUSTOMER', `Confirmed / Awaiting Method (${awaitingCustomerCount})`],
            ['COMPLETED', `Completed & Closed (${completedCount})`],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => handleSelectTab(key)}
            onMouseEnter={() => prefetchTab(key)}
            onFocus={() => prefetchTab(key)}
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

      {feedback && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-xs font-semibold text-emerald-800">
          {feedback}
        </div>
      )}

      {error && (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-xs font-semibold text-red-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="space-y-4">
          {[0, 1, 2].map((idx) => (
            <div key={idx} className="rounded-3xl border border-slate-200 bg-white p-5 space-y-4">
              <div className="flex items-center justify-between gap-4 border-b border-slate-100 pb-3">
                <div className="flex items-center gap-3">
                  <SkeletonBlock className="h-14 w-14 rounded-2xl" />
                  <div className="space-y-2">
                    <SkeletonBlock className="h-4 w-44" />
                    <SkeletonBlock className="h-3 w-64" />
                  </div>
                </div>
                <SkeletonBlock className="h-6 w-28 rounded-full" />
              </div>
              <div className="grid gap-3 md:grid-cols-3">
                <SkeletonBlock className="h-16 w-full rounded-2xl" />
                <SkeletonBlock className="h-16 w-full rounded-2xl" />
                <SkeletonBlock className="h-16 w-full rounded-2xl" />
              </div>
            </div>
          ))}
        </div>
      ) : tab === 'AWAITING_ASSIGNMENT' ? (
        awaitingAssignmentCount === 0 ? (
          <div className="rounded-3xl border border-slate-200 bg-white p-10 text-center text-xs text-slate-500">
            No customer delivery requests awaiting rider assignment right now.
          </div>
        ) : (
          <div className="space-y-4">
            {awaitingRequestItems.map((req) => {
              const listingObj = typeof req.listingId === 'object' ? req.listingId : null;
              const productImg = listingObj?.images?.[0]?.url || '';
              const buyerName = typeof req.buyerId === 'object' ? req.buyerId?.name : req.deliveryAddress?.fullName;
              const buyerContact = req.buyerContactMasked || req.deliveryAddress?.phone || 'Protected';
              const reqVehicle = (
                req.approvedVehicle ||
                req.preferredVehicle ||
                req.vehicleCategory ||
                req.vehicleType ||
                ''
              ).replace(/_/g, ' ');
              const riderInfo = eligibleRidersByRequest[req._id];
              const pickedRider = selectedRiderByRequest[req._id];
              return (
                <div
                  key={req._id}
                  className="rounded-3xl border border-orange-200 bg-white p-5 shadow-xs space-y-4 text-xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
                    <div className="flex items-start gap-3">
                      {productImg ? (
                        <img
                          src={productImg}
                          alt={listingObj?.title || 'Product'}
                          className="h-14 w-14 rounded-2xl border border-slate-200 object-cover"
                        />
                      ) : (
                        <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-slate-200 bg-slate-100 text-slate-400">
                          <ShoppingBag className="h-6 w-6" />
                        </div>
                      )}
                      <div>
                        <p className="text-sm font-extrabold text-slate-900">
                          {listingObj?.title || 'Marketplace Listing'}
                        </p>
                        <p className="text-slate-600">
                          Order #{req.orderReference} · {req.deliveryMethod.replace(/_/g, ' ')}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Requested: {new Date(req.createdAt).toLocaleString('en-IN')}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-orange-100 px-3 py-1 text-[11px] font-bold text-orange-800">
                        Vehicle: {req.vehicleDetails?.name || reqVehicle || 'Pending Customer Selection'}
                      </span>
                      <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${badgeColor(req.deliveryStatus)}`}>
                        {req.deliveryStatus.replace(/_/g, ' ')}
                      </span>
                    </div>
                  </div>

                  <div className="grid gap-3 md:grid-cols-3">
                    <div className="rounded-2xl bg-slate-50 p-3 space-y-1">
                      <p className="font-bold text-slate-900">Customer &amp; Contact</p>
                      <p className="text-black">{buyerName || 'Customer'}</p>
                      <p className="font-mono text-[11px] text-slate-600">Phone: {buyerContact}</p>
                    </div>
                    <div className="rounded-2xl bg-slate-50 p-3 space-y-1">
                      <p className="font-bold text-slate-900">Pickup Address</p>
                      <p className="text-black">
                        {req.pickupAddress?.addressLine || 'Verified Seller Location'},{' '}
                        {req.pickupAddress?.city || ''} {req.pickupAddress?.postalCode || ''}
                      </p>
                    </div>
                    <div className="rounded-2xl bg-slate-50 p-3 space-y-1">
                      <p className="font-bold text-slate-900">Delivery Address</p>
                      <p className="text-black">
                        {req.deliveryAddress?.fullName ? `${req.deliveryAddress.fullName} — ` : ''}
                        {req.deliveryAddress?.addressLine}, {req.deliveryAddress?.city}{' '}
                        {req.deliveryAddress?.postalCode}
                      </p>
                    </div>
                  </div>

                  {req.deliveryStatus === 'DELIVERY_BOY_ASSIGNED' &&
                    req.assignedDeliveryPartnerId &&
                    typeof req.assignedDeliveryPartnerId === 'object' && (
                      <div className="rounded-2xl border border-amber-300 bg-amber-50 p-3 text-xs text-black">
                        <p className="font-extrabold">Waiting for Delivery Boy Acceptance</p>
                        <p className="mt-0.5">
                          Invited <strong>{req.assignedDeliveryPartnerId.fullName}</strong> (
                          {req.assignedDeliveryPartnerId.vehicleType.replace(/_/g, ' ')} ·{' '}
                          <span className="font-mono font-bold">
                            {req.assignedDeliveryPartnerId.registrationNumber}
                          </span>
                          )
                        </p>
                      </div>
                    )}

                  {req.deliveryStatus === 'ASSIGNMENT_REJECTED' && (
                    <div className="rounded-2xl border border-rose-300 bg-rose-50 p-3 text-xs text-rose-900">
                      <strong>Previous Rider Rejected Assignment:</strong> Select another eligible{' '}
                      {reqVehicle} delivery boy manually below.
                    </div>
                  )}

                  <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-extrabold text-black">Manual Delivery Boy Assignment</p>
                        <p className="text-[11px] text-slate-600">
                          {reqVehicle ? (
                            <>
                              Only verified online riders matching <strong>{reqVehicle}</strong> are listed.
                            </>
                          ) : (
                            'Legacy request created before vehicle selection — customer can select a vehicle on their Delivery page to unlock rider matching.'
                          )}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={!reqVehicle}
                        onClick={() => handleLoadEligibleRidersForRequest(req._id)}
                        className="rounded-full bg-slate-900 px-4 py-1.5 font-bold text-white hover:bg-black disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {riderInfo?.loading
                          ? 'Loading Riders...'
                          : !reqVehicle
                            ? 'Awaiting Customer Vehicle'
                            : req.deliveryStatus === 'DELIVERY_BOY_ASSIGNED'
                              ? 'Reassign Rider'
                              : 'Assign Rider'}
                      </button>
                    </div>

                    {riderInfo && !riderInfo.loading && (
                      riderInfo.eligibleRiders.length > 0 ? (
                        <div className="space-y-2.5">
                          <div className="grid gap-2 md:grid-cols-2 lg:grid-cols-3">
                            {riderInfo.eligibleRiders.map((cand) => {
                              const picked = pickedRider?._id === cand._id;
                              return (
                                <button
                                  key={cand._id}
                                  type="button"
                                  onClick={() =>
                                    setSelectedRiderByRequest((prev) => ({
                                      ...prev,
                                      [req._id]: cand,
                                    }))
                                  }
                                  className={`rounded-xl border bg-white p-2.5 text-left transition ${
                                    picked
                                      ? 'border-orange-600 ring-2 ring-orange-500/20'
                                      : 'border-slate-200 hover:border-orange-300'
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="font-bold text-black">{cand.fullName}</span>
                                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                                      AVAILABLE · {cand.distanceKm} km
                                    </span>
                                  </div>
                                  <p className="mt-1 text-black">
                                    {cand.vehicleType.replace(/_/g, ' ')} ·{' '}
                                    <span className="font-mono font-bold">{cand.registrationNumber}</span>
                                  </p>
                                  <p className="text-[11px] text-slate-600">
                                    KYC Verified · ★ {cand.ratingAverage.toFixed(1)} ({cand.completedDeliveries} trips)
                                  </p>
                                </button>
                              );
                            })}
                          </div>
                          {pickedRider && (
                            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-300 bg-emerald-50 p-3">
                              <p className="text-black">
                                Confirm manual assignment of <strong>{pickedRider.fullName}</strong> (
                                {pickedRider.registrationNumber}) for Order #{req.orderReference}
                              </p>
                              <button
                                type="button"
                                disabled={busyReqId === req._id}
                                onClick={() => handleConfirmAssignRiderForRequest(req._id, pickedRider)}
                                className="rounded-full bg-emerald-600 px-4 py-1.5 font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
                              >
                                Confirm &amp; Assign Delivery Boy
                              </button>
                            </div>
                          )}
                        </div>
                      ) : (
                        <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-black">
                          No online verified Delivery Boys available matching {reqVehicle}.
                        </p>
                      )
                    )}
                  </div>
                </div>
              );
            })}

            {awaitingBookingItems.map((d) => {
              const listingObj = typeof d.listingId === 'object' ? d.listingId : null;
              const productImg = listingObj?.images?.[0]?.url || '';
              const orderRef = typeof d.orderId === 'object' && d.orderId?.orderNumber ? d.orderId.orderNumber : d.bookingNumber;
              const riderObj = d.riderId && typeof d.riderId === 'object' ? d.riderId : null;
              return (
                <div
                  key={d._id}
                  className="rounded-3xl border border-slate-200 bg-white p-5 shadow-xs space-y-4 text-xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
                    <div className="flex items-start gap-3">
                      {productImg ? (
                        <img
                          src={productImg}
                          alt={listingObj?.title || 'Product'}
                          className="h-14 w-14 rounded-2xl border border-slate-200 object-cover"
                        />
                      ) : (
                        <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-slate-200 bg-slate-100 text-slate-400">
                          <ShoppingBag className="h-6 w-6" />
                        </div>
                      )}
                      <div>
                        <p className="text-sm font-extrabold text-slate-900">
                          {listingObj?.title || 'Marketplace Listing'}
                        </p>
                        <p className="text-slate-600">
                          Order #{orderRef} · Booking {d.bookingNumber}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Requested: {new Date(d.createdAt).toLocaleString('en-IN')}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-orange-100 px-3 py-1 text-[11px] font-bold text-orange-800">
                        Vehicle: {(d.approvedVehicle || d.vehicleType).replace(/_/g, ' ')}
                      </span>
                      <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${badgeColor(d.status)}`}>
                        {d.status.replace(/_/g, ' ')}
                      </span>
                    </div>
                  </div>
                  <div className="grid gap-3 md:grid-cols-3">
                    <div className="rounded-2xl bg-slate-50 p-3 space-y-1">
                      <p className="font-bold text-slate-900">Customer &amp; Contact</p>
                      <p className="text-black">
                        {typeof d.buyerId === 'object' ? d.buyerId?.name : d.dropoff.fullName}
                      </p>
                      <p className="font-mono text-[11px] text-slate-600">
                        Phone: {d.buyerContactMasked || d.dropoff.maskedPhone}
                      </p>
                    </div>
                    <div className="rounded-2xl bg-slate-50 p-3 space-y-1">
                      <p className="font-bold text-slate-900">Pickup Address</p>
                      <p className="text-black">
                        {d.pickup.addressLine}, {d.pickup.city} {d.pickup.pincode}
                      </p>
                    </div>
                    <div className="rounded-2xl bg-slate-50 p-3 space-y-1">
                      <p className="font-bold text-slate-900">Delivery Address</p>
                      <p className="text-black">
                        {d.dropoff.addressLine}, {d.dropoff.city} {d.dropoff.pincode}
                      </p>
                    </div>
                  </div>
                  {riderObj && ['DELIVERY_BOY_ASSIGNED', 'RIDER_ASSIGNED'].includes(d.status) && (
                    <div className="rounded-2xl border border-amber-300 bg-amber-50 p-3 text-black">
                      <strong>Waiting for Delivery Boy Acceptance:</strong> {riderObj.fullName} (
                      {riderObj.registrationNumber})
                    </div>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        handleSelectTab('ACTIVE');
                        handleLoadEligibleRiders(d._id);
                      }}
                      className="rounded-full bg-slate-900 px-4 py-1.5 font-bold text-white hover:bg-black"
                    >
                      {riderObj ? 'Manage / Reassign Rider ->' : 'Assign Rider ->'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : tab === 'REQUESTS' ? (
        pendingConfirmRequests.length === 0 ? (
          <div className="rounded-3xl border border-slate-200 bg-white p-10 text-center text-xs text-slate-500">
            No pending Seller Delivery, Self Pickup, or Mutual Arrangement requests right now.
          </div>
        ) : (
          <div className="space-y-4">
            {pendingConfirmRequests.map((req) => {
              const linkedOrder = typeof req.orderId === 'object' ? req.orderId : null;
              const isPaidOrder = linkedOrder?.paymentStatus === 'PAID';
              return (
                <div key={req._id} className="rounded-3xl border border-slate-200 bg-white p-5 shadow-xs space-y-3 text-xs">
                  <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-3">
                    <div>
                      <p className="text-sm font-extrabold text-slate-900">
                        Order #{req.orderReference} · {req.deliveryMethod.replace(/_/g, ' ')}
                      </p>
                      <p className="text-slate-500">
                        Item: {typeof req.listingId === 'object' ? req.listingId?.title : 'Listing'} · Buyer:{' '}
                        {typeof req.buyerId === 'object' ? req.buyerId?.name : 'Customer'}
                      </p>
                    </div>
                    <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${badgeColor(req.deliveryStatus)}`}>
                      {req.deliveryStatus.replace(/_/g, ' ')}
                    </span>
                  </div>

                  {req.deliveryMethod === 'SELLER_DELIVERY' && (
                    <div className="rounded-2xl bg-slate-50 p-3 space-y-2">
                      {(req.vehicleCategory || req.preferredVehicle || req.vehicleType) && (
                        <div className="rounded-xl border border-orange-200 bg-orange-50/70 px-3 py-2 text-xs">
                          <p className="font-bold text-slate-900">
                            Selected Delivery Vehicle:{' '}
                            <span className="text-orange-700">
                              {req.vehicleDetails?.name ||
                                (
                                  req.approvedVehicle ||
                                  req.preferredVehicle ||
                                  req.vehicleCategory ||
                                  req.vehicleType ||
                                  ''
                                ).replace(/_/g, ' ')}
                            </span>
                          </p>
                          {req.vehicleDetails && (
                            <p className="mt-0.5 text-[11px] text-slate-600">
                              {req.vehicleDetails.tagline ? `${req.vehicleDetails.tagline} · ` : ''}
                              Max {req.vehicleDetails.maxWeightKg} kg
                              {req.vehicleDetails.maxDimensionsCm
                                ? ` · ${req.vehicleDetails.maxDimensionsCm.length}×${req.vehicleDetails.maxDimensionsCm.width}×${req.vehicleDetails.maxDimensionsCm.height} cm`
                                : ''}
                            </p>
                          )}
                        </div>
                      )}
                      <p>
                        <strong>Drop-off:</strong> {req.deliveryAddress?.fullName} — {req.deliveryAddress?.addressLine},{' '}
                        {req.deliveryAddress?.city} {req.deliveryAddress?.postalCode}
                      </p>
                      {req.pickupAddress?.addressLine && (
                        <p>
                          <strong>Pickup:</strong> {req.pickupAddress.addressLine}, {req.pickupAddress.city}
                        </p>
                      )}
                      {req.deliveryStatus === 'DELIVERY_BOY_ASSIGNED' &&
                        req.assignedDeliveryPartnerId &&
                        typeof req.assignedDeliveryPartnerId === 'object' && (
                          <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-black">
                            <p className="font-extrabold">
                              Waiting for Delivery Boy Acceptance
                            </p>
                            <p className="mt-0.5">
                              Assigned to <strong>{req.assignedDeliveryPartnerId.fullName}</strong> (
                              {req.assignedDeliveryPartnerId.vehicleType.replace(/_/g, ' ')} ·{' '}
                              <span className="font-mono font-bold">
                                {req.assignedDeliveryPartnerId.registrationNumber}
                              </span>
                              )
                            </p>
                          </div>
                        )}
                      {req.deliveryStatus === 'ASSIGNMENT_REJECTED' && (
                        <div className="rounded-xl border border-rose-300 bg-rose-50 p-3 text-xs text-rose-900">
                          <strong>Previous Delivery Boy Rejected:</strong> Manually select another eligible verified Delivery Boy below.
                        </div>
                      )}
                      {req.assignedDeliveryPartnerId &&
                        typeof req.assignedDeliveryPartnerId === 'object' &&
                        [
                          'ASSIGNMENT_ACCEPTED',
                          'PICKUP_PENDING',
                          'PICKED_UP',
                          'OUT_FOR_DELIVERY',
                          'REACHED_CUSTOMER_LOCATION',
                          'DELIVERED',
                        ].includes(req.deliveryStatus) && (
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-xs text-black">
                            <div>
                              <p className="font-extrabold text-emerald-900">
                                Delivery Boy Assigned: {req.assignedDeliveryPartnerId.fullName}
                              </p>
                              <p>
                                {req.assignedDeliveryPartnerId.vehicleType.replace(/_/g, ' ')} ·{' '}
                                <span className="font-mono font-bold">
                                  {req.assignedDeliveryPartnerId.registrationNumber}
                                </span>
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleSelectTab('ACTIVE')}
                              className="rounded-full bg-emerald-700 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-800"
                            >
                              Manage Active Pickup &amp; OTP -&gt;
                            </button>
                          </div>
                        )}

                      {/* Seller Manual Delivery Boy Selection for matching Customer-selected Vehicle */}
                      {!['ASSIGNMENT_ACCEPTED', 'PICKUP_PENDING', 'PICKED_UP', 'OUT_FOR_DELIVERY', 'REACHED_CUSTOMER_LOCATION', 'DELIVERED'].includes(
                        req.deliveryStatus
                      ) &&
                        Boolean(
                          req.approvedVehicle ||
                            req.preferredVehicle ||
                            req.vehicleCategory ||
                            req.vehicleType
                        ) && (
                          <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <p className="font-extrabold text-black">
                                  Manual Delivery Boy Assignment
                                </p>
                                <p className="text-[11px] text-slate-600">
                                  Filters verified online riders matching{' '}
                                  <strong>
                                    {(
                                      req.approvedVehicle ||
                                      req.preferredVehicle ||
                                      req.vehicleCategory ||
                                      req.vehicleType ||
                                      ''
                                    ).replace(/_/g, ' ')}
                                  </strong>
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleLoadEligibleRidersForRequest(req._id)}
                                className="rounded-full bg-slate-900 px-4 py-1.5 text-xs font-bold text-white hover:bg-black"
                              >
                                {eligibleRidersByRequest[req._id]?.loading
                                  ? 'Loading Riders...'
                                  : req.deliveryStatus === 'DELIVERY_BOY_ASSIGNED'
                                    ? 'Reassign Delivery Boy'
                                    : 'Assign Delivery Boy'}
                              </button>
                            </div>

                            {eligibleRidersByRequest[req._id] &&
                              !eligibleRidersByRequest[req._id].loading && (
                                eligibleRidersByRequest[req._id].eligibleRiders.length > 0 ? (
                                  <div className="space-y-2.5">
                                    <div className="grid gap-2 md:grid-cols-2 lg:grid-cols-3">
                                      {eligibleRidersByRequest[req._id].eligibleRiders.map((cand) => {
                                        const picked =
                                          selectedRiderByRequest[req._id]?._id === cand._id;
                                        return (
                                          <button
                                            key={cand._id}
                                            type="button"
                                            onClick={() =>
                                              setSelectedRiderByRequest((prev) => ({
                                                ...prev,
                                                [req._id]: cand,
                                              }))
                                            }
                                            className={`rounded-xl border p-2.5 text-left transition ${
                                              picked
                                                ? 'border-orange-600 bg-orange-50 ring-2 ring-orange-500/20'
                                                : 'border-slate-200 hover:border-orange-300'
                                            }`}
                                          >
                                            <div className="flex items-center justify-between gap-2">
                                              <span className="font-bold text-black">
                                                {cand.fullName}
                                              </span>
                                              <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                                                Available · {cand.distanceKm} km
                                              </span>
                                            </div>
                                            <p className="mt-1 text-black">
                                              {cand.vehicleType.replace(/_/g, ' ')} ·{' '}
                                              <span className="font-mono font-bold">
                                                {cand.registrationNumber}
                                              </span>
                                            </p>
                                            <p className="text-[11px] text-slate-600">
                                              Verified · ★ {cand.ratingAverage.toFixed(1)} (
                                              {cand.completedDeliveries} trips)
                                            </p>
                                          </button>
                                        );
                                      })}
                                    </div>
                                    {selectedRiderByRequest[req._id] && (
                                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-300 bg-emerald-50 p-3">
                                        <p className="text-xs text-black">
                                          Assign{' '}
                                          <strong>
                                            {selectedRiderByRequest[req._id]!.fullName}
                                          </strong>{' '}
                                          (
                                          {selectedRiderByRequest[req._id]!.registrationNumber}
                                          ) to Order #{req.orderReference}
                                        </p>
                                        <button
                                          type="button"
                                          disabled={busyReqId === req._id}
                                          onClick={() =>
                                            handleConfirmAssignRiderForRequest(
                                              req._id,
                                              selectedRiderByRequest[req._id]!
                                            )
                                          }
                                          className="rounded-full bg-emerald-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
                                        >
                                          Confirm &amp; Assign Delivery Boy
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                ) : (
                                  <p className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-black">
                                    No online verified Delivery Boys available right now matching{' '}
                                    {(
                                      req.approvedVehicle ||
                                      req.preferredVehicle ||
                                      req.vehicleCategory ||
                                      req.vehicleType ||
                                      ''
                                    ).replace(/_/g, ' ')}
                                    .
                                  </p>
                                )
                              )}
                          </div>
                        )}
                      {req.deliveryStatus === 'PENDING_SELLER_CONFIRMATION' && (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <input
                            type="number"
                            min="0"
                            value={feeInputs[req._id] ?? String(req.deliveryCharge ?? 0)}
                            onChange={(e) => setFeeInputs((p) => ({ ...p, [req._id]: e.target.value }))}
                            placeholder="Delivery Fee (₹)"
                            className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 w-36"
                          />
                          <input
                            type="number"
                            min="1"
                            max="30"
                            value={etaDaysInputs[req._id] ?? '3'}
                            onChange={(e) => setEtaDaysInputs((p) => ({ ...p, [req._id]: e.target.value }))}
                            placeholder="Est Days"
                            className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 w-28"
                          />
                          <button
                            type="button"
                            disabled={busyReqId === req._id}
                            onClick={() => handleAcceptRequest(req)}
                            className="rounded-full bg-orange-600 px-4 py-1.5 font-bold text-white"
                          >
                            Accept &amp; Quote Fee
                          </button>
                          <input
                            type="text"
                            value={rejectInputs[req._id] || ''}
                            onChange={(e) => setRejectInputs((p) => ({ ...p, [req._id]: e.target.value }))}
                            placeholder="Reject reason"
                            className="rounded-xl border border-slate-200 bg-white px-3 py-1.5"
                          />
                          <button
                            type="button"
                            disabled={busyReqId === req._id}
                            onClick={() => handleRejectRequest(req)}
                            className="rounded-full bg-red-600 px-3.5 py-1.5 font-bold text-white"
                          >
                            Decline
                          </button>
                        </div>
                      )}
                      {req.chargeApprovalStatus === 'PENDING_BUYER_APPROVAL' && (
                        <p className="font-semibold text-amber-700">
                          Waiting for Buyer to approve proposed ₹{req.deliveryCharge} delivery fee.
                        </p>
                      )}
                    </div>
                  )}

                  {req.deliveryMethod === 'SELF_PICKUP' && (
                    <div className="rounded-2xl bg-slate-50 p-3 space-y-2">
                      <p>
                        <strong>Requested Pickup Slot:</strong> {req.pickupSchedule?.preferredDate} ·{' '}
                        {req.pickupSchedule?.timeSlot}
                      </p>
                      {req.deliveryStatus === 'PENDING_SELLER_CONFIRMATION' && (
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={busyReqId === req._id}
                            onClick={() => handleAcceptRequest(req)}
                            className="rounded-full bg-emerald-600 px-4 py-1.5 font-bold text-white"
                          >
                            Confirm Pickup Slot &amp; Issue OTP
                          </button>
                          <button
                            type="button"
                            disabled={busyReqId === req._id}
                            onClick={() => handleRejectRequest(req)}
                            className="rounded-full bg-red-600 px-3.5 py-1.5 font-bold text-white"
                          >
                            Decline
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {req.deliveryMethod === 'MUTUAL_ARRANGEMENT' && (
                    <div className="rounded-2xl bg-slate-50 p-3 space-y-2">
                      <p>
                        <strong>Proposed Meetup:</strong> {req.mutualArrangement?.meetingLocation} on{' '}
                        {req.mutualArrangement?.proposedDate} at {req.mutualArrangement?.proposedTime}
                      </p>
                      {req.deliveryStatus === 'PENDING_SELLER_CONFIRMATION' && (
                        <div className="space-y-2">
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              disabled={busyReqId === req._id}
                              onClick={() => handleAcceptRequest(req, false)}
                              className="rounded-full bg-emerald-600 px-4 py-1.5 font-bold text-white"
                            >
                              Accept Meetup Proposal
                            </button>
                            <button
                              type="button"
                              disabled={busyReqId === req._id}
                              onClick={() => handleRejectRequest(req)}
                              className="rounded-full bg-red-600 px-3.5 py-1.5 font-bold text-white"
                            >
                              Reject
                            </button>
                          </div>
                          <div className="grid gap-2 sm:grid-cols-4 pt-1">
                            <input
                              value={
                                counterForms[req._id]?.meetingLocation ??
                                req.mutualArrangement?.meetingLocation ??
                                ''
                              }
                              onChange={(e) =>
                                setCounterForms((p) => ({
                                  ...p,
                                  [req._id]: {
                                    meetingLocation: e.target.value,
                                    proposedDate:
                                      p[req._id]?.proposedDate ?? req.mutualArrangement?.proposedDate ?? '',
                                    proposedTime:
                                      p[req._id]?.proposedTime ?? req.mutualArrangement?.proposedTime ?? '',
                                  },
                                }))
                              }
                              placeholder="Counter Location"
                              className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5"
                            />
                            <input
                              type="date"
                              value={
                                counterForms[req._id]?.proposedDate ?? req.mutualArrangement?.proposedDate ?? ''
                              }
                              onChange={(e) =>
                                setCounterForms((p) => ({
                                  ...p,
                                  [req._id]: {
                                    meetingLocation:
                                      p[req._id]?.meetingLocation ?? req.mutualArrangement?.meetingLocation ?? '',
                                    proposedDate: e.target.value,
                                    proposedTime:
                                      p[req._id]?.proposedTime ?? req.mutualArrangement?.proposedTime ?? '',
                                  },
                                }))
                              }
                              className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5"
                            />
                            <input
                              value={
                                counterForms[req._id]?.proposedTime ?? req.mutualArrangement?.proposedTime ?? ''
                              }
                              onChange={(e) =>
                                setCounterForms((p) => ({
                                  ...p,
                                  [req._id]: {
                                    meetingLocation:
                                      p[req._id]?.meetingLocation ?? req.mutualArrangement?.meetingLocation ?? '',
                                    proposedDate:
                                      p[req._id]?.proposedDate ?? req.mutualArrangement?.proposedDate ?? '',
                                    proposedTime: e.target.value,
                                  },
                                }))
                              }
                              placeholder="Counter Time"
                              className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5"
                            />
                            <button
                              type="button"
                              disabled={busyReqId === req._id}
                              onClick={() => handleAcceptRequest(req, true)}
                              className="rounded-full bg-orange-600 px-3 py-1.5 font-bold text-white"
                            >
                              Send Counter-Proposal
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {isPaidOrder &&
                    ['SELF_PICKUP', 'MUTUAL_ARRANGEMENT'].includes(req.deliveryMethod) &&
                    !req.pickupOtpVerifiedAt && (
                      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-orange-200 bg-orange-50 p-3">
                        <span className="font-bold text-orange-900">Verify Buyer Handover OTP:</span>
                        <input
                          value={otpInputs[req._id] || ''}
                          onChange={(e) => setOtpInputs((p) => ({ ...p, [req._id]: e.target.value }))}
                          placeholder="6-digit OTP"
                          maxLength={6}
                          className="rounded-xl border border-orange-200 bg-white px-3 py-1.5 font-mono w-32"
                        />
                        <button
                          type="button"
                          disabled={busyReqId === req._id}
                          onClick={() => handleVerifyHandoverOtp(req)}
                          className="rounded-full bg-orange-600 px-4 py-1.5 font-bold text-white"
                        >
                          Verify OTP &amp; Mark Collected
                        </button>
                      </div>
                    )}
                </div>
              );
            })}
          </div>
        )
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
                    {d.pickupOtp &&
                    ['ASSIGNMENT_ACCEPTED', 'RIDER_ACCEPTED', 'PICKUP_PENDING', 'REACHED_PICKUP'].includes(d.status) ? (
                      <>
                        <p className="mt-2 inline-block rounded-xl bg-white px-4 py-1.5 font-mono text-xl font-black tracking-widest text-orange-700 shadow-xs">
                          {d.pickupOtp}
                        </p>
                        <p className="mt-2 text-[11px] text-orange-800">
                          Match delivery boy name &amp; registration number, then verify below or share OTP when handing over parcel.
                        </p>
                        <div className="mt-2.5 flex flex-wrap items-center gap-2">
                          <input
                            value={sellerPickupOtpInputs[d._id] || ''}
                            onChange={(e) =>
                              setSellerPickupOtpInputs((p) => ({ ...p, [d._id]: e.target.value }))
                            }
                            placeholder="Verify 6-digit OTP"
                            maxLength={6}
                            className="w-32 rounded-xl border border-orange-300 bg-white px-2.5 py-1.5 font-mono text-xs text-black"
                          />
                          <button
                            type="button"
                            disabled={busyReqId === d._id}
                            onClick={() => handleSellerConfirmPickupOtp(d._id)}
                            className="rounded-full bg-orange-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-orange-700 disabled:opacity-60"
                          >
                            Verify Handover
                          </button>
                        </div>
                      </>
                    ) : ['PICKED_UP', 'OUT_FOR_DELIVERY', 'IN_TRANSIT', 'REACHED_CUSTOMER_LOCATION', 'REACHED_DESTINATION', 'DELIVERED'].includes(d.status) ? (
                      <p className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-emerald-700">
                        <PackageCheck className="h-4 w-4" /> Handover Verified &amp; Picked Up
                      </p>
                    ) : (
                      <p className="mt-2 inline-flex items-center gap-1 text-xs text-black">
                        <Clock className="h-3.5 w-3.5" /> OTP issues once your assigned Delivery Boy accepts the request.
                      </p>
                    )}
                  </div>

                  {/* Assigned Rider */}
                  <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-xs">
                    <p className="flex items-center gap-1.5 font-bold text-black">
                      <UserCheck className="h-4 w-4 text-emerald-600" /> Assigned Delivery Partner
                    </p>
                    {riderObj ? (
                      <div className="mt-2 space-y-1">
                        <p className="flex items-center gap-1 font-bold text-black">
                          {riderObj.fullName}
                          <BadgeCheck className="h-3.5 w-3.5 text-emerald-600" />
                        </p>
                        <p className="text-black">
                          {riderObj.vehicleModel || riderObj.vehicleType.replace(/_/g, ' ')} ·{' '}
                          <span className="font-mono font-bold">{riderObj.registrationNumber}</span>
                        </p>
                        {['DELIVERY_BOY_ASSIGNED', 'RIDER_ASSIGNED'].includes(d.status) ? (
                          <p className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-900">
                            <Clock className="h-3 w-3" /> Waiting for Delivery Boy Acceptance
                          </p>
                        ) : (
                          <p className="text-black">
                            Est. Pickup ETA: ~{Math.min(45, d.quotation.estimatedMinutes)} mins
                          </p>
                        )}
                      </div>
                    ) : (
                      <p className="mt-2 text-black">
                        {d.status === 'DELIVERY_REQUESTED'
                          ? 'Review & accept request to select a verified Delivery Boy.'
                          : d.status === 'ASSIGNMENT_REJECTED'
                            ? 'Previous Delivery Boy declined. Select another eligible verified Delivery Boy below.'
                            : d.status === 'AWAITING_CUSTOMER_APPROVAL'
                              ? `Waiting for customer approval of ${d.proposedAlternativeVehicle || 'alternative vehicle'}.`
                              : 'Select a verified Delivery Boy from your Seller assignment console below.'}
                      </p>
                    )}
                  </div>

                  {/* Route & Live Progress */}
                  <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-xs space-y-1.5">
                    <p className="flex items-center gap-1.5 font-bold text-black">
                      <Navigation className="h-4 w-4 text-orange-600" /> Pickup &amp; Progress
                    </p>
                    <p className="text-black">
                      <span className="font-semibold">Pickup:</span> {d.pickup.addressLine}, {d.pickup.city}
                    </p>
                    <p className="text-black">
                      <span className="font-semibold">Dropoff:</span> {d.dropoff.city} ({d.dropoff.pincode || 'Zone'})
                    </p>
                    {d.instructions && (
                      <p className="text-black">
                        <span className="font-semibold">Instructions:</span> {d.instructions}
                      </p>
                    )}
                    {d.preferredDeliveryTime && (
                      <p className="text-black">
                        <span className="font-semibold">Preferred Window:</span> {d.preferredDeliveryTime}
                      </p>
                    )}
                    {d.sellerReadyAt ? (
                      <p className="inline-flex items-center gap-1 font-bold text-emerald-700">
                        <PackageCheck className="h-3.5 w-3.5" /> Ready for Pickup (Prepared{' '}
                        {new Date(d.sellerReadyAt).toLocaleTimeString('en-IN', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })})
                      </p>
                    ) : (
                      ['SELLER_ACCEPTED', 'DELIVERY_BOY_ASSIGNED', 'ASSIGNMENT_ACCEPTED', 'PICKUP_PENDING', 'PAYMENT_COMPLETED', 'RIDER_ASSIGNED', 'RIDER_ACCEPTED', 'REACHED_PICKUP'].includes(d.status) && (
                        <button
                          type="button"
                          disabled={busyReqId === d._id}
                          onClick={() => handleMarkReadyForPickup(d._id)}
                          className="mt-1 inline-flex items-center gap-1.5 rounded-full bg-orange-600 px-3.5 py-1.5 font-bold text-white hover:bg-orange-700 disabled:opacity-60"
                        >
                          <PackageCheck className="h-3.5 w-3.5" />
                          {busyReqId === d._id ? 'Updating...' : 'Mark READY_FOR_PICKUP'}
                        </button>
                      )
                    )}
                    {d.status === 'DELIVERED' && (
                      <p className="inline-flex items-center gap-1 font-bold text-emerald-700">
                        <CheckCircle2 className="h-3.5 w-3.5" /> Customer OTP Confirmed Delivered
                      </p>
                    )}
                  </div>
                </div>

                {/* Seller Review & Manual Delivery Boy Assignment Console */}
                {['DELIVERY_REQUESTED', 'PAYMENT_COMPLETED', 'PENDING_ASSIGNMENT'].includes(d.status) && (
                  <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50/70 p-4 text-xs">
                    <span className="font-bold text-black">Seller Action Required:</span>
                    <button
                      type="button"
                      disabled={busyReqId === d._id}
                      onClick={() => handleSellerAcceptDelivery(d._id)}
                      className="rounded-full bg-emerald-600 px-4 py-1.5 font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
                    >
                      Accept Request
                    </button>
                    <input
                      value={sellerRejectReasons[d._id] || ''}
                      onChange={(e) =>
                        setSellerRejectReasons((prev) => ({ ...prev, [d._id]: e.target.value }))
                      }
                      placeholder="Mandatory rejection reason"
                      className="min-w-[200px] flex-1 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-black"
                    />
                    <button
                      type="button"
                      disabled={busyReqId === d._id}
                      onClick={() => handleSellerRejectDelivery(d._id)}
                      className="rounded-full border border-red-300 bg-white px-4 py-1.5 font-bold text-red-700 hover:bg-red-50 disabled:opacity-60"
                    >
                      Reject Request
                    </button>
                  </div>
                )}

                {['SELLER_ACCEPTED', 'ASSIGNMENT_REJECTED', 'DELIVERY_BOY_ASSIGNED', 'RIDER_ASSIGNED'].includes(
                  d.status
                ) && (
                  <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-extrabold text-black">
                          {riderObj ? 'Reassign Delivery Boy (Before Pickup)' : 'Select Eligible Verified Delivery Boy'}
                        </p>
                        <p className="text-[11px] text-black">
                          Matching Vehicle: <strong>{(d.approvedVehicle || d.vehicleType).replace(/_/g, ' ')}</strong>
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleLoadEligibleRiders(d._id)}
                        className="rounded-full bg-slate-900 px-4 py-1.5 font-bold text-white hover:bg-black"
                      >
                        {eligibleRidersMap[d._id]?.loading
                          ? 'Loading Riders...'
                          : riderObj
                            ? 'Reassign Delivery Boy'
                            : 'Assign Delivery Boy'}
                      </button>
                    </div>

                    {eligibleRidersMap[d._id] && !eligibleRidersMap[d._id].loading && (
                      eligibleRidersMap[d._id].eligibleRiders.length > 0 ? (
                        <div className="space-y-3">
                          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                            {eligibleRidersMap[d._id].eligibleRiders.map((cand) => {
                              const picked = selectedRiderByDelivery[d._id]?._id === cand._id;
                              return (
                                <button
                                  key={cand._id}
                                  type="button"
                                  onClick={() =>
                                    setSelectedRiderByDelivery((prev) => ({ ...prev, [d._id]: cand }))
                                  }
                                  className={`rounded-2xl border p-3 text-left transition ${
                                    picked
                                      ? 'border-orange-600 bg-orange-50 ring-2 ring-orange-500/20'
                                      : 'border-slate-200 hover:border-orange-300'
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="font-bold text-black">{cand.fullName}</span>
                                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                                      Verified · {cand.distanceKm} km
                                    </span>
                                  </div>
                                  <p className="mt-1 text-black">
                                    {cand.vehicleModel || cand.vehicleType.replace(/_/g, ' ')} ·{' '}
                                    <span className="font-mono font-bold">{cand.registrationNumber}</span>
                                  </p>
                                  <p className="text-[11px] text-black">
                                    Contact: {cand.maskedPhone || 'Protected'} · ★ {cand.ratingAverage.toFixed(1)} ({cand.completedDeliveries} trips)
                                  </p>
                                </button>
                              );
                            })}
                          </div>

                          {selectedRiderByDelivery[d._id] && (
                            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-300 bg-emerald-50 p-3.5">
                              <div>
                                <p className="font-extrabold text-black">Assignment Confirmation Summary</p>
                                <p className="text-black">
                                  Assign <strong>{selectedRiderByDelivery[d._id]!.fullName}</strong> (
                                  {selectedRiderByDelivery[d._id]!.registrationNumber}) to Booking{' '}
                                  <strong>{d.bookingNumber}</strong>
                                </p>
                              </div>
                              <div className="flex gap-2">
                                <button
                                  type="button"
                                  disabled={busyReqId === d._id}
                                  onClick={() =>
                                    handleConfirmAssignRider(d._id, selectedRiderByDelivery[d._id]!)
                                  }
                                  className="rounded-full bg-emerald-600 px-4 py-2 font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
                                >
                                  Confirm &amp; Assign Delivery
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setSelectedRiderByDelivery((prev) => ({ ...prev, [d._id]: null }))
                                  }
                                  className="rounded-full border border-slate-300 bg-white px-3 py-2 font-semibold text-black"
                                >
                                  Cancel
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3">
                          <p className="font-bold text-black">
                            No online verified Delivery Boys available right now for{' '}
                            {(d.approvedVehicle || d.vehicleType).replace(/_/g, ' ')}.
                          </p>
                          {eligibleRidersMap[d._id].compatibleAlternativeVehicles.length > 0 ? (
                            <div className="space-y-2">
                              <p className="text-black">
                                Propose a compatible alternative vehicle (requires customer approval):
                              </p>
                              <input
                                value={proposeNotes[d._id] || ''}
                                onChange={(e) =>
                                  setProposeNotes((prev) => ({ ...prev, [d._id]: e.target.value }))
                                }
                                placeholder="Note to customer explaining alternative vehicle"
                                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-black"
                              />
                              <div className="flex flex-wrap gap-2">
                                {eligibleRidersMap[d._id].compatibleAlternativeVehicles.map((alt) => (
                                  <button
                                    key={alt.vehicleType}
                                    type="button"
                                    disabled={busyReqId === d._id}
                                    onClick={() => handleProposeAlternativeVehicle(d._id, alt.vehicleType)}
                                    className="rounded-full bg-orange-600 px-3.5 py-1.5 font-bold text-white hover:bg-orange-700 disabled:opacity-60"
                                  >
                                    Propose {alt.name} ({alt.availableRidersCount} online)
                                  </button>
                                ))}
                              </div>
                            </div>
                          ) : (
                            <p className="text-black">
                              Request remains pending — coordinate with customer via chat or retry shortly.
                            </p>
                          )}
                        </div>
                      )
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {!loading && pagination.total > pagination.limit && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-3 text-xs">
          <span className="font-semibold text-slate-600">
            Showing page <strong>{pagination.page}</strong> of{' '}
            <strong>{pagination.totalPages}</strong> ({pagination.total} total)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!pagination.hasPrev}
              onClick={() => handlePageChange(pagination.page - 1)}
              className="inline-flex items-center gap-1 rounded-full border border-slate-200 px-3.5 py-1.5 font-bold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45"
            >
              <ChevronLeft className="h-3.5 w-3.5" /> Previous
            </button>
            <button
              type="button"
              disabled={!pagination.hasNext}
              onClick={() => handlePageChange(pagination.page + 1)}
              className="inline-flex items-center gap-1 rounded-full border border-slate-200 px-3.5 py-1.5 font-bold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45"
            >
              Next <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
