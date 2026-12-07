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

export const getCategories = asyncHandler(async (_req, res) => {
  const categories = await listingService.listCategories();
  res.status(200).json(new ApiResponse(200, { categories }, 'Categories fetched'));
});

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

export const uploadVideo = asyncHandler(async (req, res) => {
  if (!req.file) {
    throw new ApiError(400, 'Select a video file to upload');
  }
  const saved = await persistValidatedUpload(req.file, 'listing-videos');
  res.status(200).json(new ApiResponse(200, saved, 'Video uploaded'));
});

export const createListing = asyncHandler(async (req, res) => {
  const listing = await listingService.createListing(req.user, req.body, req.sellerTenantId);
  res.status(201).json(new ApiResponse(201, { listing }, 'Listing saved successfully'));
});

export const saveAutoDraft = asyncHandler(async (req, res) => {
  const listing = await listingService.saveAutoDraft(
    req.user,
    req.sellerTenantId,
    req.params.id || null,
    req.body
  );
  res.status(200).json(new ApiResponse(200, { listing }, 'Draft auto-saved'));
});

export const getMyListings = asyncHandler(async (req, res) => {
  const data = await listingService.getSellerListings(req.sellerTenantId, req.query);
  res.status(200).json(new ApiResponse(200, data, 'Seller listings fetched'));
});

export const getPublicListings = asyncHandler(async (req, res) => {
  const data = await listingService.getPublicListings(req.query, req.user || null);
  res.status(200).json(new ApiResponse(200, data, 'Active listings fetched'));
});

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

export const getDiscoveryCollections = asyncHandler(async (req, res) => {
  const data = await discoveryService.getDiscoveryCollections(req.user || null, req.query);
  res.status(200).json(new ApiResponse(200, data, 'Discovery collections fetched'));
});

export const getCompareListings = asyncHandler(async (req, res) => {
  const ids = String(req.query.ids || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const data = await discoveryService.compareListingsByIds(ids);
  res.status(200).json(new ApiResponse(200, data, 'Comparison data fetched'));
});

export const getSimilarListings = asyncHandler(async (req, res) => {
  const data = await discoveryService.getSimilarAndAlternativeListings(req.params.id);
  res.status(200).json(new ApiResponse(200, data, 'Similar listings fetched'));
});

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

export const getListing = asyncHandler(async (req, res) => {
  const data = await listingService.getListingById(req.params.id, req.user || null, {
    ip: req.ip,
    userAgent: req.headers['user-agent'],
  });
  res.status(200).json(new ApiResponse(200, data, 'Listing fetched'));
});

export const updateListing = asyncHandler(async (req, res) => {
  const listing = await listingService.updateListing(
    req.params.id,
    req.sellerTenantId,
    req.body,
    req.user._id
  );
  res.status(200).json(new ApiResponse(200, { listing }, 'Listing updated'));
});

export const deleteListing = asyncHandler(async (req, res) => {
  const data = await listingService.deleteListing(req.params.id, req.sellerTenantId);
  res.status(200).json(new ApiResponse(200, data, 'Listing deleted'));
});

export const updateStatus = asyncHandler(async (req, res) => {
  const listing = await listingService.updateListingStatus(
    req.params.id,
    req.sellerTenantId,
    req.body.action
  );
  res.status(200).json(new ApiResponse(200, { listing }, 'Listing status updated'));
});

export const markSold = asyncHandler(async (req, res) => {
  const listing = await listingService.markListingAsSold(req.params.id, req.sellerTenantId);
  res.status(200).json(new ApiResponse(200, { listing }, 'Listing marked as sold'));
});

export const duplicateListing = asyncHandler(async (req, res) => {
  const listing = await listingService.duplicateListing(req.params.id, req.sellerTenantId);
  res.status(201).json(new ApiResponse(201, { listing }, 'Listing duplicated as draft'));
});

export const toggleFavourite = asyncHandler(async (req, res) => {
  const data = await listingService.toggleFavouriteListing(req.params.id, req.user._id);
  res.status(200).json(new ApiResponse(200, data, 'Favourite updated'));
});

export const trackListing = asyncHandler(async (req, res) => {
  const data = await listingService.trackListingMetric(req.params.id, req.body);
  res.status(200).json(new ApiResponse(200, data, 'Metric tracked'));
});

export const getVersions = asyncHandler(async (req, res) => {
  const versions = await listingService.getListingVersions(req.params.id, req.sellerTenantId);
  res.status(200).json(new ApiResponse(200, { versions }, 'Listing versions fetched'));
});

export const restoreVersion = asyncHandler(async (req, res) => {
  const listing = await listingService.restoreListingVersion(
    req.params.id,
    req.params.versionId,
    req.sellerTenantId,
    req.user._id
  );
  res.status(200).json(new ApiResponse(200, { listing }, 'Listing version restored'));
});

export const getDuplicates = asyncHandler(async (req, res) => {
  const groups = await listingService.detectDuplicateListings(req.sellerTenantId);
  res.status(200).json(new ApiResponse(200, { groups }, 'Duplicate scan complete'));
});

export const getTemplates = asyncHandler(async (req, res) => {
  const templates = await listingService.listTemplates(req.sellerTenantId);
  res.status(200).json(new ApiResponse(200, { templates }, 'Templates fetched'));
});

export const createTemplate = asyncHandler(async (req, res) => {
  const template = await listingService.createTemplate(req.sellerTenantId, req.body);
  res.status(201).json(new ApiResponse(201, { template }, 'Listing template saved'));
});

export const removeTemplate = asyncHandler(async (req, res) => {
  const data = await listingService.deleteTemplate(req.sellerTenantId, req.params.templateId);
  res.status(200).json(new ApiResponse(200, data, 'Template deleted'));
});

export const bulkUpdate = asyncHandler(async (req, res) => {
  const data = await listingService.bulkUpdateSellerListings(
    req.user,
    req.sellerTenantId,
    req.body
  );
  res.status(200).json(new ApiResponse(200, data, 'Bulk operation completed'));
});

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

export const runScheduledJobsNow = asyncHandler(async (req, res) => {
  const data = await runDueJobs(req.body?.asOfDate ? new Date(req.body.asOfDate) : new Date());
  res.status(200).json(new ApiResponse(200, data, 'Scheduled jobs executed'));
});
