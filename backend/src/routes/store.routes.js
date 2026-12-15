import { Router } from 'express';
import { z } from 'zod';
import * as storeController from '../controllers/store.controller.js';
import { authenticate, optionalAuthenticate } from '../middleware/auth.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { fastPublicCache } from '../utils/fastCache.js';
import { requireCustomerPanel } from '../middleware/panel.middleware.js';

const router = Router();

// @desc    Validation schema for reporting a seller storefront for policy violations
// @layer   Validator Schema
// @access  Internal
// Ye schema storefront report submit karne ke liye mandatory reason text validate karta hai.
const reportSchema = z.object({
  body: z.object({
    reason: z.string().trim().min(5, 'Provide a reason for reporting').max(500),
  }),
});

// @desc    Get public seller storefront profile, ratings, badges, and active catalog
// @route   GET /api/store/:username
// @access  Public (Optional Auth)
// Ye route store module ke 'getPublicStore' operation se related hai — username ke hisaab se public seller shop page aur uski active listings return karta hai.
router.get(
  '/:username',
  optionalAuthenticate,
  fastPublicCache({ namespace: 'store:', ttlMs: 12000, perUser: true }),
  storeController.getPublicStore
);

// @desc    Toggle follow/unfollow on a seller storefront
// @route   POST /api/store/:username/follow
// @access  Private (Authenticated User)
// Ye route store module ke 'followStore' operation se related hai — buyer ko seller store follow ya unfollow karne deta hai.
router.post(
  '/:username/follow',
  authenticate,
  requireCustomerPanel,
  storeController.followStore
);

// @desc    Send an enquiry message to a seller storefront
// @route   POST /api/store/:username/contact
// @access  Private (Authenticated User)
// Ye route store module ke 'contactStore' operation se related hai — storefront se direct seller ko message/lead bhejta hai.
router.post(
  '/:username/contact',
  authenticate,
  requireCustomerPanel,
  storeController.contactStore
);

// @desc    Submit a fraud or policy violation report against a seller storefront
// @route   POST /api/store/:username/report
// @access  Private (Authenticated User)
// Ye route store module ke 'reportStore' operation se related hai — seller shop ke khilaf report complaint register karta hai.
router.post(
  '/:username/report',
  authenticate,
  requireCustomerPanel,
  validate(reportSchema),
  storeController.reportStore
);

export default router;
