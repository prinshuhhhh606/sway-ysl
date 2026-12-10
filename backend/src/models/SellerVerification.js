import mongoose from 'mongoose';

// @desc    Seller Account Security Audit Event Sub-Schema
// @layer   Model / Sub-Schema
// @access  Database Layer (MongoDB)
// Ye sub-schema SellerVerification model ke 'security event log entry' operation se related hai — login warnings, 2FA toggles aur suspicious activity events store karta hai.
const securityEventSchema = new mongoose.Schema(
  {
    event: { type: String, required: true, trim: true },
    severity: { type: String, enum: ['INFO', 'WARNING', 'CRITICAL'], default: 'INFO' },
    ip: { type: String, default: '' },
    device: { type: String, default: '' },
    details: { type: String, default: '' },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

// @desc    Seller KYC, 2FA, Risk & Appeal Verification Schema
// @layer   Model / Schema
// @access  Database Layer (MongoDB)
// Ye schema SellerVerification model ke 'seller compliance & security state' operation se related hai — KYC checklist, badge, TOTP secret, suspension appeal aur risk score store karta hai.
const sellerVerificationSchema = new mongoose.Schema(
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
    emailVerified: { type: Boolean, default: false },
    phoneVerified: { type: Boolean, default: false },
    businessVerified: { type: Boolean, default: false },
    verificationBadge: {
      type: String,
      enum: ['NONE', 'VERIFIED_SELLER', 'VERIFIED_BUSINESS'],
      default: 'NONE',
    },
    kycStatus: {
      type: String,
      enum: [
        'unverified',
        'pending',
        'UNDER_REVIEW',
        'DOCUMENTS_REQUIRED',
        'verified',
        'APPROVED',
        'rejected',
        'REJECTED',
        'SUSPENDED',
      ],
      default: 'unverified',
    },
    verificationChecklist: {
      identityMatched: { type: Boolean, default: false },
      addressMatched: { type: Boolean, default: false },
      businessDocMatched: { type: Boolean, default: false },
      notes: { type: String, trim: true, default: '' },
    },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    reviewedAt: { type: Date, default: null },
    kycDocumentType: { type: String, trim: true, default: '' },
    kycDocumentLast4: { type: String, trim: true, default: '' },
    kycDocumentPath: { type: String, select: false, default: '' },
    kycDocumentMimeType: { type: String, select: false, default: '' },
    kycRejectionReason: { type: String, trim: true, default: '' },
    gstNumber: { type: String, trim: true, uppercase: true, default: '' },
    businessRegistrationNo: { type: String, trim: true, default: '' },
    twoFactorEnabled: { type: Boolean, default: false },
    twoFactorSecret: { type: String, select: false, default: '' },
    suspensionStatus: {
      type: String,
      enum: ['ACTIVE', 'SUSPENDED'],
      default: 'ACTIVE',
      index: true,
    },
    suspensionReason: { type: String, trim: true, default: '' },
    appealStatus: {
      type: String,
      enum: ['NONE', 'SUBMITTED', 'APPROVED', 'REJECTED'],
      default: 'NONE',
    },
    appealMessage: { type: String, trim: true, default: '', maxlength: 1500 },
    appealAdminNote: { type: String, trim: true, default: '', maxlength: 1000 },
    riskScore: { type: Number, default: 0, min: 0, max: 100 },
    securityEvents: { type: [securityEventSchema], default: [] },
  },
  { timestamps: true }
);

export const SellerVerification = mongoose.model('SellerVerification', sellerVerificationSchema);
