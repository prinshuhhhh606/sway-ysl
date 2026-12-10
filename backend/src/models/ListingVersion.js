import mongoose from 'mongoose';

// @desc    Listing Revision & Snapshot History Schema
// @layer   Model / Schema
// @access  Database Layer (MongoDB)
// Ye schema ListingVersion model ke 'listing edit history' operation se related hai — listing me hone wale price ya details edits ka version snapshot save karta hai.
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
