import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  BadgeCheck,
  CheckCircle2,
  Clock,
  Compass,
  CreditCard,
  KeyRound,
  Lock,
  MapPin,
  Navigation,
  Package,
  RefreshCw,
  ShieldCheck,
  Truck,
  UserCheck,
  XCircle,
} from 'lucide-react';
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
  DeliveryBookingItem,
  DeliveryMethodType,
  DeliveryPricingConfig,
  DeliveryQuotationResponse,
  DeliveryVehicleConfig,
  DeliveryVehicleType,
  ListingItem,
  OrderItem,
} from '../../types/seller.types';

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
  { key: 'PAYMENT_COMPLETED', label: 'Paid' },
  { key: 'RIDER_ASSIGNED', label: 'Rider Found' },
  { key: 'RIDER_ACCEPTED', label: 'Rider Confirmed' },
  { key: 'REACHED_PICKUP', label: 'At Pickup' },
  { key: 'PICKED_UP', label: 'Picked Up' },
  { key: 'IN_TRANSIT', label: 'In Transit' },
  { key: 'REACHED_DESTINATION', label: 'Arriving' },
  { key: 'DELIVERED', label: 'Delivered' },
];

const VEHICLE_FALLBACK_IMG: Record<DeliveryVehicleType, string> = {
  TWO_WHEELER: '/images/vehicles/two-wheeler.svg',
  THREE_WHEELER: '/images/vehicles/three-wheeler.svg',
  MINI_PICKUP: '/images/vehicles/mini-pickup.svg',
  LARGE_TRANSPORT: '/images/vehicles/large-transport.svg',
};

function getOrderIdFromBooking(booking: DeliveryBookingItem): string {
  return typeof booking.orderId === 'object' && booking.orderId ? booking.orderId._id : String(booking.orderId || '');
}

