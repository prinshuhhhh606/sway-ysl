import mongoose from 'mongoose';

const sellerCampaignSchema = new mongoose.Schema(
  {
    sellerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    listingId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Listing',
      default: null,
      index: true,
    },
    campaignName: { type: String, required: true, trim: true, maxlength: 100 },
    channel: {
      type: String,
      enum: ['WHATSAPP', 'FACEBOOK', 'INSTAGRAM', 'QR_CODE', 'DIRECT_LINK', 'STOREFRONT'],
      default: 'WHATSAPP',
    },
    utmSource: { type: String, trim: true, default: 'swayysl_share' },
    clicks: { type: Number, default: 0, min: 0 },
    shareCount: { type: Number, default: 0, min: 0 },
    qrScans: { type: Number, default: 0, min: 0 },
    conversions: { type: Number, default: 0, min: 0 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

export const SellerCampaign = mongoose.model('SellerCampaign', sellerCampaignSchema);
