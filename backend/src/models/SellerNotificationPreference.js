import mongoose from 'mongoose';

const sellerNotificationPreferenceSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
      index: true,
    },
    inApp: { type: Boolean, default: true },
    email: { type: Boolean, default: true },
    push: { type: Boolean, default: false },
    soundEnabled: { type: Boolean, default: true },
    categories: {
      enquiries: { type: Boolean, default: true },
      messages: { type: Boolean, default: true },
      offers: { type: Boolean, default: true },
      listings: { type: Boolean, default: true },
      orders: { type: Boolean, default: true },
      payments: { type: Boolean, default: true },
      promotions: { type: Boolean, default: true },
      security: { type: Boolean, default: true },
    },
  },
  { timestamps: true }
);

export const SellerNotificationPreference = mongoose.model(
  'SellerNotificationPreference',
  sellerNotificationPreferenceSchema
);
