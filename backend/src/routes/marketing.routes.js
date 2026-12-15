import { Router } from 'express';
import { z } from 'zod';
import { SellerCoupon } from '../models/SellerCoupon.js';
import { SellerCampaign } from '../models/SellerCampaign.js';
import { Listing } from '../models/Listing.js';
import { authenticate, requireActiveAccount } from '../middleware/auth.middleware.js';
import { authorizeRoles, requireApprovedSeller } from '../middleware/role.middleware.js';
import {
  requireStaffPermission,
  resolveSellerTenant,
} from '../middleware/sellerTenant.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { ApiError } from '../utils/ApiError.js';
import { USER_ROLES } from '../models/User.js';
import { STAFF_PERMISSIONS } from '../models/SellerStaff.js';
import { computeListingQuality } from '../services/listing.service.js';
import { requireCustomerPanel, requireSellerPanel } from '../middleware/panel.middleware.js';

const router = Router();

// @desc    Validation schema for creating a seller discount coupon
// @layer   Validator Schema
// @access  Internal
// Ye schema coupon code, discountType (PERCENT/FLAT), usage limit aur expiry date validate karta hai.
const createCouponSchema = z.object({
  body: z.object({
    code: z.string().trim().min(3).max(24),
    title: z.string().trim().max(100).optional().default(''),
    discountType: z.enum(['PERCENT', 'FLAT']).default('PERCENT'),
    discountValue: z.coerce.number().min(1),
    maxDiscountAmount: z.coerce.number().min(0).nullable().optional(),
    minOrderAmount: z.coerce.number().min(0).optional().default(0),
    maxUses: z.coerce.number().int().min(1).max(10000).optional().default(100),
    listingIds: z.array(z.string().trim()).optional().default([]),
    expiresAt: z.string().min(1),
  }),
});

// @desc    Validation schema for launching a UTM-tracked seller sharing campaign
// @layer   Validator Schema
// @access  Internal
// Ye schema social/WhatsApp marketing campaign ke name, channel aur UTM source validate karta hai.
const createCampaignSchema = z.object({
  body: z.object({
    listingId: z.string().trim().nullable().optional(),
    campaignName: z.string().trim().min(2).max(100),
    channel: z
      .enum(['WHATSAPP', 'FACEBOOK', 'INSTAGRAM', 'QR_CODE', 'DIRECT_LINK', 'STOREFRONT'])
      .default('WHATSAPP'),
    utmSource: z.string().trim().max(60).optional().default('swayysl_share'),
  }),
});

// @desc    Validation schema for checking coupon eligibility during buyer checkout
// @layer   Validator Schema
// @access  Internal
// Ye schema buyer checkout par coupon apply karne se pehle listingId, code aur orderAmount validate karta hai.
const validateCouponSchema = z.object({
  body: z.object({
    listingId: z.string().trim().min(1),
    code: z.string().trim().min(2).max(24),
    orderAmount: z.coerce.number().min(0),
  }),
});

// Public / buyer coupon verification
// @desc    Validate seller coupon code against listing eligibility and calculate discount preview
// @route   POST /api/marketing/coupons/validate
// @access  Private (Buyer)
// Ye route marketing module ke 'validateCoupon' operation se related hai — buyer checkout par coupon validity, min amount aur final discount calculate karta hai.
router.post(
  '/coupons/validate',
  authenticate,
  requireActiveAccount,
  authorizeRoles(USER_ROLES.BUYER),
  requireCustomerPanel,
  validate(validateCouponSchema),
  asyncHandler(async (req, res) => {
    const listing = await Listing.findById(req.body.listingId).select('sellerId price');
    if (!listing) throw new ApiError(404, 'Listing not found');

    const coupon = await SellerCoupon.findOne({
      sellerId: listing.sellerId,
      code: req.body.code.trim().toUpperCase(),
      isActive: true,
    });
    if (!coupon || coupon.expiresAt < new Date() || coupon.usedCount >= coupon.maxUses) {
      throw new ApiError(400, 'Coupon is invalid, expired, or usage limit reached');
    }
    if (
      coupon.listingIds?.length &&
      !coupon.listingIds.some((id) => id.toString() === listing._id.toString())
    ) {
      throw new ApiError(400, 'Coupon does not apply to this listing');
    }
    if (req.body.orderAmount < (coupon.minOrderAmount || 0)) {
      throw new ApiError(400, `Minimum order amount ₹${coupon.minOrderAmount} required`);
    }

    let discountAmount =
      coupon.discountType === 'PERCENT'
        ? Math.round((req.body.orderAmount * coupon.discountValue) / 100)
        : Math.round(coupon.discountValue);
    if (coupon.maxDiscountAmount) {
      discountAmount = Math.min(discountAmount, coupon.maxDiscountAmount);
    }
    discountAmount = Math.min(discountAmount, Math.max(0, req.body.orderAmount - 1));

    res.status(200).json(
      new ApiResponse(
        200,
        {
          valid: true,
          code: coupon.code,
          discountAmount,
          finalAmount: Math.max(1, req.body.orderAmount - discountAmount),
        },
        'Coupon validated'
      )
    );
  })
);

