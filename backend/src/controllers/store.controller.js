import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { ApiError } from '../utils/ApiError.js';
import * as storeService from '../services/store.service.js';
import { persistValidatedUpload } from '../middleware/upload.middleware.js';

// @desc    Get Public Seller Storefront Profile, Verification Badges & Active Listings
// @route   GET /api/stores/:username
// @access  Public (Optional Auth)
// Ye function store controller ke 'get public store' operation se related hai — seller ka public dukaan page, branches, follower count aur ads load karta hai.
export const getPublicStore = asyncHandler(async (req, res) => {
  const data = await storeService.getPublicSellerStore(
    req.params.username,
    req.user || null,
    req.query
  );
  res.status(200).json(new ApiResponse(200, data, 'Public storefront fetched'));
});

// @desc    Follow or Unfollow Seller Public Storefront
// @route   POST /api/stores/:username/follow
// @access  Private (Authenticated Buyer/User)
// Ye function store controller ke 'follow store' operation se related hai — buyer ko trusted seller storefront ko follow ya unfollow karne deta hai.
export const followStore = asyncHandler(async (req, res) => {
  const data = await storeService.toggleFollowStore(req.params.username, req.user);
  res.status(200).json(new ApiResponse(200, data, 'Store follow updated'));
});

// @desc    Send Direct Store Enquiry Message From Storefront Page
// @route   POST /api/stores/:username/contact
// @access  Private (Authenticated Buyer)
// Ye function store controller ke 'contact store' operation se related hai — storefront se seller ke inbox mein direct contact enquiry record karta hai.
export const contactStore = asyncHandler(async (req, res) => {
  const data = await storeService.contactSellerStore(
    req.params.username,
    req.user,
    req.body?.message
  );
  res.status(201).json(new ApiResponse(201, data, 'Enquiry recorded for seller'));
});

// @desc    Report Seller Public Storefront for Fraud / Policy Violation
// @route   POST /api/stores/:username/report
// @access  Private (Authenticated User)
// Ye function store controller ke 'report store' operation se related hai — suspicious storefront ki complaint Admin moderation queue mein submit karta hai.
export const reportStore = asyncHandler(async (req, res) => {
  const data = await storeService.reportSellerStore(
    req.params.username,
    req.user,
    req.body?.reason
  );
  res.status(201).json(new ApiResponse(201, data, 'Store report submitted for admin review'));
});

// @desc    Get Storefront Configuration for Approved Seller Studio
// @route   GET /api/seller/store
// @access  Private (Approved Seller / Store Staff)
// Ye function store controller ke 'get seller store settings' operation se related hai — seller storefront ke branches, social links aur contact privacy settings fetch karta hai.
export const getSellerStoreSettings = asyncHandler(async (req, res) => {
  const store = await storeService.getMySellerStore(req.sellerTenantId);
  res.status(200).json(new ApiResponse(200, { store }, 'Store settings fetched'));
});

// @desc    Update Seller Public Storefront Branding, Branches & Contact Preferences
// @route   PUT /api/seller/store
// @access  Private (Approved Seller / Store Staff)
// Ye function store controller ke 'update seller store settings' operation se related hai — username slug, bio, branches aur allowOffers/showPhone jaise settings save karta hai.
export const updateSellerStoreSettings = asyncHandler(async (req, res) => {
  const store = await storeService.updateSellerStore(req.sellerTenantId, req.body);
  res.status(200).json(new ApiResponse(200, { store }, 'Storefront updated'));
});

// @desc    Upload Storefront Logo or Banner Image
// @route   POST /api/seller/store/upload-asset
// @access  Private (Approved Seller / Store Staff)
// Ye function store controller ke 'upload store asset' operation se related hai — storefront logo ya banner image disk/GridFS mein save karke URL store mein link karta hai.
export const uploadStoreAsset = asyncHandler(async (req, res) => {
  if (!req.file) throw new ApiError(400, 'Select an image file to upload');
  const saved = await persistValidatedUpload(req.file, 'storefronts');
  const field = req.query.kind === 'banner' ? 'bannerUrl' : 'logoUrl';
  const store = await storeService.updateSellerStore(req.sellerTenantId, {
    [field]: saved.url,
  });
  res.status(200).json(new ApiResponse(200, { url: saved.url, store }, 'Store image uploaded'));
});

// @desc    Get Seller Storefront Visitors, Followers & Conversion Analytics
// @route   GET /api/seller/store/analytics
// @access  Private (Approved Seller / Store Staff)
// Ye function store controller ke 'get seller store analytics' operation se related hai — public storefront views, contact clicks aur followers breakdown deta hai.
export const getSellerStoreAnalytics = asyncHandler(async (req, res) => {
  const analytics = await storeService.getStoreAnalytics(req.sellerTenantId);
  res.status(200).json(new ApiResponse(200, { analytics }, 'Store analytics fetched'));
});
