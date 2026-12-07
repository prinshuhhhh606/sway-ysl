import { Router } from 'express';
import { z } from 'zod';
import * as financeController from '../controllers/finance.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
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

router.post('/razorpay/webhook', financeController.razorpayWebhook);

router.use(
  authenticate,
  resolveSellerTenant,
  requireStaffPermission(STAFF_PERMISSIONS.MANAGE_FINANCE)
);
router.get('/seller', financeController.getSellerTransactions);
router.get('/earnings', financeController.getSellerEarnings);
router.post('/payout-request', validate(payoutSchema), financeController.requestPayout);

export default router;
