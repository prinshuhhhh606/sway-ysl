import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  BadgeCheck,
  Calendar,
  CheckCircle2,
  Clock,
  Compass,
  CreditCard,
  Handshake,
  KeyRound,
  Lock,
  MapPin,
  Navigation,
  Package,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Store,
  Truck,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { clearFrontendApiCache } from '../../api/axiosInstance';
import { deliveryApi } from '../../api/delivery.api';
import { sellerApi } from '../../api/seller.api';
import { useAuth } from '../../context/AuthContext';
import { useSellerSocket } from '../../context/SellerSocketContext';
import { usePageMeta } from '../../utils/usePageMeta';
import { openRazorpayCheckout } from '../../utils/razorpayCheckout';
import { SkeletonBlock } from '../../components/common/SkeletonLoader';
import {
  ConfirmModal,
  EmptyStateCard,
  ErrorRetryBanner,
  StatusBadge,
  extractApiError,
  useCustomerToast,
} from '../../components/customer/CustomerUi';
import type {
  CheckoutSummaryData,
  DeliveryBookingItem,
  DeliveryMethodType,
  DeliveryPricingConfig,
  DeliveryQuotationResponse,
  DeliveryRequestItem,
  DeliveryVehicleConfig,
  DeliveryVehicleType,
  ListingItem,
  OrderItem,
  OrderTrackingResponse,
} from '../../types/seller.types';

const TERMINAL_DELIVERY_REQUEST_STATUSES = [
  'REJECTED',
  'SELLER_REJECTED',
  'CANCELLED',
  'DELIVERY_FAILED',
];

const LOCKED_DELIVERY_REQUEST_STATUSES = [
  'SELLER_ACCEPTED',
  'ACCEPTED',
  'ASSIGNED',
  'DELIVERY_BOY_ASSIGNED',
  'ASSIGNMENT_ACCEPTED',
  'ASSIGNMENT_REJECTED',
  'PICKUP_PENDING',
  'PICKED_UP',
  'OUT_FOR_DELIVERY',
  'REACHED_CUSTOMER_LOCATION',
  'DELIVERED',
];

const DELIVERY_METHODS_META: Array<{
  key: DeliveryMethodType;
  title: string;
  subtitle: string;
  badge: string;
}> = [
  {
    key: 'SWAYYSL_DELIVERY',
    title: 'SWAYYSL Managed Delivery',
    subtitle: 'Choose bike, auto, mini pickup or cargo truck, pay transparently, and track rider live with OTP.',
    badge: 'Recommended',
  },
  {
    key: 'SELLER_DELIVERY',
    title: 'Seller Delivery',
    subtitle: 'Seller coordinates local drop-off directly with you.',
    badge: 'Direct',
  },
  {
    key: 'SELF_PICKUP',
    title: 'Self Pickup',
    subtitle: 'Collect the item yourself at a safe public spot or seller location.',
    badge: 'Zero Fee',
  },
  {
    key: 'MUTUAL_ARRANGEMENT',
    title: 'Mutual Arrangement',
    subtitle: 'Discuss flexible handover timing and transport via SWAYYSL Chat.',
    badge: 'Flexible',
  },
];

const LIFECYCLE_STEPS = [
  { key: 'DELIVERY_REQUESTED', label: 'Requested' },
  { key: 'SELLER_ACCEPTED', label: 'Seller Accepted' },
  { key: 'DELIVERY_BOY_ASSIGNED', label: 'Rider Assigned' },
  { key: 'ASSIGNMENT_ACCEPTED', label: 'Rider Accepted' },
  { key: 'PICKED_UP', label: 'Picked Up' },
  { key: 'OUT_FOR_DELIVERY', label: 'Out for Delivery' },
  { key: 'DELIVERED', label: 'Delivered' },
];

function resolveLifecycleStepIndex(status: string): number {
  const map: Record<string, number> = {
    QUOTATION_PENDING: 0,
    QUOTATION_CONFIRMED: 0,
    PAYMENT_PENDING: 0,
    PAYMENT_VERIFIED: 0,
    PAYMENT_COMPLETED: 0,
    DELIVERY_REQUESTED: 0,
    SELLER_ACCEPTED: 1,
    AWAITING_CUSTOMER_APPROVAL: 1,
    PENDING_ASSIGNMENT: 1,
    ASSIGNMENT_REJECTED: 1,
    DELIVERY_BOY_ASSIGNED: 2,
    RIDER_ASSIGNED: 2,
    ASSIGNMENT_ACCEPTED: 3,
    RIDER_ACCEPTED: 3,
    PICKUP_PENDING: 3,
    PICKUP_IN_PROGRESS: 3,
    REACHED_PICKUP: 3,
    PICKED_UP: 4,
    OUT_FOR_DELIVERY: 5,
    IN_TRANSIT: 5,
    REACHED_CUSTOMER_LOCATION: 5,
    REACHED_DESTINATION: 5,
    DELIVERED: 6,
  };
  return map[status] ?? 0;
}

const VEHICLE_FALLBACK_IMG: Record<DeliveryVehicleType, string> = {
  BICYCLE: '/images/vehicles/two-wheeler.svg',
  BIKE: '/images/vehicles/two-wheeler.svg',
  SCOOTER: '/images/vehicles/two-wheeler.svg',
  CAR: '/images/vehicles/three-wheeler.svg',
  PICKUP: '/images/vehicles/mini-pickup.svg',
  E_RICKSHAW: '/images/vehicles/three-wheeler.svg',
  MINI_TRUCK: '/images/vehicles/mini-pickup.svg',
  TWO_WHEELER: '/images/vehicles/two-wheeler.svg',
  THREE_WHEELER: '/images/vehicles/three-wheeler.svg',
  MINI_PICKUP: '/images/vehicles/mini-pickup.svg',
  LARGE_TRANSPORT: '/images/vehicles/large-transport.svg',
};

function getOrderIdFromBooking(booking: DeliveryBookingItem): string {
  return typeof booking.orderId === 'object' && booking.orderId ? booking.orderId._id : String(booking.orderId || '');
}

function evaluateVehicleForSellerDelivery(
  vehicle: DeliveryVehicleConfig,
  listing: ListingItem | null,
  order: OrderItem | null
): { eligible: boolean; reason?: string } {
  if (vehicle.isActive === false) {
    return { eligible: false, reason: `${vehicle.name} is currently unavailable` };
  }
  const category = listing?.category || order?.productSnapshot?.category || order?.listingId?.category || '';
  const eligibleCats = (vehicle.eligibleCategories || []).map((c) => c.toLowerCase()).filter(Boolean);
  if (eligibleCats.length > 0 && category && !eligibleCats.includes(category.toLowerCase())) {
    return { eligible: false, reason: `${vehicle.name} does not support ${category}` };
  }
  const restricted = (vehicle.restrictedCategories || []).map((c) => c.toLowerCase()).filter(Boolean);
  if (category && restricted.includes(category.toLowerCase())) {
    return { eligible: false, reason: `${vehicle.name} is restricted for ${category}` };
  }
  if (
    ['BICYCLE', 'BIKE', 'SCOOTER', 'TWO_WHEELER'].includes(vehicle.type) &&
    (category === 'Home Appliances' || category === 'Furniture')
  ) {
    return { eligible: false, reason: 'Heavy appliance/furniture requires E-Rickshaw or Mini Truck' };
  }
  const weightKg = Number(listing?.shippingWeightKg || 0);
  if (weightKg > 0 && weightKg > vehicle.maxWeightKg) {
    return {
      eligible: false,
      reason: `Product (${weightKg} kg) exceeds ${vehicle.name} max (${vehicle.maxWeightKg} kg)`,
    };
  }
  const dims = listing?.dimensions;
  if (dims && (dims.lengthCm || dims.widthCm || dims.heightCm)) {
    const itemDims = [dims.lengthCm || 0, dims.widthCm || 0, dims.heightCm || 0].sort((a, b) => b - a);
    const maxDims = [
      vehicle.maxDimensionsCm?.length || 0,
      vehicle.maxDimensionsCm?.width || 0,
      vehicle.maxDimensionsCm?.height || 0,
    ].sort((a, b) => b - a);
    if (itemDims[0] > maxDims[0] || itemDims[1] > maxDims[1] || itemDims[2] > maxDims[2]) {
      return { eligible: false, reason: `Dimensions exceed ${vehicle.name} bay` };
    }
  }
  return { eligible: true };
}

function getToneForStatus(status: string): 'neutral' | 'success' | 'warning' | 'danger' | 'rose' {
  if (['DELIVERED', 'PAYMENT_COMPLETED', 'SELLER_ACCEPTED', 'ASSIGNMENT_ACCEPTED', 'RIDER_ACCEPTED'].includes(status)) {
    return 'success';
  }
  if (['FAILED', 'DELIVERY_FAILED', 'SELLER_REJECTED', 'CANCELLED', 'REFUNDED'].includes(status)) return 'danger';
  if (['DELIVERY_REQUESTED', 'AWAITING_CUSTOMER_APPROVAL', 'PENDING_ASSIGNMENT', 'PAYMENT_PENDING', 'REFUND_PENDING', 'DELIVERY_BOY_ASSIGNED', 'RIDER_ASSIGNED', 'ASSIGNMENT_REJECTED'].includes(status)) {
    return 'warning';
  }
  return 'rose';
}

