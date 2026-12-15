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
import { PROMOTION_PLAN_KEYS } from '../models/PromotionPlan.js';
import { STAFF_PERMISSIONS } from '../models/SellerStaff.js';
import { fastPublicCache } from '../utils/fastCache.js';
import { requireSellerPanel } from '../middleware/panel.middleware.js';

const router = Router();

// @desc    Validation schema for initiating a listing boost/promotion plan checkout
// @layer   Validator Schema
// @access  Internal
// Ye schema listing boost checkout ke listingId aur planKey fields validate karta hai.
const checkoutSchema = z.object({
  body: z.object({
    listingId: z.string().trim().min(1),
    planKey: z.enum(Object.values(PROMOTION_PLAN_KEYS)),
  }),
});

// @desc    Validation schema for verifying promotion payment signature and activating boost
// @layer   Validator Schema
// @access  Internal
// Ye schema Razorpay/checkout signature verify karke promotion activate karne ke fields validate karta hai.
const verifySchema = z.object({
  body: z.object({
    promotionId: z.string().trim().min(1),
    razorpayOrderId: z.string().optional(),
    razorpayPaymentId: z.string().optional(),
    razorpaySignature: z.string().optional(),
    checkoutSignature: z.string().optional(),
  }),
});

// @desc    List available marketplace promotion/boost pricing plans (cached 60s)
// @route   GET /api/promotions/plans
// @access  Public
// Ye route finance module ke 'getPromotionPlans' operation se related hai — sellers ko listing boost plans aur pricing dikhata hai.
router.get(
  '/plans',
  fastPublicCache({
    namespace: 'plans:',
    ttlMs: 60000,
    cacheControl: 'public, max-age=30, stale-while-revalidate=60',
  }),
  financeController.getPromotionPlans
);

// @desc    Guard seller promotion management endpoints with auth, tenant resolution & MANAGE_PROMOTIONS permission
// @layer   Router Middleware
// @access  Private (Approved Seller / MANAGE_PROMOTIONS Staff)
// Ye middleware promotion management endpoints par active account aur MANAGE_PROMOTIONS permission verify karta hai.
router.use(
  authenticate,
  requireActiveAccount,
  requireSellerPanel,
  resolveSellerTenant,
  requireApprovedSeller,
  requireStaffPermission(STAFF_PERMISSIONS.MANAGE_PROMOTIONS)
);

// @desc    Get active and past listing promotions purchased by the seller
// @route   GET /api/promotions/seller
// @access  Private (Approved Seller / MANAGE_PROMOTIONS Staff)
// Ye route finance module ke 'getSellerPromotions' operation se related hai — seller ke active/expired ad boosts list karta hai.
router.get('/seller', financeController.getSellerPromotions);

// @desc    Create a promotion checkout order for boosting a specific listing
// @route   POST /api/promotions/checkout
// @access  Private (Approved Seller / MANAGE_PROMOTIONS Staff)
// Ye route finance module ke 'checkoutPromotion' operation se related hai — ad boost plan ke liye payment checkout order create karta hai.
router.post('/checkout', validate(checkoutSchema), financeController.checkoutPromotion);

// @desc    Verify promotion payment and activate listing featured/boost window
// @route   POST /api/promotions/verify
// @access  Private (Approved Seller / MANAGE_PROMOTIONS Staff)
// Ye route finance module ke 'verifyPromotion' operation se related hai — payment signature verify karke listing promotion activate karta hai.
router.post('/verify', validate(verifySchema), financeController.verifyPromotion);

export default router;
