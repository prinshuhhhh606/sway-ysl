import mongoose from 'mongoose';
import { PROMOTION_PLAN_KEYS } from './PromotionPlan.js';

// @desc    Listing Promotion Lifecycle Statuses Enum
// @layer   Model / Constants
// @access  Internal (Monetization & Boosts)
// Ye constants Promotion model ke 'promotion status enum' operation se related hai — paid listing boost ke active, pending, expired ya cancelled states define karta hai.
export const PROMOTION_STATUSES = Object.freeze({
  PENDING_PAYMENT: 'PENDING_PAYMENT',
  ACTIVE: 'ACTIVE',
  EXPIRED: 'EXPIRED',
  CANCELLED: 'CANCELLED',
});

// @desc    Purchased Listing Boost Promotion Schema
// @layer   Model / Schema
// @access  Database Layer (MongoDB)
// Ye schema Promotion model ke 'listing visibility boost tracking' operation se related hai — seller dwara kharide gaye promotion plan, boostScore aur expiry dates store karta hai.
const promotionSchema = new mongoose.Schema(
  {
    sellerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    listingId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Listing',
      required: true,
      index: true,
    },
    planKey: {
      type: String,
      enum: Object.values(PROMOTION_PLAN_KEYS),
      required: true,
    },
    planTitle: { type: String, required: true },
    durationDays: { type: Number, required: true, min: 1 },
    price: { type: Number, required: true, min: 0 },
    boostScore: { type: Number, default: 10 },
    benefits: { type: [String], default: [] },
    status: {
      type: String,
      enum: Object.values(PROMOTION_STATUSES),
      default: PROMOTION_STATUSES.PENDING_PAYMENT,
      index: true,
    },
    startsAt: { type: Date, default: null },
    expiresAt: { type: Date, default: null, index: true },
    providerOrderId: { type: String, default: '' },
    providerPaymentId: { type: String, default: '' },
    transactionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Transaction', default: null },
  },
  { timestamps: true }
);

promotionSchema.index({ sellerId: 1, createdAt: -1 });

export const Promotion = mongoose.model('Promotion', promotionSchema);
