import mongoose from 'mongoose';

// @desc    Per-Listing Daily Analytics Telemetry Schema
// @layer   Model / Schema
// @access  Database Layer (MongoDB)
// Ye schema ListingAnalytics model ke 'listing engagement metrics' operation se related hai — har listing ke views, clicks, saves aur chat initiations track karta hai.
const listingAnalyticsSchema = new mongoose.Schema(
  {
    listingId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Listing',
      required: true,
      index: true,
    },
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
    revenue: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true }
);

listingAnalyticsSchema.index({ listingId: 1, date: 1 }, { unique: true });
listingAnalyticsSchema.index({ sellerId: 1, date: 1 });

export const ListingAnalytics = mongoose.model('ListingAnalytics', listingAnalyticsSchema);