// Seller Marketing Workspace
// @desc    Composite guard requiring approved seller tenant and MANAGE_PROMOTIONS staff permission
// @layer   Middleware Chain
// @access  Private (Approved Seller / MANAGE_PROMOTIONS Staff)
// Ye guard seller coupons aur campaigns routes par tenant aur MANAGE_PROMOTIONS adhikar check karta hai.
const sellerPromoGuard = [
  authenticate,
  requireActiveAccount,
  requireSellerPanel,
  resolveSellerTenant,
  requireApprovedSeller,
  requireStaffPermission(STAFF_PERMISSIONS.MANAGE_PROMOTIONS),
];

// @desc    Fetch all promotional discount coupons created by the seller
// @route   GET /api/marketing/coupons
// @access  Private (Approved Seller / MANAGE_PROMOTIONS Staff)
// Ye route marketing module ke 'getCoupons' operation se related hai — seller ke store coupons aur usage counts fetch karta hai.
router.get(
  '/coupons',
  ...sellerPromoGuard,
  asyncHandler(async (req, res) => {
    const coupons = await SellerCoupon.find({ sellerId: req.sellerTenantId }).sort({
      createdAt: -1,
    });
    res.status(200).json(new ApiResponse(200, { coupons }, 'Coupons fetched'));
  })
);

// @desc    Create a new seller discount coupon scoped to store or selected listings
// @route   POST /api/marketing/coupons
// @access  Private (Approved Seller / MANAGE_PROMOTIONS Staff)
// Ye route marketing module ke 'createCoupon' operation se related hai — duplicate code check karke naya seller coupon create karta hai.
router.post(
  '/coupons',
  ...sellerPromoGuard,
  validate(createCouponSchema),
  asyncHandler(async (req, res) => {
    const cleanCode = req.body.code.trim().toUpperCase();
    const exists = await SellerCoupon.exists({
      sellerId: req.sellerTenantId,
      code: cleanCode,
    });
    if (exists) {
      throw new ApiError(409, 'A coupon with this code already exists in your store');
    }
    if (req.body.discountType === 'PERCENT' && req.body.discountValue > 90) {
      throw new ApiError(400, 'Percentage discount cannot exceed 90%');
    }
    const coupon = await SellerCoupon.create({
      sellerId: req.sellerTenantId,
      code: cleanCode,
      title: req.body.title,
      discountType: req.body.discountType,
      discountValue: req.body.discountValue,
      maxDiscountAmount: req.body.maxDiscountAmount ?? null,
      minOrderAmount: req.body.minOrderAmount || 0,
      maxUses: req.body.maxUses || 100,
      listingIds: req.body.listingIds || [],
      expiresAt: new Date(req.body.expiresAt),
    });
    res.status(201).json(new ApiResponse(201, { coupon }, 'Coupon created'));
  })
);

// @desc    Toggle active/inactive state of a seller coupon
// @route   PATCH /api/marketing/coupons/:id/toggle
// @access  Private (Approved Seller / MANAGE_PROMOTIONS Staff)
// Ye route marketing module ke 'toggleCoupon' operation se related hai — seller coupon ko pause ya reactivate karta hai.
router.patch(
  '/coupons/:id/toggle',
  ...sellerPromoGuard,
  asyncHandler(async (req, res) => {
    const coupon = await SellerCoupon.findOne({
      _id: req.params.id,
      sellerId: req.sellerTenantId,
    });
    if (!coupon) throw new ApiError(404, 'Coupon not found');
    coupon.isActive = !coupon.isActive;
    await coupon.save();
    res.status(200).json(new ApiResponse(200, { coupon }, 'Coupon updated'));
  })
);

