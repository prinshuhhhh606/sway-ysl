import mongoose from 'mongoose';

// @desc    Buyer Saved Search & Instant Alert Schema
// @layer   Model / Schema
// @access  Database Layer (MongoDB)
// Ye schema SavedSearch model ke 'saved filter & match alert storage' operation se related hai — buyer ki search criteria, location radius aur notification frequency store karta hai.
const savedSearchSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    query: { type: String, trim: true, default: '', maxlength: 140 },
    category: { type: String, trim: true, default: 'ALL' },
    city: { type: String, trim: true, default: '' },
    state: { type: String, trim: true, default: '' },
    pincode: { type: String, trim: true, default: '' },
    condition: { type: String, trim: true, default: 'ALL' },
    minPrice: { type: Number, default: null },
    maxPrice: { type: Number, default: null },
    radiusKm: { type: Number, default: null },
    lat: { type: Number, default: null },
    lng: { type: Number, default: null },
    alertsEnabled: { type: Boolean, default: true, index: true },
    frequency: {
      type: String,
      enum: ['INSTANT', 'DAILY', 'WEEKLY'],
      default: 'INSTANT',
    },
    lastNotifiedAt: { type: Date, default: null },
    notifiedListingIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Listing' }],
  },
  { timestamps: true }
);

savedSearchSchema.index({ userId: 1, createdAt: -1 });

export const SavedSearch = mongoose.model('SavedSearch', savedSearchSchema);
