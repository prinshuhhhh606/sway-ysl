import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';

// @desc    Unified Marketplace User Roles Enum
// @layer   Model / Constants
// @access  Internal (RBAC Core)
// Ye constants User model ke 'user role catalog' operation se related hai — BUYER, SELLER, ADMIN aur SUPER_ADMIN roles define karta hai.
export const USER_ROLES = Object.freeze({
  BUYER: 'BUYER',
  SELLER: 'SELLER',
  RIDER: 'RIDER',
  ADMIN: 'ADMIN',
  SUPER_ADMIN: 'SUPER_ADMIN',
});

export const ACTIVE_PANELS = Object.freeze({
  CUSTOMER: 'CUSTOMER',
  SELLER: 'SELLER',
});

// @desc    Seller Onboarding & Approval Statuses Enum
// @layer   Model / Constants
// @access  Internal (Unified Seller Lifecycle)
// Ye constants User model ke 'seller status enum' operation se related hai — NOT_APPLIED se lekar PENDING_VERIFICATION, APPROVED, REJECTED, SUSPENDED aur BLOCKED states define karta hai.
export const SELLER_STATUSES = Object.freeze({
  NOT_APPLIED: 'NOT_APPLIED',
  PENDING_VERIFICATION: 'PENDING_VERIFICATION',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  SUSPENDED: 'SUSPENDED',
  BLOCKED: 'BLOCKED',
});

// @desc    Delivery Partner / Rider Onboarding & Approval Statuses Enum
// @layer   Model / Constants
// @access  Internal (Unified Rider Lifecycle)
// Ye constants User model ke 'rider status enum' operation se related hai — Admin approval se pehle RIDER access lock rakhne ke liye states define karta hai.
export const RIDER_STATUSES = Object.freeze({
  NOT_APPLIED: 'NOT_APPLIED',
  PENDING: 'PENDING',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  SUSPENDED: 'SUSPENDED',
});

const ROLE_ORDER = [
  USER_ROLES.BUYER,
  USER_ROLES.RIDER,
  USER_ROLES.SELLER,
  USER_ROLES.ADMIN,
  USER_ROLES.SUPER_ADMIN,
];

const PRIVILEGE_ORDER = [
  USER_ROLES.SUPER_ADMIN,
  USER_ROLES.ADMIN,
  USER_ROLES.SELLER,
  USER_ROLES.RIDER,
  USER_ROLES.BUYER,
];

const VALID_ROLE_SET = new Set(Object.values(USER_ROLES));

// @desc    Map Legacy Single Role String To Unified Role Enum
// @layer   Model / Helper
// @access  Internal (Role Normalization)
// Ye helper User model ke 'legacy role mapping' operation se related hai — purane 'USER' role ko BUYER me convert aur valid unified role verify karta hai.
export function mapLegacyRole(role) {
  if (!role) return null;
  const upper = String(role).trim().toUpperCase();
  if (upper === 'USER') return USER_ROLES.BUYER;
  return VALID_ROLE_SET.has(upper) ? upper : null;
}

// @desc    Normalize Multi-Role Array With Buyer Fallback
// @layer   Model / Helper
// @access  Internal (Role Normalization)
// Ye helper User model ke 'roles array normalization' operation se related hai — roles input ya legacy role ko sanitize karke canonical order me deduplicate karta hai.
export function normalizeUserRoles(rolesInput, legacyRole) {
  const rawList = Array.isArray(rolesInput)
    ? rolesInput
    : rolesInput
      ? [rolesInput]
      : [];
  const collected = new Set();

  for (const entry of rawList) {
    const mapped = mapLegacyRole(entry);
    if (mapped) collected.add(mapped);
  }

  if (collected.size === 0 && legacyRole) {
    const mappedLegacy = mapLegacyRole(legacyRole);
    if (mappedLegacy) collected.add(mappedLegacy);
  }

  if (collected.size === 0) {
    collected.add(USER_ROLES.BUYER);
  }

  return ROLE_ORDER.filter((r) => collected.has(r));
}

