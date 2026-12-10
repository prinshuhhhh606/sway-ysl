import mongoose from 'mongoose';
import { SELLER_STATUSES } from './User.js';

// @desc    Allowed Seller Onboarding Entity Types Enum
// @layer   Model / Constants
// @access  Internal (Seller Onboarding)
// Ye constants SellerApplication model ke 'seller entity types list' operation se related hai — Individual, Business, Proprietorship aur corporate seller types define karta hai.
export const APPLICATION_SELLER_TYPES = Object.freeze([
  'INDIVIDUAL',
  'BUSINESS',
  'PROPRIETORSHIP',
  'PARTNERSHIP',
  'LLP',
  'PRIVATE_LIMITED',
]);

// @desc    Seller Onboarding Verification Document Sub-Schema
// @layer   Model / Sub-Schema
// @access  Database Layer (MongoDB)
// Ye sub-schema SellerApplication model ke 'KYC document attachment' operation se related hai — uploaded ID/business documents ke type, last4 aur review status store karta hai.
const applicationDocumentSchema = new mongoose.Schema(
  {
    label: { type: String, trim: true, default: 'Identity Document', maxlength: 80 },
    documentType: { type: String, trim: true, required: true, maxlength: 60 },
    documentLast4: { type: String, trim: true, default: '', maxlength: 10 },
    storagePath: { type: String, select: false, default: '' },
    mimeType: { type: String, trim: true, default: '', maxlength: 80 },
    status: {
      type: String,
      enum: ['PENDING', 'VERIFIED', 'REJECTED'],
      default: 'PENDING',
    },
    uploadedAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

// @desc    Seller Application Review Audit History Sub-Schema
// @layer   Model / Sub-Schema
// @access  Database Layer (MongoDB)
// Ye sub-schema SellerApplication model ke 'application status trail' operation se related hai — har submission, approval, rejection ya suspension review note record karta hai.
const applicationHistorySchema = new mongoose.Schema(
  {
    status: {
      type: String,
      enum: Object.values(SELLER_STATUSES),
      required: true,
    },
    reason: { type: String, trim: true, default: '', maxlength: 500 },
    note: { type: String, trim: true, default: '', maxlength: 500 },
    actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

// @desc    Become-a-Seller Onboarding Application Schema
// @layer   Model / Schema
// @access  Database Layer (MongoDB)
// Ye schema SellerApplication model ke 'unified account seller application' operation se related hai — customer ka Become-a-Seller form, documents, verification status aur admin review metadata store karta hai.
const sellerApplicationSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
      index: true,
    },
    seller: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Seller',
      default: null,
      index: true,
    },
    fullName: { type: String, trim: true, required: true, maxlength: 80 },
    email: { type: String, trim: true, lowercase: true, required: true, maxlength: 160 },
    mobile: { type: String, trim: true, required: true, maxlength: 20 },
    businessName: { type: String, trim: true, default: '', maxlength: 120 },
    sellerType: {
      type: String,
      enum: APPLICATION_SELLER_TYPES,
      default: 'INDIVIDUAL',
    },
    address: {
      line1: { type: String, trim: true, default: '', maxlength: 240 },
      city: { type: String, trim: true, default: '', maxlength: 80 },
      state: { type: String, trim: true, default: '', maxlength: 80 },
      pincode: { type: String, trim: true, default: '', maxlength: 12 },
      country: { type: String, trim: true, default: 'India', maxlength: 60 },
    },
    identityVerification: {
      documentType: { type: String, trim: true, default: '' },
      documentLast4: { type: String, trim: true, default: '' },
      gstNumber: { type: String, trim: true, uppercase: true, default: '' },
      notes: { type: String, trim: true, default: '', maxlength: 400 },
    },
    documents: { type: [applicationDocumentSchema], default: [] },
    termsAccepted: { type: Boolean, default: true },
    termsAcceptedAt: { type: Date, default: Date.now },
    verificationStatus: {
      type: String,
      enum: Object.values(SELLER_STATUSES),
      default: SELLER_STATUSES.PENDING_VERIFICATION,
      index: true,
    },
    rejectionReason: { type: String, trim: true, default: '', maxlength: 500 },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    reviewedAt: { type: Date, default: null },
    history: { type: [applicationHistorySchema], default: [] },
  },
  { timestamps: true }
);

export const SellerApplication = mongoose.model('SellerApplication', sellerApplicationSchema);
