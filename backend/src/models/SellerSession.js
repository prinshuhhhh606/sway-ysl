import mongoose from 'mongoose';

// @desc    Seller Device & Risk Session Audit Schema
// @layer   Model / Schema
// @access  Database Layer (MongoDB)
// Ye schema SellerSession model ke 'device security session tracking' operation se related hai — login device fingerprint, IP, suspicious flag aur session revocation state store karta hai.
const sellerSessionSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    sellerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Seller',
      default: null,
      index: true,
    },
    sessionId: { type: String, required: true, unique: true, index: true },
    device: { type: String, trim: true, default: 'Web Browser' },
    deviceFingerprint: { type: String, default: '' },
    ip: { type: String, trim: true, default: '' },
    locationHint: { type: String, trim: true, default: 'Location unavailable' },
    isNewDevice: { type: Boolean, default: false },
    isSuspicious: { type: Boolean, default: false },
    suspiciousReason: { type: String, default: '' },
    rememberMe: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true, index: true },
    revokedAt: { type: Date, default: null },
    lastActiveAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

sellerSessionSchema.index({ userId: 1, deviceFingerprint: 1 });
sellerSessionSchema.index({ userId: 1, createdAt: -1 });

export const SellerSession = mongoose.model('SellerSession', sellerSessionSchema);
