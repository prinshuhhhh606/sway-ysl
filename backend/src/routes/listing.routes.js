import { Router } from 'express';
import * as listingController from '../controllers/listing.controller.js';
import * as messageController from '../controllers/message.controller.js';
import * as orderController from '../controllers/order.controller.js';
import { fastPublicCache } from '../utils/fastCache.js';
import { authenticate, optionalAuthenticate } from '../middleware/auth.middleware.js';
import { authorizeRoles } from '../middleware/role.middleware.js';
import {
  ensureSellerNotSuspended,
  requireStaffPermission,
  resolveSellerTenant,
} from '../middleware/sellerTenant.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import {
  uploadImagesMiddleware,
  uploadSpreadsheetMiddleware,
  uploadVideoMiddleware,
} from '../middleware/upload.middleware.js';
import { USER_ROLES } from '../models/User.js';
import { STAFF_PERMISSIONS } from '../models/SellerStaff.js';
import {
  autoDraftSchema,
  bulkUpdateListingsSchema,
  createListingSchema,
  createTemplateSchema,
  listingStatusActionSchema,
  updateListingSchema,
} from '../validators/listing.validator.js';

const router = Router();

const sellerGuard = [
  authenticate,
  authorizeRoles(USER_ROLES.USER, USER_ROLES.ADMIN, USER_ROLES.SUPER_ADMIN),
  resolveSellerTenant,
  requireStaffPermission(STAFF_PERMISSIONS.MANAGE_LISTINGS),
];

// Public discovery & analytics tracking
router.get(
  '/public',
  optionalAuthenticate,
  fastPublicCache({
    namespace: 'listings:',
    ttlMs: 15000,
    cacheControl: 'public, max-age=10, stale-while-revalidate=30',
    skipIf: (req) => Boolean(req.user && (req.query.q || req.query.category || req.query.city)),
  }),
  listingController.getPublicListings
);
router.post('/voice-parse', optionalAuthenticate, listingController.parseVoiceAndSearch);
router.get(
  '/discover',
  optionalAuthenticate,
  fastPublicCache({ namespace: 'discover:', ttlMs: 15000, perUser: true }),
  listingController.getDiscoveryCollections
);
router.get(
  '/compare',
  fastPublicCache({ namespace: 'compare:', ttlMs: 20000, cacheControl: 'public, max-age=15' }),
  listingController.getCompareListings
);
router.get(
  '/:id/similar',
  fastPublicCache({ namespace: 'similar:', ttlMs: 20000, cacheControl: 'public, max-age=15' }),
  listingController.getSimilarListings
);
router.post('/:id/track', listingController.trackListing);

// Seller listing collections, bulk tools, templates & jobs (MUST come before /:id)
router.get('/my-listings', ...sellerGuard, listingController.getMyListings);
router.get('/export', ...sellerGuard, listingController.exportListings);
router.get('/duplicates', ...sellerGuard, listingController.getDuplicates);
router.get('/templates', ...sellerGuard, listingController.getTemplates);
router.post(
  '/templates',
  ...sellerGuard,
  validate(createTemplateSchema),
  listingController.createTemplate
);
router.delete('/templates/:templateId', ...sellerGuard, listingController.removeTemplate);

router.post(
  '/bulk-import',
  ...sellerGuard,
  ensureSellerNotSuspended,
  uploadSpreadsheetMiddleware,
  listingController.bulkImport
);
router.patch(
  '/bulk-update',
  ...sellerGuard,
  ensureSellerNotSuspended,
  validate(bulkUpdateListingsSchema),
  listingController.bulkUpdate
);
router.post(
  '/auto-draft',
  ...sellerGuard,
  validate(autoDraftSchema),
  listingController.saveAutoDraft
);
router.post(
  '/jobs/run-due',
  authenticate,
  authorizeRoles(USER_ROLES.ADMIN, USER_ROLES.SUPER_ADMIN),
  listingController.runScheduledJobsNow
);

router.post(
  '/upload-media',
  ...sellerGuard,
  uploadImagesMiddleware,
  listingController.uploadMedia
);
router.post(
  '/upload-video',
  ...sellerGuard,
  uploadVideoMiddleware,
  listingController.uploadVideo
);

router.post(
  '/',
  ...sellerGuard,
  ensureSellerNotSuspended,
  validate(createListingSchema),
  listingController.createListing
);

// Single listing routes
router.get('/:id', optionalAuthenticate, listingController.getListing);

router.patch(
  '/:id/auto-draft',
  ...sellerGuard,
  validate(autoDraftSchema),
  listingController.saveAutoDraft
);
router.get('/:id/versions', ...sellerGuard, listingController.getVersions);
router.post('/:id/versions/:versionId/restore', ...sellerGuard, listingController.restoreVersion);

router.put(
  '/:id',
  ...sellerGuard,
  ensureSellerNotSuspended,
  validate(updateListingSchema),
  listingController.updateListing
);
router.delete('/:id', ...sellerGuard, listingController.deleteListing);

router.patch(
  '/:id/status',
  ...sellerGuard,
  ensureSellerNotSuspended,
  validate(listingStatusActionSchema),
  listingController.updateStatus
);

router.post('/:id/mark-sold', ...sellerGuard, listingController.markSold);
router.post('/:id/duplicate', ...sellerGuard, ensureSellerNotSuspended, listingController.duplicateListing);

// Buyer actions
router.post(
  '/:id/favourite',
  authenticate,
  authorizeRoles(USER_ROLES.USER, USER_ROLES.ADMIN, USER_ROLES.SUPER_ADMIN),
  listingController.toggleFavourite
);
router.post(
  '/:id/report',
  authenticate,
  authorizeRoles(USER_ROLES.USER, USER_ROLES.ADMIN, USER_ROLES.SUPER_ADMIN),
  listingController.reportListing
);
router.post(
  '/:id/enquire',
  authenticate,
  authorizeRoles(USER_ROLES.USER, USER_ROLES.ADMIN, USER_ROLES.SUPER_ADMIN),
  messageController.startEnquiry
);
router.post(
  '/:id/order',
  authenticate,
  authorizeRoles(USER_ROLES.USER, USER_ROLES.ADMIN, USER_ROLES.SUPER_ADMIN),
  (req, res, next) => {
    req.params.listingId = req.params.id;
    return orderController.createOrder(req, res, next);
  }
);

export default router;
