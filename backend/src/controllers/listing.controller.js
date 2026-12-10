import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { ApiError } from '../utils/ApiError.js';
import * as listingService from '../services/listing.service.js';
import * as discoveryService from '../services/discovery.service.js';
import { getProviderConfigStatus } from '../config/env.js';
import { PlatformReport } from '../models/PlatformReport.js';
import { Listing } from '../models/Listing.js';
import { emitAdminEvent } from '../socket/index.js';
import { runDueJobs } from '../services/jobQueue.service.js';
import { persistValidatedUpload } from '../middleware/upload.middleware.js';

// @desc    Get Active Marketplace Categories & Dynamic Specification Schema Fields
// @route   GET /api/categories
// @access  Public
// Ye function listing controller ke 'get categories' operation se related hai — ad post aur filter dropdowns ke liye active categories list return karta hai.
export const getCategories = asyncHandler(async (_req, res) => {
  const categories = await listingService.listCategories();
  res.status(200).json(new ApiResponse(200, { categories }, 'Categories fetched'));
});

// @desc    Upload & Persist Product Listing Gallery Images (Disk + GridFS)
// @route   POST /api/listings/upload-media
// @access  Private (Approved Seller / Listings Staff)
// Ye function listing controller ke 'upload media' operation se related hai — uploaded photos validate karke public URLs aur filename array return karta hai.
export const uploadMedia = asyncHandler(async (req, res) => {
  const files = req.files || [];
  if (!files.length) {
    throw new ApiError(400, 'Select at least one image to upload');
  }
  const uploaded = await Promise.all(
    files.map((file) => persistValidatedUpload(file, 'listings'))
  );
  res.status(200).json(new ApiResponse(200, { files: uploaded }, 'Images uploaded'));
});

// @desc    Upload Product Listing Short Demo Video
// @route   POST /api/listings/upload-video
// @access  Private (Approved Seller / Listings Staff)
// Ye function listing controller ke 'upload video' operation se related hai — valid product demo video save karke playback URL bhejta hai.
export const uploadVideo = asyncHandler(async (req, res) => {
  if (!req.file) {
    throw new ApiError(400, 'Select a video file to upload');
  }
  const saved = await persistValidatedUpload(req.file, 'listing-videos');
  res.status(200).json(new ApiResponse(200, saved, 'Video uploaded'));
});

// @desc    Create New Product Listing (Draft, Scheduled, Pending Approval or Auto-Active)
// @route   POST /api/listings
// @access  Private (Approved Seller / Listings Staff)
// Ye function listing controller ke 'create listing' operation se related hai — prohibited keywords, quality score aur expiry schedule karke listing create karta hai.
export const createListing = asyncHandler(async (req, res) => {
  const listing = await listingService.createListing(req.user, req.body, req.sellerTenantId);
  res.status(201).json(new ApiResponse(201, { listing }, 'Listing saved successfully'));
});

// @desc    Auto-Save Partial Listing Draft While Composing Ad
// @route   POST /api/listings/auto-draft | PATCH /api/listings/:id/auto-draft
// @access  Private (Approved Seller / Listings Staff)
// Ye function listing controller ke 'save auto draft' operation se related hai — seller jab ad compose kar raha ho toh bina data khoye draft background mein save karta hai.
export const saveAutoDraft = asyncHandler(async (req, res) => {
  const listing = await listingService.saveAutoDraft(
    req.user,
    req.sellerTenantId,
    req.params.id || null,
    req.body
  );
  res.status(200).json(new ApiResponse(200, { listing }, 'Draft auto-saved'));
});

// @desc    Get Paginated Listings Owned by Approved Seller Store
// @route   GET /api/listings/my-listings
// @access  Private (Approved Seller / Listings Staff)
// Ye function listing controller ke 'get my listings' operation se related hai — seller ke ACTIVE, DRAFT, PENDING_APPROVAL, REJECTED, SOLD aur EXPIRED ads filter ke sath laata hai.
export const getMyListings = asyncHandler(async (req, res) => {
  const data = await listingService.getSellerListings(req.sellerTenantId, req.query);
  res.status(200).json(new ApiResponse(200, data, 'Seller listings fetched'));
});

