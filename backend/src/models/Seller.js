import mongoose from 'mongoose';

// @desc    Seller Profile Approval Statuses Enum
// @layer   Model / Constants
// @access  Internal (Seller Onboarding)
// Ye constants Seller model ke 'approval status enum' operation se related hai — seller application ke PENDING, UNDER_REVIEW, APPROVED, REJECTED aur SUSPENDED states define karta hai.
export const SELLER_APPROVAL_STATUSES = Object.freeze({
  PENDING: 'PENDING',
  UNDER_REVIEW: 'UNDER_REVIEW',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  SUSPENDED: 'SUSPENDED',
});

// @desc    Seller KYC Verification Statuses Enum
// @layer   Model / Constants
// @access  Internal (KYC Workflow)
// Ye constants Seller model ke 'verification status enum' operation se related hai — document verification stages (UNVERIFIED se VERIFIED/REJECTED tak) define karta hai.
export const SELLER_VERIFICATION_STATUSES = Object.freeze({
  UNVERIFIED: 'UNVERIFIED',
  PENDING: 'PENDING',
  UNDER_REVIEW: 'UNDER_REVIEW',
  DOCUMENTS_REQUIRED: 'DOCUMENTS_REQUIRED',
  VERIFIED: 'VERIFIED',
  REJECTED: 'REJECTED',
});

// @desc    Seller Legal Entity Types Enum
// @layer   Model / Constants
// @access  Internal (Business Profile)
// Ye constants Seller model ke 'business type enum' operation se related hai — Individual, Proprietorship, Partnership, LLP aur Private Limited types define karta hai.
export const SELLER_BUSINESS_TYPES = Object.freeze({
  INDIVIDUAL: 'INDIVIDUAL',
  PROPRIETORSHIP: 'PROPRIETORSHIP',
  PARTNERSHIP: 'PARTNERSHIP',
  LLP: 'LLP',
  PRIVATE_LIMITED: 'PRIVATE_LIMITED',
});

