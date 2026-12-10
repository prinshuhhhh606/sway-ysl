import mongoose from 'mongoose';

// @desc    Seller Promotional Discount Coupon Schema
// @layer   Model / Schema
// @access  Database Layer (MongoDB)
// Ye schema SellerCoupon model ke 'seller promo codes management' operation se related hai — seller store ke percent/flat discount codes, limits aur expiry store karta hai.
const sellerCouponSchema = new mongoose.Schema(
  {
    sellerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    code: { type: String, required: true, uppercase: true, trim: true, maxlength: 24 },
    title: { type: String, trim: true, default: '', maxlength: 100 },
    discountType: { type: String, enum: ['PERCENT', 'FLAT'], default: 'PERCENT' },
    discountValue: { type: Number, required: true, min: 1 },
    maxDiscountAmount: { type: Number, default: null, min: 0 },
    minOrderAmount: { type: Number, default: 0, min: 0 },
    maxUses: { type: Number, default: 100, min: 1 },
    usedCount: { type: Number, default: 0, min: 0 },
    listingIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Listing' }],
    expiresAt: { type: Date, required: true, index: true },
    isActive: { type: Boolean, default: true, index: true },
  },
  { timestamps: true }
);

sellerCouponSchema.index({ sellerId: 1, code: 1 }, { unique: true });

export const SellerCoupon = mongoose.model('SellerCoupon', sellerCouponSchema);
