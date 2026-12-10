import mongoose from 'mongoose';
import { STAFF_PERMISSIONS, STAFF_ROLES } from './SellerStaff.js';

// @desc    Seller Team Staff Invitation Token Schema
// @layer   Model / Schema
// @access  Database Layer (MongoDB)
// Ye schema SellerInvitation model ke 'storefront staff invite workflow' operation se related hai — seller owner dwara team member ko bheje gaye role invite token aur expiry store karta hai.
const sellerInvitationSchema = new mongoose.Schema(
  {
    ownerUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    email: { type: String, required: true, lowercase: true, trim: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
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
    tokenHash: { type: String, required: true, select: false, index: true },
    expiresAt: { type: Date, required: true },
    status: {
      type: String,
      enum: ['PENDING', 'ACCEPTED', 'REVOKED', 'EXPIRED'],
      default: 'PENDING',
      index: true,
    },
    invitedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    acceptedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

sellerInvitationSchema.index({ ownerUserId: 1, email: 1, status: 1 });

export const SellerInvitation = mongoose.model('SellerInvitation', sellerInvitationSchema);
