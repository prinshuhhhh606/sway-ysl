import mongoose from 'mongoose';

export const PROMOTION_PLAN_KEYS = Object.freeze({
  FEATURED_LISTING: 'FEATURED_LISTING',
  TOP_OF_SEARCH: 'TOP_OF_SEARCH',
  URGENT_TAG: 'URGENT_TAG',
  HOMEPAGE_SPOTLIGHT: 'HOMEPAGE_SPOTLIGHT',
  PREMIUM_VISIBILITY: 'PREMIUM_VISIBILITY',
});

const promotionPlanSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      enum: Object.values(PROMOTION_PLAN_KEYS),
      required: true,
      unique: true,
    },
    title: { type: String, required: true, trim: true },
    tagline: { type: String, default: '' },
    durationDays: { type: Number, required: true, min: 1 },
    price: { type: Number, required: true, min: 0 },
    boostScore: { type: Number, required: true, min: 1 },
    benefits: { type: [String], default: [] },
    badgeLabel: { type: String, default: 'Boosted' },
    isActive: { type: Boolean, default: true },
    sortOrder: { type: Number, default: 0 },
  },
  { timestamps: true }
);

export const PromotionPlan = mongoose.model('PromotionPlan', promotionPlanSchema);
