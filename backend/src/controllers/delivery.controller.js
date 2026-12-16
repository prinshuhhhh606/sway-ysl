import { DELIVERY_STATUSES } from '../models/Delivery.js';
import * as deliveryService from '../services/delivery.service.js';
import * as deliveryPricingService from '../services/deliveryPricing.service.js';
import { persistPrivateKycUpload } from '../middleware/upload.middleware.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';

// @desc    Parse comma-separated or JSON array serviceZones cleanly from JSON or multipart payload
// @layer   Controller Helper
// @access  Internal
// Ye helper multipart/form-data ya JSON payload se serviceZones array ko safely normalize karta hai.
function normalizeServiceZonesInput(rawZones) {
  if (Array.isArray(rawZones)) {
    return rawZones.map((z) => String(z).trim()).filter(Boolean);
  }
  if (typeof rawZones === 'string') {
    const trimmed = rawZones.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          return parsed.map((z) => String(z).trim()).filter(Boolean);
        }
      } catch {
        // Fallback to comma split
      }
    }
    return trimmed
      .split(',')
      .map((z) => z.trim())
      .filter(Boolean);
  }
  return [];
}

// @desc    Fetch active delivery vehicle tiers, capacities & serviceable zone configuration
// @route   GET /api/delivery/vehicles
// @access  Private (Authenticated User)
// Ye controller customer ko vehicle comparison aur serviceability preview ke liye active vehicles aur pricing rules return karta hai.
export const getDeliveryVehiclesAndConfig = asyncHandler(async (_req, res) => {
  const data = await deliveryPricingService.getDeliveryConfiguration({
    includeInactiveVehicles: false,
  });
  res.status(200).json(new ApiResponse(200, data, 'Delivery vehicles and pricing rules fetched'));
});

// @desc    Calculate itemized SWAYYSL delivery quotation & vehicle eligibility for a listing or order
// @route   POST /api/delivery/quote
// @access  Private (Buyer)
// Ye controller order/listing dimensions, distance aur zone check karke 4 vehicles ka fair price breakdown quote karta hai.
export const quoteDelivery = asyncHandler(async (req, res) => {
  const quote = await deliveryService.quoteDeliveryOptions(req.user, req.body);
  res.status(200).json(new ApiResponse(200, quote, 'Delivery quotation calculated'));
});

// @desc    Create confirmed customer delivery booking with locked vehicle fare (before payment/rider confirm)
// @route   POST /api/delivery/book
// @access  Private (Buyer)
// Ye controller customer dwara vehicle aur addresses confirm karne ke baad PAYMENT_PENDING delivery booking banata hai.
export const bookDelivery = asyncHandler(async (req, res) => {
  const result = await deliveryService.createDeliveryBooking(req.user, req.body, {
    ip: req.ip,
    userAgent: req.get('user-agent') || '',
    idempotencyKey: req.headers['idempotency-key']?.toString().trim() || '',
  });
  const statusCode = result.idempotent ? 200 : 201;
  res
    .status(statusCode)
    .json(
      new ApiResponse(
        statusCode,
        result,
        result.idempotent
          ? 'Existing idempotent delivery booking returned'
          : 'Delivery booking created; complete payment to dispatch nearest rider'
      )
    );
});

// @desc    Initialize Razorpay order for pending delivery payment from server-verified total
// @route   POST /api/delivery/:id/payment/initiate
// @access  Private (Booking Buyer)
// Ye controller customer delivery payment ke liye backend se verified amount par Razorpay order generate karta hai.
export const initiatePayment = asyncHandler(async (req, res) => {
  const data = await deliveryService.initiateDeliveryPayment(req.params.id, req.user._id);
  res.status(200).json(new ApiResponse(200, data, 'Delivery payment initialized'));
});

