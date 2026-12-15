import { Router } from 'express';
import { z } from 'zod';
import * as orderController from '../controllers/order.controller.js';
import { authenticate, requireActiveAccount } from '../middleware/auth.middleware.js';
import { authorizeRoles, requireApprovedSeller } from '../middleware/role.middleware.js';
import {
  requireStaffPermission,
  resolveSellerTenant,
} from '../middleware/sellerTenant.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { ORDER_STATUSES } from '../models/Order.js';
import { STAFF_PERMISSIONS } from '../models/SellerStaff.js';
import { USER_ROLES } from '../models/User.js';
import {
  requireCustomerPanel,
  requirePanelRole,
  requireSellerPanel,
} from '../middleware/panel.middleware.js';

const router = Router();
// @desc    Require authenticated active account and resolve seller tenant for order operations
// @layer   Router Middleware
// @access  Private (Authenticated User)
// Ye middleware order routes ke sabhi requests par active JWT user aur tenant resolution lagata hai.
router.use(authenticate, requireActiveAccount, resolveSellerTenant);

// @desc    Validation schema for placing an online Buy Now order on a listing
// @layer   Validator Schema
// @access  Internal
// Ye schema checkout order payload (address, paymentMethod, deliveryMode, idempotencyKey, agreedPrice) validate karta hai.
const createOrderSchema = z.object({
  body: z.object({
    quantity: z.coerce.number().int().min(1).max(20).optional().default(1),
    paymentMethod: z.enum(['RAZORPAY', 'UPI_ESCROW', 'COD']).optional().default('UPI_ESCROW'),
    paymentPreference: z.enum(['UPI', 'DEBIT_CARD', 'CREDIT_CARD', 'NET_BANKING', 'COD', '']).optional(),
    deliveryMode: z.enum(['STANDARD_COURIER', 'EXPRESS', 'LOCAL_PICKUP']).optional(),
    onlineCheckoutFlow: z.boolean().optional(),
    includePlatformFeeBreakdown: z.boolean().optional(),
    idempotencyKey: z.string().trim().max(120).optional(),
    offerId: z.string().trim().optional(),
    couponCode: z.string().trim().max(24).optional(),
    agreedPrice: z.coerce.number().min(1).optional(),
    fullName: z.string().trim().min(2).max(80).optional(),
    line1: z.string().trim().max(240).optional(),
    city: z.string().trim().max(80).optional(),
    state: z.string().trim().max(80).optional(),
    pincode: z.string().trim().max(12).optional(),
    phone: z.string().trim().max(15).optional(),
  }),
});

// @desc    Validation schema for seller updating order fulfillment and courier tracking status
// @layer   Validator Schema
// @access  Internal
// Ye schema order status transitions aur shipping tracking fields (carrier, trackingNumber, trackingUrl) validate karta hai.
const updateStatusSchema = z.object({
  body: z.object({
    status: z.enum(Object.values(ORDER_STATUSES)),
    reason: z.string().trim().max(400).optional(),
    carrier: z.string().trim().max(100).optional(),
    trackingNumber: z.string().trim().max(100).optional(),
    trackingUrl: z.string().trim().max(400).optional(),
  }),
});

// @desc    Validation schema for verifying Razorpay payment signature
// @layer   Validator Schema
// @access  Internal
// Ye schema Razorpay checkout callback ke orderId, paymentId aur cryptographic signature fields validate karta hai.
const verifyOrderPaymentSchema = z.object({
  body: z.object({
    razorpayOrderId: z.string().trim().min(1),
    razorpayPaymentId: z.string().trim().min(1),
    razorpaySignature: z.string().trim().min(1),
  }),
});

// @desc    List incoming orders for the seller tenant
// @route   GET /api/orders/seller
// @access  Private (Approved Seller / MANAGE_ORDERS Staff)
// Ye route order module ke 'getSellerOrders' operation se related hai — seller ko aaye saare orders paginate karke return karta hai.
router.get(
  '/seller',
  requireSellerPanel,
  requireApprovedSeller,
  requireStaffPermission(STAFF_PERMISSIONS.MANAGE_ORDERS),
  orderController.getSellerOrders
);

// @desc    List orders placed by the logged-in buyer
// @route   GET /api/orders/buyer
// @access  Private (Buyer)
// Ye route order module ke 'getBuyerOrders' operation se related hai — customer ke purchases aur payment/delivery status laata hai.
router.get(
  '/buyer',
  requireCustomerPanel,
  authorizeRoles(USER_ROLES.BUYER),
  orderController.getBuyerOrders
);

