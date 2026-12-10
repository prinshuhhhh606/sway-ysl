import mongoose from 'mongoose';

// @desc    Viewed Product History Sub-Schema
// @layer   Model / Sub-Schema
// @access  Database Layer (MongoDB)
// Ye sub-schema BrowsingHistory model ke 'recently viewed listing entry' operation se related hai — user dwara dekhi gayi listing aur timestamp track karta hai.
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

// @desc    Search Query History Sub-Schema
// @layer   Model / Sub-Schema
// @access  Database Layer (MongoDB)
// Ye sub-schema BrowsingHistory model ke 'recent search entry' operation se related hai — buyer ki search queries aur timestamps record karta hai.
const searchItemSchema = new mongoose.Schema(
  {
    query: { type: String, trim: true, default: '' },
    category: { type: String, trim: true, default: '' },
    city: { type: String, trim: true, default: '' },
    searchedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

// @desc    User Browsing History Main Schema
// @layer   Model / Schema
// @access  Database Layer (MongoDB)
// Ye schema BrowsingHistory model ke 'user activity persistence' operation se related hai — har customer ke recently viewed items aur search history store karta hai.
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
