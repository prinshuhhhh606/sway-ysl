import mongoose from 'mongoose';

// @desc    Global Marketplace Settings & Moderation Config Schema
// @layer   Model / Schema
// @access  Database Layer (MongoDB)
// Ye schema PlatformConfig model ke 'global platform configuration' operation se related hai — commission rate, prohibited keywords, upload limits aur branding config store karta hai.
const platformConfigSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true, default: 'GLOBAL' },
    commissionRate: { type: Number, default: 0.02, min: 0, max: 0.5 },
    prohibitedKeywords: {
      type: [String],
      default: [
        'counterfeit',
        'replica',
        'firearm',
        'weapon',
        'explosive',
        'narcotic',
        'ivory',
        'endangered wildlife',
        'stolen',
      ],
    },
    autoModerationEnabled: { type: Boolean, default: true },
    aiDailyLimitPerSeller: { type: Number, default: 50, min: 1 },
    siteName: { type: String, trim: true, default: 'SWAYYSL' },
    logoUrl: { type: String, trim: true, default: '' },
    faviconUrl: { type: String, trim: true, default: '' },
    contactEmail: { type: String, trim: true, default: 'support@swayysl.in' },
    supportPhone: { type: String, trim: true, default: '+91 98000 00000' },
    defaultCity: { type: String, trim: true, default: 'Indore' },
    currency: { type: String, trim: true, default: 'INR' },
    timezone: { type: String, trim: true, default: 'Asia/Kolkata' },
    maintenanceMode: { type: Boolean, default: false },
    allowRegistrations: { type: Boolean, default: true },
    allowSellerOnboarding: { type: Boolean, default: true },
    autoApproveListings: { type: Boolean, default: false },
    maxUploadSizeMb: { type: Number, default: 8, min: 1, max: 50 },
    allowedFormats: { type: [String], default: ['jpg', 'jpeg', 'png', 'webp', 'mp4', 'pdf'] },
    seoDefaultTitle: { type: String, trim: true, default: 'SWAYYSL · Curated Local Marketplace' },
    seoDefaultDescription: {
      type: String,
      trim: true,
      default: 'Buy and sell verified second-hand & new products near you on SWAYYSL.',
    },
    footerTagline: {
      type: String,
      trim: true,
      default: 'Your stylish local corner for buying, selling, and discovering verified neighbourhood finds.',
    },
    socialLinks: {
      instagram: { type: String, trim: true, default: '' },
      facebook: { type: String, trim: true, default: '' },
      twitter: { type: String, trim: true, default: '' },
      youtube: { type: String, trim: true, default: '' },
    },
  },
  { timestamps: true }
);

export const PlatformConfig = mongoose.model('PlatformConfig', platformConfigSchema);
