import mongoose from 'mongoose';

// @desc    Seller Review Abuse Report Sub-Schema
// @layer   Model / Sub-Schema
// @access  Database Layer (MongoDB)
// Ye sub-schema SellerReview model ke 'review moderation report' operation se related hai — flagged review ke against report reason aur reporter track karta hai.
const reviewReportSchema = new mongoose.Schema(
  {
    reporterId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    reason: { type: String, required: true, trim: true, maxlength: 400 },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

// @desc    Detailed Storefront Review & Reply Schema
// @layer   Model / Schema
// @access  Database Layer (MongoDB)
// Ye schema SellerReview model ke 'verified buyer feedback & seller response' operation se related hai — verified order reviews, seller reply aur moderation status store karta hai.
const sellerReviewSchema = new mongoose.Schema(
  {
    sellerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    buyerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    listingId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Listing',
      default: null,
      index: true,
    },
    orderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Order',
      default: null,
    },
    rating: { type: Number, required: true, min: 1, max: 5 },
    title: { type: String, trim: true, default: '', maxlength: 120 },
    comment: { type: String, trim: true, default: '', maxlength: 1200 },
    isVerifiedTransaction: { type: Boolean, default: false, index: true },
    sellerResponse: { type: String, trim: true, default: '', maxlength: 1000 },
    sellerRespondedAt: { type: Date, default: null },
    moderationStatus: {
      type: String,
      enum: ['VISIBLE', 'FLAGGED', 'HIDDEN'],
      default: 'VISIBLE',
      index: true,
    },
    moderatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    reports: { type: [reviewReportSchema], default: [] },
  },
  { timestamps: true }
);

sellerReviewSchema.index(
  { sellerId: 1, buyerId: 1, listingId: 1 },
  { unique: true, sparse: true }
);

export const SellerReview = mongoose.model('SellerReview', sellerReviewSchema);
