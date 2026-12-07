import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { ApiError } from '../utils/ApiError.js';
import * as storeService from '../services/store.service.js';
import { persistValidatedUpload } from '../middleware/upload.middleware.js';

export const getPublicStore = asyncHandler(async (req, res) => {
  const data = await storeService.getPublicSellerStore(
    req.params.username,
    req.user || null,
    req.query
  );
  res.status(200).json(new ApiResponse(200, data, 'Public storefront fetched'));
});

export const followStore = asyncHandler(async (req, res) => {
  const data = await storeService.toggleFollowStore(req.params.username, req.user);
  res.status(200).json(new ApiResponse(200, data, 'Store follow updated'));
});

export const contactStore = asyncHandler(async (req, res) => {
  const data = await storeService.contactSellerStore(
    req.params.username,
    req.user,
    req.body?.message
  );
  res.status(201).json(new ApiResponse(201, data, 'Enquiry recorded for seller'));
});

export const reportStore = asyncHandler(async (req, res) => {
  const data = await storeService.reportSellerStore(
    req.params.username,
    req.user,
    req.body?.reason
  );
  res.status(201).json(new ApiResponse(201, data, 'Store report submitted for admin review'));
});

export const getSellerStoreSettings = asyncHandler(async (req, res) => {
  const store = await storeService.getMySellerStore(req.sellerTenantId);
  res.status(200).json(new ApiResponse(200, { store }, 'Store settings fetched'));
});

export const updateSellerStoreSettings = asyncHandler(async (req, res) => {
  const store = await storeService.updateSellerStore(req.sellerTenantId, req.body);
  res.status(200).json(new ApiResponse(200, { store }, 'Storefront updated'));
});

export const uploadStoreAsset = asyncHandler(async (req, res) => {
  if (!req.file) throw new ApiError(400, 'Select an image file to upload');
  const saved = await persistValidatedUpload(req.file, 'storefronts');
  const field = req.query.kind === 'banner' ? 'bannerUrl' : 'logoUrl';
  const store = await storeService.updateSellerStore(req.sellerTenantId, {
    [field]: saved.url,
  });
  res.status(200).json(new ApiResponse(200, { url: saved.url, store }, 'Store image uploaded'));
});

export const getSellerStoreAnalytics = asyncHandler(async (req, res) => {
  const analytics = await storeService.getStoreAnalytics(req.sellerTenantId);
  res.status(200).json(new ApiResponse(200, { analytics }, 'Store analytics fetched'));
});