// @desc    Resolve Highest-Privilege Primary Role
// @layer   Model / Helper
// @access  Internal (Role Priority)
// Ye helper User model ke 'primary role resolution' operation se related hai — SUPER_ADMIN > ADMIN > SELLER > BUYER priority order ke hisaab se primary role return karta hai.
export function getPrimaryRole(rolesInput, legacyRole) {
  const normalized = normalizeUserRoles(rolesInput, legacyRole);
  return PRIVILEGE_ORDER.find((r) => normalized.includes(r)) || USER_ROLES.BUYER;
}

// @desc    Resolve Validated Safe Active Dashboard Role
// @layer   Model / Security Helper
// @access  Internal (Dashboard Switching Guard)
// Ye helper User model ke 'safe activeRole resolution' operation se related hai — check karta hai ki user requested activeRole (especially SELLER jab APPROVED ho) switch karne ke liye authorized hai ya nahi.
export function resolveSafeActiveRole(
  rolesInput,
  requestedActiveRole,
  sellerStatus = SELLER_STATUSES.NOT_APPLIED,
  riderStatus = RIDER_STATUSES.APPROVED
) {
  const effective = normalizeUserRoles(rolesInput);
  if (effective.includes(USER_ROLES.SUPER_ADMIN) && requestedActiveRole === USER_ROLES.SUPER_ADMIN) {
    return USER_ROLES.SUPER_ADMIN;
  }
  if (effective.includes(USER_ROLES.ADMIN) && requestedActiveRole === USER_ROLES.ADMIN) {
    return USER_ROLES.ADMIN;
  }
  if (
    requestedActiveRole === USER_ROLES.SELLER &&
    effective.includes(USER_ROLES.SELLER) &&
    sellerStatus === SELLER_STATUSES.APPROVED
  ) {
    return USER_ROLES.SELLER;
  }
  if (
    requestedActiveRole === USER_ROLES.RIDER &&
    effective.includes(USER_ROLES.RIDER) &&
    riderStatus === RIDER_STATUSES.APPROVED
  ) {
    return USER_ROLES.RIDER;
  }
  if (requestedActiveRole === USER_ROLES.BUYER && effective.includes(USER_ROLES.BUYER)) {
    return USER_ROLES.BUYER;
  }
  if (effective.includes(USER_ROLES.SUPER_ADMIN)) return USER_ROLES.SUPER_ADMIN;
  if (effective.includes(USER_ROLES.ADMIN)) return USER_ROLES.ADMIN;
  if (effective.includes(USER_ROLES.BUYER)) return USER_ROLES.BUYER;
  if (effective.includes(USER_ROLES.RIDER) && riderStatus === RIDER_STATUSES.APPROVED) {
    return USER_ROLES.RIDER;
  }
  return USER_ROLES.BUYER;
}

// @desc    User Default Location Sub-Schema
// @layer   Model / Sub-Schema
// @access  Database Layer (MongoDB)
// Ye sub-schema User model ke 'city & pincode storage' operation se related hai — user ki primary city, state, country aur pincode store karta hai.
const locationSchema = new mongoose.Schema(
  {
    city: { type: String, trim: true, default: '' },
    state: { type: String, trim: true, default: '' },
    country: { type: String, trim: true, default: 'India' },
    pincode: { type: String, trim: true, default: '' },
  },
  { _id: false }
);

