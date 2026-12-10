import { Router } from 'express';
import { z } from 'zod';
import * as financeController from '../controllers/finance.controller.js';
import { authenticate, requireActiveAccount } from '../middleware/auth.middleware.js';
import { requireApprovedSeller } from '../middleware/role.middleware.js';
import {
  requireStaffPermission,
  resolveSellerTenant,
} from '../middleware/sellerTenant.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { STAFF_PERMISSIONS } from '../models/SellerStaff.js';

const router = Router();

const payoutSchema = z.object({
  body: z.object({
    amount: z.coerce.number().min(100, 'Minimum payout amount is ₹100'),
    method: z.enum(['BANK', 'UPI']),
  }),
});

// @desc    Handle Razorpay server-to-server webhook callbacks with signature check
// @route   POST /api/payments/razorpay/webhook
// @access  Public (Webhook Signature Verified)
// Ye route finance module ke 'razorpayWebhook' operation se related hai — Razorpay payment/refund webhook events ko verify aur process karta hai.
router.post('/razorpay/webhook', financeController.razorpayWebhook);

// @desc    Protect subsequent seller finance endpoints with auth, tenant resolution, approval & staff finance permission
// @layer   Router Middleware
// @access  Private (Approved Seller / Finance Staff)
// Ye middleware payment sub-routes par active account, approved seller tenant aur MANAGE_FINANCE permission enforce karta hai.
router.use(
  authenticate,
  requireActiveAccount,
  resolveSellerTenant,
  requireApprovedSeller,
  requireStaffPermission(STAFF_PERMISSIONS.MANAGE_FINANCE)
);

// @desc    Get seller financial ledger and transaction history
// @route   GET /api/payments/seller
// @access  Private (Approved Seller / MANAGE_FINANCE Staff)
// Ye route finance module ke 'getSellerTransactions' operation se related hai — seller ke transactions aur ledger records paginate karke deta hai.
router.get('/seller', financeController.getSellerTransactions);

// @desc    Get aggregated earnings summary for seller dashboard
// @route   GET /api/payments/earnings
// @access  Private (Approved Seller / MANAGE_FINANCE Staff)
// Ye route finance module ke 'getSellerEarnings' operation se related hai — available balance, total revenue aur payout summary calculate karta hai.
router.get('/earnings', financeController.getSellerEarnings);

// @desc    Submit a payout withdrawal request for settled seller earnings
// @route   POST /api/payments/payout-request
// @access  Private (Approved Seller / MANAGE_FINANCE Staff)
// Ye route finance module ke 'requestPayout' operation se related hai — validated bank/UPI payout request create aur log karta hai.
router.post('/payout-request', validate(payoutSchema), financeController.requestPayout);

export default router;