// @desc    Seller Active Login Session Sub-Schema
// @layer   Model / Sub-Schema
// @access  Database Layer (MongoDB)
// Ye sub-schema Seller model ke 'device session tracking' operation se related hai — seller ke active browser devices, IP aur lastActiveAt store karta hai.
const sessionSchema = new mongoose.Schema(
  {
    sessionId: { type: String, required: true },
    device: { type: String, default: 'Web Browser' },
    ip: { type: String, default: '' },
    rememberMe: { type: Boolean, default: false },
    createdAt: { type: Date, default: Date.now },
    lastActiveAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

// @desc    Masked Seller Bank & Payout Sub-Schema
// @layer   Model / Sub-Schema
// @access  Database Layer (MongoDB)
// Ye sub-schema Seller model ke 'payout destination storage' operation se related hai — bank holder, masked account, IFSC aur UPI ID store karta hai.
const bankDetailsSchema = new mongoose.Schema(
  {
    accountHolderName: { type: String, trim: true, default: '' },
    bankName: { type: String, trim: true, default: '' },
    accountNumberMasked: { type: String, trim: true, default: '' },
    accountLast4: { type: String, trim: true, default: '' },
    ifscCode: { type: String, trim: true, uppercase: true, default: '' },
    upiId: { type: String, trim: true, default: '' },
  },
  { _id: false }
);

// @desc    Seller Business Location Sub-Schema
// @layer   Model / Sub-Schema
// @access  Database Layer (MongoDB)
// Ye sub-schema Seller model ke 'business address storage' operation se related hai — store ka street address, city, state aur pincode store karta hai.
const businessAddressSchema = new mongoose.Schema(
  {
    line1: { type: String, trim: true, default: '', maxlength: 240 },
    city: { type: String, trim: true, default: '', maxlength: 80 },
    state: { type: String, trim: true, default: '', maxlength: 80 },
    pincode: { type: String, trim: true, default: '', maxlength: 12 },
    country: { type: String, trim: true, default: 'India', maxlength: 60 },
  },
  { _id: false }
);

// @desc    Seller Submitted KYC Document Sub-Schema
// @layer   Model / Sub-Schema
// @access  Database Layer (MongoDB)
// Ye sub-schema Seller model ke 'KYC proof attachment' operation se related hai — uploaded verification docs ka type, last4 aur approval state store karta hai.
const businessDocumentSchema = new mongoose.Schema(
  {
    documentType: { type: String, trim: true, required: true, maxlength: 60 },
    documentLast4: { type: String, trim: true, default: '', maxlength: 10 },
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

// @desc    Seller Business Profile & Verification Schema
// @layer   Model / Schema
// @access  Database Layer (MongoDB)
// Ye schema Seller model ke 'seller storefront & KYC profile storage' operation se related hai — userId ke saath store profile, approval/verification status, payout aur preferences store karta hai.
const sellerSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
      index: true,
    },
    displayName: { type: String, trim: true, required: true, maxlength: 80 },
    storeName: { type: String, trim: true, default: '', maxlength: 120 },
    businessName: { type: String, trim: true, default: '', maxlength: 120 },
    businessEmail: { type: String, trim: true, lowercase: true, default: '', maxlength: 160 },
    businessPhone: { type: String, trim: true, default: '', maxlength: 20 },
    businessType: {
      type: String,
      enum: Object.values(SELLER_BUSINESS_TYPES),
      default: SELLER_BUSINESS_TYPES.INDIVIDUAL,
    },
    businessAddress: { type: businessAddressSchema, default: () => ({}) },
    businessDocuments: { type: [businessDocumentSchema], default: [] },
    about: { type: String, trim: true, default: '', maxlength: 1000 },
    phone: { type: String, trim: true, default: '', index: true },
    profileImage: { type: String, default: '' },
    address: { type: String, trim: true, default: '', maxlength: 240 },
    city: { type: String, trim: true, default: '', maxlength: 80 },
    state: { type: String, trim: true, default: '', maxlength: 80 },
    pincode: { type: String, trim: true, default: '', maxlength: 12 },
    emailVerified: { type: Boolean, default: false },
    phoneVerified: { type: Boolean, default: false },
    kycStatus: {
      type: String,
      enum: ['unverified', 'pending', 'verified', 'rejected'],
      default: 'unverified',
    },
    verificationStatus: {
      type: String,
      enum: Object.values(SELLER_VERIFICATION_STATUSES),
      default: SELLER_VERIFICATION_STATUSES.UNVERIFIED,
      index: true,
    },
    approvalStatus: {
      type: String,
      enum: Object.values(SELLER_APPROVAL_STATUSES),
      default: SELLER_APPROVAL_STATUSES.PENDING,
      index: true,
    },
    isActive: {
      type: Boolean,
      default: false,
      index: true,
    },
    submittedAt: { type: Date, default: Date.now },
    rejectionReason: { type: String, trim: true, default: '', maxlength: 500 },
    rejectedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    rejectedAt: { type: Date, default: null },
    approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    approvedAt: { type: Date, default: null },
    suspendedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    suspendedAt: { type: Date, default: null },
    resubmissionAllowed: { type: Boolean, default: true },
    kycDocumentType: { type: String, trim: true, default: '' },
    kycDocumentLast4: { type: String, trim: true, default: '' },
    kycSubmittedAt: { type: Date, default: null },
    gstNumber: { type: String, trim: true, uppercase: true, default: '' },
    businessVerified: { type: Boolean, default: false },
    isVerifiedSeller: { type: Boolean, default: false },
    riskScore: { type: Number, default: 0, min: 0, max: 100 },
    suspensionStatus: {
      type: String,
      enum: ['ACTIVE', 'SUSPENDED'],
      default: 'ACTIVE',
      index: true,
    },
    suspensionReason: { type: String, trim: true, default: '' },
    lastSeenAt: { type: Date, default: Date.now },
    termsAcceptedAt: { type: Date, default: null },
    memberSince: { type: Date, default: Date.now },
    ratingAverage: { type: Number, default: 0, min: 0, max: 5 },
    ratingCount: { type: Number, default: 0, min: 0 },
    bankDetails: { type: bankDetailsSchema, default: () => ({}) },
    emailPreferences: {
      enquiries: { type: Boolean, default: true },
      orderUpdates: { type: Boolean, default: true },
      listingAlerts: { type: Boolean, default: true },
      promotions: { type: Boolean, default: false },
    },
    notificationPreferences: {
      inApp: { type: Boolean, default: true },
      email: { type: Boolean, default: true },
      push: { type: Boolean, default: false },
      soundEnabled: { type: Boolean, default: true },
    },
    privacySettings: {
      showPhoneToBuyers: { type: Boolean, default: false },
      showCityOnly: { type: Boolean, default: true },
      showOnlineStatus: { type: Boolean, default: true },
    },
    quickReplies: {
      type: [{ label: { type: String, trim: true }, text: { type: String, trim: true } }],
      default: [
        { label: 'Still Available', text: 'Yes, this item is still available. Feel free to inspect or reserve it.' },
        { label: 'Pickup Location', text: 'Pickup is available at our main verified location. Let me know your preferred slot.' },
        { label: 'Open to Offer', text: 'Thanks for reaching out! You can submit your best price offer directly.' },
      ],
    },
    autoFaqEnabled: { type: Boolean, default: false },
    autoFaqMessage: {
      type: String,
      trim: true,
      default: 'Thanks for your enquiry! We usually reply within a few minutes. Yes, item availability is kept live on the listing.',
      maxlength: 600,
    },
    blockedUsers: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    activeSessions: { type: [sessionSchema], default: [] },
    emailOtpHash: { type: String, select: false, default: null },
    emailOtpExpiresAt: { type: Date, select: false, default: null },
    emailOtpLastSentAt: { type: Date, select: false, default: null },
    emailOtpAttempts: { type: Number, select: false, default: 0 },
    phoneOtpHash: { type: String, select: false, default: null },
    phoneOtpExpiresAt: { type: Date, select: false, default: null },
    phoneOtpLastSentAt: { type: Date, select: false, default: null },
    phoneOtpAttempts: { type: Number, select: false, default: 0 },
  },
  { timestamps: true }
);

// @desc    Sync Legacy & Structured Business Fields Hook
// @layer   Model / Mongoose Pre-Hook
// @access  Internal (Schema Synchronization)
// Ye hook Seller model ke 'business field & suspension sync' operation se related hai — storeName/businessName, phone/address mirror karta hai aur suspension status ke saath isActive sync rakhta hai.
sellerSchema.pre('validate', function syncBusinessFields(next) {
  if (!this.storeName && (this.businessName || this.displayName)) {
    this.storeName = this.businessName || this.displayName;
  }
  if (!this.businessName && this.storeName) {
    this.businessName = this.storeName;
  }
  if (!this.businessPhone && this.phone) {
    this.businessPhone = this.phone;
  } else if (!this.phone && this.businessPhone) {
    this.phone = this.businessPhone;
  }

  const addr = this.businessAddress || {};
  if (!addr.line1 && this.address) addr.line1 = this.address;
  if (!addr.city && this.city) addr.city = this.city;
  if (!addr.state && this.state) addr.state = this.state;
  if (!addr.pincode && this.pincode) addr.pincode = this.pincode;
  if (!addr.country) addr.country = 'India';
  this.businessAddress = addr;

  if (!this.address && addr.line1) this.address = addr.line1;
  if (!this.city && addr.city) this.city = addr.city;
  if (!this.state && addr.state) this.state = addr.state;
  if (!this.pincode && addr.pincode) this.pincode = addr.pincode;

  if (!this.submittedAt) {
    this.submittedAt = this.createdAt || new Date();
  }

  if (this.suspensionStatus === 'SUSPENDED') {
    this.approvalStatus = SELLER_APPROVAL_STATUSES.SUSPENDED;
    this.isActive = false;
  } else if (this.approvalStatus === SELLER_APPROVAL_STATUSES.SUSPENDED) {
    this.suspensionStatus = 'SUSPENDED';
    this.isActive = false;
  } else if (this.approvalStatus !== SELLER_APPROVAL_STATUSES.APPROVED) {
    this.isActive = false;
  }

  next();
});

// @desc    Build Public/API Safe Seller Profile DTO Method
// @layer   Model / Schema Instance Method
// @access  Internal (Serialization)
// Ye method Seller model ke 'safe profile formatting' operation se related hai — sensitive OTP fields hata kar linked User details ke saath clean seller profile object return karta hai.
sellerSchema.methods.toSafeProfile = function toSafeProfile(user) {
  const effectiveApproval =
    this.suspensionStatus === 'SUSPENDED'
      ? SELLER_APPROVAL_STATUSES.SUSPENDED
      : this.approvalStatus || SELLER_APPROVAL_STATUSES.PENDING;

  return {
    id: this._id,
    userId: this.userId,
    name: this.displayName || user?.name || '',
    email: user?.email || '',
    phone: this.phone || user?.phone || '',
    storeName: this.storeName || this.businessName || this.displayName || '',
    businessName: this.businessName,
    businessEmail: this.businessEmail || user?.email || '',
    businessPhone: this.businessPhone || this.phone || user?.phone || '',
    businessType: this.businessType || SELLER_BUSINESS_TYPES.INDIVIDUAL,
    businessAddress: this.businessAddress || {
      line1: this.address || '',
      city: this.city || user?.location?.city || '',
      state: this.state || user?.location?.state || '',
      pincode: this.pincode || user?.location?.pincode || '',
      country: 'India',
    },
    businessDocuments: (this.businessDocuments || []).map((doc) => ({
      _id: doc._id,
      documentType: doc.documentType,
      documentLast4: doc.documentLast4,
      mimeType: doc.mimeType,
      status: doc.status,
      uploadedAt: doc.uploadedAt,
    })),
    about: this.about,
    profileImage: this.profileImage || user?.profileImage || '',
    address: this.address,
    city: this.city || user?.location?.city || '',
    state: this.state || user?.location?.state || '',
    pincode: this.pincode || user?.location?.pincode || '',
    emailVerified: this.emailVerified,
    phoneVerified: this.phoneVerified,
    kycStatus: this.kycStatus,
    verificationStatus: this.verificationStatus || SELLER_VERIFICATION_STATUSES.UNVERIFIED,
    approvalStatus: effectiveApproval,
    isApproved:
      Boolean(this.isActive === true) &&
      this.suspensionStatus !== 'SUSPENDED' &&
      effectiveApproval === SELLER_APPROVAL_STATUSES.APPROVED,
    isActive: Boolean(this.isActive === true),
    submittedAt: this.submittedAt || this.createdAt,
    rejectionReason: this.rejectionReason || '',
    rejectedBy: this.rejectedBy || null,
    rejectedAt: this.rejectedAt || null,
    approvedBy: this.approvedBy || null,
    approvedAt: this.approvedAt || null,
    suspendedBy: this.suspendedBy || null,
    suspendedAt: this.suspendedAt || null,
    resubmissionAllowed: this.resubmissionAllowed !== false,
    kycDocumentType: this.kycDocumentType,
    kycDocumentLast4: this.kycDocumentLast4,
    memberSince: this.memberSince,
    ratingAverage: this.ratingAverage,
    ratingCount: this.ratingCount,
    bankDetails: this.bankDetails,
    emailPreferences: this.emailPreferences,
    notificationPreferences: this.notificationPreferences,
    privacySettings: this.privacySettings,
    quickReplies: this.quickReplies || [],
    autoFaqEnabled: Boolean(this.autoFaqEnabled),
    autoFaqMessage: this.autoFaqMessage || '',
    blockedUsers: this.blockedUsers,
    activeSessions: this.activeSessions,
    gstNumber: this.gstNumber || '',
    businessVerified: Boolean(this.businessVerified),
    isVerifiedSeller: Boolean(this.isVerifiedSeller),
    riskScore: this.riskScore || 0,
    suspensionStatus: this.suspensionStatus || 'ACTIVE',
    suspensionReason: this.suspensionReason || '',
    lastSeenAt: this.lastSeenAt,
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  };
};

export const Seller = mongoose.model('Seller', sellerSchema);