// @desc    Search & Filter Public Active Marketplace Listings (Location, Category, Price)
// @route   GET /api/listings | GET /api/listings/public
// @access  Public (Optional Auth)
// Ye function listing controller ke 'get public listings' operation se related hai — sirf ACTIVE, non-suspended sellers aur non-expired ads search, sort aur geo-radius ke sath dikhata hai.
export const getPublicListings = asyncHandler(async (req, res) => {
  const data = await listingService.getPublicListings(req.query, req.user || null);
  res.status(200).json(new ApiResponse(200, data, 'Active listings fetched'));
});

// @desc    Parse Multilingual Voice Transcript (Hindi/English/Hinglish) & Run Search
// @route   POST /api/listings/voice-parse
// @access  Public (Optional Auth)
// Ye function listing controller ke 'parse voice and search' operation se related hai — voice query se city, price limit aur category nikal kar matching local ads return karta hai.
export const parseVoiceAndSearch = asyncHandler(async (req, res) => {
  const transcript = String(req.body?.transcript || '').trim();
  if (!transcript || transcript.length < 2) {
    throw new ApiError(400, 'Please enter or speak a search query');
  }

  const parsed = discoveryService.parseVoiceMarketplaceQuery(transcript);
  const f = parsed.filters;
  const searchResult = await listingService.getPublicListings(
    {
      q: f.q || undefined,
      category: f.category || undefined,
      city: f.city || undefined,
      maxPrice: f.maxPrice || undefined,
      condition: f.condition || undefined,
      limit: 12,
    },
    req.user || null
  );

  res.status(200).json(
    new ApiResponse(
      200,
      {
        ...parsed,
        results: searchResult.items || [],
        pagination: searchResult.pagination,
        capabilities: {
          ...getProviderConfigStatus(),
          pythonAiModuleConnected: false,
          ruleBasedMultilingualSearch: true,
        },
      },
      'Voice query parsed and listings searched'
    )
  );
});

// @desc    Get Personalized Curated Discovery Collections (Trending, Nearby, Featured)
// @route   GET /api/listings/discover
// @access  Public (Optional Auth)
// Ye function listing controller ke 'get discovery collections' operation se related hai — homepage ke liye nearby, featured, trending aur recent drops collections bhejta hai.
export const getDiscoveryCollections = asyncHandler(async (req, res) => {
  const data = await discoveryService.getDiscoveryCollections(req.user || null, req.query);
  res.status(200).json(new ApiResponse(200, data, 'Discovery collections fetched'));
});

