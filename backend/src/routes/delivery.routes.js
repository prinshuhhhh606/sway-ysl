import { Router } from 'express';
import { z } from 'zod';
import { ApiError } from '../utils/ApiError.js';
import { authenticate, requireActiveAccount } from '../middleware/auth.middleware.js';
import { authRateLimiter, otpRateLimiter } from '../middleware/rateLimit.middleware.js';
import { authorizeRoles, requireApprovedRider, requireApprovedSeller } from '../middleware/role.middleware.js';
import { requireCustomerPanel } from '../middleware/panel.middleware.js';
import { requireAdminPermission } from '../middleware/adminPermission.middleware.js';
import { ADMIN_PERMISSIONS } from '../models/AdminRole.js';
import { requireStaffPermission, resolveSellerTenant } from '../middleware/sellerTenant.middleware.js';
import { uploadOptionalApplicationDocumentMiddleware } from '../middleware/upload.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { DELIVERY_STATUSES } from '../models/Delivery.js';
import { STAFF_PERMISSIONS } from '../models/SellerStaff.js';
import { VEHICLE_TYPES } from '../models/Vehicle.js';
import { USER_ROLES } from '../models/User.js';
import { fastPublicCache } from '../utils/fastCache.js';
import * as deliveryController from '../controllers/delivery.controller.js';

const router = Router();

const addressInputSchema = z.object({
  contactName: z.string().trim().max(120).optional(),
  fullName: z.string().trim().max(120).optional(),
  phone: z.string().trim().max(24).optional(),
  addressLine: z.string().trim().max(260).optional(),
  area: z.string().trim().max(120).optional(),
  city: z.string().trim().min(2, 'City is required').max(80),
  state: z.string().trim().max(80).optional(),
  pincode: z.string().trim().max(12).optional(),
  lat: z.coerce.number().min(-90).max(90).nullable().optional(),
  lng: z.coerce.number().min(-180).max(180).nullable().optional(),
});

const dimensionsInputSchema = z.object({
  lengthCm: z.coerce.number().min(1).max(2000).optional(),
  widthCm: z.coerce.number().min(1).max(2000).optional(),
  heightCm: z.coerce.number().min(1).max(2000).optional(),
});

const quoteSchema = z.object({
  body: z
    .object({
      orderId: z.string().trim().optional(),
      listingId: z.string().trim().optional(),
      pickup: addressInputSchema.partial().optional(),
      dropoff: addressInputSchema.partial().optional(),
      productWeightKg: z.coerce.number().min(0.1).max(10000).optional(),
      productDimensions: dimensionsInputSchema.optional(),
      productCategory: z.string().trim().max(80).optional(),
      preferredDeliveryTime: z.string().trim().max(120).optional(),
      deliverySpeed: z.enum(['STANDARD', 'EXPRESS']).optional().default('STANDARD'),
      waitingMinutes: z.coerce.number().min(0).max(240).optional().default(0),
    })
    .refine((b) => Boolean(b.orderId || b.listingId || b.productCategory || b.productWeightKg), {
      message: 'orderId, listingId, or product physical specs are required to quote delivery',
    }),
});

const bookDeliverySchema = z.object({
  body: z.object({
    orderId: z.string().trim().min(1, 'orderId is required'),
    vehicleType: z.enum(Object.values(VEHICLE_TYPES)),
    pickup: addressInputSchema.partial().optional(),
    dropoff: addressInputSchema.extend({
      addressLine: z.string().trim().min(4, 'Complete drop-off address is required').max(260),
    }),
    productWeightKg: z.coerce.number().min(0.1).max(10000).optional(),
    productDimensions: dimensionsInputSchema.optional(),
    productCategory: z.string().trim().max(80).optional(),
    preferredDeliveryTime: z.string().trim().max(120).optional().default(''),
    deliverySpeed: z.enum(['STANDARD', 'EXPRESS']).optional().default('STANDARD'),
    waitingMinutes: z.coerce.number().min(0).max(240).optional().default(0),
    paymentMethod: z.enum(['RAZORPAY', 'COD_DELIVERY']).optional().default('RAZORPAY'),
    instructions: z.string().trim().max(500).optional().default(''),
    specialHandlingInstructions: z.string().trim().max(500).optional().default(''),
    idempotencyKey: z.string().trim().max(120).optional(),
  }),
});

