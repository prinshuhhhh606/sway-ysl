import { Router } from 'express';
import { z } from 'zod';
import * as dealController from '../controllers/deal.controller.js';
import { authenticate, requireActiveAccount } from '../middleware/auth.middleware.js';
import { authorizeRoles, requireApprovedSeller } from '../middleware/role.middleware.js';
import { requireStaffPermission, resolveSellerTenant } from '../middleware/sellerTenant.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { DEAL_METHODS } from '../models/Deal.js';
import { USER_ROLES } from '../models/User.js';
import { STAFF_PERMISSIONS } from '../models/SellerStaff.js';
import {
  requireCustomerPanel,
  requirePanelRole,
  requireSellerPanel,
} from '../middleware/panel.middleware.js';

const router = Router();
// @desc    Require authenticated active user and resolve seller tenant context for all deal routes
// @layer   Router Middleware
// @access  Private (Authenticated Buyer / Seller)
// Ye middleware direct deal module ke saare routes par active account verification aur tenant context lagata hai.
router.use(authenticate, requireActiveAccount, resolveSellerTenant);

// @desc    Validation schema for initiating an offline/direct marketplace deal
// @layer   Validator Schema
// @access  Internal
// Ye schema direct deal propose karne ke liye listingId, conversationId, finalAgreedPrice aur dealMethod validate karta hai.
const createDealSchema = z.object({
  body: z.object({
    listingId: z.string().trim().regex(/^[0-9a-f]{24}$/i, 'Invalid listing ID'),
    offerId: z.string().trim().regex(/^[0-9a-f]{24}$/i).optional(),
    conversationId: z.string().trim().regex(/^[0-9a-f]{24}$/i, 'Invalid conversation ID'),
    finalAgreedPrice: z.coerce.number().finite().min(1).max(1000000000),
    dealMethod: z.enum(Object.values(DEAL_METHODS)).optional().default(DEAL_METHODS.MEETUP_CASH),
    meetupLocation: z.string().trim().max(240).optional().default(''),
    meetupNote: z.string().trim().max(500).optional().default(''),
  }),
});

// @desc    Validation schema for accepting, rejecting, or cancelling a proposed direct deal
// @layer   Validator Schema
// @access  Internal
// Ye schema deal response actions (accept/reject/cancel) ke optional agreedPrice aur reason fields ko validate karta hai.
const dealResponseSchema = z.object({
  body: z
    .object({
      agreedPrice: z.coerce.number().finite().min(1).max(1000000000).optional(),
      reason: z.string().trim().max(500).optional().default(''),
    })
    .optional()
    .default({}),
});

// @desc    Validation schema for dual-confirmation deal completion notes
// @layer   Validator Schema
// @access  Internal
// Ye schema handover confirmation ke optional note field ko validate karta hai.
const confirmDealSchema = z.object({
  body: z
    .object({
      note: z.string().trim().max(500).optional().default(''),
    })
    .optional()
    .default({}),
});

// @desc    Fetch all direct deals participated in as Buyer
// @route   GET /api/deals/buyer
// @access  Private (Buyer)
// Ye route deal module ke 'getBuyerDeals' operation se related hai — customer ke sabhi direct deals aur unka completion status fetch karta hai.
router.get(
  '/buyer',
  requireCustomerPanel,
  authorizeRoles(USER_ROLES.BUYER),
  dealController.getBuyerDeals
);

// @desc    Fetch all direct deals received as Seller
// @route   GET /api/deals/seller
// @access  Private (Approved Seller / MANAGE_ORDERS or MANAGE_OFFERS Staff)
// Ye route deal module ke 'getSellerDeals' operation se related hai — approved seller ke offline direct deals list karta hai.
router.get(
  '/seller',
  requireSellerPanel,
  requireApprovedSeller,
  requireStaffPermission(STAFF_PERMISSIONS.MANAGE_ORDERS, STAFF_PERMISSIONS.MANAGE_OFFERS),
  dealController.getSellerDeals
);

