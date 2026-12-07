import { Router } from 'express';
import { z } from 'zod';
import * as offerController from '../controllers/offer.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { authorizeRoles } from '../middleware/role.middleware.js';
import {
  requireStaffPermission,
  resolveSellerTenant,
} from '../middleware/sellerTenant.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { USER_ROLES } from '../models/User.js';
import { STAFF_PERMISSIONS } from '../models/SellerStaff.js';

const router = Router();
router.use(
  authenticate,
  authorizeRoles(USER_ROLES.USER, USER_ROLES.ADMIN, USER_ROLES.SUPER_ADMIN),
  resolveSellerTenant
);

const createOfferSchema = z.object({
  body: z.object({
    listingId: z.string().trim().min(1),
    offeredPrice: z.coerce.number().min(1, 'Offer price must be positive'),
    quantity: z.coerce.number().int().min(1).max(100).optional().default(1),
    note: z.string().trim().max(500).optional().default(''),
    expiresInHours: z.coerce.number().int().min(1).max(168).optional().default(48),
  }),
});

const counterOfferSchema = z.object({
  body: z.object({
    counterPrice: z.coerce.number().min(1, 'Counter price must be positive'),
    note: z.string().trim().max(500).optional().default(''),
    expiresInHours: z.coerce.number().int().min(1).max(168).optional().default(48),
  }),
});

router.post('/', validate(createOfferSchema), offerController.createOffer);
router.get(
  '/seller',
  requireStaffPermission(STAFF_PERMISSIONS.MANAGE_OFFERS),
  offerController.getSellerOffers
);
router.get('/buyer', offerController.getBuyerOffers);
router.get(
  '/reservations/seller',
  requireStaffPermission(STAFF_PERMISSIONS.MANAGE_OFFERS, STAFF_PERMISSIONS.MANAGE_LISTINGS),
  offerController.getSellerReservations
);
router.post(
  '/listings/:listingId/reserve',
  requireStaffPermission(STAFF_PERMISSIONS.MANAGE_OFFERS, STAFF_PERMISSIONS.MANAGE_LISTINGS),
  offerController.reserveListing
);
router.patch(
  '/reservations/:reservationId/release',
  requireStaffPermission(STAFF_PERMISSIONS.MANAGE_OFFERS, STAFF_PERMISSIONS.MANAGE_LISTINGS),
  offerController.releaseReservation
);

router.get('/:id', offerController.getOfferById);
router.patch('/:id/accept', offerController.acceptOffer);
router.patch('/:id/reject', offerController.rejectOffer);
router.patch(
  '/:id/counter',
  requireStaffPermission(STAFF_PERMISSIONS.MANAGE_OFFERS),
  validate(counterOfferSchema),
  offerController.counterOffer
);
router.patch('/:id/withdraw', offerController.withdrawOffer);

export default router;
