import mongoose from 'mongoose';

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
    businessName: { type: String, trim: true, default: '', maxlength: 120 },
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

sellerSchema.methods.toSafeProfile = function toSafeProfile(user) {
  return {
    id: this._id,
    userId: this.userId,
    name: this.displayName || user?.name || '',
    email: user?.email || '',
    phone: this.phone || user?.phone || '',
    businessName: this.businessName,
    about: this.about,
    profileImage: this.profileImage || user?.profileImage || '',
    address: this.address,
    city: this.city || user?.location?.city || '',
    state: this.state || user?.location?.state || '',
    pincode: this.pincode || user?.location?.pincode || '',
    emailVerified: this.emailVerified,
    phoneVerified: this.phoneVerified,
    kycStatus: this.kycStatus,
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
