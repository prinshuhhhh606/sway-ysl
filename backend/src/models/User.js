import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';

export const USER_ROLES = Object.freeze({
  USER: 'USER',
  ADMIN: 'ADMIN',
  SUPER_ADMIN: 'SUPER_ADMIN',
});

const locationSchema = new mongoose.Schema(
  {
    city: { type: String, trim: true, default: '' },
    state: { type: String, trim: true, default: '' },
    country: { type: String, trim: true, default: 'India' },
    pincode: { type: String, trim: true, default: '' },
  },
  { _id: false }
);

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Name is required'],
      trim: true,
      minlength: 2,
      maxlength: 80,
    },
    email: {
      type: String,
      required: [true, 'Email is required'],
      unique: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    phone: {
      type: String,
      trim: true,
      default: '',
    },
    password: {
      type: String,
      required: [true, 'Password is required'],
      minlength: 6,
      select: false,
    },
    role: {
      type: String,
      enum: Object.values(USER_ROLES),
      default: USER_ROLES.USER,
      index: true,
    },
    profileImage: {
      type: String,
      default: '',
    },
    location: {
      type: locationSchema,
      default: () => ({}),
    },
    isVerified: {
      type: Boolean,
      default: false,
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
    suspensionReason: {
      type: String,
      trim: true,
      default: '',
    },
    savedAddresses: {
      type: [
        {
          label: { type: String, trim: true, default: 'Home' },
          fullName: { type: String, trim: true, default: '' },
          line1: { type: String, trim: true, default: '' },
          city: { type: String, trim: true, default: '' },
          state: { type: String, trim: true, default: '' },
          pincode: { type: String, trim: true, default: '' },
          phone: { type: String, trim: true, default: '' },
          isDefault: { type: Boolean, default: false },
        },
      ],
      default: [],
    },
    preferredLocation: {
      city: { type: String, trim: true, default: 'Indore' },
      state: { type: String, trim: true, default: '' },
      pincode: { type: String, trim: true, default: '' },
      lat: { type: Number, default: null },
      lng: { type: Number, default: null },
      radiusKm: { type: Number, default: 25, min: 1, max: 500 },
    },
    notificationPreferences: {
      inApp: { type: Boolean, default: true },
      email: { type: Boolean, default: true },
      push: { type: Boolean, default: false },
      savedSearchAlerts: { type: Boolean, default: true },
      priceDropAlerts: { type: Boolean, default: true },
    },
    privacyPreferences: {
      showCityOnly: { type: Boolean, default: true },
      shareActivityForRecommendations: { type: Boolean, default: true },
    },
    blockedUsers: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    deletionRequestedAt: { type: Date, default: null },
    lastLoginAt: { type: Date, default: null },
    refreshTokenHash: {
      type: String,
      select: false,
      default: null,
    },
    resetPasswordTokenHash: {
      type: String,
      select: false,
      default: null,
    },
    resetPasswordExpiresAt: {
      type: Date,
      select: false,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

userSchema.pre('save', async function hashPassword(next) {
  if (!this.isModified('password')) return next();
  const salt = await bcrypt.genSalt(12);
  this.password = await bcrypt.hash(this.password, salt);
  next();
});

userSchema.methods.comparePassword = async function comparePassword(candidatePassword) {
  return bcrypt.compare(candidatePassword, this.password);
};

userSchema.methods.toPublicProfile = function toPublicProfile() {
  return {
    id: this._id,
    name: this.name,
    email: this.email,
    phone: this.phone,
    role: this.role,
    profileImage: this.profileImage,
    location: this.location,
    preferredLocation: this.preferredLocation,
    savedAddresses: this.savedAddresses || [],
    notificationPreferences: this.notificationPreferences,
    privacyPreferences: this.privacyPreferences,
    blockedUsers: this.blockedUsers || [],
    suspensionReason: this.suspensionReason || '',
    deletionRequestedAt: this.deletionRequestedAt || null,
    isVerified: this.isVerified,
    isActive: this.isActive,
    lastLoginAt: this.lastLoginAt || null,
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  };
};

export const User = mongoose.model('User', userSchema);
