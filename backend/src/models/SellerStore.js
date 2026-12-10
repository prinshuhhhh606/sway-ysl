import mongoose from 'mongoose';

// @desc    Seller Storefront Branch Location Sub-Schema
// @layer   Model / Sub-Schema
// @access  Database Layer (MongoDB)
// Ye sub-schema SellerStore model ke 'multi-branch address entry' operation se related hai — seller store ke multiple branches ka city, address aur primary flag store karta hai.
const storeBranchSchema = new mongoose.Schema(
  {
    branchName: { type: String, required: true, trim: true, maxlength: 80 },
    city: { type: String, trim: true, default: '' },
    state: { type: String, trim: true, default: '' },
    pincode: { type: String, trim: true, default: '' },
    address: { type: String, trim: true, default: '' },
    phone: { type: String, trim: true, default: '' },
    isPrimary: { type: Boolean, default: false },
  },
  { _id: true }
);

// @desc    Seller Public Micro-Storefront Schema
// @layer   Model / Schema
// @access  Database Layer (MongoDB)
// Ye schema SellerStore model ke 'public storefront branding & settings' operation se related hai — custom store username, logo, banner, branches, social links aur contact privacy store karta hai.
const sellerStoreSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
      index: true,
    },
    sellerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Seller',
      required: true,
      index: true,
    },
    storeName: { type: String, required: true, trim: true, maxlength: 100 },
    username: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      match: /^[a-z0-9][a-z0-9_-]{2,35}$/,
      index: true,
    },
    logoUrl: { type: String, default: '' },
    bannerUrl: { type: String, default: '' },
    description: { type: String, trim: true, default: '', maxlength: 1200 },
    businessInfo: {
      legalName: { type: String, trim: true, default: '', maxlength: 120 },
      gstNumber: { type: String, trim: true, uppercase: true, default: '', maxlength: 20 },
      businessType: { type: String, trim: true, default: 'Individual / Reseller' },
      supportEmail: { type: String, trim: true, default: '' },
      supportHours: { type: String, trim: true, default: '10:00 AM - 7:00 PM' },
    },
    branches: { type: [storeBranchSchema], default: [] },
    socialLinks: {
      whatsapp: { type: String, trim: true, default: '' },
      instagram: { type: String, trim: true, default: '' },
      facebook: { type: String, trim: true, default: '' },
      website: { type: String, trim: true, default: '' },
    },
    publicContactPreferences: {
      showPhone: { type: Boolean, default: false },
      showEmail: { type: Boolean, default: false },
      showAddress: { type: Boolean, default: false },
      showSoldListings: { type: Boolean, default: false },
      allowOffers: { type: Boolean, default: true },
    },
    featuredListingIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Listing' }],
    isFeaturedStore: { type: Boolean, default: false, index: true },
    followersCount: { type: Number, default: 0, min: 0 },
    viewCount: { type: Number, default: 0, min: 0 },
    shareCount: { type: Number, default: 0, min: 0 },
    contactClicks: { type: Number, default: 0, min: 0 },
    reports: {
      type: [
        {
          reporterId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
          reason: { type: String, required: true, trim: true, maxlength: 500 },
          status: { type: String, enum: ['OPEN', 'REVIEWED', 'DISMISSED'], default: 'OPEN' },
          createdAt: { type: Date, default: Date.now },
        },
      ],
      default: [],
    },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

export const SellerStore = mongoose.model('SellerStore', sellerStoreSchema);
