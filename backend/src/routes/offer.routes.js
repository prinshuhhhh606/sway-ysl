import { Router } from 'express';
import { z } from 'zod';
import * as offerController from '../controllers/offer.controller.js';
import { authenticate, requireActiveAccount } from '../middleware/auth.middleware.js';
import { authorizeRoles, requireApprovedSeller } from '../middleware/role.middleware.js';
import {
  requireStaffPermission,
  resolveSellerTenant,
} from '../middleware/sellerTenant.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { USER_ROLES } from '../models/User.js';
import { STAFF_PERMISSIONS } from '../models/SellerStaff.js';
import {
  requireCustomerPanel,
  requirePanelRole,
  requireSellerPanel,
} from '../middleware/panel.middleware.js';

const router = Router();
// @desc    Require authenticated active account and resolve seller tenant for offer endpoints
// @layer   Router Middleware
// @access  Private (Authenticated Buyer / Seller)
// Ye middleware price negotiation module ke sabhi routes par auth aur tenant context verify karta hai.
router.use(authenticate, requireActiveAccount, resolveSellerTenant);

// @desc    Validation schema for buyer initiating a price offer on a listing
// @layer   Validator Schema
// @access  Internal
// Ye schema listingId, offeredPrice, quantity, note aur expiration hours validate karta hai.
const createOfferSchema = z.object({
  body: z.object({
    listingId: z.string().trim().min(1),
    offeredPrice: z.coerce.number().min(1, 'Offer price must be positive'),
    quantity: z.coerce.number().int().min(1).max(100).optional().default(1),
    note: z.string().trim().max(500).optional().default(''),
    expiresInHours: z.coerce.number().int().min(1).max(168).optional().default(48),
  }),
});

// @desc    Validation schema for sending a counter-offer during negotiation
// @layer   Validator Schema
// @access  Internal
// Ye schema counter-offer ke liye counterPrice, note aur validity window validate karta hai.
const counterOfferSchema = z.object({
  body: z.object({
    counterPrice: z.coerce.number().min(1, 'Counter price must be positive'),
    note: z.string().trim().max(500).optional().default(''),
    expiresInHours: z.coerce.number().int().min(1).max(168).optional().default(48),
  }),
});

const extendReservationSchema = z.object({
  body: z.object({
    expiresInHours: z.coerce.number().int().min(1).max(168).optional().default(24),
  }),
});

// @desc    Submit a new buyer price offer on an active listing
// @route   POST /api/offers
// @access  Private (Buyer)
// Ye route offer module ke 'createOffer' operation se related hai — buyer ki initial price offer create karta hai.
router.post(
  '/',
  requireCustomerPanel,
  authorizeRoles(USER_ROLES.BUYER),
  validate(createOfferSchema),
  offerController.createOffer
);

// @desc    List offers received by the seller tenant
// @route   GET /api/offers/seller
// @access  Private (Approved Seller / MANAGE_OFFERS Staff)
// Ye route offer module ke 'getSellerOffers' operation se related hai — seller ko aayi saari price offers return karta hai.
router.get(
  '/seller',
  requireSellerPanel,
  requireApprovedSeller,
  requireStaffPermission(STAFF_PERMISSIONS.MANAGE_OFFERS),
  offerController.getSellerOffers
);

// @desc    List offers submitted by the logged-in buyer
// @route   GET /api/offers/buyer
// @access  Private (Buyer)
// Ye route offer module ke 'getBuyerOffers' operation se related hai — buyer ki bheji gayi offers aur counter-offers laata hai.
router.get(
  '/buyer',
  requireCustomerPanel,
  authorizeRoles(USER_ROLES.BUYER),
  offerController.getBuyerOffers
);

// @desc    List active inventory reservations managed by seller
// @route   GET /api/offers/reservations/seller
// @access  Private (Approved Seller / MANAGE_OFFERS or MANAGE_LISTINGS Staff)
// Ye route offer module ke 'getSellerReservations' operation se related hai — seller ki held/reserved listings list karta hai.
router.get(
  '/reservations/seller',
  requireSellerPanel,
  requireApprovedSeller,
  requireStaffPermission(STAFF_PERMISSIONS.MANAGE_OFFERS, STAFF_PERMISSIONS.MANAGE_LISTINGS),
  offerController.getSellerReservations
);

