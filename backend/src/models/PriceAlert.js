import mongoose from 'mongoose';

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