// @desc    Verify Razorpay signature for delivery payment and trigger nearest eligible rider dispatch
// @route   POST /api/delivery/:id/payment/verify
// @access  Private (Booking Buyer)
// Ye controller Razorpay payment signature verify karke payment PAID aur nearest rider dispatch start karta hai.
export const verifyPayment = asyncHandler(async (req, res) => {
  const data = await deliveryService.verifyDeliveryPayment(req.params.id, req.user._id, req.body);
  res.status(200).json(new ApiResponse(200, data, 'Delivery payment verified and rider search started'));
});

// @desc    Record failed delivery payment attempt cleanly without dispatching a rider
// @route   POST /api/delivery/:id/payment/fail
// @access  Private (Booking Buyer)
// Ye controller payment fail hone par delivery ko FAILED mark karta hai taaki koi fake rider assign na ho.
export const failPayment = asyncHandler(async (req, res) => {
  const delivery = await deliveryService.failDeliveryPayment(
    req.params.id,
    req.user._id,
    req.body?.reason
  );
  res.status(200).json(new ApiResponse(200, { delivery }, 'Delivery payment failure recorded'));
});

// @desc    Cancel delivery booking prior to pickup and trigger refund if already paid
// @route   POST /api/delivery/:id/cancel
// @access  Private (Booking Buyer / Admin)
// Ye controller pickup se pehle booking cancel karke rider free aur refund workflow chalu karta hai.
export const cancelBooking = asyncHandler(async (req, res) => {
  const delivery = await deliveryService.cancelDeliveryBooking(
    req.params.id,
    req.user,
    req.body?.reason
  );
  res.status(200).json(new ApiResponse(200, { delivery }, 'Delivery booking cancelled'));
});

// @desc    List customer's active and historical SWAYYSL delivery bookings
// @route   GET /api/delivery/my-bookings
// @access  Private (Buyer)
// Ye controller customer dashboard ke liye user ki saari delivery bookings list karta hai.
export const getMyDeliveryBookings = asyncHandler(async (req, res) => {
  const deliveries = await deliveryService.listBuyerDeliveries(req.user._id);
  res.status(200).json(new ApiResponse(200, { deliveries }, 'Buyer deliveries fetched'));
});

// @desc    List seller's pickup schedules, Pickup OTPs, and delivery progress for sold listings
// @route   GET /api/delivery/seller/orders
// @access  Private (Approved Seller / Admin)
// Ye controller seller panel ke liye active pickup deliveries aur unke Pickup OTP safely load karta hai.
export const getSellerDeliveries = asyncHandler(async (req, res) => {
  const sellerTenantId = req.sellerTenantId || req.user._id;
  const deliveries = await deliveryService.listSellerDeliveries(sellerTenantId);
  res.status(200).json(new ApiResponse(200, { deliveries }, 'Seller deliveries fetched'));
});

// @desc    Get aggregated counts and paginated active tab items for Seller Delivery Management dashboard
// @route   GET /api/delivery/seller/dashboard
// @access  Private (Approved Seller / Staff)
// Ye controller seller delivery dashboard ke 5 sections ke counts aur current tab ka paginated data ek hi fast response me return karta hai.
export const getSellerDeliveryDashboard = asyncHandler(async (req, res) => {
  const sellerTenantId = req.sellerTenantId || req.user._id;
  const data = await deliveryService.getSellerDeliveryDashboard(sellerTenantId, req.query);
  res.status(200).json(new ApiResponse(200, data, 'Seller delivery dashboard fetched'));
});

// @desc    View full authorized delivery booking details with role-scoped OTP visibility
// @route   GET /api/delivery/:id
// @access  Private (Buyer / Seller / Assigned Rider / Admin)
// Ye controller authorized participant ke hisaab se serialized delivery details aur live tracking return karta hai.
export const getDeliveryDetails = asyncHandler(async (req, res) => {
  const delivery = await deliveryService.getAuthorizedDeliveryById(req.params.id, req.user);
  res.status(200).json(new ApiResponse(200, { delivery }, 'Delivery details fetched'));
});

