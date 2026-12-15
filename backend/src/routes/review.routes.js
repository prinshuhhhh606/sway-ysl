import { Router } from 'express';
import { z } from 'zod';
import { SellerReview } from '../models/SellerReview.js';
import { Seller } from '../models/Seller.js';
import { Order, ORDER_STATUSES, PAYMENT_STATUSES } from '../models/Order.js';
import { Offer, OFFER_STATUSES } from '../models/Offer.js';
import { authenticate, requireActiveAccount } from '../middleware/auth.middleware.js';
import { authorizeRoles, requireApprovedSeller } from '../middleware/role.middleware.js';
import { resolveSellerTenant } from '../middleware/sellerTenant.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { ApiError } from '../utils/ApiError.js';
import { USER_ROLES } from '../models/User.js';
import { requireCustomerPanel, requireSellerPanel } from '../middleware/panel.middleware.js';

const router = Router();

// @desc    Validation schema for buyer submitting a verified seller review
// @layer   Validator Schema
// @access  Internal
// Ye schema review submission ke liye sellerId, rating (1-5), title aur comment validate karta hai.
const createReviewSchema = z.object({
  body: z.object({
    sellerId: z.string().trim().min(1),
    listingId: z.string().trim().optional(),
    orderId: z.string().trim().optional(),
    rating: z.coerce.number().int().min(1).max(5),
    title: z.string().trim().max(120).optional().default(''),
    comment: z.string().trim().min(4, 'Review comment must be at least 4 characters').max(1200),
  }),
});

// @desc    Validation schema for seller posting an official reply to a buyer review
// @layer   Validator Schema
// @access  Internal
// Ye schema seller ke review response message ki length validate karta hai.
const respondReviewSchema = z.object({
  body: z.object({
    response: z.string().trim().min(2, 'Response cannot be empty').max(1000),
  }),
});

// @desc    Validation schema for flagging an abusive or fake review for moderation
// @layer   Validator Schema
// @access  Internal
// Ye schema review report complaint ka mandatory reason validate karta hai.
const reportReviewSchema = z.object({
  body: z.object({
    reason: z.string().trim().min(4, 'Provide a report reason').max(400),
  }),
});

// @desc    Validation schema for buyer editing their previously submitted review
// @layer   Validator Schema
// @access  Internal
// Ye schema buyer review edit ke optional rating, title aur comment fields validate karta hai.
const updateReviewSchema = z.object({
  body: z.object({
    rating: z.coerce.number().int().min(1).max(5).optional(),
    title: z.string().trim().max(120).optional(),
    comment: z.string().trim().min(4, 'Review comment must be at least 4 characters').max(1200).optional(),
  }),
});

// @desc    Recalculate and persist average seller rating & review count after review mutations
// @layer   Helper Function
// @access  Internal
// Ye function review module ke 'recomputeSellerRating' operation se related hai — non-hidden reviews se seller ki average rating recalculate karke Seller profile par update karta hai.
async function recomputeSellerRating(sellerId) {
  const allVisible = await SellerReview.find({
    sellerId,
    moderationStatus: { $ne: 'HIDDEN' },
  });
  const count = allVisible.length;
  const avg =
    count > 0
      ? Number((allVisible.reduce((s, r) => s + r.rating, 0) / count).toFixed(2))
      : 0;
  await Seller.updateOne(
    { userId: sellerId },
    { $set: { ratingAverage: avg, ratingCount: count } }
  );
  return { ratingAverage: avg, ratingCount: count };
}

// @desc    Build paginated seller reviews list with star rating distribution and verified counts
// @layer   Helper Function
// @access  Internal
// Ye function review module ke 'buildReviewSummary' operation se related hai — visible reviews ke saath star histogram (1-5) aur verified transaction count compute karta hai.
async function buildReviewSummary(sellerId) {
  const reviews = await SellerReview.find({
    sellerId,
    moderationStatus: { $ne: 'HIDDEN' },
  })
    .sort({ createdAt: -1 })
    .limit(60)
    .populate('buyerId', 'name profileImage location.city')
    .populate('listingId', 'title');

  const distribution = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
  let sum = 0;
  let verifiedCount = 0;
  for (const r of reviews) {
    const key = Math.min(5, Math.max(1, Math.round(r.rating)));
    distribution[key] += 1;
    sum += r.rating;
    if (r.isVerifiedTransaction) verifiedCount += 1;
  }
  const total = reviews.length;
  const averageRating = total > 0 ? Number((sum / total).toFixed(2)) : 0;

  return {
    reviews,
    summary: {
      averageRating,
      totalReviews: total,
      verifiedReviews: verifiedCount,
      distribution,
    },
  };
}

