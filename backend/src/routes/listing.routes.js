import { Router } from 'express';
import * as listingController from '../controllers/listing.controller.js';
import * as messageController from '../controllers/message.controller.js';
import * as orderController from '../controllers/order.controller.js';
import { fastPublicCache } from '../utils/fastCache.js';
import { authenticate, optionalAuthenticate, requireActiveAccount } from '../middleware/auth.middleware.js';
import { authorizeRoles, requireApprovedSeller } from '../middleware/role.middleware.js';
import { requireAdminPermission } from '../middleware/adminPermission.middleware.js';
import { ADMIN_PERMISSIONS } from '../models/AdminRole.js';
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
import { requireCustomerPanel, requireSellerPanel } from '../middleware/panel.middleware.js';
import {
  autoDraftSchema,
  bulkUpdateListingsSchema,
  createListingSchema,
  createTemplateSchema,
  listingStatusActionSchema,
  updateListingSchema,
} from '../validators/listing.validator.js';

const router = Router();

// @desc    Composite middleware chain guarding seller listing mutation and inventory endpoints
// @layer   Middleware Chain
// @access  Private (Approved Seller / MANAGE_LISTINGS Staff)
// Ye guard array JWT auth, active account, tenant resolution, approved seller check aur MANAGE_LISTINGS permission enforce karta hai.
const sellerGuard = [
  authenticate,
  requireActiveAccount,
  requireSellerPanel,
  resolveSellerTenant,
  requireApprovedSeller,
  requireStaffPermission(STAFF_PERMISSIONS.MANAGE_LISTINGS),
];

// Public discovery & analytics tracking
// @desc    Public listing browse pipeline with optional auth and short-lived fast RAM cache
// @layer   Middleware Chain
// @access  Public
// Ye pipeline public listing browse requests par optional auth aur 15s RAM cache apply karta hai jab non-filtered query ho.
const publicListingHandlers = [
  optionalAuthenticate,
  fastPublicCache({
    namespace: 'listings:',
    ttlMs: 15000,
    cacheControl: 'public, max-age=10, stale-while-revalidate=30',
    // @desc    Bypass cache when authenticated user performs search or category/city filter queries
    // @layer   Config Callback
    // @access  Internal
    // Ye callback personalised filter queries par cache skip karta hai taaki fresh results mile.
    skipIf: (req) => Boolean(req.user && (req.query.q || req.query.category || req.query.city)),
  }),
  listingController.getPublicListings,
];

// @desc    Get paginated public marketplace listings with filters and sorting
// @route   GET /api/listings
// @access  Public
// Ye route listing module ke 'getPublicListings' operation se related hai — active/approved public products filter aur sort karke deta hai.
router.get('/', ...publicListingHandlers);

// @desc    Alias endpoint for public marketplace listings browse
// @route   GET /api/listings/public
// @access  Public
// Ye route listing module ke 'getPublicListings' operation ka public alias hai jo active listings list karta hai.
router.get('/public', ...publicListingHandlers);

// @desc    Parse natural-language voice query into structured search filters and listings
// @route   POST /api/listings/voice-parse
// @access  Public (Optional Auth)
// Ye route listing module ke 'parseVoiceAndSearch' operation se related hai — voice search text parse karke matching listings search karta hai.
router.post('/voice-parse', optionalAuthenticate, listingController.parseVoiceAndSearch);

// @desc    Get personalized home discovery sections (trending, nearby, recommended)
// @route   GET /api/listings/discover
// @access  Public (Optional Auth)
// Ye route listing module ke 'getDiscoveryCollections' operation se related hai — user context aur trending sections ke discovery buckets return karta hai.
router.get(
  '/discover',
  optionalAuthenticate,
  fastPublicCache({ namespace: 'discover:', ttlMs: 15000, perUser: true }),
  listingController.getDiscoveryCollections
);

// @desc    Compare up to multiple selected listings side-by-side
// @route   GET /api/listings/compare
// @access  Public
// Ye route listing module ke 'getCompareListings' operation se related hai — multiple product IDs ke specs aur prices side-by-side compare karne deta hai.
router.get(
  '/compare',
  fastPublicCache({ namespace: 'compare:', ttlMs: 20000, cacheControl: 'public, max-age=15' }),
  listingController.getCompareListings
);