// @desc    Unified Marketplace User Account Schema
// @layer   Model / Schema
// @access  Database Layer (MongoDB)
// Ye schema User model ke 'unified Buyer/Seller/Admin account storage' operation se related hai — single account me roles array, activeRole, sellerStatus, saved addresses aur auth tokens store karta hai.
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
    roles: {
      type: [
        {
          type: String,
          enum: Object.values(USER_ROLES),
        },
      ],
      // @desc    Default Roles Array Factory
      // @layer   Model / Field Default
      // @access  Internal
      // Ye factory User model ke 'default BUYER role assignment' operation se related hai — naye user ke register par initial roles ['BUYER'] set karta hai.
      default: () => [USER_ROLES.BUYER],
      index: true,
    },
    role: {
      type: String,
      enum: [...Object.values(USER_ROLES), 'USER'],
      default: USER_ROLES.BUYER,
      index: true,
    },
    activeRole: {
      type: String,
      enum: Object.values(USER_ROLES),
      default: USER_ROLES.BUYER,
      index: true,
    },
    activePanel: {
      type: String,
      enum: Object.values(ACTIVE_PANELS),
      default: ACTIVE_PANELS.CUSTOMER,
      index: true,
    },
    sellerStatus: {
      type: String,
      enum: Object.values(SELLER_STATUSES),
      default: SELLER_STATUSES.NOT_APPLIED,
      index: true,
    },
    riderStatus: {
      type: String,
      enum: Object.values(RIDER_STATUSES),
      default: RIDER_STATUSES.NOT_APPLIED,
      index: true,
    },
    profileImage: {
      type: String,
      default: '',
    },
    location: {
      type: locationSchema,
      // @desc    Default Empty Location Factory
      // @layer   Model / Field Default
      // @access  Internal
      // Ye factory User model ke 'default location initialization' operation se related hai — location subdocument ke liye fresh object initialize karta hai.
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
    tokenVersion: {
      type: Number,
      default: 0,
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

// @desc    Hydrate Legacy Users On Document Load Hook
// @layer   Model / Mongoose Post-Init Hook
// @access  Internal (Backward Compatibility)
// Ye hook User model ke 'legacy user hydration' operation se related hai — DB se load hote waqt legacy role, missing BUYER role aur activeRole ko safely normalize karta hai.
userSchema.post('init', function hydrateLegacyRoles(doc) {
  if (!doc) return;
  if (!Array.isArray(doc.roles) || doc.roles.length === 0) {
    doc.roles = normalizeUserRoles([], doc.role);
  } else {
    doc.roles = normalizeUserRoles(doc.roles, doc.role);
  }
  if (doc.roles.includes(USER_ROLES.SELLER) && !doc.roles.includes(USER_ROLES.BUYER)) {
    doc.roles = normalizeUserRoles([...doc.roles, USER_ROLES.BUYER]);
  }
  doc.role = getPrimaryRole(doc.roles, doc.role);
  doc.sellerStatus = doc.sellerStatus || SELLER_STATUSES.NOT_APPLIED;
  doc.riderStatus = doc.riderStatus || RIDER_STATUSES.NOT_APPLIED;
  doc.activeRole = resolveSafeActiveRole(doc.roles, doc.activeRole, doc.sellerStatus, doc.riderStatus);
  doc.activePanel =
    doc.activePanel === ACTIVE_PANELS.SELLER ? ACTIVE_PANELS.SELLER : ACTIVE_PANELS.CUSTOMER;
});

// @desc    Synchronize Multi-Roles & Safe Active Role Hook
// @layer   Model / Mongoose Pre-Validate Hook
// @access  Internal (Role Consistency Guard)
// Ye hook User model ke 'roles & activeRole sync' operation se related hai — validation se pehle roles normalize karta hai aur ensure karta hai ki SELLER ke saath BUYER role hamesha rahe.
userSchema.pre('validate', function syncMultiRoles() {
  if (this.isNew && this.isModified('role') && !this.isModified('roles')) {
    this.roles = normalizeUserRoles([], this.role);
  } else {
    this.roles = normalizeUserRoles(this.roles, this.role);
  }
  if (this.roles.includes(USER_ROLES.SELLER) && !this.roles.includes(USER_ROLES.BUYER)) {
    this.roles = normalizeUserRoles([...this.roles, USER_ROLES.BUYER]);
  }
  this.role = getPrimaryRole(this.roles, this.role);
  this.sellerStatus = this.sellerStatus || SELLER_STATUSES.NOT_APPLIED;
  this.riderStatus = this.riderStatus || RIDER_STATUSES.NOT_APPLIED;
  this.activeRole = resolveSafeActiveRole(this.roles, this.activeRole, this.sellerStatus, this.riderStatus);
  this.activePanel =
    this.activePanel === ACTIVE_PANELS.SELLER ? ACTIVE_PANELS.SELLER : ACTIVE_PANELS.CUSTOMER;
});

// @desc    Hash Modified Password Before Save Hook
// @layer   Model / Mongoose Pre-Save Hook
// @access  Internal (Password Security)
// Ye hook User model ke 'bcrypt password hashing' operation se related hai — password field change hone par 12-round bcrypt salt se password hash karta hai.
userSchema.pre('save', async function hashPassword() {
  if (!this.isModified('password') || this._passwordPreHashed) return;
  const salt = await bcrypt.genSalt(12);
  this.password = await bcrypt.hash(this.password, salt);
});

// @desc    Verify Plaintext Candidate Password Against Hash
// @layer   Model / Schema Instance Method
// @access  Internal (Authentication)
// Ye method User model ke 'password comparison' operation se related hai — login/password change ke time plaintext password ko stored bcrypt hash se match karta hai.
userSchema.methods.comparePassword = async function comparePassword(candidatePassword) {
  return bcrypt.compare(candidatePassword, this.password);
};

// @desc    Get Normalized Effective Roles Array
// @layer   Model / Schema Instance Method
// @access  Internal (RBAC Helper)
// Ye method User model ke 'effective roles resolution' operation se related hai — user ke normalized BUYER/SELLER/ADMIN/SUPER_ADMIN roles return karta hai.
userSchema.methods.getEffectiveRoles = function getEffectiveRoles() {
  return normalizeUserRoles(this.roles, this.role);
};

// @desc    Check Single Role Membership
// @layer   Model / Schema Instance Method
// @access  Internal (RBAC Helper)
// Ye method User model ke 'single role check' operation se related hai — check karta hai ki user ke effective roles me targetRole maujood hai ya nahi.
userSchema.methods.hasRole = function hasRole(targetRole) {
  return this.getEffectiveRoles().includes(targetRole);
};

// @desc    Check Multiple Role Membership
// @layer   Model / Schema Instance Method
// @access  Internal (RBAC Helper)
// Ye method User model ke 'any role check' operation se related hai — verify karta hai ki user ke paas diye gaye roles me se kam se kam ek role hai ya nahi.
userSchema.methods.hasAnyRole = function hasAnyRole(...targetRoles) {
  const effective = this.getEffectiveRoles();
  return targetRoles.some((r) => effective.includes(r));
};

// @desc    Serialize Sanitized User Public/Session Profile
// @layer   Model / Schema Instance Method
// @access  Internal (API Serialization)
// Ye method User model ke 'safe profile DTO builder' operation se related hai — password aur token hashes hata kar normalized roles, activeRole aur sellerStatus return karta hai.
userSchema.methods.toPublicProfile = function toPublicProfile() {
  const effectiveRoles = this.getEffectiveRoles();
  const sellerStatus = this.sellerStatus || SELLER_STATUSES.NOT_APPLIED;
  const riderStatus = this.riderStatus || RIDER_STATUSES.NOT_APPLIED;
  const activeRole = resolveSafeActiveRole(effectiveRoles, this.activeRole, sellerStatus, riderStatus);
  return {
    id: this._id,
    name: this.name,
    email: this.email,
    phone: this.phone,
    roles: effectiveRoles,
    role: getPrimaryRole(effectiveRoles),
    activeRole,
    activePanel: this.activePanel || ACTIVE_PANELS.CUSTOMER,
    sellerStatus,
    riderStatus,
    hasStaffAccess: Boolean(this._hasStaffAccess),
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