// @desc    Alias endpoint listing orders placed by the logged-in buyer
// @route   GET /api/orders/my-orders
// @access  Private (Buyer)
// Ye route customer panel ke orders list aur tracking overview fetch karta hai.
router.get(
  '/my-orders',
  requireCustomerPanel,
  authorizeRoles(USER_ROLES.BUYER),
  orderController.getBuyerOrders
);

// @desc    Unified Process-to-Buy endpoint (dealId, offerId, or listingId)
// @route   POST /api/orders/process-to-buy
// @access  Private (Buyer)
// Ye route confirmed deal, accepted offer ya eligible listing ke liye order initiate karta hai.
router.post(
  '/process-to-buy',
  requireCustomerPanel,
  authorizeRoles(USER_ROLES.BUYER),
  orderController.processToBuy
);

// @desc    Validate confirmed delivery arrangement and calculate server-authoritative checkout totals
// @route   POST /api/orders/checkout
// @access  Private (Buyer)
// Ye route delivery confirmation verify karke final checkout summary aur payable total lock karta hai.
router.post(
  '/checkout',
  requireCustomerPanel,
  authorizeRoles(USER_ROLES.BUYER),
  orderController.checkoutOrder
);

// @desc    Create a pending online order for an eligible listing (with idempotency and price breakdown)
// @route   POST /api/orders/listing/:listingId
// @access  Private (Buyer)
// Ye route order module ke 'createOrder' operation se related hai — eligible listing par safe snapshot ke saath pending order create karta hai.
router.post(
  '/listing/:listingId',
  requireCustomerPanel,
  authorizeRoles(USER_ROLES.BUYER),
  validate(createOrderSchema),
  orderController.createOrder
);

// @desc    Create price-locked order in AWAITING_DELIVERY_SELECTION from an accepted negotiation offer
// @route   POST /api/orders/from-offer/:offerId
// @access  Private (Buyer)
// Ye route Proceed to Buy button se accepted offer ke locked price par order create karta hai.
router.post(
  '/from-offer/:offerId',
  requireCustomerPanel,
  authorizeRoles(USER_ROLES.BUYER),
  orderController.createOrderFromOffer
);

// @desc    Create price-locked order in AWAITING_DELIVERY_SELECTION from a confirmed deal
// @route   POST /api/orders/from-deal/:dealId
// @access  Private (Buyer)
// Ye route chat me deal CONFIRMED hone ke baad Customer ke Proceed to Buy action par order banata hai.
router.post(
  '/from-deal/:dealId',
  requireCustomerPanel,
  authorizeRoles(USER_ROLES.BUYER),
  orderController.createOrderFromDeal
);

// @desc    Select delivery method on an order before booking or direct arrangement
// @route   PATCH /api/orders/:id/delivery-method
// @access  Private (Buyer)
// Ye route order par delivery method (SWAYYSL Delivery, Seller Delivery, Self Pickup, Mutual) update karta hai.
router.patch(
  '/:id/delivery-method',
  requireCustomerPanel,
  authorizeRoles(USER_ROLES.BUYER),
  validate(
    z.object({
      body: z.object({
        deliveryMethod: z.enum([
          'SWAYYSL_DELIVERY',
          'SELLER_DELIVERY',
          'SELF_PICKUP',
          'MUTUAL_ARRANGEMENT',
        ]),
        deliverySpeed: z.enum(['STANDARD', 'EXPRESS']).optional(),
        shippingAddress: z
          .object({
            fullName: z.string().trim().max(120).optional(),
            line1: z.string().trim().max(260).optional(),
            city: z.string().trim().max(80).optional(),
            state: z.string().trim().max(80).optional(),
            pincode: z.string().trim().max(12).optional(),
            phone: z.string().trim().max(24).optional(),
          })
          .optional(),
      }),
    })
  ),
  orderController.selectDeliveryMethod
);

// @desc    Get method-specific live tracking timeline for an order
// @route   GET /api/orders/:id/tracking
// @access  Private (Buyer / Seller / Admin / Super Admin)
// Ye route order module ke selected delivery method ke hisab se real-time tracking steps aur verified OTP laata hai.
router.get(
  '/:id/tracking',
  requirePanelRole,
  authorizeRoles(USER_ROLES.BUYER, USER_ROLES.SELLER, USER_ROLES.ADMIN, USER_ROLES.SUPER_ADMIN),
  orderController.getOrderTracking
);