// @desc    Compare Multiple Marketplace Listings Side-by-Side
// @route   GET /api/listings/compare
// @access  Public
// Ye function listing controller ke 'get compare listings' operation se related hai — comma-separated listing IDs ke specs aur price compare karne ke liye fetch karta hai.
export const getCompareListings = asyncHandler(async (req, res) => {
  const ids = String(req.query.ids || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const data = await discoveryService.compareListingsByIds(ids);
  res.status(200).json(new ApiResponse(200, data, 'Comparison data fetched'));
});

// @desc    Get Similar Category & Budget Alternative Listings on Product Detail Page
// @route   GET /api/listings/:id/similar
// @access  Public
// Ye function listing controller ke 'get similar listings' operation se related hai — current product ke nearby similar options aur saste alternatives dikhata hai.
export const getSimilarListings = asyncHandler(async (req, res) => {
  const data = await discoveryService.getSimilarAndAlternativeListings(req.params.id);
  res.status(200).json(new ApiResponse(200, data, 'Similar listings fetched'));
});

// @desc    Submit Fraud, Fake Product or Policy Violation Report on a Listing
// @route   POST /api/listings/:id/report
// @access  Private (Authenticated User)
// Ye function listing controller ke 'report listing' operation se related hai — duplicate report block karke PlatformReport banata hai aur Admin dashboard ko live alert bhejta hai.
export const reportListing = asyncHandler(async (req, res) => {
  const listing = await Listing.findById(req.params.id);
  if (!listing) throw new ApiError(404, 'Listing not found');
  if (listing.sellerId.toString() === req.user._id.toString()) {
    throw new ApiError(400, 'You cannot report your own listing');
  }
  const existing = await PlatformReport.findOne({
    reporterId: req.user._id,
    targetType: 'LISTING',
    targetId: listing._id.toString(),
    status: { $in: ['NEW', 'UNDER_REVIEW', 'ACTION_REQUIRED'] },
  });
  if (existing) {
    throw new ApiError(409, 'You already have an active report under review for this listing');
  }

  const report = await PlatformReport.create({
    reporterId: req.user._id,
    targetType: 'LISTING',
    targetId: listing._id.toString(),
    reportType: req.body.reportType || 'FAKE_PRODUCT',
    description: req.body.description || req.body.reason || 'Reported by customer for policy review',
  });
  listing.reportCount = (listing.reportCount || 0) + 1;
  await listing.save({ validateBeforeSave: false });
  emitAdminEvent('NEW_REPORT', { reportId: report._id, targetType: 'LISTING', listingId: listing._id });

  res.status(201).json(new ApiResponse(201, { report }, 'Listing report submitted cleanly'));
});

// @desc    Get Single Product Detail Page Data With Seller Privacy & View Tracking
// @route   GET /api/listings/:id
// @access  Public (Optional Auth)
// Ye function listing controller ke 'get listing' operation se related hai — listing specs, privacy-safe contact info, favourite/checkout eligibility aur view stats return karta hai.
export const getListing = asyncHandler(async (req, res) => {
  const data = await listingService.getListingById(req.params.id, req.user || null, {
    ip: req.ip,
    userAgent: req.headers['user-agent'],
  });
  res.status(200).json(new ApiResponse(200, data, 'Listing fetched'));
});

// @desc    Update Existing Seller Listing & Save Version Snapshot
// @route   PUT /api/listings/:id
// @access  Private (Approved Seller / Listings Staff)
// Ye function listing controller ke 'update listing' operation se related hai — ownership check, price drop alerts aur purana ListingVersion snapshot store karke ad update karta hai.
export const updateListing = asyncHandler(async (req, res) => {
  const listing = await listingService.updateListing(
    req.params.id,
    req.sellerTenantId,
    req.body,
    req.user._id
  );
  res.status(200).json(new ApiResponse(200, { listing }, 'Listing updated'));
});

// @desc    Delete Owned Seller Listing Safely
// @route   DELETE /api/listings/:id
// @access  Private (Approved Seller / Listings Staff)
// Ye function listing controller ke 'delete listing' operation se related hai — seller ownership verify karke ad aur uske scheduled jobs clean karta hai.
export const deleteListing = asyncHandler(async (req, res) => {
  const data = await listingService.deleteListing(req.params.id, req.sellerTenantId);
  res.status(200).json(new ApiResponse(200, data, 'Listing deleted'));
});

// @desc    Perform Listing Lifecycle Action (PAUSE, RESUME, RENEW, SUBMIT, DRAFT)
// @route   PATCH /api/listings/:id/status
// @access  Private (Approved Seller / Listings Staff)
// Ye function listing controller ke 'update status' operation se related hai — listing ko pause/resume/renew/resubmit karta hai aur lifecycle jobs update karta hai.
export const updateStatus = asyncHandler(async (req, res) => {
  const listing = await listingService.updateListingStatus(
    req.params.id,
    req.sellerTenantId,
    req.body.action
  );
  res.status(200).json(new ApiResponse(200, { listing }, 'Listing status updated'));
});

// @desc    Manually Mark Owned Listing as SOLD by Seller
// @route   POST /api/listings/:id/mark-sold
// @access  Private (Approved Seller / Listings Staff)
// Ye function listing controller ke 'mark sold' operation se related hai — product SOLD mark karta hai, inventory 0 set karta hai aur active promotions/expiry jobs band karta hai.
export const markSold = asyncHandler(async (req, res) => {
  const listing = await listingService.markListingAsSold(req.params.id, req.sellerTenantId);
  res.status(200).json(new ApiResponse(200, { listing }, 'Listing marked as sold'));
});

// @desc    Duplicate Existing Seller Listing as a Fresh Draft Copy
// @route   POST /api/listings/:id/duplicate
// @access  Private (Approved Seller / Listings Staff)
// Ye function listing controller ke 'duplicate listing' operation se related hai — purane ad ke fields copy karke naya DRAFT ad turant bana deta hai.
export const duplicateListing = asyncHandler(async (req, res) => {
  const listing = await listingService.duplicateListing(req.params.id, req.sellerTenantId);
  res.status(201).json(new ApiResponse(201, { listing }, 'Listing duplicated as draft'));
});

// @desc    Toggle Listing in Logged-in Buyer's Wishlist / Favourites
// @route   POST /api/listings/:id/favourite
// @access  Private (Buyer)
// Ye function listing controller ke 'toggle favourite' operation se related hai — buyer ki wishlist mein ad add/remove karke total favouritesCount update karta hai.
export const toggleFavourite = asyncHandler(async (req, res) => {
  const data = await listingService.toggleFavouriteListing(req.params.id, req.user._id);
  res.status(200).json(new ApiResponse(200, data, 'Favourite updated'));
});

// @desc    Record Listing Telemetry Metric (Impression, Share, Contact Click, QR Scan)
// @route   POST /api/listings/:id/track
// @access  Public
// Ye function listing controller ke 'track listing' operation se related hai — share, contact click ya impression counter analytics ke liye badhata hai.
export const trackListing = asyncHandler(async (req, res) => {
  const data = await listingService.trackListingMetric(req.params.id, req.body);
  res.status(200).json(new ApiResponse(200, data, 'Metric tracked'));
});

// @desc    Get Edit Version History Snapshots of a Seller Listing
// @route   GET /api/listings/:id/versions
// @access  Private (Approved Seller / Listings Staff)
// Ye function listing controller ke 'get versions' operation se related hai — listing ke saare pichle edit snapshots rollback ke liye dikhata hai.
export const getVersions = asyncHandler(async (req, res) => {
  const versions = await listingService.getListingVersions(req.params.id, req.sellerTenantId);
  res.status(200).json(new ApiResponse(200, { versions }, 'Listing versions fetched'));
});

// @desc    Restore Seller Listing to a Previous Version Snapshot
// @route   POST /api/listings/:id/versions/:versionId/restore
// @access  Private (Approved Seller / Listings Staff)
// Ye function listing controller ke 'restore version' operation se related hai — chune hue purane snapshot se listing ka title, price aur specs restore karta hai.
export const restoreVersion = asyncHandler(async (req, res) => {
  const listing = await listingService.restoreListingVersion(
    req.params.id,
    req.params.versionId,
    req.sellerTenantId,
    req.user._id
  );
  res.status(200).json(new ApiResponse(200, { listing }, 'Listing version restored'));
});

// @desc    Scan Seller Account for Potential Duplicate Listings
// @route   GET /api/listings/duplicates
// @access  Private (Approved Seller / Listings Staff)
// Ye function listing controller ke 'get duplicates' operation se related hai — same hash wale duplicate ads group karke seller ko dikhata hai.
export const getDuplicates = asyncHandler(async (req, res) => {
  const groups = await listingService.detectDuplicateListings(req.sellerTenantId);
  res.status(200).json(new ApiResponse(200, { groups }, 'Duplicate scan complete'));
});

// @desc    List Reusable Ad Posting Templates Saved by Seller
// @route   GET /api/listings/templates
// @access  Private (Approved Seller / Listings Staff)
// Ye function listing controller ke 'get templates' operation se related hai — seller ke saved category/description templates list karta hai.
export const getTemplates = asyncHandler(async (req, res) => {
  const templates = await listingService.listTemplates(req.sellerTenantId);
  res.status(200).json(new ApiResponse(200, { templates }, 'Templates fetched'));
});

// @desc    Create Reusable Ad Posting Template for Seller Store
// @route   POST /api/listings/templates
// @access  Private (Approved Seller / Listings Staff)
// Ye function listing controller ke 'create template' operation se related hai — baar-baar ad dalne ke liye standard template DB mein save karta hai.
export const createTemplate = asyncHandler(async (req, res) => {
  const template = await listingService.createTemplate(req.sellerTenantId, req.body);
  res.status(201).json(new ApiResponse(201, { template }, 'Listing template saved'));
});

// @desc    Delete Seller Listing Template
// @route   DELETE /api/listings/templates/:templateId
// @access  Private (Approved Seller / Listings Staff)
// Ye function listing controller ke 'remove template' operation se related hai — owner store ka specific listing template delete karta hai.
export const removeTemplate = asyncHandler(async (req, res) => {
  const data = await listingService.deleteTemplate(req.sellerTenantId, req.params.templateId);
  res.status(200).json(new ApiResponse(200, data, 'Template deleted'));
});

// @desc    Run Bulk Update Action Across Multiple Seller Listings
// @route   PATCH /api/listings/bulk-update
// @access  Private (Approved Seller / Listings Staff)
// Ye function listing controller ke 'bulk update' operation se related hai — ek sath kai ads ke price, stock, category, status ya delete operation apply karta hai.
export const bulkUpdate = asyncHandler(async (req, res) => {
  const data = await listingService.bulkUpdateSellerListings(
    req.user,
    req.sellerTenantId,
    req.body
  );
  res.status(200).json(new ApiResponse(200, data, 'Bulk operation completed'));
});

// @desc    Bulk Import Seller Listings From CSV / Excel Spreadsheet or JSON Payload
// @route   POST /api/listings/bulk-import
// @access  Private (Approved Seller / Listings Staff)
// Ye function listing controller ke 'bulk import' operation se related hai — uploaded CSV/XLSX ya rows parse karke valid ads batch mein import karta hai.
export const bulkImport = asyncHandler(async (req, res) => {
  const rawList = typeof req.body.listings === 'string' ? JSON.parse(req.body.listings) : req.body.listings;
  const data = await listingService.bulkImportListings(
    req.user,
    req.sellerTenantId,
    req.file || null,
    rawList || null,
    req.body.action || 'DRAFT'
  );
  res.status(201).json(new ApiResponse(201, data, 'Bulk import processed'));
});

// @desc    Export Seller Listings Catalog as CSV or Excel (XLSX) File
// @route   GET /api/listings/export
// @access  Private (Approved Seller / Listings Staff)
// Ye function listing controller ke 'export listings' operation se related hai — filter kiye hue ads ki CSV/XLSX sheet downloadable response mein bhejta hai.
export const exportListings = asyncHandler(async (req, res) => {
  const { buffer, contentType, extension } = await listingService.exportSellerListings(
    req.sellerTenantId,
    req.query
  );
  res.setHeader('Content-Type', contentType);
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="swayysl-listings.${extension}"`
  );
  res.send(buffer);
});

// @desc    Trigger Due Background Scheduled Jobs Manually (Publish, Expire, Digests)
// @route   POST /api/listings/jobs/run-due
// @access  Private (Admin / Super Admin Only)
// Ye function listing controller ke 'run scheduled jobs now' operation se related hai — pending scheduled publish, expiry aur saved-search digest jobs turant run karta hai.
export const runScheduledJobsNow = asyncHandler(async (req, res) => {
  const data = await runDueJobs(req.body?.asOfDate ? new Date(req.body.asOfDate) : new Date());
  res.status(200).json(new ApiResponse(200, data, 'Scheduled jobs executed'));
});