// @desc    Fetch direct deals tied to a specific chat conversation
// @route   GET /api/deals/conversation/:conversationId
// @access  Private (Buyer / Seller Participant)
// Ye route deal module ke 'getConversationDeals' operation se related hai — chat thread ke saath linked deals laata hai.
router.get(
  '/conversation/:conversationId',
  requirePanelRole,
  authorizeRoles(USER_ROLES.BUYER, USER_ROLES.SELLER),
  dealController.getConversationDeals
);

// @desc    Propose a new offline/direct deal from a conversation or accepted offer
// @route   POST /api/deals
// @access  Private (Buyer / Seller)
// Ye route deal module ke 'createDeal' operation se related hai — agreed price aur meetup method ke saath direct deal propose karta hai.
router.post(
  '/',
  requirePanelRole,
  authorizeRoles(USER_ROLES.BUYER, USER_ROLES.SELLER),
  validate(createDealSchema),
  dealController.createDeal
);

// @desc    Fetch details of a single direct deal
// @route   GET /api/deals/:id
// @access  Private (Buyer / Seller Participant)
// Ye route deal module ke 'getDeal' operation se related hai — single direct deal ki complete timeline aur status return karta hai.
router.get(
  '/:id',
  requirePanelRole,
  authorizeRoles(USER_ROLES.BUYER, USER_ROLES.SELLER, USER_ROLES.ADMIN, USER_ROLES.SUPER_ADMIN),
  dealController.getDeal
);

// @desc    Accept a proposed direct deal terms and price
// @route   PATCH /api/deals/:id/accept
// @access  Private (Counterparty Buyer / Seller)
// Ye route deal module ke 'acceptDeal' operation se related hai — counterparty ke approval ke saath deal terms lock karta hai.
router.patch(
  '/:id/accept',
  requirePanelRole,
  authorizeRoles(USER_ROLES.BUYER, USER_ROLES.SELLER),
  validate(dealResponseSchema),
  dealController.acceptDeal
);

router.patch(
  '/:id/seller-confirm',
  requireSellerPanel,
  requireApprovedSeller,
  requireStaffPermission(STAFF_PERMISSIONS.MANAGE_ORDERS, STAFF_PERMISSIONS.MANAGE_OFFERS),
  validate(dealResponseSchema),
  dealController.confirmSellerDeal
);

// @desc    Reject a proposed direct deal with optional reason
// @route   PATCH /api/deals/:id/reject
// @access  Private (Counterparty Buyer / Seller)
// Ye route deal module ke 'rejectDeal' operation se related hai — direct deal proposal ko decline aur close karta hai.
router.patch(
  '/:id/reject',
  requirePanelRole,
  authorizeRoles(USER_ROLES.BUYER, USER_ROLES.SELLER),
  validate(dealResponseSchema),
  dealController.rejectDeal
);

// @desc    Confirm deal handover/completion by one party (listing marks SOLD only after dual confirmation)
// @route   PATCH /api/deals/:id/confirm
// @access  Private (Buyer / Seller Participant)
// Ye route deal module ke 'confirmDeal' operation se related hai — ek party ki deal confirmation record karta hai aur dono confirm hone par listing SOLD mark karta hai.
router.patch(
  '/:id/confirm',
  requirePanelRole,
  authorizeRoles(USER_ROLES.BUYER, USER_ROLES.SELLER),
  validate(confirmDealSchema),
  dealController.confirmDeal
);

// @desc    Cancel an active or pending direct deal
// @route   PATCH /api/deals/:id/cancel
// @access  Private (Buyer / Seller Participant)
// Ye route deal module ke 'cancelDeal' operation se related hai — complete hone se pehle direct deal ko cancel karta hai.
router.patch(
  '/:id/cancel',
  requirePanelRole,
  authorizeRoles(USER_ROLES.BUYER, USER_ROLES.SELLER),
  validate(dealResponseSchema),
  dealController.cancelDeal
);

export default router;