// @desc    Fetch buyer's submitted reviews along with eligible purchases/offers awaiting review
// @route   GET /api/reviews/my
// @access  Private (Buyer)
// Ye route review module ke 'getMyReviews' operation se related hai — buyer ke diye gaye reviews aur pending verified orders/offers list karta hai.
router.get(
  '/my',
  authenticate,
  requireCustomerPanel,
  authorizeRoles(USER_ROLES.BUYER),
  asyncHandler(async (req, res) => {
    const [reviews, eligibleOrders, acceptedOffers] = await Promise.all([
      SellerReview.find({ buyerId: req.user._id })
        .sort({ createdAt: -1 })
        .populate('sellerId', 'name profileImage location.city')
        .populate('listingId', 'title price images'),
      Order.find({
        buyerId: req.user._id,
        $or: [{ status: ORDER_STATUSES.DELIVERED }, { paymentStatus: PAYMENT_STATUSES.PAID }],
      })
        .sort({ createdAt: -1 })
        .limit(40)
        .populate('sellerId', 'name')
        .populate('listingId', 'title price images'),
      Offer.find({
        buyerId: req.user._id,
        status: OFFER_STATUSES.ACCEPTED,
      })
        .sort({ updatedAt: -1 })
        .limit(40)
        .populate('sellerId', 'name')
        .populate('listingId', 'title price images'),
    ]);

    const reviewedKeys = new Set(
      reviews.map((r) => `${r.sellerId?._id?.toString() || r.sellerId}_${r.listingId?._id?.toString() || r.listingId || ''}`)
    );

    const eligibleMap = new Map();
    for (const o of eligibleOrders) {
      const sId = o.sellerId?._id?.toString() || o.sellerId?.toString();
      const lId = o.listingId?._id?.toString() || o.listingId?.toString() || '';
      const key = `${sId}_${lId}`;
      if (sId && !reviewedKeys.has(key) && !eligibleMap.has(key)) {
        eligibleMap.set(key, {
          key,
          source: 'ORDER',
          orderId: o._id,
          orderNumber: o.orderNumber,
          sellerId: sId,
          sellerName: o.sellerId?.name || 'Seller',
          listingId: lId,
          listingTitle: o.listingId?.title || 'Purchased Listing',
          listingImage: o.listingId?.images?.[0]?.url || '',
        });
      }
    }
    for (const off of acceptedOffers) {
      const sId = off.sellerId?._id?.toString() || off.sellerId?.toString();
      const lId = off.listingId?._id?.toString() || off.listingId?.toString() || '';
      const key = `${sId}_${lId}`;
      if (sId && !reviewedKeys.has(key) && !eligibleMap.has(key)) {
        eligibleMap.set(key, {
          key,
          source: 'OFFER',
          sellerId: sId,
          sellerName: off.sellerId?.name || 'Seller',
          listingId: lId,
          listingTitle: off.listingId?.title || 'Accepted Offer Listing',
          listingImage: off.listingId?.images?.[0]?.url || '',
        });
      }
    }

    res.status(200).json(
      new ApiResponse(
        200,
        { reviews, eligibleToReview: Array.from(eligibleMap.values()) },
        'My submitted reviews fetched'
      )
    );
  })
);

// @desc    Fetch reviews and rating summary for logged-in approved seller studio
// @route   GET /api/reviews/seller
// @access  Private (Approved Seller)
// Ye route review module ke 'getSellerStudioReviews' operation se related hai — seller dashboard mein rating breakdown aur feedback dikhata hai.
router.get(
  '/seller',
  authenticate,
  requireActiveAccount,
  requireSellerPanel,
  resolveSellerTenant,
  requireApprovedSeller,
  asyncHandler(async (req, res) => {
    const data = await buildReviewSummary(req.sellerTenantId);
    res.status(200).json(new ApiResponse(200, data, 'Seller studio reviews fetched'));
  })
);

// @desc    Fetch public verified buyer reviews and rating histogram for any seller
// @route   GET /api/reviews/seller/:sellerId
// @access  Public
// Ye route review module ke 'getPublicSellerReviews' operation se related hai — product/storefront page par seller ki visible ratings aur feedback deta hai.
router.get(
  '/seller/:sellerId',
  asyncHandler(async (req, res) => {
    const data = await buildReviewSummary(req.params.sellerId);
    res.status(200).json(new ApiResponse(200, data, 'Seller reviews fetched'));
  })
);

