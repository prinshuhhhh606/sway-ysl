import mongoose from 'mongoose';

const viewedItemSchema = new mongoose.Schema(
  {
    listingId: { type: mongoose.Schema.Types.ObjectId, ref: 'Listing', required: true },
    category: { type: String, default: '' },
    price: { type: Number, default: 0 },
    city: { type: String, default: '' },
    viewedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const searchItemSchema = new mongoose.Schema(
  {
    query: { type: String, trim: true, default: '' },
    category: { type: String, trim: true, default: '' },
    city: { type: String, trim: true, default: '' },
    searchedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const browsingHistorySchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
      index: true,
    },
    recentlyViewed: { type: [viewedItemSchema], default: [] },
    searchHistory: { type: [searchItemSchema], default: [] },
  },
  { timestamps: true }
);

export const BrowsingHistory = mongoose.model('BrowsingHistory', browsingHistorySchema);