const verifyPaymentSchema = z.object({
  body: z.object({
    razorpayOrderId: z.string().trim().min(1),
    razorpayPaymentId: z.string().trim().min(1),
    razorpaySignature: z.string().trim().min(1),
  }),
});

const applyRiderPublicSchema = z.object({
  body: z.object({
    fullName: z.string().trim().min(2, 'Full name is required').max(120),
    email: z.string().trim().email('Valid email is required'),
    phone: z.string().trim().min(8, 'Valid mobile number is required').max(20),
    password: z.string().min(6, 'Password must be at least 6 characters').max(100),
    city: z.string().trim().min(2, 'City is required').max(80),
    state: z.string().trim().max(80).optional(),
    pincode: z.string().trim().max(12).optional(),
    serviceZones: z.union([z.array(z.string().trim()), z.string()]).optional(),
    vehicleType: z.enum(Object.values(VEHICLE_TYPES)),
    vehicleModel: z.string().trim().max(120).optional(),
    registrationNumber: z.string().trim().min(4, 'Vehicle registration number is required').max(30),
    maxWeightKg: z.coerce.number().min(1).max(10000).optional(),
    documentType: z.enum(['DRIVING_LICENSE', 'AADHAAR', 'PAN', 'VEHICLE_RC', 'INSURANCE']).optional(),
    documentNumber: z.string().trim().min(4).max(40).optional(),
    lat: z.coerce.number().min(-90).max(90).optional(),
    lng: z.coerce.number().min(-180).max(180).optional(),
  }),
});

const registerRiderSchema = z.object({
  body: z.object({
    fullName: z.string().trim().min(2).max(120).optional(),
    phone: z.string().trim().min(8).max(20).optional(),
    email: z.string().trim().email().optional(),
    city: z.string().trim().min(2, 'City is required').max(80),
    state: z.string().trim().max(80).optional(),
    pincode: z.string().trim().max(12).optional(),
    serviceZones: z.union([z.array(z.string().trim()), z.string()]).optional(),
    vehicleType: z.enum(Object.values(VEHICLE_TYPES)),
    vehicleModel: z.string().trim().max(120).optional(),
    registrationNumber: z.string().trim().min(4, 'Vehicle registration number is required').max(30),
    maxWeightKg: z.coerce.number().min(1).max(10000).optional(),
    documentType: z.enum(['DRIVING_LICENSE', 'AADHAAR', 'PAN', 'VEHICLE_RC', 'INSURANCE']).optional(),
    documentNumber: z.string().trim().min(4).max(40).optional(),
    lat: z.coerce.number().min(-90).max(90).optional(),
    lng: z.coerce.number().min(-180).max(180).optional(),
  }),
});

const riderAvailabilitySchema = z.object({
  body: z.object({
    isOnline: z.boolean().optional(),
    lat: z.coerce.number().min(-90).max(90).optional(),
    lng: z.coerce.number().min(-180).max(180).optional(),
    serviceZones: z.array(z.string().trim().min(2).max(80)).optional(),
  }),
});

const otpSchema = z.object({
  body: z.object({
    otp: z.string().trim().regex(/^[0-9]{4,8}$/, 'Enter the 6-digit verification OTP'),
    proofNote: z.string().trim().max(300).optional(),
    lat: z.coerce.number().min(-90).max(90).optional(),
    lng: z.coerce.number().min(-180).max(180).optional(),
  }),
});

const locationUpdateSchema = z.object({
  body: z.object({
    lat: z.coerce.number().min(-90).max(90).optional(),
    lng: z.coerce.number().min(-180).max(180).optional(),
    heading: z.coerce.number().min(0).max(360).optional(),
    speedKmH: z.coerce.number().min(0).max(200).optional(),
    status: z
      .enum([
        DELIVERY_STATUSES.PICKUP_PENDING,
        DELIVERY_STATUSES.REACHED_PICKUP,
        DELIVERY_STATUSES.OUT_FOR_DELIVERY,
        DELIVERY_STATUSES.IN_TRANSIT,
        DELIVERY_STATUSES.REACHED_CUSTOMER_LOCATION,
        DELIVERY_STATUSES.REACHED_DESTINATION,
      ])
      .optional(),
    note: z.string().trim().max(240).optional(),
  }),
});