function getToneForStatus(status: string): 'neutral' | 'success' | 'warning' | 'danger' | 'rose' {
  if (status === 'DELIVERED' || status === 'PAYMENT_COMPLETED' || status === 'RIDER_ACCEPTED') {
    return 'success';
  }
  if (['FAILED', 'CANCELLED', 'REFUNDED'].includes(status)) return 'danger';
  if (['PENDING_ASSIGNMENT', 'PAYMENT_PENDING', 'REFUND_PENDING', 'RIDER_ASSIGNED'].includes(status)) {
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
  const [vehicles, setVehicles] = useState<DeliveryVehicleConfig[]>([]);
  const [pricingConfig, setPricingConfig] = useState<DeliveryPricingConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Selected order & booking state
  const [selectedOrderId, setSelectedOrderId] = useState(paramOrderId);
  const [selectedListingDetail, setSelectedListingDetail] = useState<ListingItem | null>(null);
  const [selectedMethod, setSelectedMethod] = useState<DeliveryMethodType>('SWAYYSL_DELIVERY');
  const [savingMethod, setSavingMethod] = useState(false);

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
  const [instructions, setInstructions] = useState('');
  const [quoting, setQuoting] = useState(false);
  const [quoteData, setQuoteData] = useState<DeliveryQuotationResponse | null>(null);
  const [selectedVehicleType, setSelectedVehicleType] = useState<DeliveryVehicleType | ''>('');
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

  const loadAll = useCallback(async () => {
    setError('');
    try {
      const [ordersRes, bookingsRes, cfgRes] = await Promise.all([
        sellerApi.getBuyerOrders(),
        deliveryApi.getMyBookings(),
        deliveryApi.getVehiclesAndConfig(),
      ]);
      const fetchedOrders = ordersRes.data.data.orders || [];
      const fetchedBookings = bookingsRes.data.data.deliveries || [];
      setOrders(fetchedOrders);
      setBookings(fetchedBookings);
      setVehicles(cfgRes.data.data.vehicles || []);
      setPricingConfig(cfgRes.data.data.pricingConfig || null);

      if (paramBookingId && fetchedBookings.some((b) => b._id === paramBookingId)) {
        setSelectedBookingId(paramBookingId);
        setActiveTab('ACTIVE');
      } else if (paramOrderId) {
        setSelectedOrderId(paramOrderId);
        setActiveTab('BOOK');
      } else if (fetchedBookings.length > 0 && !selectedBookingId) {
        const firstActive =
          fetchedBookings.find((b) => !['DELIVERED', 'CANCELLED', 'REFUNDED', 'FAILED'].includes(b.status)) ||
          fetchedBookings[0];
        setSelectedBookingId(firstActive._id);
      } else if (!selectedOrderId) {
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
  }, [paramBookingId, paramOrderId, selectedBookingId, selectedOrderId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const activeOrder = useMemo(
    () => orders.find((o) => o._id === selectedOrderId) || null,
    [orders, selectedOrderId]
  );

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

  // Populate pickup/dropoff forms whenever activeOrder changes
  useEffect(() => {
    if (!activeOrder) return;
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
    if (activeOrder.deliveryMethod) {
      setSelectedMethod(activeOrder.deliveryMethod as DeliveryMethodType);
    } else {
      setSelectedMethod('SWAYYSL_DELIVERY');
    }
    setQuoteData(null);
    setSelectedVehicleType('');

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
      if (ev.eventType === 'delivery:updated') {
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

  const handleSaveDeliveryMethod = async (method: DeliveryMethodType) => {
    if (!activeOrder) return;
    setSelectedMethod(method);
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
      if (method !== 'SWAYYSL_DELIVERY') {
        pushToast(`Order confirmed with ${method.replace(/_/g, ' ')}. Check My Orders or Chat with Seller.`);
        await loadAll();
      } else {
        pushToast('SWAYYSL Delivery selected! Confirm pickup/drop-off addresses and choose a vehicle below.');
      }
    } catch (err) {
      pushToast(extractApiError(err, 'Could not update delivery method.'), 'error');
    } finally {
      setSavingMethod(false);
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
      const res = await deliveryApi.quoteDelivery({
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
        waitingMinutes: Number(waitingMinutes) || 0,
      });
      const q = res.data.data;
      setQuoteData(q);
      const preferredEligible =
        paramVehicle && q.quotes.find((item) => item.vehicleType === paramVehicle && item.eligible);
      const firstEligible = preferredEligible || q.quotes.find((item) => item.eligible);
      setSelectedVehicleType(firstEligible ? firstEligible.vehicleType : '');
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
      pushToast('Select an eligible delivery vehicle first.', 'error');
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
        waitingMinutes: Number(waitingMinutes) || 0,
        paymentMethod,
        instructions,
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

                            <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
                              {quoteData.quotes.map((q) => {
                                const isSelected = selectedVehicleType === q.vehicleType;
                                return (
                                  <button
                                    key={q.vehicleType}
                                    type="button"
                                    disabled={!q.eligible}
                                    onClick={() => setSelectedVehicleType(q.vehicleType)}
                                    className={`flex flex-col justify-between rounded-2xl border p-4 text-left transition ${
                                      !q.eligible
                                        ? 'cursor-not-allowed border-slate-200 bg-slate-50/70 opacity-65'
                                        : isSelected
                                          ? 'border-orange-600 bg-orange-50/80 ring-2 ring-orange-500/20'
                                          : 'border-[var(--color-border)] hover:border-orange-400'
                                    }`}
                                  >
                                    <div>
                                      <div className="flex items-center justify-between gap-2">
                                        <span className="text-xs font-extrabold text-[var(--color-text)]">
                                          {q.name}
                                        </span>
                                        {q.eligible ? (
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

                            {/* Step 5: Transparent Payment Summary & Booking */}
                            {selectedQuote && (
                              <div className="rounded-2xl border border-orange-200 bg-orange-50/40 p-5">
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
                                      disabled={bookingBusy}
                                      onClick={handleConfirmAndBookDelivery}
                                      className="w-full rounded-full bg-orange-600 px-5 py-3 text-xs font-extrabold text-white shadow-sm transition hover:bg-orange-700 disabled:opacity-60"
                                    >
                                      {bookingBusy
                                        ? 'Processing Booking...'
                                        : 'Confirm Vehicle & Proceed to Payment'}
                                    </button>
                                  </div>
                                </div>
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    )}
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
          if (visibleList.length === 0) {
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

          const current =
            visibleList.find((b) => b._id === selectedBooking?._id) || visibleList[0];
          const riderObj = current.riderId && typeof current.riderId === 'object' ? current.riderId : null;
          const currentStepIdx = LIFECYCLE_STEPS.findIndex((s) => s.key === current.status);
          const canCancel =
            !['PICKED_UP', 'IN_TRANSIT', 'REACHED_DESTINATION', 'DELIVERED', 'CANCELLED', 'REFUNDED'].includes(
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
                    <div className="flex items-center gap-2">
                      <h2 className="text-base font-extrabold text-[var(--color-text)]">
                        {current.bookingNumber}
                      </h2>
                      <StatusBadge label={current.status.replace(/_/g, ' ')} tone={getToneForStatus(current.status)} />
                    </div>
                    <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                      {current.pickup.city} {'->'} {current.dropoff.city} ({current.quotation.distanceKm} km · Est.{' '}
                      {current.quotation.estimatedMinutes} mins)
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
                <div className="grid grid-cols-4 gap-2 sm:grid-cols-8">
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
                        <span className="mt-1 text-[10px] font-semibold text-[var(--color-text-muted)]">
                          {step.label}
                        </span>
                      </div>
                    );
                  })}
                </div>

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
                {current.status === 'PENDING_ASSIGNMENT' && (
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
                    <p className="mb-2 font-bold text-[var(--color-text)]">Status Timeline</p>
                    <div className="max-h-36 space-y-1.5 overflow-y-auto pr-1">
                      {(current.statusHistory || []).slice().reverse().map((h, idx) => (
                        <div key={idx} className="border-l-2 border-orange-300 pl-2.5">
                          <p className="font-semibold text-[var(--color-text)]">{h.status.replace(/_/g, ' ')}</p>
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