export function CustomerDeliveryPage() {
  usePageMeta({
    title: 'SWAYYSL Delivery & Live Tracking',
    description: 'Select delivery method, compare vehicles, pay delivery charges securely, and track your rider live.',
  });

  const { user } = useAuth();
  const { pushToast } = useCustomerToast();
  const { socket, onLogisticsDeliveryUpdated } = useSellerSocket();
  const [searchParams, setSearchParams] = useSearchParams();

  const paramOrderId = searchParams.get('orderId') || '';
  const paramBookingId = searchParams.get('booking') || '';
  const paramVehicle = (searchParams.get('vehicle') || '') as DeliveryVehicleType | '';

  const [orders, setOrders] = useState<OrderItem[]>([]);
  const [bookings, setBookings] = useState<DeliveryBookingItem[]>([]);
  const [deliveryRequests, setDeliveryRequests] = useState<DeliveryRequestItem[]>([]);
  const [vehicles, setVehicles] = useState<DeliveryVehicleConfig[]>([]);
  const [pricingConfig, setPricingConfig] = useState<DeliveryPricingConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Selected order & booking state
  const [selectedOrderId, setSelectedOrderId] = useState(paramOrderId);
  const [selectedListingDetail, setSelectedListingDetail] = useState<ListingItem | null>(null);
  const [selectedMethod, setSelectedMethod] = useState<DeliveryMethodType>('SWAYYSL_DELIVERY');
  const [deliverySpeed, setDeliverySpeed] = useState<'STANDARD' | 'EXPRESS'>('STANDARD');
  const [savingMethod, setSavingMethod] = useState(false);

  // Non-SWAYYSL method scheduling & arrangement forms
  const [pickupScheduleForm, setPickupScheduleForm] = useState({
    preferredDate: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
    timeSlot: '11:00 AM - 1:00 PM',
    notes: '',
  });
  const [mutualForm, setMutualForm] = useState({
    meetingLocation: '',
    proposedDate: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
    proposedTime: '05:00 PM',
    notes: '',
  });

  // Final Checkout & Razorpay Success / Retry State
  const [checkoutSummary, setCheckoutSummary] = useState<CheckoutSummaryData | null>(null);
  const [paymentFailureMsg, setPaymentFailureMsg] = useState('');
  const [lastPaymentAttemptId, setLastPaymentAttemptId] = useState('');
  const [payingOrder, setPayingOrder] = useState(false);
  const [orderSuccessData, setOrderSuccessData] = useState<{
    orderNumber: string;
    orderId: string;
    paymentId: string;
    productTitle: string;
    amountPaid: number;
    deliveryMethod: string;
    estimatedDeliveryAt?: string | null;
  } | null>(null);
  const [trackingOrderId, setTrackingOrderId] = useState(paramOrderId);
  const [orderTracking, setOrderTracking] = useState<OrderTrackingResponse | null>(null);

  // Location & Quote Form
  const [pickupForm, setPickupForm] = useState({
    contactName: '',
    phone: '',
    addressLine: '',
    city: '',
    state: '',
    pincode: '',
    lat: '',
    lng: '',
  });
  const [dropoffForm, setDropoffForm] = useState({
    fullName: user?.name || '',
    phone: user?.phone || '',
    addressLine: '',
    city: user?.location?.city || 'Indore',
    state: user?.location?.state || 'Madhya Pradesh',
    pincode: user?.location?.pincode || '452001',
    lat: '',
    lng: '',
  });
  const [waitingMinutes, setWaitingMinutes] = useState('0');
  const [preferredDeliveryTime, setPreferredDeliveryTime] = useState('Anytime Today (ASAP)');
  const [instructions, setInstructions] = useState('');
  const [quoting, setQuoting] = useState(false);
  const [quoteData, setQuoteData] = useState<DeliveryQuotationResponse | null>(null);
  const [selectedVehicleType, setSelectedVehicleType] = useState<DeliveryVehicleType | ''>('');
  const [vehicleValidationError, setVehicleValidationError] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'RAZORPAY' | 'COD_DELIVERY'>('RAZORPAY');
  const [bookingBusy, setBookingBusy] = useState(false);

  // Active tracking state
  const [selectedBookingId, setSelectedBookingId] = useState(paramBookingId);
  const [activeTab, setActiveTab] = useState<'BOOK' | 'ACTIVE' | 'HISTORY'>(
    paramBookingId ? 'ACTIVE' : paramOrderId ? 'BOOK' : 'ACTIVE'
  );
  const [cancelTarget, setCancelTarget] = useState<DeliveryBookingItem | null>(null);
  const cancelReason = 'Buyer cancelled delivery before pickup';
  const [cancelling, setCancelling] = useState(false);

  const selectedBookingIdRef = useRef(selectedBookingId);
  selectedBookingIdRef.current = selectedBookingId;
  const selectedOrderIdRef = useRef(selectedOrderId);
  selectedOrderIdRef.current = selectedOrderId;
  const prevActiveOrderIdRef = useRef('');
  const submitRequestLockRef = useRef(false);

  const upsertOrderDeliveryRequest = useCallback((savedReq?: DeliveryRequestItem | null) => {
    if (!savedReq?._id) return;
    setDeliveryRequests((prev) => {
      const idx = prev.findIndex((item) => item._id === savedReq._id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = savedReq;
        return next;
      }
      return [savedReq, ...prev];
    });
  }, []);

  const handleSelectVehicle = useCallback(
    (vehicleType: DeliveryVehicleType | '') => {
      setSelectedVehicleType(vehicleType);
      if (vehicleType) {
        setVehicleValidationError('');
      }
      if (selectedOrderIdRef.current) {
        try {
          const storageKey = `swayysl_del_veh_${selectedOrderIdRef.current}`;
          if (vehicleType) sessionStorage.setItem(storageKey, vehicleType);
          else sessionStorage.removeItem(storageKey);
        } catch {
          // Ignore storage unavailability
        }
      }
    },
    []
  );

  const loadAll = useCallback(async () => {
    setError('');
    try {
      const [ordersResult, bookingsResult, cfgResult, reqResult] = await Promise.allSettled([
        sellerApi.getBuyerOrders(),
        deliveryApi.getMyBookings(),
        deliveryApi.getVehiclesAndConfig(),
        deliveryApi.getMyDeliveryRequests(),
      ]);

      const partialErrors: string[] = [];
      let fetchedOrders: OrderItem[] = [];
      let fetchedBookings: DeliveryBookingItem[] = [];

      if (ordersResult.status === 'fulfilled') {
        fetchedOrders = ordersResult.value.data.data.orders || [];
        setOrders(fetchedOrders);
      } else {
        partialErrors.push(extractApiError(ordersResult.reason, 'Could not load your orders.'));
      }

      if (bookingsResult.status === 'fulfilled') {
        fetchedBookings = bookingsResult.value.data.data.deliveries || [];
        setBookings(fetchedBookings);
      } else {
        partialErrors.push(extractApiError(bookingsResult.reason, 'Could not load your delivery bookings.'));
      }

      if (cfgResult.status === 'fulfilled') {
        setVehicles(cfgResult.value.data.data.vehicles || []);
        setPricingConfig(cfgResult.value.data.data.pricingConfig || null);
      } else {
        partialErrors.push(extractApiError(cfgResult.reason, 'Could not load delivery vehicle options.'));
      }

      if (reqResult.status === 'fulfilled') {
        setDeliveryRequests(reqResult.value.data.data.deliveryRequests || []);
      } else {
        partialErrors.push(extractApiError(reqResult.reason, 'Could not load delivery requests.'));
      }

      if (partialErrors.length > 0) {
        setError(Array.from(new Set(partialErrors)).join(' · '));
      }

      if (paramBookingId && fetchedBookings.some((b) => b._id === paramBookingId)) {
        setSelectedBookingId(paramBookingId);
        setActiveTab('ACTIVE');
      } else if (paramOrderId) {
        setSelectedOrderId(paramOrderId);
        setActiveTab('BOOK');
      } else if (fetchedBookings.length > 0 && !selectedBookingIdRef.current) {
        const firstActive =
          fetchedBookings.find((b) => !['DELIVERED', 'CANCELLED', 'REFUNDED', 'FAILED'].includes(b.status)) ||
          fetchedBookings[0];
        setSelectedBookingId(firstActive._id);
      } else if (!selectedOrderIdRef.current) {
        const awaiting = fetchedOrders.find(
          (o) =>
            o.status === 'AWAITING_DELIVERY_SELECTION' ||
            (!o.deliveryId &&
              ['CONFIRMED', 'NEW', 'ACCEPTED'].includes(o.status) &&
              (o.deliveryMethod === '' || o.deliveryMethod === 'SWAYYSL_DELIVERY'))
        );
        if (awaiting) {
          setSelectedOrderId(awaiting._id);
          setActiveTab('BOOK');
        }
      }
    } catch (err) {
      setError(extractApiError(err, 'Could not load your delivery workspace.'));
    } finally {
      setLoading(false);
    }
  }, [paramBookingId, paramOrderId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const activeOrder = useMemo(
    () => orders.find((o) => o._id === selectedOrderId) || null,
    [orders, selectedOrderId]
  );

  const activeOrderDeliveryRequest = useMemo(() => {
    if (!activeOrder) return null;
    const forOrder = deliveryRequests.filter((r) => {
      const oid = typeof r.orderId === 'object' && r.orderId ? r.orderId._id : String(r.orderId || '');
      return oid === activeOrder._id;
    });
    return (
      forOrder.find((r) => !TERMINAL_DELIVERY_REQUEST_STATUSES.includes(r.deliveryStatus)) ||
      forOrder.find((r) => r.deliveryStatus !== 'CANCELLED') ||
      null
    );
  }, [activeOrder, deliveryRequests]);

  const loadOrderTrackingDetail = useCallback(async (oid: string) => {
    if (!oid) return;
    try {
      const res = await deliveryApi.getOrderTracking(oid);
      setOrderTracking(res.data.data);
    } catch {
      setOrderTracking(null);
    }
  }, []);

  useEffect(() => {
    if (activeTab === 'ACTIVE' && trackingOrderId) {
      loadOrderTrackingDetail(trackingOrderId);
    }
  }, [activeTab, trackingOrderId, loadOrderTrackingDetail]);

  // Orders eligible for selecting delivery method or booking SWAYYSL delivery
  const bookableOrders = useMemo(() => {
    const activeBookingOrderIds = new Set(
      bookings
        .filter((b) => !['CANCELLED', 'REFUNDED', 'FAILED'].includes(b.status))
        .map(getOrderIdFromBooking)
    );
    return orders.filter(
      (o) =>
        !['CANCELLED', 'REJECTED', 'REFUNDED', 'DELIVERED'].includes(o.status) &&
        !activeBookingOrderIds.has(o._id)
    );
  }, [bookings, orders]);

  // Populate pickup/dropoff forms only when switching to a different activeOrder (preserve vehicle choice across reloads)
  useEffect(() => {
    if (!activeOrder) return;
    const isOrderSwitch = prevActiveOrderIdRef.current !== activeOrder._id;
    prevActiveOrderIdRef.current = activeOrder._id;
    const listingId = activeOrder.listingId?._id;
    setPickupForm((prev) => ({
      ...prev,
      contactName: activeOrder.productSnapshot?.sellerName || prev.contactName || 'Seller',
      city: activeOrder.listingId?.location?.city || prev.city || 'Indore',
    }));
    setDropoffForm((prev) => ({
      ...prev,
      fullName: activeOrder.shippingAddress?.fullName || user?.name || prev.fullName,
      addressLine:
        activeOrder.shippingAddress?.line1 && activeOrder.shippingAddress.line1 !== 'Awaiting Delivery Confirmation'
          ? activeOrder.shippingAddress.line1
          : prev.addressLine,
      city: activeOrder.shippingAddress?.city || user?.location?.city || prev.city || 'Indore',
      state: activeOrder.shippingAddress?.state || user?.location?.state || prev.state || 'Madhya Pradesh',
      pincode: activeOrder.shippingAddress?.pincode || user?.location?.pincode || prev.pincode || '452001',
      phone: user?.phone || prev.phone || '',
    }));

    if (isOrderSwitch) {
      if (activeOrder.deliveryMethod) {
        setSelectedMethod(activeOrder.deliveryMethod as DeliveryMethodType);
      } else {
        setSelectedMethod('SWAYYSL_DELIVERY');
      }
      setQuoteData(null);
      setVehicleValidationError('');

      let restoredVehicle: DeliveryVehicleType | '' = '';
      if (paramVehicle) {
        restoredVehicle = paramVehicle;
      } else if (
        activeOrderDeliveryRequest &&
        (activeOrderDeliveryRequest.vehicleCategory ||
          activeOrderDeliveryRequest.preferredVehicle ||
          activeOrderDeliveryRequest.vehicleType)
      ) {
        restoredVehicle = (activeOrderDeliveryRequest.vehicleCategory ||
          activeOrderDeliveryRequest.preferredVehicle ||
          activeOrderDeliveryRequest.vehicleType) as DeliveryVehicleType;
      } else {
        try {
          restoredVehicle =
            (sessionStorage.getItem(`swayysl_del_veh_${activeOrder._id}`) as DeliveryVehicleType | null) || '';
        } catch {
          restoredVehicle = '';
        }
      }
      setSelectedVehicleType(restoredVehicle);
    }

    if (listingId) {
      sellerApi
        .getListingById(listingId)
        .then((res) => {
          const item = res.data.data.listing;
          setSelectedListingDetail(item);
          setPickupForm((prev) => ({
            ...prev,
            addressLine: prev.addressLine || item.location?.area || item.location?.city || '',
            city: item.location?.city || prev.city,
            state: item.location?.state || prev.state,
            pincode: item.location?.pincode || prev.pincode,
            lat: item.location?.lat !== undefined && item.location?.lat !== null ? String(item.location.lat) : prev.lat,
            lng: item.location?.lng !== undefined && item.location?.lng !== null ? String(item.location.lng) : prev.lng,
          }));
        })
        .catch(() => {});
    }
  }, [activeOrder, user]);

  const supportedMethodsForOrder: DeliveryMethodType[] = useMemo(() => {
    const raw = selectedListingDetail?.supportedDeliveryMethods;
    if (Array.isArray(raw) && raw.length > 0) return raw;
    return ['SWAYYSL_DELIVERY', 'SELLER_DELIVERY', 'SELF_PICKUP', 'MUTUAL_ARRANGEMENT'];
  }, [selectedListingDetail]);

  const selectedBooking = useMemo(
    () => bookings.find((b) => b._id === selectedBookingId) || bookings[0] || null,
    [bookings, selectedBookingId]
  );

  // Join Socket.IO room for selected booking live tracking
  useEffect(() => {
    if (!socket || !selectedBooking?._id) return;
    socket.emit('delivery:join', selectedBooking._id);
    return () => {
      socket.emit('delivery:leave', selectedBooking._id);
    };
  }, [selectedBooking?._id, socket]);

  // Real-time fallback polling when viewing active deliveries without an active Socket.IO link
  useEffect(() => {
    if (activeTab !== 'ACTIVE' || socket?.connected) return;
    if (!trackingOrderId && !selectedBooking?._id) return;
    const timer = window.setInterval(() => {
      loadAll();
      if (trackingOrderId) {
        loadOrderTrackingDetail(trackingOrderId);
      }
    }, 15000);
    return () => window.clearInterval(timer);
  }, [activeTab, socket?.connected, trackingOrderId, selectedBooking?._id, loadAll, loadOrderTrackingDetail]);

  // Listen to real-time GPS & status events
  useEffect(() => {
    const unsub = onLogisticsDeliveryUpdated((ev) => {
      if (!ev.deliveryId) return;
      setBookings((prev) =>
        prev.map((b) =>
          b._id === ev.deliveryId
            ? {
                ...b,
                ...(ev.status ? { status: ev.status as DeliveryBookingItem['status'] } : {}),
                ...(ev.liveLocation ? { liveLocation: ev.liveLocation } : {}),
                ...(ev.estimatedArrivalAt ? { estimatedArrivalAt: ev.estimatedArrivalAt } : {}),
              }
            : b
        )
      );
      if (ev.eventType !== 'delivery:location' && ev.eventType !== 'delivery:location-updated') {
        loadAll();
      }
    });
    return unsub;
  }, [loadAll, onLogisticsDeliveryUpdated]);

  const activeDeliveries = useMemo(
    () => bookings.filter((b) => !['DELIVERED', 'CANCELLED', 'REFUNDED', 'FAILED'].includes(b.status)),
    [bookings]
  );
  const historicalDeliveries = useMemo(
    () => bookings.filter((b) => ['DELIVERED', 'CANCELLED', 'REFUNDED', 'FAILED'].includes(b.status)),
    [bookings]
  );

  const handleUseBrowserGps = () => {
    if (!navigator.geolocation) {
      pushToast('Browser geolocation is unavailable on this device.', 'error');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setDropoffForm((prev) => ({
          ...prev,
          lat: pos.coords.latitude.toFixed(6),
          lng: pos.coords.longitude.toFixed(6),
        }));
        pushToast('Drop-off GPS coordinates captured accurately.');
      },
      () => pushToast('Location permission denied; enter address & city for city-center distance.', 'info')
    );
  };

  const primaryVehiclesList = useMemo(() => {
    const active = vehicles.filter((v) => v.isActive !== false);
    const primary = active.filter((v) => v.isPrimaryVehicle !== false);
    return primary.length > 0 ? primary : active;
  }, [vehicles]);

  const selectedSellerVehicleObj = useMemo(
    () => vehicles.find((v) => v.type === selectedVehicleType) || null,
    [vehicles, selectedVehicleType]
  );

  const handleSaveDeliveryMethod = async (method: DeliveryMethodType) => {
    if (!activeOrder) return;
    setSelectedMethod(method);
    setOrderSuccessData(null);
    setPaymentFailureMsg('');
    setCheckoutSummary(null);
    setVehicleValidationError('');
    setSavingMethod(true);
    try {
      await sellerApi.selectDeliveryMethod(activeOrder._id, {
        deliveryMethod: method,
        shippingAddress: {
          fullName: dropoffForm.fullName,
          line1: dropoffForm.addressLine || activeOrder.shippingAddress?.line1,
          city: dropoffForm.city,
          state: dropoffForm.state,
          pincode: dropoffForm.pincode,
          phone: dropoffForm.phone,
        },
      });
      if (method === 'SWAYYSL_DELIVERY') {
        pushToast('SWAYYSL Delivery selected! Enter delivery address, choose speed & compare vehicles below.');
      } else if (method === 'SELLER_DELIVERY') {
        pushToast('Request Delivery selected — choose a delivery vehicle & enter delivery address below.');
      } else {
        pushToast(`${method.replace(/_/g, ' ')} selected — complete details below & submit for Seller confirmation.`);
      }
    } catch (err) {
      pushToast(extractApiError(err, 'Could not update delivery method.'), 'error');
    } finally {
      setSavingMethod(false);
    }
  };

  const handleSubmitNonSwayyslRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrder || submitRequestLockRef.current || savingMethod) return;
    setVehicleValidationError('');

    const activeExisting =
      activeOrderDeliveryRequest &&
      !TERMINAL_DELIVERY_REQUEST_STATUSES.includes(activeOrderDeliveryRequest.deliveryStatus)
        ? activeOrderDeliveryRequest
        : null;

    if (activeExisting) {
      const existingVehicle =
        activeExisting.approvedVehicle ||
        activeExisting.preferredVehicle ||
        activeExisting.vehicleCategory ||
        activeExisting.vehicleType ||
        '';
      const needsLegacyVehicle =
        activeExisting.deliveryMethod === 'SELLER_DELIVERY' && !existingVehicle;
      if (LOCKED_DELIVERY_REQUEST_STATUSES.includes(activeExisting.deliveryStatus) && !needsLegacyVehicle) {
        pushToast(
          `Delivery request is already ${activeExisting.deliveryStatus.replace(/_/g, ' ').toLowerCase()} — check live status below.`,
          'info'
        );
        return;
      }
      if (
        !needsLegacyVehicle &&
        activeExisting.deliveryMethod === selectedMethod &&
        (selectedMethod !== 'SELLER_DELIVERY' || existingVehicle === selectedVehicleType)
      ) {
        pushToast(
          `Your ${selectedMethod.replace(/_/g, ' ')} request is already active (${activeExisting.deliveryStatus.replace(/_/g, ' ')}).`,
          'info'
        );
        return;
      }
    }

    if (selectedMethod === 'SELLER_DELIVERY') {
      if (!selectedVehicleType) {
        const msg = 'Please select a delivery vehicle before submitting your delivery request.';
        setVehicleValidationError(msg);
        pushToast(msg, 'error');
        return;
      }
      if (selectedSellerVehicleObj) {
        const fit = evaluateVehicleForSellerDelivery(selectedSellerVehicleObj, selectedListingDetail, activeOrder);
        if (!fit.eligible) {
          const msg = fit.reason || 'Selected vehicle cannot safely carry this item.';
          setVehicleValidationError(msg);
          pushToast(msg, 'error');
          return;
        }
      }
    }

    submitRequestLockRef.current = true;
    setSavingMethod(true);
    setPaymentFailureMsg('');
    try {
      const idempotencyKey = `dr-${activeOrder._id}-${selectedMethod}-${selectedVehicleType || 'NONE'}`;
      const createRes = await deliveryApi.createDeliveryRequest({
        orderId: activeOrder._id,
        deliveryMethod: selectedMethod,
        idempotencyKey,
        ...(selectedMethod === 'SELLER_DELIVERY'
          ? {
              vehicleCategory: selectedVehicleType as DeliveryVehicleType,
              vehicleType: selectedVehicleType as DeliveryVehicleType,
              deliveryAddress: {
                fullName: dropoffForm.fullName || user?.name || 'Customer',
                phone: dropoffForm.phone || user?.phone || '',
                addressLine: dropoffForm.addressLine,
                city: dropoffForm.city,
                state: dropoffForm.state,
                pincode: dropoffForm.pincode,
              },
            }
          : {}),
        ...(selectedMethod === 'SELF_PICKUP' ? { pickupSchedule: pickupScheduleForm } : {}),
        ...(selectedMethod === 'MUTUAL_ARRANGEMENT' ? { mutualArrangement: mutualForm } : {}),
      });
      upsertOrderDeliveryRequest(createRes.data.data.deliveryRequest);
      pushToast(
        selectedMethod === 'SELLER_DELIVERY'
          ? `Delivery request with ${(selectedSellerVehicleObj?.name || selectedVehicleType).replace(/_/g, ' ')} sent to Seller for confirmation.`
          : `${selectedMethod.replace(/_/g, ' ')} request sent to Seller for confirmation.`
      );
      clearFrontendApiCache();
      await loadAll();
    } catch (err: unknown) {
      const errObj = err as {
        response?: {
          status?: number;
          data?: { message?: string; data?: { existingDeliveryRequest?: DeliveryRequestItem } };
        };
      };
      if (errObj?.response?.status === 409) {
        const existingReq = errObj.response.data?.data?.existingDeliveryRequest;
        if (existingReq) {
          upsertOrderDeliveryRequest(existingReq);
        }
        clearFrontendApiCache();
        await loadAll();
        pushToast(
          existingReq
            ? `Delivery request already active (${existingReq.deliveryStatus.replace(/_/g, ' ')}). Displayed your existing request below.`
            : extractApiError(err, 'A delivery request is already active for this order. Loaded latest status.'),
          'info'
        );
      } else {
        pushToast(extractApiError(err, 'Could not submit delivery request.'), 'error');
      }
    } finally {
      submitRequestLockRef.current = false;
      setSavingMethod(false);
    }
  };

  const handleConfirmDeliveryRequestByBuyer = async (approveCharges = true) => {
    if (!activeOrderDeliveryRequest) return;
    setSavingMethod(true);
    try {
      await deliveryApi.confirmDeliveryRequest(activeOrderDeliveryRequest._id, {
        approveCharges,
      });
      pushToast(
        approveCharges
          ? 'Confirmed! Proceed to Final Checkout Summary & Payment.'
          : 'Proposed seller delivery fee declined.'
      );
      await loadAll();
    } catch (err) {
      pushToast(extractApiError(err, 'Could not update delivery confirmation.'), 'error');
    } finally {
      setSavingMethod(false);
    }
  };

  const handleRespondVehicleProposal = async (deliveryId: string, approved: boolean) => {
    setSavingMethod(true);
    try {
      await deliveryApi.respondVehicleProposal(deliveryId, { approved });
      pushToast(
        approved
          ? 'Alternative vehicle approved! Seller can now assign a verified Delivery Boy.'
          : 'Declined alternative vehicle proposal.'
      );
      await loadAll();
    } catch (err) {
      pushToast(extractApiError(err, 'Could not update alternative vehicle approval.'), 'error');
    } finally {
      setSavingMethod(false);
    }
  };

  const handlePrepareCheckoutAndPay = async (confirmUpdatedCharges = false) => {
    if (!activeOrder || submitRequestLockRef.current || payingOrder) return;
    if (selectedMethod === 'SWAYYSL_DELIVERY' && (!selectedQuote || !selectedQuote.eligible)) {
      const msg = 'Please select a delivery vehicle before submitting your delivery request.';
      setVehicleValidationError(msg);
      pushToast(msg, 'error');
      return;
    }
    submitRequestLockRef.current = true;
    setPayingOrder(true);
    setPaymentFailureMsg('');
    setVehicleValidationError('');
    try {
      // Save SWAYYSL DeliveryRequest first if user chose SWAYYSL_DELIVERY and hasn't saved request for this vehicle yet
      if (selectedMethod === 'SWAYYSL_DELIVERY' && selectedQuote && selectedQuote.eligible) {
        const existingVehicle =
          activeOrderDeliveryRequest?.vehicleCategory ||
          activeOrderDeliveryRequest?.preferredVehicle ||
          activeOrderDeliveryRequest?.vehicleType;
        const alreadySavedSameRequest =
          activeOrderDeliveryRequest &&
          activeOrderDeliveryRequest.deliveryMethod === 'SWAYYSL_DELIVERY' &&
          existingVehicle === selectedQuote.vehicleType &&
          !TERMINAL_DELIVERY_REQUEST_STATUSES.includes(activeOrderDeliveryRequest.deliveryStatus);

        if (!alreadySavedSameRequest) {
          try {
            const drRes = await deliveryApi.createDeliveryRequest({
              orderId: activeOrder._id,
              deliveryMethod: 'SWAYYSL_DELIVERY',
              deliverySpeed,
              vehicleCategory: selectedQuote.vehicleType,
              vehicleType: selectedQuote.vehicleType,
              idempotencyKey: `dr-${activeOrder._id}-SWAYYSL_DELIVERY-${selectedQuote.vehicleType}`,
              pickupAddress: {
                contactName: pickupForm.contactName,
                addressLine: pickupForm.addressLine || pickupForm.city,
                city: pickupForm.city,
                state: pickupForm.state,
                pincode: pickupForm.pincode,
              },
              deliveryAddress: {
                fullName: dropoffForm.fullName || user?.name || 'Customer',
                phone: dropoffForm.phone || user?.phone || '',
                addressLine: dropoffForm.addressLine,
                city: dropoffForm.city,
                state: dropoffForm.state,
                pincode: dropoffForm.pincode,
              },
              pickupCoordinates: {
                lat: pickupForm.lat ? Number(pickupForm.lat) : undefined,
                lng: pickupForm.lng ? Number(pickupForm.lng) : undefined,
              },
              deliveryCoordinates: {
                lat: dropoffForm.lat ? Number(dropoffForm.lat) : undefined,
                lng: dropoffForm.lng ? Number(dropoffForm.lng) : undefined,
              },
            });
            upsertOrderDeliveryRequest(drRes.data.data.deliveryRequest);
          } catch (drErr: unknown) {
            const errObj = drErr as {
              response?: {
                status?: number;
                data?: { data?: { existingDeliveryRequest?: DeliveryRequestItem } };
              };
            };
            const existingReq = errObj?.response?.data?.data?.existingDeliveryRequest;
            const existingSame =
              errObj?.response?.status === 409 &&
              existingReq &&
              existingReq.deliveryMethod === 'SWAYYSL_DELIVERY' &&
              (existingReq.approvedVehicle ||
                existingReq.preferredVehicle ||
                existingReq.vehicleCategory ||
                existingReq.vehicleType) === selectedQuote.vehicleType;
            if (existingReq) {
              upsertOrderDeliveryRequest(existingReq);
            }
            if (!existingSame) {
              if (errObj?.response?.status === 409) {
                clearFrontendApiCache();
                await loadAll();
              }
              throw drErr;
            }
          }
        }
      }

      const coRes = await sellerApi.checkoutOrder({
        orderId: activeOrder._id,
        confirmUpdatedCharges,
      });
      setCheckoutSummary(coRes.data.data.summary);

      const payOrderRes = await sellerApi.createPaymentOrder({
        orderId: activeOrder._id,
        confirmUpdatedCharges,
        forceNewAttempt: Boolean(paymentFailureMsg || lastPaymentAttemptId),
      });
      const payData = payOrderRes.data.data;
      setLastPaymentAttemptId(payData.paymentId);

      if (payData.alreadyPaid && payData.order) {
        setOrderSuccessData({
          orderNumber: payData.order.orderNumber,
          orderId: payData.order._id,
          paymentId: payData.payment?.razorpayPaymentId || payData.paymentNumber || payData.paymentId,
          productTitle: activeOrder.listingId?.title || activeOrder.productSnapshot?.title || 'Product',
          amountPaid: payData.order.totalAmount,
          deliveryMethod: activeOrder.deliveryMethod || selectedMethod,
          estimatedDeliveryAt: activeOrderDeliveryRequest?.estimatedDeliveryAt || null,
        });
        await loadAll();
        return;
      }

      if (!payData.razorpayConfigured || !(payData.keyId || payData.razorpayKeyId) || !payData.razorpayOrderId) {
        pushToast('Razorpay Test Mode credentials missing on backend.', 'error');
        return;
      }

      await openRazorpayCheckout({
        keyId: payData.keyId || payData.razorpayKeyId!,
        orderId: payData.razorpayOrderId,
        amountInRupees: payData.amount,
        currency: payData.currency || 'INR',
        name: 'SWAYYSL Marketplace Checkout',
        description: `Order #${payData.orderNumber} (${(activeOrder.deliveryMethod || selectedMethod).replace(/_/g, ' ')})`,
        prefill: {
          name: dropoffForm.fullName || user?.name,
          email: user?.email,
          contact: dropoffForm.phone || user?.phone,
        },
        onSuccess: async (resp) => {
          try {
            const vRes = await sellerApi.verifyRazorpayPayment({
              orderId: activeOrder._id,
              paymentId: payData.paymentId,
              razorpayOrderId: resp.razorpay_order_id,
              razorpayPaymentId: resp.razorpay_payment_id,
              razorpaySignature: resp.razorpay_signature,
            });
            const confirmedOrd = vRes.data.data.order;
            setOrderSuccessData({
              orderNumber: confirmedOrd.orderNumber,
              orderId: confirmedOrd._id,
              paymentId: resp.razorpay_payment_id,
              productTitle: activeOrder.listingId?.title || activeOrder.productSnapshot?.title || 'Product',
              amountPaid: confirmedOrd.totalAmount,
              deliveryMethod: confirmedOrd.deliveryMethod || selectedMethod,
              estimatedDeliveryAt: activeOrderDeliveryRequest?.estimatedDeliveryAt || null,
            });
            setTrackingOrderId(confirmedOrd._id);
            pushToast(`Order #${confirmedOrd.orderNumber} confirmed! Payment verified.`);
            await loadAll();
          } catch (vErr) {
            const msg = extractApiError(vErr, 'Payment signature verification failed.');
            setPaymentFailureMsg(msg);
            pushToast(msg, 'error');
          }
        },
        onFailure: async (reason) => {
          await sellerApi
            .failRazorpayPayment({
              orderId: activeOrder._id,
              paymentId: payData.paymentId,
              razorpayOrderId: payData.razorpayOrderId,
              reason,
            })
            .catch(() => {});
          setPaymentFailureMsg(reason || 'Payment failed or cancelled. Click Retry Payment to try again safely.');
          pushToast(`Payment not completed: ${reason}`, 'error');
        },
      });
    } catch (err) {
      const msg = extractApiError(err, 'Could not complete checkout.');
      setPaymentFailureMsg(msg);
      pushToast(msg, 'error');
    } finally {
      submitRequestLockRef.current = false;
      setPayingOrder(false);
    }
  };

  const handleGetVehicleQuotes = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrder) return;
    if (!dropoffForm.city.trim() || !dropoffForm.addressLine.trim()) {
      pushToast('Enter complete drop-off street address and city.', 'error');
      return;
    }
    setQuoting(true);
    try {
      await sellerApi.selectDeliveryMethod(activeOrder._id, {
        deliveryMethod: 'SWAYYSL_DELIVERY',
      });
      const res = await deliveryApi.getEligibleVehicles({
        orderId: activeOrder._id,
        pickup: {
          contactName: pickupForm.contactName,
          phone: pickupForm.phone,
          addressLine: pickupForm.addressLine || pickupForm.city,
          city: pickupForm.city,
          state: pickupForm.state,
          pincode: pickupForm.pincode,
          lat: pickupForm.lat ? Number(pickupForm.lat) : undefined,
          lng: pickupForm.lng ? Number(pickupForm.lng) : undefined,
        },
        dropoff: {
          fullName: dropoffForm.fullName,
          phone: dropoffForm.phone,
          addressLine: dropoffForm.addressLine,
          city: dropoffForm.city,
          state: dropoffForm.state,
          pincode: dropoffForm.pincode,
          lat: dropoffForm.lat ? Number(dropoffForm.lat) : undefined,
          lng: dropoffForm.lng ? Number(dropoffForm.lng) : undefined,
        },
        preferredDeliveryTime,
        waitingMinutes: Number(waitingMinutes) || 0,
        deliverySpeed,
      });
      const q = res.data.data;
      setQuoteData(q);
      const preferredEligible =
        (paramVehicle && q.quotes.find((item) => item.vehicleType === paramVehicle && item.eligible)) ||
        (selectedVehicleType &&
          q.quotes.find((item) => item.vehicleType === selectedVehicleType && item.eligible));
      handleSelectVehicle(preferredEligible ? preferredEligible.vehicleType : '');
      if (!q.serviceable) {
        pushToast(q.serviceabilityError || 'Route outside serviceable delivery zone.', 'error');
      } else {
        pushToast(`Calculated fares for ${q.distanceKm} km route.`);
      }
    } catch (err) {
      pushToast(extractApiError(err, 'Failed to compute delivery quotation.'), 'error');
    } finally {
      setQuoting(false);
    }
  };

  const selectedQuote = useMemo(
    () => quoteData?.quotes.find((q) => q.vehicleType === selectedVehicleType) || null,
    [quoteData, selectedVehicleType]
  );

  const runRazorpayFlowForBooking = async (booking: DeliveryBookingItem) => {
    const initRes = await deliveryApi.initiatePayment(booking._id);
    const payload = initRes.data.data;

    if (payload.alreadyPaid && payload.delivery) {
      pushToast('Delivery payment already verified! Searching nearest verified rider.');
      setSelectedBookingId(payload.delivery._id);
      setActiveTab('ACTIVE');
      await loadAll();
      return;
    }

    if (!payload.razorpayConfigured || !payload.razorpayKeyId || !payload.razorpayOrderId) {
      pushToast(
        payload.message ||
          'Razorpay credentials are not configured on backend. Booking saved as PAYMENT_PENDING.',
        'info'
      );
      setSelectedBookingId(booking._id);
      setActiveTab('ACTIVE');
      await loadAll();
      return;
    }

    await openRazorpayCheckout({
      keyId: payload.razorpayKeyId,
      orderId: payload.razorpayOrderId,
      amountInRupees: payload.amount,
      currency: payload.currency || 'INR',
      name: 'SWAYYSL Verified Delivery',
      description: `Booking ${booking.bookingNumber} (${booking.vehicleType.replace(/_/g, ' ')})`,
      prefill: {
        name: dropoffForm.fullName || user?.name,
        email: user?.email,
        contact: dropoffForm.phone || user?.phone,
      },
      onSuccess: async (resp) => {
        try {
          const verifiedRes = await deliveryApi.verifyPayment(booking._id, {
            razorpayOrderId: resp.razorpay_order_id,
            razorpayPaymentId: resp.razorpay_payment_id,
            razorpaySignature: resp.razorpay_signature,
          });
          pushToast('Payment verified! Dispatching nearest verified delivery partner.');
          setSelectedBookingId(verifiedRes.data.data.delivery._id);
          setActiveTab('ACTIVE');
          await loadAll();
        } catch (err) {
          pushToast(extractApiError(err, 'Server payment verification failed.'), 'error');
        }
      },
      onFailure: async (reason) => {
        await deliveryApi.failPayment(booking._id, reason).catch(() => {});
        pushToast(`Payment incomplete: ${reason}. No rider was assigned.`, 'error');
        await loadAll();
      },
    });
  };

  const handleConfirmAndBookDelivery = async () => {
    if (!activeOrder || !selectedQuote || !selectedQuote.eligible) {
      const msg = 'Please select a delivery vehicle before submitting your delivery request.';
      setVehicleValidationError(msg);
      pushToast(msg, 'error');
      return;
    }
    setBookingBusy(true);
    try {
      const idempotencyKey = `del-${activeOrder._id}-${selectedQuote.vehicleType}-${Math.round(quoteData?.distanceKm || 0)}`;
      const res = await deliveryApi.bookDelivery({
        orderId: activeOrder._id,
        vehicleType: selectedQuote.vehicleType,
        pickup: {
          contactName: pickupForm.contactName,
          phone: pickupForm.phone,
          addressLine: pickupForm.addressLine || pickupForm.city,
          city: pickupForm.city,
          state: pickupForm.state,
          pincode: pickupForm.pincode,
          lat: pickupForm.lat ? Number(pickupForm.lat) : undefined,
          lng: pickupForm.lng ? Number(pickupForm.lng) : undefined,
        },
        dropoff: {
          fullName: dropoffForm.fullName || user?.name || 'Customer',
          phone: dropoffForm.phone,
          addressLine: dropoffForm.addressLine,
          city: dropoffForm.city,
          state: dropoffForm.state,
          pincode: dropoffForm.pincode,
          lat: dropoffForm.lat ? Number(dropoffForm.lat) : undefined,
          lng: dropoffForm.lng ? Number(dropoffForm.lng) : undefined,
        },
        preferredDeliveryTime,
        deliverySpeed,
        waitingMinutes: Number(waitingMinutes) || 0,
        paymentMethod,
        instructions,
        specialHandlingInstructions: instructions,
        idempotencyKey,
      });

      const createdBooking = res.data.data.delivery;
      setSearchParams({ booking: createdBooking._id });
      if (paymentMethod === 'COD_DELIVERY') {
        pushToast('Delivery booked! Dispatching nearest verified rider.');
        setSelectedBookingId(createdBooking._id);
        setActiveTab('ACTIVE');
        await loadAll();
      } else {
        await runRazorpayFlowForBooking(createdBooking);
      }
    } catch (err) {
      pushToast(extractApiError(err, 'Could not confirm delivery booking.'), 'error');
    } finally {
      setBookingBusy(false);
    }
  };

  const handleConfirmCancelBooking = async () => {
    if (!cancelTarget) return;
    setCancelling(true);
    try {
      await deliveryApi.cancelBooking(cancelTarget._id, cancelReason);
      pushToast('Delivery booking cancelled. If paid, refund processing has been initiated.');
      setCancelTarget(null);
      await loadAll();
    } catch (err) {
      pushToast(extractApiError(err, 'Could not cancel booking.'), 'error');
    } finally {
      setCancelling(false);
    }
  };

  return (
    <div className="space-y-6 pb-8">
      {/* Header Banner */}
      <div className="customer-card overflow-hidden p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-orange-50 px-3 py-1 text-[11px] font-bold text-orange-700">
              <Truck className="h-3.5 w-3.5" /> Customer-Controlled Logistics
            </div>
            <h1 className="font-serif-display mt-2 text-xl font-bold text-[var(--color-text)] sm:text-2xl">
              SWAYYSL Delivery &amp; Live Tracking
            </h1>
            <p className="mt-1 text-xs text-[var(--color-text-muted)]">
              Compare 2-wheeler to cargo vehicles, confirm exact pickup &amp; drop-off coordinates, pay securely, and track your rider with OTP verification.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {(['BOOK', 'ACTIVE', 'HISTORY'] as const).map((tab) => {
              const count =
                tab === 'BOOK'
                  ? bookableOrders.length
                  : tab === 'ACTIVE'
                    ? activeDeliveries.length
                    : historicalDeliveries.length;
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setActiveTab(tab)}
                  className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold transition ${
                    activeTab === tab
                      ? 'bg-orange-600 text-white shadow-sm'
                      : 'customer-btn-secondary'
                  }`}
                >
                  <span>
                    {tab === 'BOOK' ? 'Book Delivery' : tab === 'ACTIVE' ? 'Active Tracking' : 'History'}
                  </span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] ${
                      activeTab === tab ? 'bg-white/20 text-white' : 'bg-black/5 text-[var(--color-text-muted)]'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={loadAll}
              className="customer-btn-secondary inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-xs font-semibold"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Refresh
            </button>
          </div>
        </div>
      </div>

      {error && <ErrorRetryBanner message={error} onRetry={loadAll} />}

      {loading ? (
        <div className="space-y-4">
          <SkeletonBlock theme="customer" className="h-44 w-full" />
          <SkeletonBlock theme="customer" className="h-72 w-full" />
        </div>
      ) : activeTab === 'BOOK' ? (
        bookableOrders.length === 0 ? (
          <div className="space-y-6">
            <EmptyStateCard
              icon={Truck}
              title="No pending orders waiting for delivery right now"
              subtitle="Accept an offer in Chat/Offers or place an order on any product page, then choose the delivery vehicle (Bike, Auto, Mini Pickup, or Cargo Truck) that fits your load."
              actionLabel="Browse Marketplace Products"
              actionTo="/"
            />

            {vehicles.length > 0 && (
              <div className="customer-card p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-extrabold text-[var(--color-text)]">
                      SWAYYSL Delivery Fleet — Apni Delivery Ke Hisaab Se Gadi Choose Karein
                    </h2>
                    <p className="text-xs text-[var(--color-text-muted)]">
                      Every vehicle type is capacity-verified and priced transparently before dispatch.
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <Link to="/buyer/orders" className="customer-btn-secondary rounded-full px-3.5 py-1.5 text-xs font-bold">
                      My Orders
                    </Link>
                    <Link to="/buyer/offers" className="customer-btn-primary rounded-full px-3.5 py-1.5 text-xs font-bold">
                      My Offers
                    </Link>
                  </div>
                </div>
                <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                  {vehicles.map((v) => (
                    <div
                      key={v.type}
                      className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-[var(--color-text)]">{v.name}</span>
                        <span className="rounded-full bg-orange-50 px-2 py-0.5 text-[10px] font-bold text-orange-700">
                          Up to {v.maxWeightKg} kg
                        </span>
                      </div>
                      <img
                        src={v.imageUrl || VEHICLE_FALLBACK_IMG[v.type]}
                        alt={v.name}
                        className="h-20 w-full rounded-xl bg-orange-50/40 object-contain p-1"
                      />
                      <p className="text-[11px] text-[var(--color-text-muted)]">{v.description}</p>
                      <div className="border-t border-[var(--color-border)] pt-2 text-[11px] flex justify-between font-semibold">
                        <span>Base ₹{v.baseFare}</span>
                        <span className="text-orange-700">+ ₹{v.perKmRate}/km</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-6">
            {/* Step 1: Order selector when multiple negotiated orders exist */}
            <div className="customer-card p-5">
              <h2 className="text-sm font-bold text-[var(--color-text)]">
                1. Negotiated Order &amp; Locked Price
              </h2>
              <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {bookableOrders.map((ord) => {
                  const selected = ord._id === selectedOrderId;
                  return (
                    <button
                      key={ord._id}
                      type="button"
                      onClick={() => setSelectedOrderId(ord._id)}
                      className={`rounded-2xl border p-3.5 text-left transition ${
                        selected
                          ? 'border-orange-500 bg-orange-50/70 shadow-xs'
                          : 'border-[var(--color-border)] bg-[var(--color-surface)] hover:border-orange-300'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="truncate text-xs font-bold text-[var(--color-text)]">
                          {ord.listingId?.title || ord.productSnapshot?.title}
                        </p>
                        <StatusBadge
                          label={ord.status.replace(/_/g, ' ')}
                          tone={ord.status === 'AWAITING_DELIVERY_SELECTION' ? 'warning' : 'rose'}
                        />
                      </div>
                      <p className="mt-1 text-[11px] text-[var(--color-text-muted)]">
                        Order #{ord.orderNumber} · Seller: {ord.productSnapshot?.sellerName}
                      </p>
                      <div className="mt-2 flex items-center justify-between text-xs font-bold text-orange-700">
                        <span className="inline-flex items-center gap-1">
                          <Lock className="h-3 w-3" /> Agreed: ₹{ord.itemPrice.toLocaleString('en-IN')}
                        </span>
                        <span className="text-[10px] font-semibold text-emerald-700">
                          {ord.paymentStatus === 'PAID' ? 'Item Paid' : 'Pay on Checkout'}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {activeOrder && (
              <>
                {/* Step 2: Delivery Method Choice */}
                <div className="customer-card p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-bold text-[var(--color-text)]">
                        2. Choose Delivery Method
                      </h2>
                      <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
                        Available options supported by this seller and listing.
                      </p>
                    </div>
                    {activeOrder.negotiatedPriceLocked && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-3 py-1 text-[11px] font-bold text-emerald-700">
                        <ShieldCheck className="h-3.5 w-3.5" /> Price Locked at ₹{activeOrder.itemPrice.toLocaleString('en-IN')}
                      </span>
                    )}
                  </div>

                  <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    {DELIVERY_METHODS_META.filter((m) => supportedMethodsForOrder.includes(m.key)).map((m) => {
                      const active = selectedMethod === m.key;
                      return (
                        <button
                          key={m.key}
                          type="button"
                          disabled={savingMethod}
                          onClick={() => handleSaveDeliveryMethod(m.key)}
                          className={`flex flex-col justify-between rounded-2xl border p-4 text-left transition ${
                            active
                              ? 'border-orange-600 bg-orange-50/80 ring-2 ring-orange-500/20'
                              : 'border-[var(--color-border)] hover:border-orange-300'
                          }`}
                        >
                          <div>
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-bold text-[var(--color-text)]">{m.title}</span>
                              <span className="rounded-full bg-black/5 px-2 py-0.5 text-[10px] font-bold text-orange-700">
                                {m.badge}
                              </span>
                            </div>
                            <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--color-text-muted)]">
                              {m.subtitle}
                            </p>
                          </div>
                          <p className="mt-3 text-[11px] font-bold text-orange-600">
                            {active ? '✓ Selected' : m.key === 'SWAYYSL_DELIVERY' ? 'Book Vehicle ->' : 'Confirm Option'}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Step 3: SWAYYSL Vehicle Selection & Address Confirmation */}
                {selectedMethod === 'SWAYYSL_DELIVERY' && (
                  <div className="customer-card p-5 space-y-5">
                    <div>
                      <h2 className="text-sm font-bold text-[var(--color-text)]">
                        3. Confirm Pickup &amp; Drop-off Addresses + Coordinates
                      </h2>
                      <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
                        Exact route distance and serviceable city rules are validated on the backend before payment.
                      </p>
                    </div>

                    <form onSubmit={handleGetVehicleQuotes} className="space-y-4">
                      <div className="grid gap-4 lg:grid-cols-2">
                        {/* Pickup Box */}
                        <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface-soft)]/50 p-4 space-y-3">
                          <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-orange-700">
                            <Package className="h-3.5 w-3.5" /> Seller Pickup Point
                          </p>
                          <div className="grid gap-2.5 sm:grid-cols-2">
                            <input
                              value={pickupForm.contactName}
                              onChange={(e) => setPickupForm((p) => ({ ...p, contactName: e.target.value }))}
                              placeholder="Pickup Contact Name"
                              className="customer-input rounded-xl px-3 py-2 text-xs"
                            />
                            <input
                              value={pickupForm.phone}
                              onChange={(e) => setPickupForm((p) => ({ ...p, phone: e.target.value }))}
                              placeholder="Seller Phone (optional)"
                              className="customer-input rounded-xl px-3 py-2 text-xs"
                            />
                          </div>
                          <input
                            required
                            value={pickupForm.addressLine}
                            onChange={(e) => setPickupForm((p) => ({ ...p, addressLine: e.target.value }))}
                            placeholder="Pickup street / area / landmark"
                            className="customer-input w-full rounded-xl px-3 py-2 text-xs"
                          />
                          <div className="grid gap-2.5 sm:grid-cols-3">
                            <input
                              required
                              value={pickupForm.city}
                              onChange={(e) => setPickupForm((p) => ({ ...p, city: e.target.value }))}
                              placeholder="City"
                              className="customer-input rounded-xl px-3 py-2 text-xs"
                            />
                            <input
                              value={pickupForm.state}
                              onChange={(e) => setPickupForm((p) => ({ ...p, state: e.target.value }))}
                              placeholder="State"
                              className="customer-input rounded-xl px-3 py-2 text-xs"
                            />
                            <input
                              value={pickupForm.pincode}
                              onChange={(e) => setPickupForm((p) => ({ ...p, pincode: e.target.value }))}
                              placeholder="PIN Code"
                              className="customer-input rounded-xl px-3 py-2 text-xs"
                            />
                          </div>
                          <div className="grid gap-2.5 sm:grid-cols-2">
                            <input
                              value={pickupForm.lat}
                              onChange={(e) => setPickupForm((p) => ({ ...p, lat: e.target.value }))}
                              placeholder="Pickup Lat (auto city default)"
                              className="customer-input rounded-xl px-3 py-2 text-xs"
                            />
                            <input
                              value={pickupForm.lng}
                              onChange={(e) => setPickupForm((p) => ({ ...p, lng: e.target.value }))}
                              placeholder="Pickup Lng (auto city default)"
                              className="customer-input rounded-xl px-3 py-2 text-xs"
                            />
                          </div>
                        </div>

                        {/* Dropoff Box */}
                        <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface-soft)]/50 p-4 space-y-3">
                          <div className="flex items-center justify-between">
                            <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-700">
                              <MapPin className="h-3.5 w-3.5" /> Customer Drop-off Point
                            </p>
                            <button
                              type="button"
                              onClick={handleUseBrowserGps}
                              className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[11px] font-bold text-orange-700 shadow-xs hover:bg-orange-50"
                            >
                              <Compass className="h-3 w-3" /> Use GPS
                            </button>
                          </div>
                          <div className="grid gap-2.5 sm:grid-cols-2">
                            <input
                              required
                              value={dropoffForm.fullName}
                              onChange={(e) => setDropoffForm((p) => ({ ...p, fullName: e.target.value }))}
                              placeholder="Receiver Full Name"
                              className="customer-input rounded-xl px-3 py-2 text-xs"
                            />
                            <input
                              required
                              value={dropoffForm.phone}
                              onChange={(e) => setDropoffForm((p) => ({ ...p, phone: e.target.value }))}
                              placeholder="Receiver Mobile Number"
                              className="customer-input rounded-xl px-3 py-2 text-xs"
                            />
                          </div>
                          <input
                            required
                            value={dropoffForm.addressLine}
                            onChange={(e) => setDropoffForm((p) => ({ ...p, addressLine: e.target.value }))}
                            placeholder="House/Flat No, Street, Colony, Landmark"
                            className="customer-input w-full rounded-xl px-3 py-2 text-xs"
                          />
                          <div className="grid gap-2.5 sm:grid-cols-3">
                            <input
                              required
                              value={dropoffForm.city}
                              onChange={(e) => setDropoffForm((p) => ({ ...p, city: e.target.value }))}
                              placeholder="City"
                              className="customer-input rounded-xl px-3 py-2 text-xs"
                            />
                            <input
                              value={dropoffForm.state}
                              onChange={(e) => setDropoffForm((p) => ({ ...p, state: e.target.value }))}
                              placeholder="State"
                              className="customer-input rounded-xl px-3 py-2 text-xs"
                            />
                            <input
                              required
                              value={dropoffForm.pincode}
                              onChange={(e) => setDropoffForm((p) => ({ ...p, pincode: e.target.value }))}
                              placeholder="PIN Code"
                              className="customer-input rounded-xl px-3 py-2 text-xs"
                            />
                          </div>
                          <div className="grid gap-2.5 sm:grid-cols-3">
                            <input
                              value={dropoffForm.lat}
                              onChange={(e) => setDropoffForm((p) => ({ ...p, lat: e.target.value }))}
                              placeholder="Dropoff Lat"
                              className="customer-input rounded-xl px-3 py-2 text-xs"
                            />
                            <input
                              value={dropoffForm.lng}
                              onChange={(e) => setDropoffForm((p) => ({ ...p, lng: e.target.value }))}
                              placeholder="Dropoff Lng"
                              className="customer-input rounded-xl px-3 py-2 text-xs"
                            />
                            <input
                              type="number"
                              min={0}
                              max={120}
                              value={waitingMinutes}
                              onChange={(e) => setWaitingMinutes(e.target.value)}
                              placeholder="Wait mins (0)"
                              className="customer-input rounded-xl px-3 py-2 text-xs"
                            />
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface-soft)]/50 px-4 py-3 text-xs">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <span className="font-bold text-[var(--color-text)]">Delivery Tier:</span>
                          {(['STANDARD', 'EXPRESS'] as const).map((tier) => (
                            <button
                              key={tier}
                              type="button"
                              onClick={() => setDeliverySpeed(tier)}
                              className={`rounded-full px-3.5 py-1.5 font-bold transition ${
                                deliverySpeed === tier
                                  ? 'bg-orange-600 text-white shadow-xs'
                                  : 'bg-white text-slate-700 border border-[var(--color-border)] hover:border-orange-300'
                              }`}
                            >
                              {tier === 'STANDARD' ? 'Standard Speed' : 'Express Priority (+35%)'}
                            </button>
                          ))}
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-[var(--color-text)]">Preferred Window:</span>
                          <select
                            value={preferredDeliveryTime}
                            onChange={(e) => setPreferredDeliveryTime(e.target.value)}
                            className="customer-input rounded-xl px-3 py-1.5 text-xs"
                          >
                            <option value="Anytime Today (ASAP)">Anytime Today (ASAP)</option>
                            <option value="Morning (9:00 AM - 12:00 PM)">Morning (9:00 AM - 12:00 PM)</option>
                            <option value="Afternoon (12:00 PM - 4:00 PM)">Afternoon (12:00 PM - 4:00 PM)</option>
                            <option value="Evening (4:00 PM - 8:00 PM)">Evening (4:00 PM - 8:00 PM)</option>
                            <option value="Tomorrow Morning">Tomorrow Morning</option>
                          </select>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <input
                          value={instructions}
                          onChange={(e) => setInstructions(e.target.value)}
                          placeholder="Delivery instructions (e.g., call at gate, fragile electronics)"
                          className="customer-input flex-1 min-w-[240px] rounded-xl px-3.5 py-2.5 text-xs"
                        />
                        <button
                          type="submit"
                          disabled={quoting}
                          className="customer-btn-primary inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-xs font-bold disabled:opacity-60"
                        >
                          <Navigation className="h-3.5 w-3.5" />
                          {quoting ? 'Calculating Distance & Vehicles...' : 'Compare Vehicles & Calculate Charges'}
                        </button>
                      </div>
                    </form>

                    {/* Vehicle Comparison Matrix */}
                    {quoteData && (
                      <div className="space-y-4 border-t border-[var(--color-border)] pt-5">
                        {!quoteData.serviceable ? (
                          <div className="flex items-start gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-xs text-red-700">
                            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                            <div>
                              <p className="font-bold">Route Out of Serviceable Zone</p>
                              <p className="mt-0.5">{quoteData.serviceabilityError}</p>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                              <p className="font-bold text-[var(--color-text)]">
                                4. Select Delivery Vehicle ({quoteData.distanceKm} km · Est. Load {quoteData.physicalSpecs.weightKg} kg)
                              </p>
                              <span className="text-[var(--color-text-muted)]">
                                {quoteData.pickup.city} {'->'} {quoteData.dropoff.city}
                              </span>
                            </div>

                            <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
                              {(quoteData.quotes.some((q) => (q as { isPrimaryVehicle?: boolean }).isPrimaryVehicle)
                                ? quoteData.quotes.filter((q) => (q as { isPrimaryVehicle?: boolean }).isPrimaryVehicle !== false)
                                : quoteData.quotes
                              ).map((q) => {
                                const isSelected = selectedVehicleType === q.vehicleType;
                                return (
                                  <button
                                    key={q.vehicleType}
                                    type="button"
                                    disabled={!q.eligible}
                                    onClick={() => handleSelectVehicle(q.vehicleType)}
                                    className={`flex flex-col justify-between rounded-2xl border p-4 text-left transition ${
                                      !q.eligible
                                        ? 'cursor-not-allowed border-slate-200 bg-slate-50/70 opacity-65'
                                        : isSelected
                                          ? 'border-orange-600 bg-orange-50/90 ring-2 ring-orange-500/30 shadow-sm'
                                          : 'border-[var(--color-border)] hover:border-orange-400'
                                    }`}
                                  >
                                    <div>
                                      <div className="flex items-center justify-between gap-2">
                                        <span className="text-xs font-extrabold text-[var(--color-text)]">
                                          {q.name}
                                        </span>
                                        {isSelected ? (
                                          <span className="inline-flex items-center gap-1 rounded-full bg-orange-600 px-2 py-0.5 text-[10px] font-bold text-white">
                                            <CheckCircle2 className="h-3 w-3" /> Selected
                                          </span>
                                        ) : q.eligible ? (
                                          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                                            Eligible
                                          </span>
                                        ) : (
                                          <span className="rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-700">
                                            Restricted
                                          </span>
                                        )}
                                      </div>

                                      <img
                                        src={q.imageUrl || VEHICLE_FALLBACK_IMG[q.vehicleType]}
                                        alt={q.name}
                                        className="my-2.5 h-20 w-full rounded-xl bg-white object-contain p-1"
                                      />

                                      <p className="text-[11px] text-[var(--color-text-muted)]">{q.description}</p>
                                      <p className="mt-1.5 text-[11px] font-semibold text-slate-700">
                                        Max: {q.maxWeightKg} kg · {q.maxDimensionsCm.length}×{q.maxDimensionsCm.width}×{q.maxDimensionsCm.height} cm
                                      </p>
                                      <p className="text-[11px] text-slate-500">
                                        ETA: ~{q.estimatedMinutes} mins
                                      </p>

                                      {!q.eligible && q.ineligibleReason && (
                                        <p className="mt-2 rounded-lg bg-red-50 px-2 py-1 text-[10px] font-semibold text-red-700">
                                          {q.ineligibleReason}
                                        </p>
                                      )}
                                    </div>

                                    <div className="mt-3 border-t border-[var(--color-border)] pt-2.5 text-[11px]">
                                      <div className="flex justify-between text-slate-500">
                                        <span>Base + Distance</span>
                                        <span>₹{(q.baseFare + q.distanceCharge).toLocaleString('en-IN')}</span>
                                      </div>
                                      <div className="flex justify-between text-slate-500">
                                        <span>Handling + Tax</span>
                                        <span>₹{(q.handlingCharge + q.waitingCharge + q.taxAmount).toLocaleString('en-IN')}</span>
                                      </div>
                                      <div className="mt-1 flex justify-between text-sm font-extrabold text-orange-700">
                                        <span>Delivery Total</span>
                                        <span>₹{q.deliveryTotal.toLocaleString('en-IN')}</span>
                                      </div>
                                    </div>
                                  </button>
                                );
                              })}
                            </div>

                            {/* Step 5: Selected Vehicle Verification, Payment Summary & Booking */}
                            <div className="rounded-2xl border border-orange-200 bg-orange-50/40 p-5 space-y-4">
                              {vehicleValidationError && (
                                <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700">
                                  <AlertTriangle className="h-4 w-4 shrink-0" />
                                  <span>{vehicleValidationError}</span>
                                </div>
                              )}

                              {!selectedQuote ? (
                                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs">
                                  <div>
                                    <p className="font-bold text-amber-900">
                                      Delivery Vehicle Selection Required
                                    </p>
                                    <p className="text-amber-800">
                                      Please select a delivery vehicle above to inspect final pricing and enable confirmation.
                                    </p>
                                  </div>
                                  <button
                                    type="button"
                                    disabled
                                    className="cursor-not-allowed rounded-full bg-slate-300 px-5 py-2.5 text-xs font-extrabold text-slate-600"
                                  >
                                    Confirm Delivery Request
                                  </button>
                                </div>
                              ) : (
                                <>
                                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-orange-200 bg-white px-4 py-3 text-xs">
                                    <div>
                                      <p className="text-[11px] font-bold uppercase tracking-wider text-orange-700">
                                        Selected Vehicle
                                      </p>
                                      <p className="text-sm font-extrabold text-slate-900">
                                        {selectedQuote.name} ({selectedQuote.vehicleType.replace(/_/g, ' ')})
                                      </p>
                                      <p className="text-[11px] text-slate-600">
                                        Max {selectedQuote.maxWeightKg} kg · {selectedQuote.maxDimensionsCm.length}×
                                        {selectedQuote.maxDimensionsCm.width}×{selectedQuote.maxDimensionsCm.height} cm · ETA ~
                                        {selectedQuote.estimatedMinutes} mins
                                      </p>
                                    </div>
                                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-3 py-1 font-bold text-emerald-700">
                                      <CheckCircle2 className="h-3.5 w-3.5" /> Ready to Confirm
                                    </span>
                                  </div>

                                  <div className="grid gap-5 lg:grid-cols-12">
                                    <div className="space-y-2 lg:col-span-7 text-xs">
                                      <h3 className="text-sm font-bold text-[var(--color-text)]">
                                        5. Complete Payment Summary
                                      </h3>
                                      <div className="flex justify-between">
                                        <span>Agreed Product Price ({activeOrder.productSnapshot?.title})</span>
                                        <span className="font-semibold">
                                          {activeOrder.paymentStatus === 'PAID'
                                            ? 'Already Paid'
                                            : `₹${(quoteData?.productAmount ?? activeOrder.itemPrice).toLocaleString('en-IN')}`}
                                        </span>
                                      </div>
                                      <div className="flex justify-between">
                                        <span>Base Fare ({selectedQuote.name})</span>
                                        <span>₹{selectedQuote.baseFare.toLocaleString('en-IN')}</span>
                                      </div>
                                      <div className="flex justify-between">
                                        <span>Distance Charge ({selectedQuote.distanceKm} km)</span>
                                        <span>₹{selectedQuote.distanceCharge.toLocaleString('en-IN')}</span>
                                      </div>
                                      <div className="flex justify-between">
                                        <span>Handling &amp; Waiting Charges</span>
                                        <span>
                                          ₹{(selectedQuote.handlingCharge + selectedQuote.waitingCharge).toLocaleString('en-IN')}
                                        </span>
                                      </div>
                                      <div className="flex justify-between">
                                        <span>Applicable Delivery Taxes</span>
                                        <span>₹{selectedQuote.taxAmount.toLocaleString('en-IN')}</span>
                                      </div>
                                      <div className="flex justify-between border-t border-orange-200 pt-2 text-base font-extrabold text-slate-900">
                                        <span>Total Payable Now</span>
                                        <span className="text-orange-700">
                                          ₹
                                          {(activeOrder.paymentStatus === 'PAID'
                                            ? selectedQuote.deliveryTotal
                                            : selectedQuote.grandTotal
                                          ).toLocaleString('en-IN')}
                                        </span>
                                      </div>
                                    </div>

                                    <div className="flex flex-col justify-between gap-3 rounded-2xl bg-white p-4 shadow-xs lg:col-span-5">
                                      <div className="space-y-2">
                                        <p className="text-xs font-bold text-slate-800">Payment Method</p>
                                        <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 p-2.5 text-xs">
                                          <input
                                            type="radio"
                                            checked={paymentMethod === 'RAZORPAY'}
                                            onChange={() => setPaymentMethod('RAZORPAY')}
                                            className="accent-orange-600"
                                          />
                                          <CreditCard className="h-4 w-4 text-orange-600" />
                                          <span className="font-semibold">Online via Razorpay (UPI / Card / NetBanking)</span>
                                        </label>
                                        {pricingConfig?.allowCodDelivery && (
                                          <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 p-2.5 text-xs">
                                            <input
                                              type="radio"
                                              checked={paymentMethod === 'COD_DELIVERY'}
                                              onChange={() => setPaymentMethod('COD_DELIVERY')}
                                              className="accent-orange-600"
                                            />
                                            <span className="font-semibold">Cash on Delivery (COD Delivery)</span>
                                          </label>
                                        )}
                                      </div>
                                      <button
                                        type="button"
                                        disabled={!selectedQuote || !selectedQuote.eligible || bookingBusy || payingOrder}
                                        onClick={() =>
                                          paymentMethod === 'COD_DELIVERY' || activeOrder.paymentStatus === 'PAID'
                                            ? handleConfirmAndBookDelivery()
                                            : handlePrepareCheckoutAndPay(true)
                                        }
                                        className="w-full rounded-full bg-orange-600 px-5 py-3 text-xs font-extrabold text-white shadow-sm transition hover:bg-orange-700 disabled:cursor-not-allowed disabled:opacity-60"
                                      >
                                        {bookingBusy || payingOrder
                                          ? 'Processing Checkout...'
                                          : paymentMethod === 'COD_DELIVERY'
                                            ? 'Confirm Delivery Request (COD)'
                                            : 'Confirm Delivery Request & Pay (Razorpay)'}
                                      </button>
                                    </div>
                                  </div>
                                </>
                              )}
                            </div>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Step 3B: SELLER_DELIVERY / SELF_PICKUP / MUTUAL_ARRANGEMENT Confirmation Forms */}
                {selectedMethod !== 'SWAYYSL_DELIVERY' && (
                  <div className="customer-card p-5 space-y-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h2 className="flex items-center gap-2 text-sm font-bold text-[var(--color-text)]">
                          {selectedMethod === 'SELLER_DELIVERY' && <Store className="h-4 w-4 text-orange-600" />}
                          {selectedMethod === 'SELF_PICKUP' && <Calendar className="h-4 w-4 text-orange-600" />}
                          {selectedMethod === 'MUTUAL_ARRANGEMENT' && <Handshake className="h-4 w-4 text-orange-600" />}
                          <span>
                            3.{' '}
                            {selectedMethod === 'SELLER_DELIVERY'
                              ? 'Request Seller-Managed Delivery'
                              : selectedMethod === 'SELF_PICKUP'
                                ? 'Schedule Verified Self Pickup Slot'
                                : 'Propose Mutual Meetup Arrangement'}
                          </span>
                        </h2>
                        <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
                          Requires Seller confirmation before unlocking Final Checkout &amp; Payment. No third-party rider will be assigned.
                        </p>
                      </div>
                      {activeOrderDeliveryRequest && (
                        <StatusBadge
                          label={activeOrderDeliveryRequest.deliveryStatus.replace(/_/g, ' ')}
                          tone={
                            activeOrderDeliveryRequest.deliveryStatus === 'ACCEPTED'
                              ? 'success'
                              : activeOrderDeliveryRequest.deliveryStatus === 'REJECTED'
                                ? 'danger'
                                : 'warning'
                          }
                        />
                      )}
                    </div>

                    <form onSubmit={handleSubmitNonSwayyslRequest} className="space-y-4">
                      {selectedMethod === 'SELLER_DELIVERY' && (
                        <>
                          {/* Mandatory Delivery Vehicle Selection Interface */}
                          <div className="space-y-3 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface-soft)]/50 p-4">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <p className="flex items-center gap-1.5 text-xs font-bold text-[var(--color-text)]">
                                  <Truck className="h-4 w-4 text-orange-600" />
                                  Select Delivery Vehicle (Mandatory)
                                </p>
                                <p className="mt-0.5 text-[11px] text-[var(--color-text-muted)]">
                                  Choose an eligible delivery vehicle below before confirming your request to the seller.
                                </p>
                              </div>
                              {selectedVehicleType ? (
                                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-3 py-1 text-[11px] font-bold text-emerald-700">
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  {selectedSellerVehicleObj?.name || selectedVehicleType.replace(/_/g, ' ')} Selected
                                </span>
                              ) : (
                                <span className="rounded-full bg-amber-100 px-3 py-1 text-[11px] font-bold text-amber-800">
                                  Selection Required
                                </span>
                              )}
                            </div>

                            {vehicleValidationError && (
                              <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                                <AlertTriangle className="h-4 w-4 shrink-0" />
                                <span>{vehicleValidationError}</span>
                              </div>
                            )}

                            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
                              {primaryVehiclesList.map((v) => {
                                const fit = evaluateVehicleForSellerDelivery(v, selectedListingDetail, activeOrder);
                                const isSelected = selectedVehicleType === v.type;
                                return (
                                  <button
                                    key={v.type}
                                    type="button"
                                    disabled={!fit.eligible}
                                    onClick={() => handleSelectVehicle(v.type)}
                                    className={`flex flex-col justify-between rounded-2xl border p-3.5 text-left transition ${
                                      !fit.eligible
                                        ? 'cursor-not-allowed border-slate-200 bg-slate-50/70 opacity-65'
                                        : isSelected
                                          ? 'border-orange-600 bg-orange-50/90 ring-2 ring-orange-500/30 shadow-sm'
                                          : 'border-[var(--color-border)] bg-white hover:border-orange-400'
                                    }`}
                                  >
                                    <div>
                                      <div className="flex items-center justify-between gap-2">
                                        <span className="text-xs font-extrabold text-[var(--color-text)]">
                                          {v.name}
                                        </span>
                                        {isSelected ? (
                                          <span className="inline-flex items-center gap-1 rounded-full bg-orange-600 px-2 py-0.5 text-[10px] font-bold text-white">
                                            <CheckCircle2 className="h-3 w-3" /> Selected
                                          </span>
                                        ) : fit.eligible ? (
                                          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                                            Available
                                          </span>
                                        ) : (
                                          <span className="rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-700">
                                            Restricted
                                          </span>
                                        )}
                                      </div>

                                      <img
                                        src={v.imageUrl || VEHICLE_FALLBACK_IMG[v.type]}
                                        alt={v.name}
                                        className="my-2 h-16 w-full rounded-xl bg-white object-contain p-1"
                                      />

                                      <p className="text-[11px] text-[var(--color-text-muted)]">
                                        {v.tagline || v.description}
                                      </p>
                                      <p className="mt-1.5 text-[11px] font-semibold text-slate-700">
                                        Max: {v.maxWeightKg} kg · {v.maxDimensionsCm.length}×{v.maxDimensionsCm.width}×
                                        {v.maxDimensionsCm.height} cm
                                      </p>
                                      {!fit.eligible && fit.reason && (
                                        <p className="mt-1.5 rounded-lg bg-red-50 px-2 py-1 text-[10px] font-semibold text-red-700">
                                          {fit.reason}
                                        </p>
                                      )}
                                    </div>
                                  </button>
                                );
                              })}
                            </div>

                            {selectedSellerVehicleObj ? (
                              <div className="rounded-xl border border-orange-200 bg-white px-3.5 py-2.5 text-xs">
                                <p className="font-bold text-slate-900">
                                  Selected Vehicle Details:{' '}
                                  <span className="text-orange-700">
                                    {selectedSellerVehicleObj.name} ({selectedSellerVehicleObj.type.replace(/_/g, ' ')})
                                  </span>
                                </p>
                                <p className="mt-0.5 text-[11px] text-slate-600">
                                  {selectedSellerVehicleObj.description} · Max Load: {selectedSellerVehicleObj.maxWeightKg} kg
                                  ({selectedSellerVehicleObj.maxDimensionsCm.length}×
                                  {selectedSellerVehicleObj.maxDimensionsCm.width}×
                                  {selectedSellerVehicleObj.maxDimensionsCm.height} cm)
                                </p>
                              </div>
                            ) : (
                              <p className="text-[11px] font-semibold text-amber-800">
                                Select a delivery vehicle above before submitting your delivery request.
                              </p>
                            )}
                          </div>

                          <div className="grid gap-3 sm:grid-cols-2">
                            <input
                              required
                              value={dropoffForm.fullName}
                              onChange={(e) => setDropoffForm((p) => ({ ...p, fullName: e.target.value }))}
                              placeholder="Receiver Full Name"
                              className="customer-input rounded-xl px-3 py-2 text-xs"
                            />
                            <input
                              required
                              value={dropoffForm.phone}
                              onChange={(e) => setDropoffForm((p) => ({ ...p, phone: e.target.value }))}
                              placeholder="Receiver Phone"
                              className="customer-input rounded-xl px-3 py-2 text-xs"
                            />
                            <input
                              required
                              value={dropoffForm.addressLine}
                              onChange={(e) => setDropoffForm((p) => ({ ...p, addressLine: e.target.value }))}
                              placeholder="Full Delivery Address"
                              className="customer-input sm:col-span-2 rounded-xl px-3 py-2 text-xs"
                            />
                            <input
                              required
                              value={dropoffForm.city}
                              onChange={(e) => setDropoffForm((p) => ({ ...p, city: e.target.value }))}
                              placeholder="City"
                              className="customer-input rounded-xl px-3 py-2 text-xs"
                            />
                            <input
                              required
                              value={dropoffForm.pincode}
                              onChange={(e) => setDropoffForm((p) => ({ ...p, pincode: e.target.value }))}
                              placeholder="6-digit PIN Code"
                              className="customer-input rounded-xl px-3 py-2 text-xs"
                            />
                          </div>
                        </>
                      )}

                      {selectedMethod === 'SELF_PICKUP' && (
                        <div className="space-y-3">
                          <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-700">
                            <p className="font-bold text-slate-900">Verified Seller Pickup Hub</p>
                            <p className="mt-0.5">
                              {pickupForm.contactName} — {pickupForm.addressLine || pickupForm.city}, {pickupForm.city}{' '}
                              {pickupForm.state} {pickupForm.pincode}
                            </p>
                          </div>
                          <div className="grid gap-3 sm:grid-cols-3">
                            <input
                              type="date"
                              required
                              value={pickupScheduleForm.preferredDate}
                              onChange={(e) =>
                                setPickupScheduleForm((p) => ({ ...p, preferredDate: e.target.value }))
                              }
                              className="customer-input rounded-xl px-3 py-2 text-xs"
                            />
                            <select
                              value={pickupScheduleForm.timeSlot}
                              onChange={(e) =>
                                setPickupScheduleForm((p) => ({ ...p, timeSlot: e.target.value }))
                              }
                              className="customer-input rounded-xl px-3 py-2 text-xs"
                            >
                              <option value="10:00 AM - 12:00 PM">10:00 AM - 12:00 PM</option>
                              <option value="11:00 AM - 1:00 PM">11:00 AM - 1:00 PM</option>
                              <option value="2:00 PM - 5:00 PM">2:00 PM - 5:00 PM</option>
                              <option value="5:00 PM - 8:00 PM">5:00 PM - 8:00 PM</option>
                            </select>
                            <input
                              value={pickupScheduleForm.notes}
                              onChange={(e) => setPickupScheduleForm((p) => ({ ...p, notes: e.target.value }))}
                              placeholder="Pickup note (optional)"
                              className="customer-input rounded-xl px-3 py-2 text-xs"
                            />
                          </div>
                        </div>
                      )}

                      {selectedMethod === 'MUTUAL_ARRANGEMENT' && (
                        <div className="grid gap-3 sm:grid-cols-3">
                          <input
                            required
                            value={mutualForm.meetingLocation}
                            onChange={(e) => setMutualForm((p) => ({ ...p, meetingLocation: e.target.value }))}
                            placeholder="Safe Meetup Location (Metro / Mall / Hub)"
                            className="customer-input sm:col-span-3 rounded-xl px-3 py-2 text-xs"
                          />
                          <input
                            type="date"
                            required
                            value={mutualForm.proposedDate}
                            onChange={(e) => setMutualForm((p) => ({ ...p, proposedDate: e.target.value }))}
                            className="customer-input rounded-xl px-3 py-2 text-xs"
                          />
                          <input
                            required
                            value={mutualForm.proposedTime}
                            onChange={(e) => setMutualForm((p) => ({ ...p, proposedTime: e.target.value }))}
                            placeholder="Preferred Time (e.g. 05:00 PM)"
                            className="customer-input rounded-xl px-3 py-2 text-xs"
                          />
                          <input
                            value={mutualForm.notes}
                            onChange={(e) => setMutualForm((p) => ({ ...p, notes: e.target.value }))}
                            placeholder="Handover note (optional)"
                            className="customer-input rounded-xl px-3 py-2 text-xs"
                          />
                        </div>
                      )}

                      {(() => {
                        const existingActive =
                          activeOrderDeliveryRequest &&
                          !TERMINAL_DELIVERY_REQUEST_STATUSES.includes(activeOrderDeliveryRequest.deliveryStatus)
                            ? activeOrderDeliveryRequest
                            : null;
                        const existingVehicle =
                          existingActive?.approvedVehicle ||
                          existingActive?.preferredVehicle ||
                          existingActive?.vehicleCategory ||
                          existingActive?.vehicleType ||
                          '';
                        const needsLegacyVehicle = Boolean(
                          existingActive &&
                            existingActive.deliveryMethod === 'SELLER_DELIVERY' &&
                            !existingVehicle
                        );
                        const isLockedRequest = Boolean(
                          existingActive &&
                            LOCKED_DELIVERY_REQUEST_STATUSES.includes(existingActive.deliveryStatus) &&
                            !needsLegacyVehicle
                        );
                        const isSameActiveRequest = Boolean(
                          existingActive &&
                            !needsLegacyVehicle &&
                            existingActive.deliveryMethod === selectedMethod &&
                            (selectedMethod !== 'SELLER_DELIVERY' || existingVehicle === selectedVehicleType)
                        );
                        const isBlockedDuplicate = isLockedRequest || isSameActiveRequest;
                        return (
                          <button
                            type="submit"
                            disabled={
                              savingMethod ||
                              isBlockedDuplicate ||
                              (selectedMethod === 'SELLER_DELIVERY' && !selectedVehicleType)
                            }
                            className="customer-btn-primary inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-xs font-bold disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            {savingMethod
                              ? 'Submitting Request...'
                              : isLockedRequest
                                ? 'Delivery Request Accepted & Active'
                                : isSameActiveRequest
                                  ? 'Delivery Request Already Submitted'
                                  : selectedMethod === 'SELLER_DELIVERY'
                                    ? 'Confirm Delivery Request'
                                    : 'Send Delivery Request to Seller'}
                          </button>
                        );
                      })()}
                    </form>

                    {/* Active Request Status, Buyer Fee Approval & Counter-Proposal Box */}
                    {activeOrderDeliveryRequest &&
                      activeOrderDeliveryRequest.deliveryMethod === selectedMethod && (
                        <div className="space-y-3 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface-soft)]/40 p-4 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-bold text-[var(--color-text)]">
                              Request Status: {activeOrderDeliveryRequest.deliveryStatus.replace(/_/g, ' ')}
                              {(activeOrderDeliveryRequest.vehicleCategory ||
                                activeOrderDeliveryRequest.preferredVehicle ||
                                activeOrderDeliveryRequest.vehicleType) && (
                                <span className="ml-2 rounded-full bg-orange-100 px-2.5 py-0.5 text-[11px] font-bold text-orange-800">
                                  Vehicle:{' '}
                                  {activeOrderDeliveryRequest.vehicleDetails?.name ||
                                    (
                                      activeOrderDeliveryRequest.vehicleCategory ||
                                      activeOrderDeliveryRequest.preferredVehicle ||
                                      activeOrderDeliveryRequest.vehicleType ||
                                      ''
                                    ).replace(/_/g, ' ')}
                                </span>
                              )}
                            </span>
                            {activeOrderDeliveryRequest.pickupOtp && (
                              <span className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-1 font-mono font-black text-emerald-700">
                                <KeyRound className="h-3.5 w-3.5" /> Collection OTP: {activeOrderDeliveryRequest.pickupOtp}
                              </span>
                            )}
                          </div>

                          {activeOrderDeliveryRequest.deliveryStatus === 'PENDING_SELLER_CONFIRMATION' && (
                            <p className="text-amber-700 font-semibold">
                              Waiting for Seller confirmation &amp; manual Delivery Boy assignment.
                            </p>
                          )}

                          {activeOrderDeliveryRequest.assignedDeliveryPartnerId &&
                            typeof activeOrderDeliveryRequest.assignedDeliveryPartnerId === 'object' && (
                              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3">
                                <div>
                                  <p className="font-bold text-emerald-900">
                                    Assigned Delivery Boy:{' '}
                                    {activeOrderDeliveryRequest.assignedDeliveryPartnerId.fullName}
                                  </p>
                                  <p className="text-[11px] text-emerald-800">
                                    {activeOrderDeliveryRequest.assignedDeliveryPartnerId.vehicleType.replace(/_/g, ' ')} ·{' '}
                                    <span className="font-mono font-bold">
                                      {activeOrderDeliveryRequest.assignedDeliveryPartnerId.registrationNumber}
                                    </span>
                                  </p>
                                </div>
                                {activeOrderDeliveryRequest.deliveryBookingId && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const bid =
                                        typeof activeOrderDeliveryRequest.deliveryBookingId === 'object' &&
                                        activeOrderDeliveryRequest.deliveryBookingId
                                          ? activeOrderDeliveryRequest.deliveryBookingId._id
                                          : String(activeOrderDeliveryRequest.deliveryBookingId || '');
                                      if (bid) setSelectedBookingId(bid);
                                      setActiveTab('ACTIVE');
                                    }}
                                    className="rounded-full bg-emerald-700 px-3.5 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-800"
                                  >
                                    Open Live Tracking -&gt;
                                  </button>
                                )}
                              </div>
                            )}

                          {['REJECTED', 'SELLER_REJECTED'].includes(activeOrderDeliveryRequest.deliveryStatus) && (
                            <p className="text-red-700 font-semibold">
                              Rejected by Seller: {activeOrderDeliveryRequest.rejectionReason || 'Choose another option above.'}
                            </p>
                          )}

                          {activeOrderDeliveryRequest.chargeApprovalStatus === 'PENDING_BUYER_APPROVAL' && (
                            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 p-3">
                              <div>
                                <p className="font-bold text-amber-900">
                                  Seller Proposed Delivery Fee: ₹{Number(activeOrderDeliveryRequest.deliveryCharge || 0).toLocaleString('en-IN')}
                                </p>
                                <p className="text-[11px] text-amber-800">
                                  Approve updated delivery charges to confirm Final Checkout.
                                </p>
                              </div>
                              <div className="flex gap-2">
                                <button
                                  type="button"
                                  disabled={savingMethod}
                                  onClick={() => handleConfirmDeliveryRequestByBuyer(true)}
                                  className="rounded-full bg-emerald-600 px-3.5 py-1.5 font-bold text-white"
                                >
                                  Approve Fee &amp; Confirm
                                </button>
                                <button
                                  type="button"
                                  disabled={savingMethod}
                                  onClick={() => handleConfirmDeliveryRequestByBuyer(false)}
                                  className="rounded-full bg-red-600 px-3.5 py-1.5 font-bold text-white"
                                >
                                  Decline
                                </button>
                              </div>
                            </div>
                          )}

                          {activeOrderDeliveryRequest.deliveryMethod === 'MUTUAL_ARRANGEMENT' &&
                            activeOrderDeliveryRequest.deliveryStatus === 'REQUESTED' &&
                            activeOrderDeliveryRequest.mutualArrangement?.lastProposedBy === 'SELLER' && (
                              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-orange-300 bg-orange-50 p-3">
                                <div>
                                  <p className="font-bold text-orange-900">
                                    Seller Counter-Proposal: {activeOrderDeliveryRequest.mutualArrangement.meetingLocation} on{' '}
                                    {activeOrderDeliveryRequest.mutualArrangement.proposedDate} at{' '}
                                    {activeOrderDeliveryRequest.mutualArrangement.proposedTime}
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  disabled={savingMethod}
                                  onClick={() => handleConfirmDeliveryRequestByBuyer(true)}
                                  className="rounded-full bg-orange-600 px-4 py-1.5 font-bold text-white"
                                >
                                  Confirm Meetup
                                </button>
                              </div>
                            )}

                          {activeOrderDeliveryRequest.deliveryStatus === 'ACCEPTED' &&
                            activeOrder.paymentStatus !== 'PAID' && (
                              <div className="mt-2 rounded-2xl border border-orange-200 bg-white p-4 space-y-2.5">
                                <h3 className="text-sm font-extrabold text-[var(--color-text)]">
                                  4. Final Checkout Summary
                                </h3>
                                <div className="flex justify-between">
                                  <span>Product Price</span>
                                  <span>₹{(checkoutSummary?.productPrice ?? activeOrder.itemPrice).toLocaleString('en-IN')}</span>
                                </div>
                                <div className="flex justify-between">
                                  <span>Delivery Charges ({selectedMethod.replace(/_/g, ' ')})</span>
                                  <span>₹{(checkoutSummary?.deliveryCharges ?? activeOrderDeliveryRequest.deliveryCharge ?? 0).toLocaleString('en-IN')}</span>
                                </div>
                                <div className="flex justify-between">
                                  <span>Applicable Taxes</span>
                                  <span>₹{(checkoutSummary?.taxAmount ?? activeOrderDeliveryRequest.taxAmount ?? 0).toLocaleString('en-IN')}</span>
                                </div>
                                <div className="flex justify-between border-t border-slate-200 pt-2 text-sm font-extrabold text-orange-700">
                                  <span>Total Payable</span>
                                  <span>
                                    ₹
                                    {(
                                      checkoutSummary?.totalPayable ??
                                      activeOrder.itemPrice +
                                        Number(activeOrderDeliveryRequest.deliveryCharge || 0) +
                                        Number(activeOrderDeliveryRequest.taxAmount || 0)
                                    ).toLocaleString('en-IN')}
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  disabled={payingOrder}
                                  onClick={() => handlePrepareCheckoutAndPay(true)}
                                  className="mt-2 w-full rounded-full bg-orange-600 px-5 py-2.5 text-xs font-extrabold text-white shadow-sm hover:bg-orange-700 disabled:opacity-60"
                                >
                                  {payingOrder ? 'Initializing Razorpay...' : 'Confirm Final Amount & Pay Now'}
                                </button>
                              </div>
                            )}
                        </div>
                      )}
                  </div>
                )}

                {/* Safe Payment Failure Retry Notice */}
                {paymentFailureMsg && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-xs text-red-800">
                    <div>
                      <p className="font-bold">Payment Attempt Incomplete</p>
                      <p className="mt-0.5">{paymentFailureMsg}</p>
                    </div>
                    <button
                      type="button"
                      disabled={payingOrder}
                      onClick={() => handlePrepareCheckoutAndPay(true)}
                      className="inline-flex items-center gap-1.5 rounded-full bg-red-600 px-4 py-2 font-bold text-white hover:bg-red-700"
                    >
                      <RotateCcw className="h-3.5 w-3.5" /> Retry Payment Safely
                    </button>
                  </div>
                )}

                {/* Order Confirmation Success Banner */}
                {orderSuccessData && (
                  <div className="customer-card border-2 border-emerald-500 bg-emerald-50/70 p-6 space-y-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-600 text-white">
                          <CheckCircle2 className="h-6 w-6" />
                        </div>
                        <div>
                          <h2 className="text-base font-extrabold text-emerald-950">
                            Order Confirmed &amp; Payment Verified!
                          </h2>
                          <p className="text-xs text-emerald-800">
                            Order #{orderSuccessData.orderNumber} · Payment ID: {orderSuccessData.paymentId}
                          </p>
                        </div>
                      </div>
                      <span className="rounded-full bg-emerald-600 px-3 py-1 text-xs font-bold text-white">
                        PAID · ₹{orderSuccessData.amountPaid.toLocaleString('en-IN')}
                      </span>
                    </div>
                    <div className="grid gap-3 rounded-xl bg-white p-3.5 text-xs sm:grid-cols-3">
                      <div>
                        <p className="text-slate-500">Product</p>
                        <p className="font-bold text-slate-900">{orderSuccessData.productTitle}</p>
                      </div>
                      <div>
                        <p className="text-slate-500">Delivery Method</p>
                        <p className="font-bold text-slate-900">
                          {orderSuccessData.deliveryMethod.replace(/_/g, ' ')}
                        </p>
                      </div>
                      <div>
                        <p className="text-slate-500">Estimated Delivery</p>
                        <p className="font-bold text-slate-900">
                          {orderSuccessData.estimatedDeliveryAt
                            ? new Date(orderSuccessData.estimatedDeliveryAt).toLocaleString('en-IN')
                            : 'Scheduled per confirmation'}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setTrackingOrderId(orderSuccessData.orderId);
                          setActiveTab('ACTIVE');
                        }}
                        className="customer-btn-primary inline-flex items-center gap-1.5 rounded-full px-5 py-2 text-xs font-bold"
                      >
                        <Truck className="h-3.5 w-3.5" /> Track Order Live
                      </button>
                      <Link
                        to="/"
                        className="customer-btn-secondary inline-flex items-center gap-1.5 rounded-full px-5 py-2 text-xs font-bold"
                      >
                        Continue Shopping
                      </Link>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )
      ) : (
        /* ACTIVE TRACKING OR HISTORY TAB */
        (() => {
          const visibleList = activeTab === 'ACTIVE' ? activeDeliveries : historicalDeliveries;
          if (visibleList.length === 0 && !orderTracking) {
            return (
              <EmptyStateCard
                icon={Truck}
                title={activeTab === 'ACTIVE' ? 'No active deliveries in transit' : 'No completed or cancelled bookings yet'}
                subtitle="Book a SWAYYSL vehicle from an accepted offer or negotiated order to track pickup and doorstep OTP delivery."
                actionLabel={bookableOrders.length > 0 ? 'Book Delivery Now' : 'View Price Offers'}
                actionTo={bookableOrders.length > 0 ? undefined : '/buyer/offers'}
                onAction={bookableOrders.length > 0 ? () => setActiveTab('BOOK') : undefined}
              />
            );
          }

          if (visibleList.length === 0 && orderTracking) {
            return (
              <div className="customer-card p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-border)] pb-4">
                  <div>
                    <h2 className="text-base font-extrabold text-[var(--color-text)]">
                      Live Order Tracking — #{orderTracking.order.orderNumber}
                    </h2>
                    <p className="text-xs text-[var(--color-text-muted)]">
                      Method: {orderTracking.deliveryMethod.replace(/_/g, ' ')} · Status: {orderTracking.order.status.replace(/_/g, ' ')}
                    </p>
                  </div>
                  <StatusBadge label={`Payment: ${orderTracking.order.paymentStatus}`} tone="success" />
                </div>
                {orderTracking.pickupOtpForBuyer && (
                  <div className="flex items-center justify-between rounded-2xl border border-emerald-300 bg-emerald-50 p-4 text-xs">
                    <div>
                      <p className="font-bold text-emerald-950">Collection Verification OTP</p>
                      <p className="text-emerald-800">Share this code with the Seller ONLY when inspecting &amp; collecting your item.</p>
                    </div>
                    <span className="rounded-xl bg-white px-4 py-2 font-mono text-lg font-black text-emerald-700">
                      {orderTracking.pickupOtpForBuyer}
                    </span>
                  </div>
                )}
                <div className="grid gap-3 sm:grid-cols-5">
                  {orderTracking.timeline.map((stage, i) => (
                    <div
                      key={stage.key}
                      className={`rounded-2xl border p-3 text-center text-xs ${
                        stage.completed
                          ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                          : stage.state === 'active'
                            ? 'border-orange-400 bg-orange-50 text-orange-900'
                            : 'border-[var(--color-border)] bg-slate-50 text-slate-400'
                      }`}
                    >
                      <p className="font-extrabold">
                        {i + 1}. {stage.label}
                      </p>
                      <p className="mt-0.5 text-[10px] uppercase">{stage.state}</p>
                    </div>
                  ))}
                </div>
              </div>
            );
          }

          const current =
            visibleList.find((b) => b._id === selectedBooking?._id) || visibleList[0];
          const riderObj = current.riderId && typeof current.riderId === 'object' ? current.riderId : null;
          const currentStepIdx = resolveLifecycleStepIndex(current.status);
          const canCancel =
            !['PICKED_UP', 'OUT_FOR_DELIVERY', 'IN_TRANSIT', 'REACHED_CUSTOMER_LOCATION', 'REACHED_DESTINATION', 'DELIVERED', 'DELIVERY_FAILED', 'CANCELLED', 'REFUNDED'].includes(
              current.status
            );

          return (
            <div className="grid gap-5 lg:grid-cols-12">
              {/* Bookings List */}
              <div className="space-y-3 lg:col-span-4">
                {visibleList.map((b) => (
                  <button
                    key={b._id}
                    type="button"
                    onClick={() => setSelectedBookingId(b._id)}
                    className={`customer-card w-full p-4 text-left transition ${
                      current._id === b._id ? 'ring-2 ring-orange-500' : 'hover:border-orange-300'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-extrabold text-[var(--color-text)]">
                        {b.bookingNumber}
                      </span>
                      <StatusBadge label={b.status.replace(/_/g, ' ')} tone={getToneForStatus(b.status)} />
                    </div>
                    <p className="mt-1 truncate text-xs font-semibold text-orange-700">
                      {typeof b.listingId === 'object' ? b.listingId?.title : 'Order Delivery'}
                    </p>
                    <p className="mt-1 text-[11px] text-[var(--color-text-muted)]">
                      {b.vehicleType.replace(/_/g, ' ')} · {b.quotation.distanceKm} km · ₹
                      {b.quotation.deliveryTotal.toLocaleString('en-IN')}
                    </p>
                  </button>
                ))}
              </div>

              {/* Live Tracking Detail Card */}
              <div className="customer-card p-5 space-y-5 lg:col-span-8">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--color-border)] pb-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-extrabold text-[var(--color-text)]">
                        {current.bookingNumber}
                      </h2>
                      <StatusBadge label={current.status.replace(/_/g, ' ')} tone={getToneForStatus(current.status)} />
                      {current.sellerReadyAt && (
                        <StatusBadge label="Seller Ready for Pickup" tone="success" />
                      )}
                    </div>
                    <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                      {current.pickup.city} {'->'} {current.dropoff.city} ({current.quotation.distanceKm} km · Est.{' '}
                      {current.quotation.estimatedMinutes} mins)
                      {current.preferredDeliveryTime ? ` · Window: ${current.preferredDeliveryTime}` : ''}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {current.paymentStatus !== 'PAID' &&
                      current.paymentMethod === 'RAZORPAY' &&
                      !['CANCELLED', 'REFUNDED'].includes(current.status) && (
                        <button
                          type="button"
                          onClick={() => runRazorpayFlowForBooking(current)}
                          className="customer-btn-primary inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold"
                        >
                          <CreditCard className="h-3.5 w-3.5" /> Pay &amp; Dispatch Rider
                        </button>
                      )}
                    {canCancel && (
                      <button
                        type="button"
                        onClick={() => setCancelTarget(current)}
                        className="inline-flex items-center gap-1 rounded-full border border-red-200 px-3.5 py-2 text-xs font-semibold text-red-600 hover:bg-red-50"
                      >
                        <XCircle className="h-3.5 w-3.5" /> Cancel Booking
                      </button>
                    )}
                  </div>
                </div>

                {/* Progress Stepper */}
                <div className="grid grid-cols-4 gap-2 sm:grid-cols-7">
                  {LIFECYCLE_STEPS.map((step, i) => {
                    const completed = currentStepIdx >= i;
                    return (
                      <div key={step.key} className="flex flex-col items-center text-center">
                        <div
                          className={`flex h-7 w-7 items-center justify-center rounded-full text-[11px] font-bold ${
                            completed
                              ? 'bg-orange-600 text-white'
                              : 'bg-slate-100 text-slate-400'
                          }`}
                        >
                          {completed ? <CheckCircle2 className="h-4 w-4" /> : i + 1}
                        </div>
                        <span className="mt-1 text-[10px] font-semibold text-[var(--color-text)]">
                          {step.label}
                        </span>
                      </div>
                    );
                  })}
                </div>

                {/* Alternative Vehicle Approval Prompt */}
                {current.vehicleApprovalStatus === 'PENDING_CUSTOMER_APPROVAL' &&
                  current.proposedAlternativeVehicle && (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-orange-300 bg-orange-50 p-4 text-xs text-black">
                      <div>
                        <p className="font-bold">
                          Seller Proposed Alternative Vehicle: {current.proposedAlternativeVehicle.replace(/_/g, ' ')}
                        </p>
                        <p className="mt-0.5 text-[11px]">
                          {current.vehicleProposalNote ||
                            `Requested ${current.vehicleType.replace(/_/g, ' ')} is currently unavailable. Approve to let the seller assign a delivery boy with this vehicle.`}
                        </p>
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={savingMethod}
                          onClick={() => handleRespondVehicleProposal(current._id, true)}
                          className="rounded-full bg-emerald-600 px-4 py-1.5 font-bold text-white hover:bg-emerald-700"
                        >
                          Approve Vehicle
                        </button>
                        <button
                          type="button"
                          disabled={savingMethod}
                          onClick={() => handleRespondVehicleProposal(current._id, false)}
                          className="rounded-full border border-red-300 bg-white px-4 py-1.5 font-bold text-red-700 hover:bg-red-50"
                        >
                          Decline
                        </button>
                      </div>
                    </div>
                  )}

                {/* Seller Review / Manual Assignment Wait Notice */}
                {['DELIVERY_REQUESTED', 'SELLER_ACCEPTED', 'ASSIGNMENT_REJECTED', 'PENDING_ASSIGNMENT', 'DELIVERY_BOY_ASSIGNED', 'RIDER_ASSIGNED'].includes(
                  current.status
                ) && (
                  <div className="flex items-start gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-black">
                    <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                    <div>
                      <p className="font-bold">
                        {current.status === 'DELIVERY_REQUESTED'
                          ? 'Sent to Seller for Review'
                          : ['DELIVERY_BOY_ASSIGNED', 'RIDER_ASSIGNED'].includes(current.status)
                            ? 'Delivery Boy Assigned — Waiting for Acceptance'
                            : current.status === 'ASSIGNMENT_REJECTED'
                              ? 'Seller Reassigning Another Verified Delivery Boy'
                              : 'Seller Selecting Verified Delivery Boy'}
                      </p>
                      <p className="mt-0.5">
                        Your preferred vehicle ({current.vehicleType.replace(/_/g, ' ')}) is locked. The seller reviews your request and manually assigns a verified Delivery Boy.
                      </p>
                    </div>
                  </div>
                )}

                {/* Customer Doorstep OTP */}
                {current.deliveryOtp && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-300 bg-emerald-50 p-4">
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-600 text-white">
                        <KeyRound className="h-5 w-5" />
                      </div>
                      <div>
                        <p className="text-xs font-extrabold text-emerald-900">
                          Your Doorstep Delivery OTP
                        </p>
                        <p className="text-[11px] text-emerald-800">
                          Share this code ONLY when inspecting and receiving the product from the rider.
                        </p>
                      </div>
                    </div>
                    <span className="rounded-xl bg-white px-4 py-2 font-mono text-lg font-black tracking-widest text-emerald-700 shadow-xs">
                      {current.deliveryOtp}
                    </span>
                  </div>
                )}

                {/* Pending Assignment Notice */}
                {false && current.status === 'PENDING_ASSIGNMENT' && (
                  <div className="flex items-start gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-900">
                    <Clock className="mt-0.5 h-4 w-4 shrink-0" />
                    <div>
                      <p className="font-bold">Searching for Nearest Verified Rider</p>
                      <p className="mt-0.5">
                        Your payment is confirmed, and SWAYYSL is dispatching nearby {current.vehicleType.replace(/_/g, ' ')} partners. Admin can also manually assign a rider, or you can cancel anytime prior to pickup for a full refund.
                      </p>
                    </div>
                  </div>
                )}

                {/* Rider Profile & Live Coordinates */}
                {riderObj && (
                  <div className="grid gap-4 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface-soft)]/50 p-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-orange-700">
                        <UserCheck className="h-3.5 w-3.5" /> Assigned Delivery Partner
                      </p>
                      <p className="flex items-center gap-1.5 text-sm font-bold text-[var(--color-text)]">
                        {riderObj.fullName}
                        <BadgeCheck className="h-4 w-4 text-emerald-600" />
                      </p>
                      <p className="text-xs text-[var(--color-text-muted)]">
                        {riderObj.vehicleModel || riderObj.vehicleType.replace(/_/g, ' ')} · Reg:{' '}
                        <span className="font-semibold">{riderObj.registrationNumber}</span>
                      </p>
                      <p className="text-xs text-[var(--color-text-muted)]">
                        Rating: {Number(riderObj.rating || 5).toFixed(1)} ★ · Zone: {riderObj.city}
                      </p>
                    </div>

                    <div className="space-y-1.5">
                      <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                        <Navigation className="h-3.5 w-3.5" /> Live Telemetry
                      </p>
                      {current.liveLocation?.lat && current.liveLocation?.lng ? (
                        <>
                          <p className="font-mono text-xs font-semibold text-[var(--color-text)]">
                            GPS: {current.liveLocation.lat.toFixed(5)}, {current.liveLocation.lng.toFixed(5)}
                          </p>
                          <p className="text-[11px] text-[var(--color-text-muted)]">
                            Speed: {current.liveLocation.speedKmH || 0} km/h · Updated{' '}
                            {current.liveLocation.updatedAt
                              ? new Date(current.liveLocation.updatedAt).toLocaleTimeString()
                              : 'just now'}
                          </p>
                          <a
                            href={`https://www.google.com/maps?q=${current.liveLocation.lat},${current.liveLocation.lng}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-xs font-bold text-orange-600 hover:underline"
                          >
                            <MapPin className="h-3.5 w-3.5" /> View Rider on Map
                          </a>
                        </>
                      ) : (
                        <p className="text-xs text-[var(--color-text-muted)]">
                          Waiting for rider&apos;s next live GPS ping.
                        </p>
                      )}
                    </div>
                  </div>
                )}

                {/* Fare & Status History */}
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="rounded-2xl border border-[var(--color-border)] p-4 text-xs space-y-1">
                    <p className="font-bold text-[var(--color-text)]">Payment &amp; Charges</p>
                    <p>Product Amount: ₹{current.quotation.productAmount.toLocaleString('en-IN')}</p>
                    <p>Delivery Charge: ₹{current.quotation.deliveryTotal.toLocaleString('en-IN')}</p>
                    <p>Payment Status: <span className="font-bold">{current.paymentStatus}</span></p>
                    {current.refundStatus && current.refundStatus !== 'NONE' && (
                      <p className="font-semibold text-amber-700">Refund Status: {current.refundStatus}</p>
                    )}
                    <Link to="/buyer/orders" className="mt-2 inline-block text-orange-600 font-semibold hover:underline">
                      View Linked Order Details -&gt;
                    </Link>
                  </div>

                  <div className="rounded-2xl border border-[var(--color-border)] p-4 text-xs">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <p className="font-bold text-[var(--color-text)]">Status Timeline</p>
                      <div className="flex flex-wrap gap-2 text-[11px] text-[var(--color-text-muted)]">
                        {current.pickedUpAt && (
                          <span>Picked up: {new Date(current.pickedUpAt).toLocaleString('en-IN')}</span>
                        )}
                        {current.deliveredAt && (
                          <span className="font-semibold text-emerald-700">
                            Delivered: {new Date(current.deliveredAt).toLocaleString('en-IN')}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="max-h-36 space-y-1.5 overflow-y-auto pr-1">
                      {(current.statusHistory || []).slice().reverse().map((h, idx) => (
                        <div key={idx} className="border-l-2 border-orange-300 pl-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="font-semibold text-[var(--color-text)]">{h.status.replace(/_/g, ' ')}</p>
                            {h.createdAt && (
                              <span className="text-[10px] text-[var(--color-text-muted)]">
                                {new Date(h.createdAt).toLocaleTimeString('en-IN', {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-[var(--color-text-muted)]">{h.note}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          );
        })()
      )}

      <ConfirmModal
        open={Boolean(cancelTarget)}
        title={`Cancel Delivery ${cancelTarget?.bookingNumber || ''}?`}
        description="You can cancel any booking before the rider picks up the parcel. Paid delivery charges will automatically move into refund processing."
        confirmLabel="Cancel Delivery"
        danger
        loading={cancelling}
        onConfirm={handleConfirmCancelBooking}
        onCancel={() => setCancelTarget(null)}
      />
    </div>
  );
}
