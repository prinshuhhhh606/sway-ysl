import { apiClient } from './axiosInstance';
import type { ApiEnvelope } from '../types/auth.types';
import type {
  AlternativeVehicleSuggestion,
  DeliveryBookingItem,
  DeliveryBoyItem,
  DeliveryMethodType,
  DeliveryPricingConfig,
  DeliveryQuotationResponse,
  DeliveryRequestItem,
  DeliveryVehicleConfig,
  DeliveryVehicleType,
  EligibleRiderSummary,
  OrderItem,
  OrderTrackingResponse,
  RejectedAssignmentItem,
  SellerDeliveryDashboardResponse,
  SellerDeliveryTab,
} from '../types/seller.types';

export interface AddressLocationPayload {
  contactName?: string;
  fullName?: string;
  phone?: string;
  addressLine?: string;
  area?: string;
  city: string;
  state?: string;
  pincode?: string;
  lat?: number | null;
  lng?: number | null;
}

export const deliveryApi = {
  // Public / Buyer Quotation & Booking
  getVehiclesAndConfig: () =>
    apiClient.get<
      ApiEnvelope<{ vehicles: DeliveryVehicleConfig[]; pricingConfig: DeliveryPricingConfig }>
    >('/delivery/vehicles'),

  getEligibleVehicles: (payload: {
    orderId?: string;
    listingId?: string;
    pickup?: Partial<AddressLocationPayload>;
    dropoff?: Partial<AddressLocationPayload>;
    productWeightKg?: number;
    productDimensions?: { lengthCm?: number; widthCm?: number; heightCm?: number };
    productCategory?: string;
    preferredDeliveryTime?: string;
    waitingMinutes?: number;
    deliverySpeed?: 'STANDARD' | 'EXPRESS';
  }) => apiClient.post<ApiEnvelope<DeliveryQuotationResponse>>('/delivery/eligible-vehicles', payload),

  quoteDelivery: (payload: {
    orderId?: string;
    listingId?: string;
    pickup?: Partial<AddressLocationPayload>;
    dropoff?: Partial<AddressLocationPayload>;
    productWeightKg?: number;
    productDimensions?: { lengthCm?: number; widthCm?: number; heightCm?: number };
    productCategory?: string;
    preferredDeliveryTime?: string;
    waitingMinutes?: number;
    deliverySpeed?: 'STANDARD' | 'EXPRESS';
  }) => apiClient.post<ApiEnvelope<DeliveryQuotationResponse>>('/delivery/quote', payload),

  // Delivery Request Workflow (all 4 methods)
  createDeliveryRequest: (payload: {
    orderId: string;
    deliveryMethod: DeliveryMethodType;
    deliverySpeed?: 'STANDARD' | 'EXPRESS';
    vehicleCategory?: DeliveryVehicleType | null;
    vehicleType?: DeliveryVehicleType | null;
    preferredVehicle?: DeliveryVehicleType | null;
    deliveryAddress?: Partial<AddressLocationPayload>;
    pickupAddress?: Partial<AddressLocationPayload>;
    deliveryCoordinates?: { lat?: number; lng?: number };
    pickupCoordinates?: { lat?: number; lng?: number };
    pickupSchedule?: { preferredDate: string; timeSlot: string; notes?: string };
    mutualArrangement?: { meetingLocation: string; proposedDate: string; proposedTime: string; notes?: string };
    idempotencyKey?: string;
  }) =>
    apiClient.post<ApiEnvelope<{ deliveryRequest: DeliveryRequestItem }>>(
      '/delivery-requests',
      payload
    ),

  getMyDeliveryRequests: () =>
    apiClient.get<ApiEnvelope<{ deliveryRequests: DeliveryRequestItem[] }>>(
      '/delivery-requests/my'
    ),

  getSellerDeliveryRequests: () =>
    apiClient.get<ApiEnvelope<{ deliveryRequests: DeliveryRequestItem[] }>>(
      '/delivery-requests/seller'
    ),

  getDeliveryRequestById: (requestId: string) =>
    apiClient.get<ApiEnvelope<{ deliveryRequest: DeliveryRequestItem }>>(
      `/delivery-requests/${requestId}`
    ),

  confirmDeliveryRequest: (
    requestId: string,
    payload?: { approveCharges?: boolean; reason?: string }
  ) =>
    apiClient.patch<ApiEnvelope<{ deliveryRequest: DeliveryRequestItem }>>(
      `/delivery-requests/${requestId}/confirm`,
      payload || {}
    ),

  acceptDeliveryRequest: (
    requestId: string,
    payload?: {
      deliveryCharge?: number;
      estimatedDays?: number;
      estimatedDeliveryAt?: string;
      preferredDate?: string;
      timeSlot?: string;
      meetingLocation?: string;
      proposedDate?: string;
      proposedTime?: string;
      note?: string;
    }
  ) =>
    apiClient.patch<ApiEnvelope<{ deliveryRequest: DeliveryRequestItem }>>(
      `/delivery-requests/${requestId}/accept`,
      payload || {}
    ),

  rejectDeliveryRequest: (requestId: string, reason: string) =>
    apiClient.patch<ApiEnvelope<{ deliveryRequest: DeliveryRequestItem }>>(
      `/delivery-requests/${requestId}/reject`,
      { reason }
    ),

  verifyHandoverOtp: (requestId: string, otp: string) =>
    apiClient.patch<
      ApiEnvelope<{ verified?: boolean; alreadyVerified?: boolean; deliveryRequest: DeliveryRequestItem; order?: OrderItem }>
    >(`/delivery-requests/${requestId}/verify-otp`, { otp }),

  getEligibleRidersForRequest: (requestId: string) =>
    apiClient.get<
      ApiEnvelope<{
        targetVehicleType: DeliveryVehicleType;
        eligibleRiders: EligibleRiderSummary[];
        compatibleAlternativeVehicles: AlternativeVehicleSuggestion[];
      }>
    >(`/delivery-requests/${requestId}/eligible-riders`),

  assignRiderToRequest: (requestId: string, payload: { riderId: string; reason?: string }) =>
    apiClient.post<ApiEnvelope<{ delivery: DeliveryBookingItem; deliveryRequest: DeliveryRequestItem }>>(
      `/delivery-requests/${requestId}/assign-rider`,
      payload
    ),

  getOrderTracking: (orderId: string) =>
    apiClient.get<ApiEnvelope<OrderTrackingResponse>>(`/orders/${orderId}/tracking`),

  getAdminDeliveryRequests: (params?: { method?: string; status?: string }) =>
    apiClient.get<ApiEnvelope<{ deliveryRequests: DeliveryRequestItem[] }>>(
      '/admin/delivery-requests',
      { params }
    ),

  bookDelivery: (payload: {
    orderId: string;
    vehicleType: DeliveryVehicleType;
    pickup?: Partial<AddressLocationPayload>;
    dropoff: AddressLocationPayload & { addressLine: string };
    productWeightKg?: number;
    productDimensions?: { lengthCm?: number; widthCm?: number; heightCm?: number };
    productCategory?: string;
    preferredDeliveryTime?: string;
    deliverySpeed?: 'STANDARD' | 'EXPRESS';
    waitingMinutes?: number;
    paymentMethod?: 'RAZORPAY' | 'COD_DELIVERY';
    instructions?: string;
    specialHandlingInstructions?: string;
    idempotencyKey?: string;
  }) =>
    apiClient.post<
      ApiEnvelope<{
        delivery: DeliveryBookingItem;
        order?: OrderItem;
        idempotent?: boolean;
      }>
    >('/delivery/book', payload),

  initiatePayment: (deliveryId: string) =>
    apiClient.post<
      ApiEnvelope<{
        alreadyPaid?: boolean;
        razorpayConfigured: boolean;
        mode: string;
        message?: string;
        razorpayKeyId?: string;
        razorpayOrderId?: string;
        amount: number;
        currency: string;
        deliveryId: string;
        bookingNumber: string;
        delivery?: DeliveryBookingItem;
      }>
    >(`/delivery/${deliveryId}/payment/initiate`),

  verifyPayment: (
    deliveryId: string,
    payload: {
      razorpayOrderId: string;
      razorpayPaymentId: string;
      razorpaySignature: string;
    }
  ) =>
    apiClient.post<
      ApiEnvelope<{ verified?: boolean; alreadyVerified?: boolean; delivery: DeliveryBookingItem }>
    >(`/delivery/${deliveryId}/payment/verify`, payload),

  failPayment: (deliveryId: string, reason?: string) =>
    apiClient.post<ApiEnvelope<{ delivery: DeliveryBookingItem }>>(
      `/delivery/${deliveryId}/payment/fail`,
      { reason }
    ),

  cancelBooking: (deliveryId: string, reason?: string) =>
    apiClient.post<ApiEnvelope<{ delivery: DeliveryBookingItem }>>(
      `/delivery/${deliveryId}/cancel`,
      { reason }
    ),

  getMyBookings: () =>
    apiClient.get<ApiEnvelope<{ deliveries: DeliveryBookingItem[] }>>('/delivery/my-bookings'),

  getDeliveryById: (deliveryId: string) =>
    apiClient.get<ApiEnvelope<{ delivery: DeliveryBookingItem }>>(`/delivery/${deliveryId}`),

  // Seller Delivery Queue & Manual Assignment
  getSellerDeliveryDashboard: (params?: {
    tab?: SellerDeliveryTab;
    page?: number;
    limit?: number;
  }) =>
    apiClient.get<ApiEnvelope<SellerDeliveryDashboardResponse>>('/delivery/seller/dashboard', {
      params,
    }),

  getSellerDeliveries: () =>
    apiClient.get<ApiEnvelope<{ deliveries: DeliveryBookingItem[] }>>('/delivery/seller/orders'),

  sellerAcceptDelivery: (deliveryId: string, note?: string) =>
    apiClient.post<ApiEnvelope<{ delivery: DeliveryBookingItem }>>(
      `/delivery/${deliveryId}/seller-accept`,
      { note }
    ),

  sellerRejectDelivery: (deliveryId: string, reason: string) =>
    apiClient.post<ApiEnvelope<{ delivery: DeliveryBookingItem }>>(
      `/delivery/${deliveryId}/seller-reject`,
      { reason }
    ),

  getEligibleRidersForDelivery: (deliveryId: string) =>
    apiClient.get<
      ApiEnvelope<{
        targetVehicleType: DeliveryVehicleType;
        eligibleRiders: EligibleRiderSummary[];
        compatibleAlternativeVehicles: AlternativeVehicleSuggestion[];
      }>
    >(`/delivery/${deliveryId}/eligible-riders`),

  proposeAlternativeVehicle: (
    deliveryId: string,
    payload: { alternativeVehicleType: DeliveryVehicleType; note?: string }
  ) =>
    apiClient.post<ApiEnvelope<{ delivery: DeliveryBookingItem }>>(
      `/delivery/${deliveryId}/propose-vehicle`,
      payload
    ),

  respondVehicleProposal: (
    deliveryId: string,
    payload: { approved: boolean; reason?: string }
  ) =>
    apiClient.post<ApiEnvelope<{ delivery: DeliveryBookingItem }>>(
      `/delivery/${deliveryId}/approve-vehicle`,
      payload
    ),

  sellerAssignRider: (deliveryId: string, payload: { riderId: string; reason?: string }) =>
    apiClient.post<ApiEnvelope<{ delivery: DeliveryBookingItem }>>(
      `/delivery/${deliveryId}/assign`,
      payload
    ),

  markSellerReadyForPickup: (deliveryId: string, note?: string) =>
    apiClient.post<ApiEnvelope<{ delivery: DeliveryBookingItem }>>(
      `/delivery/${deliveryId}/ready-for-pickup`,
      { note }
    ),

  sellerConfirmPickupOtp: (deliveryId: string, payload: { otp: string }) =>
    apiClient.post<ApiEnvelope<{ delivery: DeliveryBookingItem }>>(
      `/delivery/${deliveryId}/seller-confirm-pickup`,
      payload
    ),

  // Rider / Delivery Boy Panel
  applyRiderPublic: (formOrPayload: FormData | Record<string, unknown>) =>
    formOrPayload instanceof FormData
      ? apiClient.post<
          ApiEnvelope<{
            application: DeliveryBoyItem;
          }>
        >('/delivery/rider/apply', formOrPayload, {
          headers: { 'Content-Type': 'multipart/form-data' },
        })
      : apiClient.post<ApiEnvelope<{ application: DeliveryBoyItem }>>(
          '/delivery/rider/apply',
          formOrPayload
        ),

  checkRiderApplicationStatus: (email: string) =>
    apiClient.post<
      ApiEnvelope<{
        status: 'NONE' | 'PENDING' | 'UNDER_REVIEW' | 'APPROVED' | 'REJECTED' | 'SUSPENDED';
        rejectionReason?: string;
        vehicleType?: string;
        registrationNumber?: string;
        city?: string;
      }>
    >('/delivery/rider/application-status', { email }),

  registerRider: (formOrPayload: FormData | Record<string, unknown>) =>
    formOrPayload instanceof FormData
      ? apiClient.post<ApiEnvelope<{ rider: DeliveryBoyItem }>>(
          '/delivery/rider/register',
          formOrPayload,
          { headers: { 'Content-Type': 'multipart/form-data' } }
        )
      : apiClient.post<ApiEnvelope<{ rider: DeliveryBoyItem }>>(
          '/delivery/rider/register',
          formOrPayload
        ),

  getRiderProfile: () =>
    apiClient.get<
      ApiEnvelope<{
        rider: DeliveryBoyItem | null;
        pendingRequests: DeliveryBookingItem[];
        activeDeliveries: DeliveryBookingItem[];
        history: DeliveryBookingItem[];
        rejectedAssignments?: RejectedAssignmentItem[];
      }>
    >('/delivery/rider/profile'),

  getRiderRequests: () =>
    apiClient.get<
      ApiEnvelope<{
        rider: DeliveryBoyItem | null;
        requests: DeliveryBookingItem[];
        activeDeliveries: DeliveryBookingItem[];
        history: DeliveryBookingItem[];
        rejectedAssignments?: RejectedAssignmentItem[];
      }>
    >('/delivery/rider/requests'),

  toggleRiderAvailability: (payload: {
    isOnline?: boolean;
    lat?: number;
    lng?: number;
    serviceZones?: string[];
  }) =>
    apiClient.patch<ApiEnvelope<{ rider: DeliveryBoyItem }>>(
      '/delivery/rider/availability',
      payload
    ),

  acceptRequest: (deliveryId: string) =>
    apiClient.post<ApiEnvelope<{ delivery: DeliveryBookingItem }>>(
      `/delivery/${deliveryId}/accept`
    ),

  rejectRequest: (deliveryId: string, reason?: string) =>
    apiClient.post<ApiEnvelope<{ delivery: DeliveryBookingItem }>>(
      `/delivery/${deliveryId}/reject`,
      { reason }
    ),

  markReachedPickup: (deliveryId: string, payload?: { lat?: number; lng?: number; note?: string }) =>
    apiClient.post<ApiEnvelope<{ delivery: DeliveryBookingItem }>>(
      `/delivery/${deliveryId}/reached-pickup`,
      payload || {}
    ),

  confirmPickupOtp: (deliveryId: string, payload: { otp: string; lat?: number; lng?: number }) =>
    apiClient.post<ApiEnvelope<{ delivery: DeliveryBookingItem }>>(
      `/delivery/${deliveryId}/pickup`,
      payload
    ),

  markInTransit: (
    deliveryId: string,
    payload?: {
      status?: 'OUT_FOR_DELIVERY' | 'IN_TRANSIT' | 'REACHED_CUSTOMER_LOCATION' | 'REACHED_DESTINATION';
      lat?: number;
      lng?: number;
      note?: string;
    }
  ) =>
    apiClient.post<ApiEnvelope<{ delivery: DeliveryBookingItem }>>(
      `/delivery/${deliveryId}/transit`,
      payload || {}
    ),

  updateLiveLocation: (
    deliveryId: string,
    payload: { lat: number; lng: number; heading?: number; speedKmH?: number }
  ) =>
    apiClient.post<ApiEnvelope<{ delivery: DeliveryBookingItem }>>(
      `/delivery/${deliveryId}/location`,
      payload
    ),

  verifyDeliveryOtp: (
    deliveryId: string,
    payload: { otp: string; proofNote?: string; lat?: number; lng?: number }
  ) =>
    apiClient.post<ApiEnvelope<{ delivery: DeliveryBookingItem }>>(
      `/delivery/${deliveryId}/verify-otp`,
      payload
    ),

  markFailed: (deliveryId: string, reason: string) =>
    apiClient.post<ApiEnvelope<{ delivery: DeliveryBookingItem }>>(
      `/delivery/${deliveryId}/fail`,
      { reason }
    ),

  // Admin & Super Admin Delivery Console
  getAdminDeliveries: (params?: { status?: string; vehicleType?: string; city?: string; page?: number }) =>
    apiClient.get<
      ApiEnvelope<{
        deliveries: DeliveryBookingItem[];
        summary: {
          total: number;
          pendingAssignmentCount: number;
          inTransitCount: number;
          deliveredCount: number;
          failedCount: number;
        };
      }>
    >('/admin/deliveries', { params }),

  getAdminDeliveryAnalytics: () =>
    apiClient.get<
      ApiEnvelope<{
        totalBookings: number;
        delivered: number;
        pendingAssignment: number;
        failed: number;
        cancelled: number;
        deliveryRevenue: number;
        riderPayouts: number;
        totalRiders: number;
        approvedRiders: number;
        onlineRiders: number;
        pendingRiders: number;
      }>
    >('/admin/deliveries/analytics'),

  manualAssignRider: (deliveryId: string, riderId: string, reason?: string) =>
    apiClient.patch<ApiEnvelope<{ delivery: DeliveryBookingItem }>>(
      `/admin/deliveries/${deliveryId}/assign`,
      { riderId, reason }
    ),

  getAdminRiders: (params?: { verificationStatus?: string; vehicleType?: string; city?: string }) =>
    apiClient.get<ApiEnvelope<{ riders: DeliveryBoyItem[] }>>('/admin/riders', { params }),

  verifyRiderByAdmin: (
    riderId: string,
    decision: 'APPROVED' | 'REJECTED' | 'SUSPENDED',
    reason?: string
  ) =>
    apiClient.patch<ApiEnvelope<{ rider: DeliveryBoyItem }>>(`/admin/riders/${riderId}/verify`, {
      decision,
      reason,
    }),

  getAdminDeliveryConfig: () =>
    apiClient.get<
      ApiEnvelope<{ vehicles: DeliveryVehicleConfig[]; pricingConfig: DeliveryPricingConfig }>
    >('/admin/delivery-config'),

  updateVehicleConfigByAdmin: (
    vehicleType: DeliveryVehicleType,
    payload: Partial<DeliveryVehicleConfig>
  ) =>
    apiClient.put<ApiEnvelope<{ vehicle: DeliveryVehicleConfig }>>(
      `/admin/delivery-config/vehicles/${vehicleType}`,
      payload
    ),

  updatePricingConfigByAdmin: (payload: Partial<DeliveryPricingConfig>) =>
    apiClient.put<ApiEnvelope<{ pricingConfig: DeliveryPricingConfig }>>(
      '/admin/delivery-config/pricing',
      payload
    ),

  getSuperAdminDeliveryPricing: () =>
    apiClient.get<
      ApiEnvelope<{ vehicles: DeliveryVehicleConfig[]; pricingConfig: DeliveryPricingConfig }>
    >('/super-admin/delivery-pricing'),

  updateSuperAdminDeliveryPricing: (
    payload: Partial<DeliveryPricingConfig> & { vehicles?: Partial<DeliveryVehicleConfig>[] }
  ) =>
    apiClient.put<
      ApiEnvelope<{ vehicles: DeliveryVehicleConfig[]; pricingConfig: DeliveryPricingConfig }>
    >('/super-admin/delivery-pricing', payload),
};