// @desc    Get similar active listings related to a given product
// @route   GET /api/listings/:id/similar
// @access  Public
// Ye route listing module ke 'getSimilarListings' operation se related hai — same category/price bracket ke related products recommend karta hai.
router.get(
  '/:id/similar',
  fastPublicCache({ namespace: 'similar:', ttlMs: 20000, cacheControl: 'public, max-age=15' }),
  listingController.getSimilarListings
);

// @desc    Track view, click, share, or impression event on a listing
// @route   POST /api/listings/:id/track
// @access  Public
// Ye route listing module ke 'trackListing' operation se related hai — listing ke views aur engagement events record karta hai.
router.post('/:id/track', listingController.trackListing);

// Seller listing collections, bulk tools, templates & jobs (MUST come before /:id)
// @desc    List all listings owned by the logged-in seller tenant across statuses
// @route   GET /api/listings/my-listings
// @access  Private (Approved Seller / MANAGE_LISTINGS Staff)
// Ye route listing module ke 'getMyListings' operation se related hai — seller ke active, pending, draft aur sold listings laata hai.
router.get('/my-listings', ...sellerGuard, listingController.getMyListings);

// @desc    Export seller listings catalog to CSV/spreadsheet
// @route   GET /api/listings/export
// @access  Private (Approved Seller / MANAGE_LISTINGS Staff)
// Ye route listing module ke 'exportListings' operation se related hai — seller ki inventory spreadsheet format mein download karta hai.
router.get('/export', ...sellerGuard, listingController.exportListings);

// @desc    Detect potential duplicate listings in seller inventory
// @route   GET /api/listings/duplicates
// @access  Private (Approved Seller / MANAGE_LISTINGS Staff)
// Ye route listing module ke 'getDuplicates' operation se related hai — seller ke duplicate title/category products identify karta hai.
router.get('/duplicates', ...sellerGuard, listingController.getDuplicates);

// @desc    List reusable listing templates saved by seller
// @route   GET /api/listings/templates
// @access  Private (Approved Seller / MANAGE_LISTINGS Staff)
// Ye route listing module ke 'getTemplates' operation se related hai — quick ad posting ke liye seller ke saved templates fetch karta hai.
router.get('/templates', ...sellerGuard, listingController.getTemplates);

// @desc    Save a new reusable listing template
// @route   POST /api/listings/templates
// @access  Private (Approved Seller / MANAGE_LISTINGS Staff)
// Ye route listing module ke 'createTemplate' operation se related hai — validated reusable listing template DB mein store karta hai.
router.post(
  '/templates',
  ...sellerGuard,
  validate(createTemplateSchema),
  listingController.createTemplate
);

// @desc    Delete a seller listing template
// @route   DELETE /api/listings/templates/:templateId
// @access  Private (Approved Seller / MANAGE_LISTINGS Staff)
// Ye route listing module ke 'removeTemplate' operation se related hai — seller ka saved template remove karta hai.
router.delete('/templates/:templateId', ...sellerGuard, listingController.removeTemplate);

// @desc    Bulk import seller listings from uploaded CSV/Excel file
// @route   POST /api/listings/bulk-import
// @access  Private (Approved Non-Suspended Seller / MANAGE_LISTINGS Staff)
// Ye route listing module ke 'bulkImport' operation se related hai — spreadsheet upload parse karke multiple listings batch create karta hai.
router.post(
  '/bulk-import',
  ...sellerGuard,
  ensureSellerNotSuspended,
  uploadSpreadsheetMiddleware,
  listingController.bulkImport
);

// @desc    Bulk update price, stock, or status across multiple seller listings
// @route   PATCH /api/listings/bulk-update
// @access  Private (Approved Non-Suspended Seller / MANAGE_LISTINGS Staff)
// Ye route listing module ke 'bulkUpdate' operation se related hai — selected listings ko ek saath batch mein update karta hai.
router.patch(
  '/bulk-update',
  ...sellerGuard,
  ensureSellerNotSuspended,
  validate(bulkUpdateListingsSchema),
  listingController.bulkUpdate
);