// @desc    Submit pre-approval Delivery Partner registration request publicly (creates User ONLY after Admin approval)
// @route   POST /api/delivery/rider/apply
// @access  Public
// Ye controller naye delivery boy ki registration request aur private KYC Admin queue mein bhejta hai bina account auto-activate kiye.
export const applyRiderPublic = asyncHandler(async (req, res) => {
  let kycMeta = null;
  if (req.file) {
    kycMeta = await persistPrivateKycUpload(req.file);
  }
  const payload = {
    ...req.body,
    serviceZones: normalizeServiceZonesInput(req.body?.serviceZones),
  };
  const application = await deliveryService.applyAsRiderPublic(payload, kycMeta);
  res
    .status(201)
    .json(
      new ApiResponse(
        201,
        { application },
        'Delivery registration request sent to Admin! Your account will be registered after Admin approval.'
      )
    );
});

// @desc    Safely check delivery partner registration approval status by email before login
// @route   POST /api/delivery/rider/application-status
// @access  Public
// Ye controller login se pehle Admin approval status (PENDING/REJECTED/APPROVED) safely check karta hai.
export const checkRiderApplicationStatus = asyncHandler(async (req, res) => {
  const result = await deliveryService.getRiderApplicationStatusByEmail(req.body?.email);
  res.status(200).json(new ApiResponse(200, result, 'Delivery application status checked'));
});

// @desc    Submit or update Delivery Boy onboarding profile, vehicle specs & private KYC document
// @route   POST /api/delivery/rider/register
// @access  Private (Authenticated User)
// Ye controller rider registration + private KYC document persist karke Admin verification queue mein bhejta hai.
export const registerRider = asyncHandler(async (req, res) => {
  let kycMeta = null;
  if (req.file) {
    kycMeta = await persistPrivateKycUpload(req.file);
  }
  const payload = {
    ...req.body,
    serviceZones: normalizeServiceZonesInput(req.body?.serviceZones),
  };
  const rider = await deliveryService.registerOrUpdateRider(req.user, payload, kycMeta);
  res
    .status(201)
    .json(
      new ApiResponse(
        201,
        { rider },
        'Rider profile submitted for admin verification'
      )
    );
});

// @desc    Get rider profile, assigned requests, active delivery & lifetime earnings
// @route   GET /api/delivery/rider/profile
// @access  Private (Rider)
// Ye controller delivery partner dashboard ka complete profile, requests aur earnings overview load karta hai.
export const getRiderProfile = asyncHandler(async (req, res) => {
  const data = await deliveryService.getRiderDashboard(req.user._id);
  const activeDeliveries = data.activeDelivery ? [data.activeDelivery] : [];
  res.status(200).json(
    new ApiResponse(
      200,
      {
        rider: data.rider,
        pendingRequests: data.incomingRequests || [],
        activeDeliveries,
        history: data.history || [],
        rejectedAssignments: data.rejectedAssignments || [],
      },
      'Rider profile and dashboard fetched'
    )
  );
});

// @desc    Get incoming RIDER_ASSIGNED requests and active deliveries for logged-in rider
// @route   GET /api/delivery/rider/requests
// @access  Private (Rider)
// Ye controller verified rider ke pending dispatch requests aur active deliveries fetch karta hai.
export const getRiderRequests = asyncHandler(async (req, res) => {
  const data = await deliveryService.getRiderDashboard(req.user._id);
  const activeDeliveries = data.activeDelivery ? [data.activeDelivery] : [];
  res.status(200).json(
    new ApiResponse(
      200,
      {
        rider: data.rider,
        requests: data.incomingRequests || [],
        activeDeliveries,
        history: data.history || [],
        rejectedAssignments: data.rejectedAssignments || [],
      },
      'Rider delivery requests fetched'
    )
  );
});

// @desc    Toggle verified rider Online/Offline availability and broadcast current GPS coordinates
// @route   PATCH /api/delivery/rider/availability
// @access  Private (Verified Rider)
// Ye controller verified delivery partner ko online/offline toggle aur GPS coordinates update karne deta hai.
export const toggleRiderAvailability = asyncHandler(async (req, res) => {
  const rider = await deliveryService.updateRiderAvailability(req.user._id, req.body || {});
  res.status(200).json(new ApiResponse(200, { rider }, 'Rider availability updated'));
});