// @desc    Manually reserve a listing temporarily for an interested buyer
// @route   POST /api/offers/listings/:listingId/reserve
// @access  Private (Approved Seller / MANAGE_OFFERS or MANAGE_LISTINGS Staff)
// Ye route offer module ke 'reserveListing' operation se related hai — seller ko listing temporarily reserve karne deta hai.
router.post(
  '/listings/:listingId/reserve',
  requireSellerPanel,
  requireApprovedSeller,
  requireStaffPermission(STAFF_PERMISSIONS.MANAGE_OFFERS, STAFF_PERMISSIONS.MANAGE_LISTINGS),
  offerController.reserveListing
);

// @desc    Release an active listing reservation back to public stock
// @route   PATCH /api/offers/reservations/:reservationId/release
// @access  Private (Approved Seller / MANAGE_OFFERS or MANAGE_LISTINGS Staff)
// Ye route offer module ke 'releaseReservation' operation se related hai — hold ki gayi reservation release karta hai.
router.patch(
  '/reservations/:reservationId/release',
  requireSellerPanel,
  requireApprovedSeller,
  requireStaffPermission(STAFF_PERMISSIONS.MANAGE_OFFERS, STAFF_PERMISSIONS.MANAGE_LISTINGS),
  offerController.releaseReservation
);

// @desc    Extend an active reservation for an authorized participant
// @route   PATCH /api/offers/reservations/:reservationId/extend
// @access  Private (Reservation Seller / Buyer)
router.patch(
  '/reservations/:reservationId/extend',
  requirePanelRole,
  validate(extendReservationSchema),
  offerController.extendReservation
);

// @desc    Fetch single offer details and negotiation chain
// @route   GET /api/offers/:id
// @access  Private (Buyer / Seller Participant)
// Ye route offer module ke 'getOfferById' operation se related hai — ek specific offer aur uski negotiation history laata hai.
router.get(
  '/:id',
  requirePanelRole,
  authorizeRoles(USER_ROLES.BUYER, USER_ROLES.SELLER),
  offerController.getOfferById
);

// @desc    Accept current offer/counter-offer price agreement
// @route   PATCH /api/offers/:id/accept
// @access  Private (Counterparty Buyer / Seller)
// Ye route offer module ke 'acceptOffer' operation se related hai — offer price ko accept karta hai (bina product automatically SOLD mark kiye).
router.patch(
  '/:id/accept',
  requirePanelRole,
  authorizeRoles(USER_ROLES.BUYER, USER_ROLES.SELLER),
  offerController.acceptOffer
);

// @desc    Reject an offer or counter-offer
// @route   PATCH /api/offers/:id/reject
// @access  Private (Counterparty Buyer / Seller)
// Ye route offer module ke 'rejectOffer' operation se related hai — pending offer ko REJECTED mark karta hai.
router.patch(
  '/:id/reject',
  requirePanelRole,
  authorizeRoles(USER_ROLES.BUYER, USER_ROLES.SELLER),
  offerController.rejectOffer
);

// @desc    Reply with a counter-offer price in two-way negotiation
// @route   PATCH /api/offers/:id/counter
// @access  Private (Counterparty Buyer / Seller)
// Ye route offer module ke 'counterOffer' operation se related hai — previous offer ko COUNTERED karke naya counter-offer record banata hai.
router.patch(
  '/:id/counter',
  requirePanelRole,
  authorizeRoles(USER_ROLES.BUYER, USER_ROLES.SELLER),
  validate(counterOfferSchema),
  offerController.counterOffer
);

// @desc    Withdraw a pending buyer offer
// @route   PATCH /api/offers/:id/withdraw
// @access  Private (Buyer)
// Ye route offer module ke 'withdrawOffer' operation se related hai — buyer ko apna pending offer wapas lene deta hai.
router.patch(
  '/:id/withdraw',
  requireCustomerPanel,
  authorizeRoles(USER_ROLES.BUYER),
  offerController.withdrawOffer
);

// @desc    Cancel a pending buyer offer (alias of withdraw)
// @route   PATCH /api/offers/:id/cancel
// @access  Private (Buyer)
// Ye route offer module ke 'withdrawOffer' operation se related hai — '/cancel' alias ke through buyer ka offer cancel karta hai.
router.patch(
  '/:id/cancel',
  requireCustomerPanel,
  authorizeRoles(USER_ROLES.BUYER),
  offerController.withdrawOffer
);

export default router;