// @desc    Auto-save a new listing draft without full publish submission
// @route   POST /api/listings/auto-draft
// @access  Private (Approved Seller / MANAGE_LISTINGS Staff)
// Ye route listing module ke 'saveAutoDraft' operation se related hai — incomplete ad form ko automatically DRAFT state mein save karta hai.
router.post(
  '/auto-draft',
  ...sellerGuard,
  validate(autoDraftSchema),
  listingController.saveAutoDraft
);

// @desc    Manually trigger due scheduled background listing jobs
// @route   POST /api/listings/jobs/run-due
// @access  Private (Admin / Super Admin)
// Ye route listing module ke 'runScheduledJobsNow' operation se related hai — pending expire/publish/order-timeout scheduled jobs execute karta hai.
router.post(
  '/jobs/run-due',
  authenticate,
  authorizeRoles(USER_ROLES.ADMIN, USER_ROLES.SUPER_ADMIN),
  requireAdminPermission(ADMIN_PERMISSIONS.MODERATE_LISTINGS, ADMIN_PERMISSIONS.MANAGE_USERS),
  listingController.runScheduledJobsNow
);

// @desc    Upload multiple product images for listings
// @route   POST /api/listings/upload-media
// @access  Private (Approved Seller / MANAGE_LISTINGS Staff)
// Ye route listing module ke 'uploadMedia' operation se related hai — product gallery ke liye images upload aur URLs return karta hai.
router.post(
  '/upload-media',
  ...sellerGuard,
  uploadImagesMiddleware,
  listingController.uploadMedia
);

// @desc    Upload a product showcase video for a listing
// @route   POST /api/listings/upload-video
// @access  Private (Approved Seller / MANAGE_LISTINGS Staff)
// Ye route listing module ke 'uploadVideo' operation se related hai — product demo video upload karke storage path deta hai.
router.post(
  '/upload-video',
  ...sellerGuard,
  uploadVideoMiddleware,
  listingController.uploadVideo
);

// @desc    Create a new product listing for approval or draft saving
// @route   POST /api/listings
// @access  Private (Approved Non-Suspended Seller / MANAGE_LISTINGS Staff)
// Ye route listing module ke 'createListing' operation se related hai — validated payload se nayi product listing DB mein create karta hai.
router.post(
  '/',
  ...sellerGuard,
  ensureSellerNotSuspended,
  validate(createListingSchema),
  listingController.createListing
);

// Single listing routes
// @desc    Fetch single product listing details (enforcing public ACTIVE visibility or owner/admin access)
// @route   GET /api/listings/:id
// @access  Public (Optional Auth)
// Ye route listing module ke 'getListing' operation se related hai — product detail page data aur seller info fetch karta hai.
router.get('/:id', optionalAuthenticate, listingController.getListing);

// @desc    Auto-save edits onto an existing draft listing
// @route   PATCH /api/listings/:id/auto-draft
// @access  Private (Approved Seller / MANAGE_LISTINGS Staff)
// Ye route listing module ke 'saveAutoDraft' operation se related hai — existing draft listing mein auto-save changes persist karta hai.
router.patch(
  '/:id/auto-draft',
  ...sellerGuard,
  validate(autoDraftSchema),
  listingController.saveAutoDraft
);

// @desc    Fetch edit version history snapshots for a seller listing
// @route   GET /api/listings/:id/versions
// @access  Private (Approved Seller / MANAGE_LISTINGS Staff)
// Ye route listing module ke 'getVersions' operation se related hai — listing ke previous snapshots list karta hai.
router.get('/:id/versions', ...sellerGuard, listingController.getVersions);

// @desc    Restore a seller listing back to a previous saved version snapshot
// @route   POST /api/listings/:id/versions/:versionId/restore
// @access  Private (Approved Seller / MANAGE_LISTINGS Staff)
// Ye route listing module ke 'restoreVersion' operation se related hai — selected snapshot se listing fields rollback karta hai.
router.post('/:id/versions/:versionId/restore', ...sellerGuard, listingController.restoreVersion);

// @desc    Update an existing seller listing details
// @route   PUT /api/listings/:id
// @access  Private (Approved Non-Suspended Seller / MANAGE_LISTINGS Staff)
// Ye route listing module ke 'updateListing' operation se related hai — ownership check ke baad listing title, price, specs ya media update karta hai.
router.put(
  '/:id',
  ...sellerGuard,
  ensureSellerNotSuspended,
  validate(updateListingSchema),
  listingController.updateListing
);