// @desc    Atomically accept an assigned delivery request and issue Seller Pickup OTP
// @route   POST /api/delivery/:id/accept
// @access  Private (Verified Rider)
// Ye controller rider dwara request accept karte hi atomic lock aur Seller ke liye Pickup OTP generate karta hai.
export const acceptRequest = asyncHandler(async (req, res) => {
  const delivery = await deliveryService.acceptDeliveryRequest(req.params.id, req.user);
  res.status(200).json(new ApiResponse(200, { delivery }, 'Delivery request accepted'));
});

// @desc    Reject an assigned delivery request so engine auto-dispatches next eligible rider
// @route   POST /api/delivery/:id/reject
// @access  Private (Assigned Rider)
// Ye controller rider decline par agla nearest available rider automatically search karta hai.
export const rejectRequest = asyncHandler(async (req, res) => {
  const delivery = await deliveryService.rejectDeliveryRequest(
    req.params.id,
    req.user,
    req.body?.reason
  );
  res.status(200).json(new ApiResponse(200, { delivery }, 'Delivery assignment declined; Seller notified for reassignment'));
});

// @desc    Mark rider arrived at Seller pickup location (REACHED_PICKUP)
// @route   POST /api/delivery/:id/reached-pickup
// @access  Private (Assigned Rider)
// Ye controller pickup point pahunchne par PICKUP_PENDING/REACHED_PICKUP status aur live GPS location update karta hai.
export const markReachedPickup = asyncHandler(async (req, res) => {
  const delivery = await deliveryService.updateDeliveryProgressAndLocation(req.params.id, req.user, {
    ...(req.body || {}),
    status: DELIVERY_STATUSES.PICKUP_PENDING,
  });
  res.status(200).json(new ApiResponse(200, { delivery }, 'Marked reached pickup point'));
});

// @desc    Verify Seller Pickup OTP at handover, mark PICKED_UP & generate Buyer Delivery OTP
// @route   POST /api/delivery/:id/pickup
// @access  Private (Assigned Rider)
// Ye controller Seller ka Pickup OTP verify karke PICKED_UP aur Buyer ke liye doorstep Delivery OTP banata hai.
export const confirmPickup = asyncHandler(async (req, res) => {
  const delivery = await deliveryService.confirmPickupWithOtp(
    req.params.id,
    req.user,
    req.body || {}
  );
  res.status(200).json(new ApiResponse(200, { delivery }, 'Pickup verified via OTP; item in custody'));
});

// @desc    Transition active pickup to OUT_FOR_DELIVERY or REACHED_CUSTOMER_LOCATION milestone
// @route   POST /api/delivery/:id/transit
// @access  Private (Assigned Rider)
// Ye controller transit milestones (OUT_FOR_DELIVERY / REACHED_CUSTOMER_LOCATION) aur live tracking update karta hai.
export const markInTransit = asyncHandler(async (req, res) => {
  const requestedStatus = req.body?.status;
  const status = [
    DELIVERY_STATUSES.OUT_FOR_DELIVERY,
    DELIVERY_STATUSES.IN_TRANSIT,
    DELIVERY_STATUSES.REACHED_CUSTOMER_LOCATION,
    DELIVERY_STATUSES.REACHED_DESTINATION,
  ].includes(requestedStatus)
    ? requestedStatus
    : DELIVERY_STATUSES.OUT_FOR_DELIVERY;
  const delivery = await deliveryService.updateDeliveryProgressAndLocation(req.params.id, req.user, {
    ...(req.body || {}),
    status,
  });
  res.status(200).json(new ApiResponse(200, { delivery }, `Delivery updated to ${delivery.status}`));
});