const reasonSchema = z.object({
  body: z.object({
    reason: z.string().trim().min(3, 'Please specify a brief reason').max(300),
  }),
});

// @desc    Public vehicle catalog & base serviceability preview for buyers and onboarding riders
// @route   GET /api/delivery/vehicles
// @access  Public
// Ye public endpoint buyers aur rider registration form ko 4 vehicle categories aur rates dikhata hai.
router.get(
  '/vehicles',
  fastPublicCache({
    namespace: 'deliveryVehicles:',
    ttlMs: 30000,
    cacheControl: 'public, max-age=20, stale-while-revalidate=40',
  }),
  deliveryController.getDeliveryVehiclesAndConfig
);

// @desc    Submit new Delivery Partner registration request to Admin without creating User until Admin approval
// @route   POST /api/delivery/rider/apply
// @access  Public
// Ye public endpoint naye delivery partner ki request Admin panel bhejta hai bina pehle user login banaye.
router.post(
  '/rider/apply',
  authRateLimiter,
  uploadOptionalApplicationDocumentMiddleware,
  validate(applyRiderPublicSchema),
  deliveryController.applyRiderPublic
);

// @desc    Check delivery partner application approval status by email
// @route   POST /api/delivery/rider/application-status
// @access  Public
// Ye public endpoint application pending/rejected status safely check karta hai.
router.post(
  '/rider/application-status',
  validate(z.object({ body: z.object({ email: z.string().trim().email() }) })),
  deliveryController.checkRiderApplicationStatus
);

// @desc    Require authenticated user for all SWAYYSL delivery operations
// @layer   Router Middleware
// @access  Private (Authenticated User)
// Ye middleware delivery ke sabhi quotation, booking, tracking aur rider endpoints ko authenticate karta hai.
router.use(authenticate, requireActiveAccount);

router.post('/eligible-vehicles', validate(quoteSchema), deliveryController.getEligibleVehicles);
router.post('/quote', validate(quoteSchema), deliveryController.quoteDelivery);
router.post('/book', validate(bookDeliverySchema), deliveryController.bookDelivery);
router.get('/my-bookings', requireCustomerPanel, authorizeRoles(USER_ROLES.BUYER), deliveryController.getMyDeliveryBookings);

router.get(
  '/seller/dashboard',
  resolveSellerTenant,
  (req, _res, next) => {
    if (
      req.isStaffMember ||
      req.user.hasAnyRole(USER_ROLES.SELLER, USER_ROLES.ADMIN, USER_ROLES.SUPER_ADMIN)
    ) {
      return next();
    }
    return next(new ApiError(403, 'Seller or authorized staff access required'));
  },
  deliveryController.getSellerDeliveryDashboard
);

router.get(
  '/seller/orders',
  resolveSellerTenant,
  (req, _res, next) => {
    if (
      req.isStaffMember ||
      req.user.hasAnyRole(USER_ROLES.SELLER, USER_ROLES.ADMIN, USER_ROLES.SUPER_ADMIN)
    ) {
      return next();
    }
    return next(new ApiError(403, 'Seller or authorized staff access required'));
  },
  deliveryController.getSellerDeliveries
);

router.get('/rider/profile', deliveryController.getRiderProfile);
router.get('/rider/requests', requireApprovedRider, deliveryController.getRiderRequests);
router.post(
  '/rider/register',
  uploadOptionalApplicationDocumentMiddleware,
  validate(registerRiderSchema),
  deliveryController.registerRider
);
router.patch(
  '/rider/availability',
  requireApprovedRider,
  validate(riderAvailabilitySchema),
  deliveryController.toggleRiderAvailability
);

router.get('/:id', deliveryController.getDeliveryDetails);
router.post('/:id/payment/initiate', deliveryController.initiatePayment);
router.post('/:id/payment/verify', validate(verifyPaymentSchema), deliveryController.verifyPayment);
router.post('/:id/payment/fail', deliveryController.failPayment);
router.post('/:id/cancel', deliveryController.cancelBooking);

