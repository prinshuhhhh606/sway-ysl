import mongoose from 'mongoose';

// @desc    Buyer Listing Price Drop Alert Schema
// @layer   Model / Schema
// @access  Database Layer (MongoDB)
// Ye schema PriceAlert model ke 'price drop watch subscription' operation se related hai — buyer ka targetPrice aur alert trigger state track karta hai.
const priceAlertSchema = new mongoose.Schema(
  {
    userId: {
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
    listingTitle: { type: String, trim: true, default: '' },
    initialPrice: { type: Number, required: true, min: 1 },
    targetPrice: { type: Number, required: true, min: 1 },
    enabled: { type: Boolean, default: true, index: true },
    triggeredAt: { type: Date, default: null },
    triggeredPrice: { type: Number, default: null },
  },
  { timestamps: true }
);

priceAlertSchema.index({ userId: 1, listingId: 1 }, { unique: true });

export const PriceAlert = mongoose.model('PriceAlert', priceAlertSchema);