// @desc    Get detailed order information for authorized participant or admin
// @route   GET /api/orders/:id
// @access  Private (Buyer / Seller / Admin / Super Admin)
// Ye route order module ke 'getOrder' operation se related hai — single order ki delivery, payment aur timeline details return karta hai.
router.get(
  '/:id',
  requirePanelRole,
  authorizeRoles(USER_ROLES.BUYER, USER_ROLES.SELLER, USER_ROLES.ADMIN, USER_ROLES.SUPER_ADMIN),
  orderController.getOrder
);

// @desc    Generate or retrieve invoice breakdown for an order
// @route   GET /api/orders/:id/invoice
// @access  Private (Buyer / Seller / Admin / Super Admin)
// Ye route order module ke 'getInvoice' operation se related hai — order ke line items, delivery aur fee breakdown ke saath invoice deta hai.
router.get(
  '/:id/invoice',
  requirePanelRole,
  authorizeRoles(USER_ROLES.BUYER, USER_ROLES.SELLER, USER_ROLES.ADMIN, USER_ROLES.SUPER_ADMIN),
  orderController.getInvoice
);

// @desc    Update order fulfillment status and shipment tracking details
// @route   PATCH /api/orders/:id/status
// @access  Private (Approved Seller / MANAGE_ORDERS Staff)
// Ye route order module ke 'updateOrderStatus' operation se related hai — seller ko CONFIRMED/SHIPPED/DELIVERED status aur tracking number update karne deta hai.
router.patch(
  '/:id/status',
  requireSellerPanel,
  requireApprovedSeller,
  requireStaffPermission(STAFF_PERMISSIONS.MANAGE_ORDERS),
  validate(updateStatusSchema),
  orderController.updateOrderStatus
);

// @desc    Create Razorpay gateway order for initiating payment on a pending order
// @route   POST /api/orders/:id/payment/initiate
// @access  Private (Buyer)
// Ye route order module ke 'initiatePayment' operation se related hai — pending order ke liye Razorpay order ID aur checkout payload banata hai.
router.post(
  '/:id/payment/initiate',
  requireCustomerPanel,
  authorizeRoles(USER_ROLES.BUYER),
  orderController.initiatePayment
);

// @desc    Verify Razorpay HMAC payment signature and confirm paid order
// @route   POST /api/orders/:id/payment/verify
// @access  Private (Buyer)
// Ye route order module ke 'verifyPayment' operation se related hai — server-side HMAC signature verify karke order CONFIRMED aur listing SOLD mark karta hai.
router.post(
  '/:id/payment/verify',
  requireCustomerPanel,
  authorizeRoles(USER_ROLES.BUYER),
  validate(verifyOrderPaymentSchema),
  orderController.verifyPayment
);

// @desc    Record Razorpay payment failure or dismissal and release reservation lock
// @route   POST /api/orders/:id/payment/fail
// @access  Private (Buyer)
// Ye route order module ke 'failPayment' operation se related hai — failed payment mark karke held inventory reservation ko release karta hai.
router.post(
  '/:id/payment/fail',
  requireCustomerPanel,
  authorizeRoles(USER_ROLES.BUYER),
  orderController.failPayment
);

// @desc    Submit a return/refund request on a delivered eligible order
// @route   POST /api/orders/:id/return
// @access  Private (Buyer)
// Ye route order module ke 'requestReturn' operation se related hai — delivered order par buyer ki return/refund request create karta hai.
router.post(
  '/:id/return',
  requireCustomerPanel,
  authorizeRoles(USER_ROLES.BUYER),
  orderController.requestReturn
);

// @desc    Cancel an eligible unpaid or unshipped order
// @route   POST /api/orders/:id/cancel
// @access  Private (Buyer)
// Ye route order module ke 'cancelOrder' operation se related hai — shipping se pehle order cancel karke stock restore karta hai.
router.post(
  '/:id/cancel',
  requireCustomerPanel,
  authorizeRoles(USER_ROLES.BUYER),
  orderController.cancelOrder
);

router.patch(
  '/:id/cancel',
  requireCustomerPanel,
  authorizeRoles(USER_ROLES.BUYER),
  orderController.cancelOrder
);

export default router;