// @desc    Submit a verified transaction review for a seller after paid/delivered order or accepted offer
// @route   POST /api/reviews
// @access  Private (Buyer)
// Ye route review module ke 'createReview' operation se related hai — verified order/offer check karke buyer review save karta hai aur seller rating update karta hai.
router.post(
  '/',
  authenticate,
  authorizeRoles(USER_ROLES.BUYER),
  validate(createReviewSchema),
  asyncHandler(async (req, res) => {
    const { sellerId, listingId, orderId, rating, title, comment } = req.body;
    if (sellerId === req.user._id.toString()) {
      throw new ApiError(400, 'You cannot review your own seller profile');
    }

    const existing = await SellerReview.findOne({
      sellerId,
      buyerId: req.user._id,
      listingId: listingId || null,
    });
    if (existing) {
      throw new ApiError(409, 'You have already submitted a review for this seller/listing');
    }

    // Eligibility check: verified buyers must have a completed/paid Order or ACCEPTED Offer
    const orderFilter = {
      sellerId,
      buyerId: req.user._id,
      $or: [
        { status: ORDER_STATUSES.DELIVERED },
        { paymentStatus: PAYMENT_STATUSES.PAID },
      ],
      ...(listingId ? { listingId } : {}),
    };
    const [eligibleOrder, eligibleOffer] = await Promise.all([
      orderId
        ? Order.findOne({
            _id: orderId,
            sellerId,
            buyerId: req.user._id,
            $or: [{ status: ORDER_STATUSES.DELIVERED }, { paymentStatus: PAYMENT_STATUSES.PAID }],
          })
        : Order.findOne(orderFilter),
      Offer.findOne({
        sellerId,
        buyerId: req.user._id,
        status: OFFER_STATUSES.ACCEPTED,
        ...(listingId ? { listingId } : {}),
      }),
    ]);

    if (!eligibleOrder && !eligibleOffer) {
      throw new ApiError(
        403,
        'Only buyers with a completed order or accepted offer can submit a verified seller review'
      );
    }

    const review = await SellerReview.create({
      sellerId,
      buyerId: req.user._id,
      listingId: listingId || null,
      orderId: eligibleOrder?._id || orderId || null,
      rating,
      title,
      comment,
      isVerifiedTransaction: true,
    });

    const { ratingAverage, ratingCount } = await recomputeSellerRating(sellerId);

    res
      .status(201)
      .json(
        new ApiResponse(201, { review, ratingAverage, ratingCount }, 'Verified review submitted')
      );
  })
);

// @desc    Edit a buyer's own previously submitted seller review and recompute rating
// @route   PATCH /api/reviews/:id
// @access  Private (Review Author Buyer)
// Ye route review module ke 'updateReview' operation se related hai — buyer ko apna review rating/text update karne deta hai aur seller avg recalculate karta hai.
router.patch(
  '/:id',
  authenticate,
  authorizeRoles(USER_ROLES.BUYER),
  validate(updateReviewSchema),
  asyncHandler(async (req, res) => {
    const review = await SellerReview.findOne({ _id: req.params.id, buyerId: req.user._id });
    if (!review) throw new ApiError(404, 'Review not found under your account');

    if (req.body.rating !== undefined) review.rating = req.body.rating;
    if (req.body.title !== undefined) review.title = req.body.title;
    if (req.body.comment !== undefined) review.comment = req.body.comment;
    await review.save();

    const { ratingAverage, ratingCount } = await recomputeSellerRating(review.sellerId);
    res
      .status(200)
      .json(new ApiResponse(200, { review, ratingAverage, ratingCount }, 'Review updated'));
  })
);

// @desc    Delete a buyer's own review and recalculate seller rating metrics
// @route   DELETE /api/reviews/:id
// @access  Private (Review Author Buyer)
// Ye route review module ke 'deleteReview' operation se related hai — buyer ka review delete karke seller average rating refresh karta hai.
router.delete(
  '/:id',
  authenticate,
  authorizeRoles(USER_ROLES.BUYER),
  asyncHandler(async (req, res) => {
    const review = await SellerReview.findOneAndDelete({
      _id: req.params.id,
      buyerId: req.user._id,
    });
    if (!review) throw new ApiError(404, 'Review not found under your account');

    const { ratingAverage, ratingCount } = await recomputeSellerRating(review.sellerId);
    res
      .status(200)
      .json(new ApiResponse(200, { deleted: true, ratingAverage, ratingCount }, 'Review deleted'));
  })
);

// @desc    Post an official seller reply to a buyer review
// @route   POST /api/reviews/:id/respond
// @access  Private (Approved Seller)
// Ye route review module ke 'respondToReview' operation se related hai — seller ko apni listing/profile review par public response add karne deta hai.
router.post(
  '/:id/respond',
  authenticate,
  requireActiveAccount,
  resolveSellerTenant,
  requireApprovedSeller,
  validate(respondReviewSchema),
  asyncHandler(async (req, res) => {
    const review = await SellerReview.findOne({
      _id: req.params.id,
      sellerId: req.sellerTenantId,
    });
    if (!review) throw new ApiError(404, 'Review not found under your seller profile');

    review.sellerResponse = req.body.response;
    review.sellerRespondedAt = new Date();
    await review.save();
    res.status(200).json(new ApiResponse(200, { review }, 'Seller response saved'));
  })
);

// @desc    Flag an abusive, spam, or misleading review for admin moderation
// @route   POST /api/reviews/:id/report
// @access  Private (Authenticated User)
// Ye route review module ke 'reportReview' operation se related hai — review par complaint flag lagakar admin moderation queue mein bhejta hai.
router.post(
  '/:id/report',
  authenticate,
  validate(reportReviewSchema),
  asyncHandler(async (req, res) => {
    const review = await SellerReview.findById(req.params.id);
    if (!review) throw new ApiError(404, 'Review not found');

    review.reports.push({
      reporterId: req.user._id,
      reason: req.body.reason,
    });
    review.moderationStatus = 'FLAGGED';
    await review.save();

    res.status(200).json(new ApiResponse(200, { reported: true, review }, 'Review reported for moderation'));
  })
);

export default router;