// @desc    Delete a seller discount coupon permanently
// @route   DELETE /api/marketing/coupons/:id
// @access  Private (Approved Seller / MANAGE_PROMOTIONS Staff)
// Ye route marketing module ke 'deleteCoupon' operation se related hai — seller store se selected coupon remove karta hai.
router.delete(
  '/coupons/:id',
  ...sellerPromoGuard,
  asyncHandler(async (req, res) => {
    const removed = await SellerCoupon.findOneAndDelete({
      _id: req.params.id,
      sellerId: req.sellerTenantId,
    });
    if (!removed) throw new ApiError(404, 'Coupon not found');
    res.status(200).json(new ApiResponse(200, { deleted: true }, 'Coupon deleted'));
  })
);

// @desc    List UTM social sharing campaigns created by the seller
// @route   GET /api/marketing/campaigns
// @access  Private (Approved Seller / MANAGE_PROMOTIONS Staff)
// Ye route marketing module ke 'getCampaigns' operation se related hai — seller ke promotional sharing links aur unke click stats laata hai.
router.get(
  '/campaigns',
  ...sellerPromoGuard,
  asyncHandler(async (req, res) => {
    const campaigns = await SellerCampaign.find({ sellerId: req.sellerTenantId })
      .sort({ createdAt: -1 })
      .populate('listingId', 'title price shareClicksCount viewsCount');
    res.status(200).json(new ApiResponse(200, { campaigns }, 'Marketing campaigns fetched'));
  })
);

// @desc    Create a trackable UTM sharing campaign for a listing or storefront
// @route   POST /api/marketing/campaigns
// @access  Private (Approved Seller / MANAGE_PROMOTIONS Staff)
// Ye route marketing module ke 'createCampaign' operation se related hai — seller ke listing/store ko share karne ke liye tracked campaign record banata hai.
router.post(
  '/campaigns',
  ...sellerPromoGuard,
  validate(createCampaignSchema),
  asyncHandler(async (req, res) => {
    if (req.body.listingId) {
      const owns = await Listing.exists({
        _id: req.body.listingId,
        sellerId: req.sellerTenantId,
      });
      if (!owns) throw new ApiError(403, 'Selected listing does not belong to your store');
    }
    const campaign = await SellerCampaign.create({
      sellerId: req.sellerTenantId,
      listingId: req.body.listingId || null,
      campaignName: req.body.campaignName,
      channel: req.body.channel,
      utmSource: req.body.utmSource,
    });
    res.status(201).json(new ApiResponse(201, { campaign }, 'Campaign created'));
  })
);

// @desc    Update custom SEO meta title, description, tags, and recompute listing quality score
// @route   PATCH /api/marketing/listings/:listingId/seo
// @access  Private (Seller Tenant / MANAGE_LISTINGS or MANAGE_PROMOTIONS Staff)
// Ye route marketing module ke 'updateListingSeo' operation se related hai — listing SEO metadata save karke qualityScore recalculate karta hai.
router.patch(
  '/listings/:listingId/seo',
  authenticate,
  requireSellerPanel,
  resolveSellerTenant,
  requireStaffPermission(STAFF_PERMISSIONS.MANAGE_LISTINGS, STAFF_PERMISSIONS.MANAGE_PROMOTIONS),
  asyncHandler(async (req, res) => {
    const listing = await Listing.findOne({
      _id: req.params.listingId,
      sellerId: req.sellerTenantId,
    });
    if (!listing) throw new ApiError(404, 'Listing not found');
    if (req.body.seoTitle !== undefined) listing.seoTitle = String(req.body.seoTitle).trim().slice(0, 160);
    if (req.body.seoDescription !== undefined) {
      listing.seoDescription = String(req.body.seoDescription).trim().slice(0, 320);
    }
    if (Array.isArray(req.body.tags)) {
      listing.tags = req.body.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 20);
    }
    const q = computeListingQuality(listing);
    listing.qualityScore = q.qualityScore;
    listing.completenessPercent = q.completenessPercent;
    listing.seoSuggestions = q.seoSuggestions;
    await listing.save();
    res.status(200).json(new ApiResponse(200, { listing }, 'Listing SEO settings updated'));
  })
);

export default router;
