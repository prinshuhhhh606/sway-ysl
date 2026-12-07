import mongoose from 'mongoose';

export const STAFF_ROLES = Object.freeze({
  OWNER: 'OWNER',
  MANAGER: 'MANAGER',
  LISTING_MANAGER: 'LISTING_MANAGER',
  SUPPORT_AGENT: 'SUPPORT_AGENT',
  ANALYST: 'ANALYST',
});

export const STAFF_PERMISSIONS = Object.freeze({
  MANAGE_LISTINGS: 'MANAGE_LISTINGS',
  MANAGE_OFFERS: 'MANAGE_OFFERS',
  MANAGE_LEADS: 'MANAGE_LEADS',
  MANAGE_CHAT: 'MANAGE_CHAT',
  MANAGE_ORDERS: 'MANAGE_ORDERS',
  MANAGE_FINANCE: 'MANAGE_FINANCE',
  MANAGE_PROMOTIONS: 'MANAGE_PROMOTIONS',
  VIEW_ANALYTICS: 'VIEW_ANALYTICS',
  MANAGE_STORE: 'MANAGE_STORE',
  MANAGE_STAFF: 'MANAGE_STAFF',
  MANAGE_SUPPORT: 'MANAGE_SUPPORT',
  USE_AI: 'USE_AI',
});

export const DEFAULT_ROLE_PERMISSIONS = Object.freeze({
  [STAFF_ROLES.OWNER]: Object.values(STAFF_PERMISSIONS),
  [STAFF_ROLES.MANAGER]: [
    STAFF_PERMISSIONS.MANAGE_LISTINGS,
    STAFF_PERMISSIONS.MANAGE_OFFERS,
    STAFF_PERMISSIONS.MANAGE_LEADS,
    STAFF_PERMISSIONS.MANAGE_CHAT,
    STAFF_PERMISSIONS.MANAGE_ORDERS,
    STAFF_PERMISSIONS.MANAGE_PROMOTIONS,
    STAFF_PERMISSIONS.VIEW_ANALYTICS,
    STAFF_PERMISSIONS.MANAGE_STORE,
    STAFF_PERMISSIONS.MANAGE_SUPPORT,
    STAFF_PERMISSIONS.USE_AI,
  ],
  [STAFF_ROLES.LISTING_MANAGER]: [
    STAFF_PERMISSIONS.MANAGE_LISTINGS,
    STAFF_PERMISSIONS.MANAGE_PROMOTIONS,
    STAFF_PERMISSIONS.USE_AI,
  ],
  [STAFF_ROLES.SUPPORT_AGENT]: [
    STAFF_PERMISSIONS.MANAGE_CHAT,
    STAFF_PERMISSIONS.MANAGE_LEADS,
    STAFF_PERMISSIONS.MANAGE_OFFERS,
    STAFF_PERMISSIONS.MANAGE_ORDERS,
    STAFF_PERMISSIONS.MANAGE_SUPPORT,
  ],
  [STAFF_ROLES.ANALYST]: [STAFF_PERMISSIONS.VIEW_ANALYTICS],
});

const sellerStaffSchema = new mongoose.Schema(
  {
    ownerUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    staffUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    email: { type: String, required: true, lowercase: true, trim: true },
    name: { type: String, required: true, trim: true },
    role: {
      type: String,
      enum: Object.values(STAFF_ROLES),
      default: STAFF_ROLES.SUPPORT_AGENT,
    },
    permissions: {
      type: [String],
      enum: Object.values(STAFF_PERMISSIONS),
      default: [],
    },
    assignedBranch: { type: String, trim: true, default: 'All Branches' },
    status: {
      type: String,
      enum: ['ACTIVE', 'SUSPENDED', 'REMOVED'],
      default: 'ACTIVE',
      index: true,
    },
    invitedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

sellerStaffSchema.index({ ownerUserId: 1, staffUserId: 1 }, { unique: true });

export const SellerStaff = mongoose.model('SellerStaff', sellerStaffSchema);
