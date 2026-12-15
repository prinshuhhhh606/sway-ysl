import { Router } from 'express';
import { z } from 'zod';
import * as financeController from '../controllers/finance.controller.js';
import { authenticate, requireActiveAccount } from '../middleware/auth.middleware.js';
import { authorizeRoles, requireApprovedSeller } from '../middleware/role.middleware.js';
import {
  requireStaffPermission,
  resolveSellerTenant,
} from '../middleware/sellerTenant.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { STAFF_PERMISSIONS } from '../models/SellerStaff.js';
import { USER_ROLES } from '../models/User.js';
import {
  requireCustomerPanel,
  requirePanelRole,
  requireSellerPanel,
} from '../middleware/panel.middleware.js';

const router = Router();

const payoutSchema = z.object({
  body: z.object({
    amount: z.coerce.number().min(100, 'Minimum payout amount is ₹100'),
    method: z.enum(['BANK', 'UPI']),
  }),
});

const createOrderSchema = z.object({
  body: z.object({
    orderId: z.string().trim().min(1),
    confirmUpdatedCharges: z.boolean().optional(),
    forceNewAttempt: z.boolean().optional(),
    paymentPreference: z.string().trim().max(40).optional(),
    couponCode: z.string().trim().max(24).optional(),
    idempotencyKey: z.string().trim().max(120).optional(),
  }),
});

const verifyPaymentSchema = z.object({
  body: z.object({
    orderId: z.string().trim().optional(),
    paymentId: z.string().trim().optional(),
    razorpayOrderId: z.string().trim().optional(),
    razorpayPaymentId: z.string().trim().optional(),
    razorpaySignature: z.string().trim().optional(),
    razorpay_order_id: z.string().trim().optional(),
    razorpay_payment_id: z.string().trim().optional(),
    razorpay_signature: z.string().trim().optional(),
  }),
});

// @desc    Handle Razorpay server-to-server webhook callbacks with signature check
// @route   POST /api/payments/razorpay/webhook
// @route   POST /api/payments/webhook
// @access  Public (Webhook Signature Verified)
// Ye routes Razorpay webhook signature verify karke orders, payments aur delivery dispatch ko idempotently update karte hain.
router.post('/razorpay/webhook', financeController.razorpayWebhook);
router.post('/webhook', financeController.razorpayWebhook);

// Buyer Test Mode Payment Flow (authenticated Buyer panel)
router.post(
  '/create-order',
  authenticate,
  requireActiveAccount,
  requireCustomerPanel,
  authorizeRoles(USER_ROLES.BUYER),
  validate(createOrderSchema),
  financeController.createPaymentOrder
);

router.post(
  '/verify',
  authenticate,
  requireActiveAccount,
  requireCustomerPanel,
  authorizeRoles(USER_ROLES.BUYER),
  validate(verifyPaymentSchema),
  financeController.verifyOrderPayment
);

router.post(
  '/fail',
  authenticate,
  requireActiveAccount,
  requireCustomerPanel,
  authorizeRoles(USER_ROLES.BUYER),
  financeController.failOrderPayment
);

router.get(
  '/my',
  authenticate,
  requireActiveAccount,
  requireCustomerPanel,
  authorizeRoles(USER_ROLES.BUYER),
  financeController.getBuyerPayments
);

// Seller Finance Routes (scoped to Seller tenant + MANAGE_FINANCE)
const sellerFinanceAuth = [
  authenticate,
  requireActiveAccount,
  requireSellerPanel,
  resolveSellerTenant,
  requireApprovedSeller,
  requireStaffPermission(STAFF_PERMISSIONS.MANAGE_FINANCE),
];

// @desc    Get seller financial ledger and transaction history
// @route   GET /api/payments/seller
// @access  Private (Approved Seller / MANAGE_FINANCE Staff)
// Ye route finance module ke 'getSellerTransactions' operation se related hai — seller ke transactions aur ledger records paginate karke deta hai.
router.get('/seller', ...sellerFinanceAuth, financeController.getSellerTransactions);

// @desc    Get aggregated earnings summary for seller dashboard
// @route   GET /api/payments/earnings
// @access  Private (Approved Seller / MANAGE_FINANCE Staff)
// Ye route finance module ke 'getSellerEarnings' operation se related hai — available balance, total revenue aur payout summary calculate karta hai.
router.get('/earnings', ...sellerFinanceAuth, financeController.getSellerEarnings);

// @desc    Submit a payout withdrawal request for settled seller earnings
// @route   POST /api/payments/payout-request
// @access  Private (Approved Seller / MANAGE_FINANCE Staff)
// Ye route finance module ke 'requestPayout' operation se related hai — validated bank/UPI payout request create aur log karta hai.
router.post(
  '/payout-request',
  ...sellerFinanceAuth,
  validate(payoutSchema),
  financeController.requestPayout
);

// Participant / Admin payment record lookup (placed after static segments)
router.get(
  '/:paymentId',
  authenticate,
  requireActiveAccount,
  resolveSellerTenant,
  requirePanelRole,
  authorizeRoles(USER_ROLES.BUYER, USER_ROLES.SELLER, USER_ROLES.ADMIN, USER_ROLES.SUPER_ADMIN),
  financeController.getPaymentById
);

export default router;
