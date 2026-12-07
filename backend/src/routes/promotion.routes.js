import { Router } from 'express';
import { z } from 'zod';
import * as financeController from '../controllers/finance.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import {
  requireStaffPermission,
  resolveSellerTenant,
} from '../middleware/sellerTenant.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { PROMOTION_PLAN_KEYS } from '../models/PromotionPlan.js';
import { STAFF_PERMISSIONS } from '../models/SellerStaff.js';
import { fastPublicCache } from '../utils/fastCache.js';

const router = Router();

const checkoutSchema = z.object({
  body: z.object({
    listingId: z.string().trim().min(1),
    planKey: z.enum(Object.values(PROMOTION_PLAN_KEYS)),
  }),
});

const verifySchema = z.object({
  body: z.object({
    promotionId: z.string().trim().min(1),
    razorpayOrderId: z.string().optional(),
    razorpayPaymentId: z.string().optional(),
    razorpaySignature: z.string().optional(),
    checkoutSignature: z.string().optional(),
  }),
});

router.get(
  '/plans',
  fastPublicCache({
    namespace: 'plans:',
    ttlMs: 60000,
    cacheControl: 'public, max-age=30, stale-while-revalidate=60',
  }),
  financeController.getPromotionPlans
);

router.use(
  authenticate,
  resolveSellerTenant,
  requireStaffPermission(STAFF_PERMISSIONS.MANAGE_PROMOTIONS)
);
router.get('/seller', financeController.getSellerPromotions);
router.post('/checkout', validate(checkoutSchema), financeController.checkoutPromotion);
router.post('/verify', validate(verifySchema), financeController.verifyPromotion);

export default router;
