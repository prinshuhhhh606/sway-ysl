import mongoose from 'mongoose';

// @desc    Seller Daily Storefront & Revenue Telemetry Schema
// @layer   Model / Schema
// @access  Database Layer (MongoDB)
// Ye schema SellerAnalytics model ke 'daily seller KPI aggregation' operation se related hai — per-day impressions, views, enquiries, orders, revenue aur response time store karta hai.
const sellerAnalyticsSchema = new mongoose.Schema(
  {
    sellerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    date: { type: String, required: true, index: true }, // YYYY-MM-DD
    impressions: { type: Number, default: 0, min: 0 },
    views: { type: Number, default: 0, min: 0 },
    uniqueViews: { type: Number, default: 0, min: 0 },
    enquiries: { type: Number, default: 0, min: 0 },
    favourites: { type: Number, default: 0, min: 0 },
    shareClicks: { type: Number, default: 0, min: 0 },
    contactClicks: { type: Number, default: 0, min: 0 },
    offersCount: { type: Number, default: 0, min: 0 },
    ordersCount: { type: Number, default: 0, min: 0 },
    soldCount: { type: Number, default: 0, min: 0 },
    revenue: { type: Number, default: 0, min: 0 },
    responseTimeTotalMs: { type: Number, default: 0, min: 0 },
    responseCount: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true }
);

sellerAnalyticsSchema.index({ sellerId: 1, date: 1 }, { unique: true });

export const SellerAnalytics = mongoose.model('SellerAnalytics', sellerAnalyticsSchema);
