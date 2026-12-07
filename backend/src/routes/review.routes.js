import { Router } from 'express';
import { z } from 'zod';
import { SellerReview } from '../models/SellerReview.js';
import { Seller } from '../models/Seller.js';
import { Order, ORDER_STATUSES, PAYMENT_STATUSES } from '../models/Order.js';
import { Offer, OFFER_STATUSES } from '../models/Offer.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { authorizeRoles } from '../middleware/role.middleware.js';
import { resolveSellerTenant } from '../middleware/sellerTenant.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { ApiError } from '../utils/ApiError.js';
import { USER_ROLES } from '../models/User.js';

const router = Router();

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

const respondReviewSchema = z.object({
  body: z.object({
    response: z.string().trim().min(2, 'Response cannot be empty').max(1000),
  }),
});

const reportReviewSchema = z.object({
  body: z.object({
    reason: z.string().trim().min(4, 'Provide a report reason').max(400),
  }),
});

const updateReviewSchema = z.object({
  body: z.object({
    rating: z.coerce.number().int().min(1).max(5).optional(),
    title: z.string().trim().max(120).optional(),
    comment: z.string().trim().min(4, 'Review comment must be at least 4 characters').max(1200).optional(),
  }),
});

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

router.get(
  '/my',
  authenticate,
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

router.get(
  '/seller',
  authenticate,
  authorizeRoles(USER_ROLES.USER, USER_ROLES.ADMIN, USER_ROLES.SUPER_ADMIN),
  resolveSellerTenant,
  asyncHandler(async (req, res) => {
    const data = await buildReviewSummary(req.sellerTenantId);
    res.status(200).json(new ApiResponse(200, data, 'Seller studio reviews fetched'));
  })
);

router.get(
  '/seller/:sellerId',
  asyncHandler(async (req, res) => {
    const data = await buildReviewSummary(req.params.sellerId);
    res.status(200).json(new ApiResponse(200, data, 'Seller reviews fetched'));
  })
);

router.post(
  '/',
  authenticate,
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

router.patch(
  '/:id',
  authenticate,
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

router.delete(
  '/:id',
  authenticate,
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

router.post(
  '/:id/respond',
  authenticate,
  resolveSellerTenant,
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