// @desc    Stream updated rider GPS coordinates and ETA to authorized tracking room
// @route   POST /api/delivery/:id/location
// @access  Private (Assigned Rider)
// Ye controller rider ki live GPS location delivery tracking room mein real-time broadcast karta hai.
export const updateLocation = asyncHandler(async (req, res) => {
  const delivery = await deliveryService.updateDeliveryProgressAndLocation(
    req.params.id,
    req.user,
    req.body || {}
  );
  res.status(200).json(new ApiResponse(200, { delivery }, 'Live delivery location updated'));
});

// @desc    Fetch customer-eligible vehicles & itemized delivery quotes based on verified specs and GPS distance
// @route   POST /api/delivery/eligible-vehicles
// @access  Private (Buyer)
// Ye controller order/listing ke weight, dimensions, category aur pickup/drop distance check karke eligible vehicles return karta hai.
export const getEligibleVehicles = asyncHandler(async (req, res) => {
  const quote = await deliveryService.quoteDeliveryOptions(req.user, req.body);
  res.status(200).json(new ApiResponse(200, quote, 'Eligible delivery vehicles evaluated'));
});

// @desc    Verify Customer Delivery OTP at drop-off, complete DELIVERED, settle rider earnings & mark listing SOLD
// @route   POST /api/delivery/:id/verify-otp
// @access  Private (Assigned Rider)
// Ye controller Buyer ka Delivery OTP validate karke delivery DELIVERED aur Order/Listing finalize karta hai.
export const verifyOtpComplete = asyncHandler(async (req, res) => {
  const delivery = await deliveryService.verifyDeliveryOtpAndComplete(
    req.params.id,
    req.user,
    req.body || {}
  );
  res.status(200).json(new ApiResponse(200, { delivery }, 'Delivery completed via OTP verification'));
});

// @desc    Mark confirmed SWAYYSL delivery product prepared & READY_FOR_PICKUP by Seller
// @route   POST /api/delivery/:id/ready-for-pickup
// @access  Private (Approved Seller / MANAGE_ORDERS Staff / Admin)
// Ye controller Seller dwara product pack karke READY_FOR_PICKUP mark karne par buyer aur assigned rider ko alert bhejta hai.
export const markSellerReadyForPickup = asyncHandler(async (req, res) => {
  const delivery = await deliveryService.markSellerReadyForPickup(
    req.params.id,
    req.sellerTenantId || req.user._id,
    req.user,
    req.body?.note
  );
  res.status(200).json(new ApiResponse(200, { delivery }, 'Product marked ready for rider pickup'));
});

// @desc    Allow owning Seller (or Admin/Staff) to verify Pickup OTP directly at handover
// @route   POST /api/delivery/:id/seller-confirm-pickup
// @access  Private (Approved Order Seller / Staff / Admin)
// Ye controller Seller dwara Pickup OTP enter karke parcel PICKED_UP confirm karne deta hai.
export const sellerConfirmPickupOtp = asyncHandler(async (req, res) => {
  const delivery = await deliveryService.sellerConfirmPickupOtp(
    req.params.id,
    req.sellerTenantId || req.user._id,
    req.user,
    req.body || {}
  );
  res.status(200).json(new ApiResponse(200, { delivery }, 'Seller verified pickup OTP; parcel marked PICKED_UP'));
});

// @desc    Accept or reject incoming customer delivery request from owning Seller Panel
// @route   POST /api/delivery/:id/seller-accept | /api/delivery/:id/seller-reject
// @access  Private (Approved Order Seller / Admin)
// Ye controllers Seller ko incoming delivery request accept (rider assign karne ke liye) ya mandatory reason ke saath reject karne dete hain.
export const sellerAcceptDelivery = asyncHandler(async (req, res) => {
  const delivery = await deliveryService.sellerReviewDeliveryRequest(
    req.params.id,
    req.sellerTenantId || req.user._id,
    req.user,
    { decision: 'ACCEPT', reason: req.body?.note || '' }
  );
  res.status(200).json(new ApiResponse(200, { delivery }, 'Delivery request accepted; select a verified Delivery Boy'));
});

