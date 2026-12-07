import mongoose from 'mongoose';

const listingVersionSchema = new mongoose.Schema(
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
    versionNumber: { type: Number, required: true, min: 1 },
    snapshot: { type: mongoose.Schema.Types.Mixed, required: true },
    changedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    changeSummary: { type: String, trim: true, default: 'Listing updated' },
  },
  { timestamps: true }
);

listingVersionSchema.index({ listingId: 1, versionNumber: -1 });

export const ListingVersion = mongoose.model('ListingVersion', listingVersionSchema);