// @desc    Delete or archive a seller listing
// @route   DELETE /api/listings/:id
// @access  Private (Approved Seller / MANAGE_LISTINGS Staff)
// Ye route listing module ke 'deleteListing' operation se related hai — seller ki listing ko delete/soft-remove karta hai.
router.delete('/:id', ...sellerGuard, listingController.deleteListing);

// @desc    Transition a seller listing status (e.g., DRAFT to PENDING_APPROVAL or pause)
// @route   PATCH /api/listings/:id/status
// @access  Private (Approved Non-Suspended Seller / MANAGE_LISTINGS Staff)
// Ye route listing module ke 'updateStatus' operation se related hai — listing ke allowed lifecycle status change handle karta hai.
router.patch(
  '/:id/status',
  ...sellerGuard,
  ensureSellerNotSuspended,
  validate(listingStatusActionSchema),
  listingController.updateStatus
);

// @desc    Mark a seller listing as SOLD directly
// @route   POST /api/listings/:id/mark-sold
// @access  Private (Approved Seller / MANAGE_LISTINGS Staff)
// Ye route listing module ke 'markSold' operation se related hai — seller ko product offline bikne par SOLD mark karne deta hai.
router.post('/:id/mark-sold', ...sellerGuard, listingController.markSold);

// @desc    Clone an existing seller listing into a new editable draft
// @route   POST /api/listings/:id/duplicate
// @access  Private (Approved Non-Suspended Seller / MANAGE_LISTINGS Staff)
// Ye route listing module ke 'duplicateListing' operation se related hai — existing ad ki copy banakar naya listing draft create karta hai.
router.post('/:id/duplicate', ...sellerGuard, ensureSellerNotSuspended, listingController.duplicateListing);

// Buyer & marketplace user actions
// @desc    Toggle a listing in logged-in user's wishlist/favourites
// @route   POST /api/listings/:id/favourite
// @access  Private (Authenticated Marketplace User)
// Ye route listing module ke 'toggleFavourite' operation se related hai — authenticated user ki wishlist mein product add ya remove karta hai.
router.post(
  '/:id/favourite',
  authenticate,
  requireActiveAccount,
  authorizeRoles(USER_ROLES.BUYER, USER_ROLES.SELLER, USER_ROLES.ADMIN, USER_ROLES.SUPER_ADMIN),
  requireCustomerPanel,
  listingController.toggleFavourite
);

// @desc    Report a suspicious, counterfeit, or policy-violating listing
// @route   POST /api/listings/:id/report
// @access  Private (Authenticated User)
// Ye route listing module ke 'reportListing' operation se related hai — complaint record banakar admin moderation queue mein bhejta hai.
router.post(
  '/:id/report',
  authenticate,
  requireActiveAccount,
  authorizeRoles(USER_ROLES.BUYER, USER_ROLES.SELLER, USER_ROLES.ADMIN, USER_ROLES.SUPER_ADMIN),
  requireCustomerPanel,
  listingController.reportListing
);

// @desc    Start or reuse a buyer-seller enquiry conversation for a listing
// @route   POST /api/listings/:id/enquire
// @access  Private (Buyer)
// Ye route message module ke 'startEnquiry' operation se related hai — listing aur buyer ke liye duplicate-free chat conversation shuru karta hai.
router.post(
  '/:id/enquire',
  authenticate,
  requireActiveAccount,
  authorizeRoles(USER_ROLES.BUYER),
  requireCustomerPanel,
  messageController.startEnquiry
);

// @desc    Legacy listing-scoped alias to place an online Buy Now order
// @route   POST /api/listings/:id/order
// @access  Private (Buyer)
// Ye route order module ke 'createOrder' operation ka listing-scoped wrapper hai jo params.listingId map karke order create karta hai.
router.post(
  '/:id/order',
  authenticate,
  requireActiveAccount,
  authorizeRoles(USER_ROLES.BUYER),
  requireCustomerPanel,
  (req, res, next) => {
    req.params.listingId = req.params.id;
    return orderController.createOrder(req, res, next);
  }
);

export default router;
