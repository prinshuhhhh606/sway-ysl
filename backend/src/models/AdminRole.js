import mongoose from 'mongoose';

// @desc    Admin Permission Keys Constants
// @layer   Model / Constants
// @access  Internal (RBAC Catalog)
// Ye constants AdminRole model ke 'permission keys catalog' operation se related hai — platform ke saare granular admin permissions define karta hai.
export const ADMIN_PERMISSIONS = Object.freeze({
  MANAGE_USERS: 'MANAGE_USERS',
  MODERATE_LISTINGS: 'MODERATE_LISTINGS',
  MANAGE_CATEGORIES: 'MANAGE_CATEGORIES',
  MANAGE_REPORTS: 'MANAGE_REPORTS',
  MANAGE_FEATURED_ADS: 'MANAGE_FEATURED_ADS',
  MANAGE_SUPPORT: 'MANAGE_SUPPORT',
  VERIFY_SELLERS: 'VERIFY_SELLERS',
  MANAGE_ORDERS_REFUNDS: 'MANAGE_ORDERS_REFUNDS',
  MANAGE_DISPUTES: 'MANAGE_DISPUTES',
  MANAGE_CMS: 'MANAGE_CMS',
  MANAGE_FINANCE: 'MANAGE_FINANCE',
  MANAGE_DELIVERIES: 'MANAGE_DELIVERIES',
  VIEW_ANALYTICS: 'VIEW_ANALYTICS',
  VIEW_SECURITY: 'VIEW_SECURITY',
  READ_ONLY: 'READ_ONLY',
});

// @desc    Predefined Admin Role Permission Presets
// @layer   Model / Constants
// @access  Internal (RBAC Presets)
// Ye constants AdminRole model ke 'role presets mapping' operation se related hai — standard admin role templates ko default permissions list se map karta hai.
export const ADMIN_ROLE_PRESETS = Object.freeze({
  Admin: Object.values(ADMIN_PERMISSIONS).filter((p) => p !== 'READ_ONLY'),
  'Product Moderator': ['MODERATE_LISTINGS', 'MANAGE_CATEGORIES', 'MANAGE_FEATURED_ADS', 'MANAGE_REPORTS'],
  'Seller Verification Officer': ['VERIFY_SELLERS', 'MANAGE_USERS', 'MANAGE_REPORTS'],
  'Customer Support Agent': ['MANAGE_SUPPORT', 'MANAGE_DISPUTES', 'MANAGE_REPORTS'],
  'Finance Manager': ['MANAGE_FINANCE', 'MANAGE_ORDERS_REFUNDS', 'MANAGE_DELIVERIES', 'VIEW_ANALYTICS'],
  'Dispute Manager': ['MANAGE_DISPUTES', 'MANAGE_ORDERS_REFUNDS', 'MANAGE_REPORTS', 'MANAGE_SUPPORT'],
  'Content Manager': ['MANAGE_CMS', 'MANAGE_CATEGORIES', 'MANAGE_FEATURED_ADS'],
  'Read-only Analyst': ['READ_ONLY', 'VIEW_ANALYTICS'],
});

// @desc    Admin Role & Permission Assignment Schema
// @layer   Model / Schema
// @access  Database Layer (MongoDB)
// Ye schema AdminRole model ke 'role metadata & permissions storage' operation se related hai — custom admin roles aur unke allowed permissions store karta hai.
const adminRoleSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
      index: true,
    },
    roleTitle: {
      type: String,
      trim: true,
      default: 'Admin',
    },
    permissions: {
      type: [String],
      enum: Object.values(ADMIN_PERMISSIONS),
      default: [],
    },
    assignedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
  },
  {
    timestamps: true,
  }
);

export const AdminRole = mongoose.model('AdminRole', adminRoleSchema);