router.post('/:id/accept', requireApprovedRider, deliveryController.acceptRequest);
router.post('/:id/reject', requireApprovedRider, validate(reasonSchema), deliveryController.rejectRequest);
router.post('/:id/reached-pickup', requireApprovedRider, deliveryController.markReachedPickup);
router.post('/:id/pickup', requireApprovedRider, otpRateLimiter, validate(otpSchema), deliveryController.confirmPickup);
router.post('/:id/transit', requireApprovedRider, deliveryController.markInTransit);
router.post('/:id/reached-customer', requireApprovedRider, (req, _res, next) => {
  req.body = { ...(req.body || {}), status: DELIVERY_STATUSES.REACHED_CUSTOMER_LOCATION };
  next();
}, deliveryController.markInTransit);
router.post('/:id/location', requireApprovedRider, validate(locationUpdateSchema), deliveryController.updateLocation);
router.post('/:id/verify-otp', requireApprovedRider, otpRateLimiter, validate(otpSchema), deliveryController.verifyOtpComplete);

const requireSellerDeliveryControl = [
  resolveSellerTenant,
  (req, res, next) => {
    if (req.user?.hasAnyRole(USER_ROLES.ADMIN, USER_ROLES.SUPER_ADMIN)) {
      return requireAdminPermission(
        ADMIN_PERMISSIONS.MANAGE_DELIVERIES,
        ADMIN_PERMISSIONS.MANAGE_ORDERS_REFUNDS,
        ADMIN_PERMISSIONS.MANAGE_USERS
      )(req, res, next);
    }
    if (req.isStaffMember || req.user?.hasRole(USER_ROLES.SELLER)) {
      return requireApprovedSeller(req, res, (err) => {
        if (err) return next(err);
        return requireStaffPermission(STAFF_PERMISSIONS.MANAGE_ORDERS)(req, res, next);
      });
    }
    return next(
      new ApiError(403, 'Approved Seller or Admin access is required to manage delivery assignments')
    );
  },
];

router.post('/:id/seller-accept', ...requireSellerDeliveryControl, deliveryController.sellerAcceptDelivery);
router.post(
  '/:id/seller-reject',
  ...requireSellerDeliveryControl,
  validate(reasonSchema),
  deliveryController.sellerRejectDelivery
);
router.get('/:id/eligible-riders', ...requireSellerDeliveryControl, deliveryController.getEligibleRidersForDelivery);
router.post(
  '/:id/propose-vehicle',
  ...requireSellerDeliveryControl,
  validate(
    z.object({
      body: z.object({
        alternativeVehicleType: z.enum(Object.values(VEHICLE_TYPES)),
        note: z.string().trim().max(300).optional(),
      }),
    })
  ),
  deliveryController.proposeAlternativeVehicle
);
router.post(
  '/:id/approve-vehicle',
  validate(
    z.object({
      body: z.object({
        approved: z.boolean(),
        reason: z.string().trim().max(300).optional(),
      }),
    })
  ),
  deliveryController.respondVehicleProposal
);

router.post(
  '/:id/ready-for-pickup',
  ...requireSellerDeliveryControl,
  deliveryController.markSellerReadyForPickup
);

router.post(
  '/:id/seller-confirm-pickup',
  ...requireSellerDeliveryControl,
  otpRateLimiter,
  validate(otpSchema),
  deliveryController.sellerConfirmPickupOtp
);

router.post(
  '/:id/assign',
  ...requireSellerDeliveryControl,
  validate(z.object({ body: z.object({ riderId: z.string().trim().min(1), reason: z.string().trim().max(300).optional() }) })),
  deliveryController.adminAssignFallback
);
router.patch(
  '/:id/assign',
  ...requireSellerDeliveryControl,
  validate(z.object({ body: z.object({ riderId: z.string().trim().min(1), reason: z.string().trim().max(300).optional() }) })),
  deliveryController.adminAssignFallback
);

const requireApprovedRiderOrPermittedAdmin = (req, res, next) => {
  if (req.user?.hasAnyRole(USER_ROLES.ADMIN, USER_ROLES.SUPER_ADMIN)) {
    return requireAdminPermission(
      ADMIN_PERMISSIONS.MANAGE_DELIVERIES,
      ADMIN_PERMISSIONS.MANAGE_ORDERS_REFUNDS,
      ADMIN_PERMISSIONS.MANAGE_USERS
    )(req, res, next);
  }
  return requireApprovedRider(req, res, next);
};

router.post('/:id/fail', requireApprovedRiderOrPermittedAdmin, validate(reasonSchema), deliveryController.markFailed);

export default router;