export const sellerRejectDelivery = asyncHandler(async (req, res) => {
  const delivery = await deliveryService.sellerReviewDeliveryRequest(
    req.params.id,
    req.sellerTenantId || req.user._id,
    req.user,
    { decision: 'REJECT', reason: req.body?.reason }
  );
  res.status(200).json(new ApiResponse(200, { delivery }, 'Delivery request rejected'));
});

// @desc    List verified eligible Delivery Boys & compatible alternative vehicles for Seller selection
// @route   GET /api/delivery/:id/eligible-riders
// @access  Private (Approved Order Seller / Admin)
// Ye controller Seller ko request ki vehicle category ke compatible aur available verified delivery boys dikhata hai.
export const getEligibleRidersForDelivery = asyncHandler(async (req, res) => {
  const data = await deliveryService.getEligibleRidersForSellerDelivery(
    req.params.id,
    req.user,
    req.sellerTenantId || req.user._id
  );
  res.status(200).json(new ApiResponse(200, data, 'Eligible delivery boys fetched'));
});

// @desc    Seller proposes a compatible alternative delivery vehicle awaiting Customer approval
// @route   POST /api/delivery/:id/propose-vehicle
// @access  Private (Approved Order Seller / Admin)
// Ye controller requested vehicle unavailable hone par customer approval ke liye compatible alternative vehicle propose karta hai.
export const proposeAlternativeVehicle = asyncHandler(async (req, res) => {
  const delivery = await deliveryService.sellerProposeAlternativeVehicle(
    req.params.id,
    req.sellerTenantId || req.user._id,
    req.user,
    req.body || {}
  );
  res.status(200).json(new ApiResponse(200, { delivery }, 'Alternative vehicle proposed; awaiting customer confirmation'));
});

// @desc    Customer approves or declines Seller's proposed alternative delivery vehicle
// @route   POST /api/delivery/:id/approve-vehicle
// @access  Private (Order Buyer)
// Ye controller customer ko seller dwara propose ki gayi alternative vehicle ko approve ya reject karne deta hai.
export const respondVehicleProposal = asyncHandler(async (req, res) => {
  const delivery = await deliveryService.customerRespondVehicleProposal(
    req.params.id,
    req.user,
    req.body || {}
  );
  res.status(200).json(new ApiResponse(200, { delivery }, 'Vehicle proposal response recorded'));
});

// @desc    Seller manually assigns (or Admin reassigns) an eligible verified Delivery Boy
// @route   POST|PATCH /api/delivery/:id/assign
// @access  Private (Approved Order Seller / Admin)
// Ye controller Seller ko accepted delivery request ke liye verified Delivery Boy manually assign/reassign karne deta hai.
export const adminAssignFallback = asyncHandler(async (req, res) => {
  const isAdmin = req.user.hasAnyRole('ADMIN', 'SUPER_ADMIN');
  const delivery = isAdmin
    ? await deliveryService.adminManualAssignRider(req.params.id, req.user, req.body || {})
    : await deliveryService.sellerAssignRider(
        req.params.id,
        req.sellerTenantId || req.user._id,
        req.user,
        req.body || {}
      );
  res
    .status(200)
    .json(
      new ApiResponse(
        200,
        { delivery },
        isAdmin ? 'Delivery boy assigned by Admin' : 'Delivery boy assigned by Seller'
      )
    );
});

// @desc    Report failed delivery attempt (customer unreachable / damaged / address issue)
// @route   POST /api/delivery/:id/fail
// @access  Private (Assigned Rider / Admin)
// Ye controller failed delivery attempt report record karke rider capacity release karta hai.
export const markFailed = asyncHandler(async (req, res) => {
  const delivery = await deliveryService.markDeliveryFailed(
    req.params.id,
    req.user,
    req.body?.reason
  );
  res.status(200).json(new ApiResponse(200, { delivery }, 'Delivery marked as failed'));
});
