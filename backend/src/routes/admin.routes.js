import fs from 'node:fs';
import mongoose from 'mongoose';
import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../middleware/auth.middleware.js';
import { authorizeRoles } from '../middleware/role.middleware.js';
import { requireAdminPermission } from '../middleware/adminPermission.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { ADMIN_PERMISSIONS } from '../models/AdminRole.js';
import { Promotion } from '../models/Promotion.js';
import { SellerCoupon } from '../models/SellerCoupon.js';
import { CmsContent } from '../models/CmsContent.js';
import * as adminEnterpriseService from '../services/adminEnterprise.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { ApiError } from '../utils/ApiError.js';
import { ACTIVE_PANELS, SELLER_STATUSES, USER_ROLES, User } from '../models/User.js';
import {
  SELLER_APPROVAL_STATUSES,
  SELLER_VERIFICATION_STATUSES,
  Seller,
} from '../models/Seller.js';
import { SellerApplication } from '../models/SellerApplication.js';
import { SellerVerification } from '../models/SellerVerification.js';
import { SellerStore } from '../models/SellerStore.js';
import { SellerStaff } from '../models/SellerStaff.js';
import { SellerReview } from '../models/SellerReview.js';
import { Category } from '../models/Category.js';
import { PlatformConfig } from '../models/PlatformConfig.js';
import { Listing } from '../models/Listing.js';
import { Deal } from '../models/Deal.js';
import { Order, ORDER_STATUSES, PAYMENT_STATUSES } from '../models/Order.js';
import { Payment, PAYMENT_RECORD_STATUSES } from '../models/Payment.js';
import { DeliveryRequest } from '../models/DeliveryRequest.js';
import { Delivery, DELIVERY_STATUSES, DELIVERY_PAYMENT_STATUSES } from '../models/Delivery.js';
import { DeliveryBoy, RIDER_VERIFICATION_STATUSES } from '../models/DeliveryBoy.js';
import { DeliveryPricing } from '../models/DeliveryPricing.js';
import { Vehicle } from '../models/Vehicle.js';
import { Transaction, TRANSACTION_STATUSES, TRANSACTION_TYPES } from '../models/Transaction.js';
import { SupportTicket } from '../models/SupportTicket.js';
import { SupportMessage } from '../models/SupportMessage.js';
import { Conversation } from '../models/Conversation.js';
import { AuditLog } from '../models/AuditLog.js';
import { NOTIFICATION_TYPES } from '../models/Notification.js';
import { moderateListingSchema } from '../validators/listing.validator.js';
import * as listingService from '../services/listing.service.js';
import * as paymentService from '../services/payment.service.js';
import * as sellerService from '../services/seller.service.js';
import * as sellerSecurityService from '../services/sellerSecurity.service.js';
import * as deliveryService from '../services/delivery.service.js';
import * as deliveryPricingService from '../services/deliveryPricing.service.js';
import { recordAuditLog } from '../services/audit.service.js';
import { createNotification } from '../services/notification.service.js';
import { disconnectUserSockets } from '../socket/index.js';
import { ensureDefaultCatalog } from '../config/seedDefaults.js';
import { resolvePrivateUploadPath } from '../middleware/upload.middleware.js';
import { PRIVATE_UPLOAD_BUCKET, readUploadBufferFromGridFS } from '../utils/mediaStorage.js';

function escapeRegex(value = '') {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const router = Router();
// @desc    Enforce JWT authentication, Admin/SuperAdmin role, and load granular AdminRole permission matrix
// @layer   Router Middleware
// @access  Private (Admin / Super Admin)
// Ye middleware admin module ke sabhi endpoints par admin authentication aur permission scope load karta hai.
router.use(authenticate, authorizeRoles(USER_ROLES.ADMIN, USER_ROLES.SUPER_ADMIN), requireAdminPermission());

// @desc    Return logged-in Admin's resolved permission matrix and role metadata
// @route   GET /api/admin/permissions
// @access  Private (Admin / Super Admin)
// Ye route admin module ke 'getPermissions' operation se related hai — frontend sidebar aur action guards ke liye admin permissions return karta hai.
router.get(
  '/permissions',
  asyncHandler(async (req, res) => {
    res.status(200).json(new ApiResponse(200, req.adminRole, 'Admin permissions loaded'));
  })
);

// @desc    Fetch enterprise Admin KPI overview across users, sellers, listings, orders, and reports
// @route   GET /api/admin/analytics/overview
// @access  Private (Admin / Super Admin)
// Ye route adminEnterprise module ke 'getEnterpriseOverview' operation se related hai — admin panel ke analytics cards aur charts ka data compile karta hai.
router.get(
  '/analytics/overview',
  requireAdminPermission(
    ADMIN_PERMISSIONS.VIEW_ANALYTICS,
    ADMIN_PERMISSIONS.MANAGE_FINANCE,
    ADMIN_PERMISSIONS.MANAGE_ORDERS_REFUNDS,
    ADMIN_PERMISSIONS.READ_ONLY
  ),
  asyncHandler(async (req, res) => {
    const data = await adminEnterpriseService.getEnterpriseOverview(req.query);
    res.status(200).json(new ApiResponse(200, data, 'Enterprise analytics fetched'));
  })
);

// @desc    Export platform admin governance metrics report as CSV/Excel buffer
// @route   GET /api/admin/analytics/export
// @access  Private (Admin / Super Admin)
// Ye route adminEnterprise module ke 'exportEnterpriseReport' operation se related hai — downloadable CSV/spreadsheet report generate karta hai.
router.get(
  '/analytics/export',
  requireAdminPermission(
    ADMIN_PERMISSIONS.VIEW_ANALYTICS,
    ADMIN_PERMISSIONS.MANAGE_FINANCE,
    ADMIN_PERMISSIONS.MANAGE_ORDERS_REFUNDS
  ),
  asyncHandler(async (req, res) => {
    const { buffer, contentType, extension } = await adminEnterpriseService.exportEnterpriseReport(req.query);
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', `attachment; filename="swayysl-admin-report.${extension}"`);
    res.send(buffer);
  })
);

// @desc    Validation schema for updating featured promotion plan pricing and perks
// @layer   Validator Schema
// @access  Internal
// Ye schema boost plan ke title, price, durationDays, boostScore aur benefits validate karta hai.
const updatePlanSchema = z.object({
  body: z.object({
    title: z.string().trim().min(2).max(80).optional(),
    tagline: z.string().trim().max(240).optional(),
    durationDays: z.coerce.number().int().min(1).max(365).optional(),
    price: z.coerce.number().min(0).optional(),
    boostScore: z.coerce.number().int().min(1).max(200).optional(),
    benefits: z.array(z.string().trim().min(2)).optional(),
    badgeLabel: z.string().trim().max(40).optional(),
    isActive: z.boolean().optional(),
  }),
});

// @desc    Validation schema for updating support ticket lifecycle status and admin internal notes
// @layer   Validator Schema
// @access  Internal
// Ye schema admin dwara support ticket status update aur adminNotes validate karta hai.
const updateTicketSchema = z.object({
  body: z.object({
    status: z.enum(['OPEN', 'IN_PROGRESS', 'WAITING_FOR_SELLER', 'WAITING_FOR_CUSTOMER', 'RESOLVED', 'CLOSED']),
    adminNotes: z.string().trim().max(1000).optional(),
  }),
});

// @desc    Validation schema for comprehensive seller verification decisions and checklist
// @layer   Validator Schema
// @access  Internal
// Ye schema admin KYC decision, verification flags aur document checklist validate karta hai.
const verifySellerSchema = z.object({
  body: z.object({
    kycDecision: z
      .enum(['verify', 'reject', 'PENDING', 'UNDER_REVIEW', 'DOCUMENTS_REQUIRED', 'APPROVED', 'REJECTED', 'SUSPENDED', 'BLOCKED'])
      .optional(),
    isVerifiedSeller: z.boolean().optional(),
    businessVerified: z.boolean().optional(),
    reason: z.string().trim().max(400).optional().default(''),
    checklist: z
      .object({
        identityMatched: z.boolean().optional(),
        addressMatched: z.boolean().optional(),
        businessDocMatched: z.boolean().optional(),
        notes: z.string().trim().max(400).optional(),
      })
      .optional(),
  }),
});

// @desc    Validation schema for approving a seller onboarding application
// @layer   Validator Schema
// @access  Internal
// Ye schema seller approval ke saath optional verification badge aur checklist notes validate karta hai.
const approveSellerSchema = z.object({
  body: z
    .object({
      isVerifiedSeller: z.boolean().optional(),
      businessVerified: z.boolean().optional(),
      reason: z.string().trim().max(400).optional().default(''),
      checklist: z
        .object({
          identityMatched: z.boolean().optional(),
          addressMatched: z.boolean().optional(),
          businessDocMatched: z.boolean().optional(),
          notes: z.string().trim().max(400).optional(),
        })
        .optional(),
    })
    .optional()
    .default({}),
});

// @desc    Validation schema for rejecting a seller application with mandatory feedback reason
// @layer   Validator Schema
// @access  Internal
// Ye schema seller application reject karte waqt mandatory reason aur resubmissionAllowed flag validate karta hai.
const rejectSellerSchema = z.object({
  body: z.object({
    reason: z.string().trim().min(3, 'Rejection reason must be at least 3 characters').max(500),
    resubmissionAllowed: z.boolean().optional().default(true),
  }),
});

// @desc    Validation schema for requesting additional KYC info or clarifications from seller applicant
// @layer   Validator Schema
// @access  Internal
// Ye schema admin dwara seller se extra documents ya clarification maangte waqt mandatory instruction note validate karta hai.
const requestSellerInfoSchema = z.object({
  body: z.object({
    reason: z
      .string()
      .trim()
      .min(3, 'Please describe the additional information or document required')
      .max(500),
  }),
});

// @desc    Validation schema for suspending, blocking, or reviewing appeal of a seller account
// @layer   Validator Schema
// @access  Internal
// Ye schema seller suspend/block action aur suspension appeal decision payload validate karta hai.
const suspendSellerSchema = z.object({
  body: z
    .object({
      suspended: z.boolean().optional().default(true),
      blocked: z.boolean().optional().default(false),
      reason: z.string().trim().max(500).optional().default(''),
      appealDecision: z.enum(['APPROVED', 'REJECTED']).optional(),
      appealAdminNote: z.string().trim().max(500).optional().default(''),
    })
    .optional()
    .default({ suspended: true }),
});

// @desc    Validation schema for platform commission rate and automated moderation keywords
// @layer   Validator Schema
// @access  Internal
// Ye schema platform commissionRate, prohibitedKeywords aur AI usage limit validate karta hai.
const platformConfigSchema = z.object({
  body: z.object({
    commissionRate: z.coerce.number().min(0).max(0.5).optional(),
    prohibitedKeywords: z.array(z.string().trim().min(1).max(60)).optional(),
    autoModerationEnabled: z.boolean().optional(),
    aiDailyLimitPerSeller: z.coerce.number().int().min(1).max(1000).optional(),
  }),
});

// Listings Moderation
// @desc    Fetch product listings filtered for admin moderation queue
// @route   GET /api/admin/listings
// @access  Private (Admin: MODERATE_LISTINGS or READ_ONLY)
// Ye route admin module ke 'listListingsForAdmin' operation se related hai — PENDING_APPROVAL, FLAGGED ya saare listings admin review ke liye laata hai.
router.get(
  '/listings',
  requireAdminPermission(ADMIN_PERMISSIONS.MODERATE_LISTINGS, ADMIN_PERMISSIONS.READ_ONLY),
  asyncHandler(async (req, res) => {
    const items = await listingService.listListingsForAdmin(req.query);
    res.status(200).json(new ApiResponse(200, { items }, 'Moderation queue fetched'));
  })
);

// @desc    Approve, reject, block, or unapprove a marketplace listing with audit trail
// @route   PATCH /api/admin/listings/:id/moderate
// @access  Private (Admin: MODERATE_LISTINGS)
// Ye route admin module ke 'moderateListing' operation se related hai — listing ko ACTIVE/REJECTED/BLOCKED mark karke seller ko notify karta hai.
router.patch(
  '/listings/:id/moderate',
  requireAdminPermission(ADMIN_PERMISSIONS.MODERATE_LISTINGS),
  validate(moderateListingSchema),
  asyncHandler(async (req, res) => {
    const listing = await listingService.moderateListing(req.user, req.params.id, req.body);
    res.status(200).json(new ApiResponse(200, { listing }, 'Listing moderation updated'));
  })
);

// @desc    Look up a Seller record safely by either Seller._id or User._id
// @layer   Helper Function
// @access  Internal
// Ye helper function admin module ke 'resolveAdminSellerRecord' operation se related hai — Seller ID ya User ID dono se matching Seller profile resolve karta hai.
async function resolveAdminSellerRecord(idOrUserId) {
  if (!mongoose.Types.ObjectId.isValid(idOrUserId)) {
    throw new ApiError(400, 'Invalid seller identifier');
  }
  const seller = await Seller.findOne({
    $or: [{ _id: idOrUserId }, { userId: idOrUserId }],
  });
  if (!seller) {
    throw new ApiError(404, 'Seller not found');
  }
  return seller;
}

// @desc    Atomically synchronize Seller, User roles/sellerStatus, SellerVerification, listings, sockets, and application history on admin decision
// @layer   Helper Function
// @access  Internal
// Ye core helper admin dwara seller approve/reject/suspend/block karne par Seller, User roles array (BUYER retain), KYC verification, listings aur audit logs sync karta hai.
async function applySellerApprovalState({
  actor,
  idOrUserId,
  decision,
  reason = '',
  resubmissionAllowed,
  isVerifiedSeller,
  businessVerified,
  checklist,
}) {
  const seller = await resolveAdminSellerRecord(idOrUserId);
  const userId = seller.userId.toString();
  const ver = await sellerSecurityService.ensureSellerVerification(userId, seller);

  const dec = decision || 'APPROVED';
  const approved = ['verify', 'APPROVED', 'REACTIVATE'].includes(dec);
  const rejected = ['reject', 'REJECTED'].includes(dec);
  const blocked = dec === 'BLOCKED';
  const suspended = dec === 'SUSPENDED' || blocked;
  const docsReq = dec === 'DOCUMENTS_REQUIRED';
  const underReview = dec === 'UNDER_REVIEW';

  seller.kycStatus = approved ? 'verified' : rejected || suspended ? 'rejected' : 'pending';
  seller.verificationStatus = approved
    ? SELLER_VERIFICATION_STATUSES.VERIFIED
    : docsReq
      ? SELLER_VERIFICATION_STATUSES.DOCUMENTS_REQUIRED
      : underReview
        ? SELLER_VERIFICATION_STATUSES.UNDER_REVIEW
        : rejected || suspended
          ? SELLER_VERIFICATION_STATUSES.REJECTED
          : SELLER_VERIFICATION_STATUSES.PENDING;

  let nextUserSellerStatus = SELLER_STATUSES.PENDING_VERIFICATION;
  if (approved) {
    nextUserSellerStatus = SELLER_STATUSES.APPROVED;
    seller.approvalStatus = SELLER_APPROVAL_STATUSES.APPROVED;
    seller.isActive = true;
    seller.suspensionStatus = 'ACTIVE';
    seller.suspensionReason = '';
    seller.rejectionReason = '';
    seller.approvedBy = actor._id;
    seller.approvedAt = new Date();
    await User.updateOne(
      { _id: userId },
      {
        $addToSet: { roles: { $each: [USER_ROLES.BUYER, USER_ROLES.SELLER] } },
        $set: {
          sellerStatus: SELLER_STATUSES.APPROVED,
          ...(dec === 'REACTIVATE' ? { isActive: true, suspensionReason: '' } : {}),
        },
      }
    );
  } else if (suspended) {
    nextUserSellerStatus = blocked ? SELLER_STATUSES.BLOCKED : SELLER_STATUSES.SUSPENDED;
    seller.approvalStatus = SELLER_APPROVAL_STATUSES.SUSPENDED;
    seller.isActive = false;
    seller.suspensionStatus = 'SUSPENDED';
    seller.suspensionReason = reason || (blocked ? 'Blocked by Admin' : 'Suspended by Admin');
    seller.suspendedBy = actor._id;
    seller.suspendedAt = new Date();
    const userUpdateOp = {
      $set: {
        sellerStatus: nextUserSellerStatus,
        activeRole: USER_ROLES.BUYER,
        activePanel: ACTIVE_PANELS.CUSTOMER,
        ...(blocked
          ? {
              isActive: false,
              suspensionReason: seller.suspensionReason,
              refreshTokenHash: null,
            }
          : {}),
      },
      ...(blocked ? { $inc: { tokenVersion: 1 } } : {}),
    };
    await User.updateOne({ _id: userId }, userUpdateOp);
    await Listing.updateMany(
      { sellerId: seller.userId, status: 'ACTIVE' },
      {
        $set: { status: 'INACTIVE' },
        $push: {
          statusHistory: {
            status: 'INACTIVE',
            actorId: actor._id,
            actorRole: actor.role === 'SUPER_ADMIN' ? 'SUPER_ADMIN' : 'ADMIN',
            reason: reason || 'Seller account suspended',
          },
        },
      }
    );
  } else if (rejected) {
    nextUserSellerStatus = SELLER_STATUSES.REJECTED;
    seller.approvalStatus = SELLER_APPROVAL_STATUSES.REJECTED;
    seller.isActive = false;
    seller.rejectionReason = reason || 'Seller application rejected';
    seller.rejectedBy = actor._id;
    seller.rejectedAt = new Date();
    if (resubmissionAllowed !== undefined) {
      seller.resubmissionAllowed = Boolean(resubmissionAllowed);
    }
    await User.updateOne(
      { _id: userId },
      {
        $set: {
          sellerStatus: SELLER_STATUSES.REJECTED,
          activeRole: USER_ROLES.BUYER,
          activePanel: ACTIVE_PANELS.CUSTOMER,
        },
      }
    );
    await Listing.updateMany(
      { sellerId: seller.userId, status: 'ACTIVE' },
      {
        $set: { status: 'INACTIVE' },
        $push: {
          statusHistory: {
            status: 'INACTIVE',
            actorId: actor._id,
            actorRole: actor.role === 'SUPER_ADMIN' ? 'SUPER_ADMIN' : 'ADMIN',
            reason: reason || 'Seller application rejected',
          },
        },
      }
    );
  } else {
    nextUserSellerStatus = SELLER_STATUSES.PENDING_VERIFICATION;
    seller.approvalStatus =
      underReview || docsReq ? SELLER_APPROVAL_STATUSES.UNDER_REVIEW : SELLER_APPROVAL_STATUSES.PENDING;
    seller.isActive = false;
    await User.updateOne(
      { _id: userId },
      { $set: { sellerStatus: SELLER_STATUSES.PENDING_VERIFICATION } }
    );
  }

  seller.isVerifiedSeller = isVerifiedSeller !== undefined ? isVerifiedSeller : approved;
  seller.businessVerified = businessVerified !== undefined ? businessVerified : seller.businessVerified;

  if (Array.isArray(seller.businessDocuments) && seller.businessDocuments.length > 0) {
    const nextDocStatus = approved ? 'VERIFIED' : rejected || suspended ? 'REJECTED' : 'PENDING';
    seller.businessDocuments = seller.businessDocuments.map((doc) => ({
      ...(doc.toObject?.() || doc),
      status: nextDocStatus,
    }));
  }

  await seller.save();

  ver.kycStatus = approved ? 'verified' : rejected || suspended ? 'rejected' : dec;
  ver.businessVerified = seller.businessVerified;
  ver.suspensionStatus = seller.suspensionStatus;
  ver.suspensionReason = seller.suspensionReason || '';
  ver.kycRejectionReason =
    approved ? '' : reason || (docsReq ? 'Additional documents required' : 'Document review update');
  ver.verificationBadge = seller.businessVerified
    ? 'VERIFIED_BUSINESS'
    : seller.isVerifiedSeller
      ? 'VERIFIED_SELLER'
      : 'NONE';
  if (checklist) {
    ver.verificationChecklist = {
      ...ver.verificationChecklist?.toObject?.(),
      ...checklist,
    };
  }
  ver.reviewedBy = actor._id;
  ver.reviewedAt = new Date();
  await ver.save();

  if (suspended) {
    disconnectUserSockets(userId, 'SELLER_SUSPENDED');
  }

  await recordAuditLog({
    actorId: actor._id,
    actorRole: actor.role,
    action: approved
      ? dec === 'REACTIVATE'
        ? 'REACTIVATE_SELLER'
        : 'APPROVE_SELLER'
      : rejected
        ? 'REJECT_SELLER'
        : suspended
          ? 'SUSPEND_SELLER'
          : 'UPDATE_SELLER_KYC',
    entityType: 'Seller',
    entityId: seller._id,
    metadata: {
      targetUserId: userId,
      decision: dec,
      approvalStatus: seller.approvalStatus,
      kycStatus: ver.kycStatus,
      reason,
    },
  });

  await createNotification({
    userId,
    type: NOTIFICATION_TYPES.VERIFICATION_UPDATED,
    title: approved
      ? 'Seller account approved!'
      : docsReq
        ? 'Additional information required for seller application'
        : blocked
          ? 'Account & seller access blocked'
          : `Seller status updated: ${seller.approvalStatus}`,
    body: approved
      ? 'Your seller account is approved. Start selling! Switch to Seller Dashboard anytime.'
      : docsReq
        ? reason || 'Admin requested additional verification documents before approval.'
        : `Status: ${seller.approvalStatus}. ${seller.rejectionReason || seller.suspensionReason || ver.kycRejectionReason}`.trim(),
    link: approved ? '/seller' : '/become-seller',
  });

  const targetUserDoc = await User.findById(userId);
  if (targetUserDoc) {
    await sellerService.syncSellerApplicationFromSeller({
      user: targetUserDoc,
      seller,
      sellerType: seller.businessType || 'INDIVIDUAL',
      status: nextUserSellerStatus,
      reason: approved ? '' : seller.rejectionReason || seller.suspensionReason || reason || '',
      note: approved
        ? 'Seller application approved by Admin'
        : blocked
          ? 'Seller account blocked by Admin'
          : suspended
            ? 'Seller account suspended by Admin'
            : rejected
              ? 'Seller application rejected by Admin'
              : docsReq
                ? `Additional info requested: ${reason || 'Clarification required'}`
                : `Verification updated: ${dec}`,
      actorId: actor._id,
    });
  }

  const populated = await Seller.findById(seller._id)
    .populate('userId', 'name email isActive roles role activeRole sellerStatus')
    .populate('approvedBy', 'name email')
    .populate('rejectedBy', 'name email')
    .populate('suspendedBy', 'name email');

  return { seller: populated || seller, verification: ver };
}

// Seller Management, Approval, Verification, Suspension & Appeals
// @desc    Shared handler listing seller accounts and Become a Seller applications with KYC & store metadata
// @layer   Route Handler
// @access  Private (Admin: VERIFY_SELLERS / MANAGE_USERS / READ_ONLY)
// Ye handler admin panel ke liye sellers aur unki Become a Seller applications (documents + history + verification badge) search aur list karta hai.
const listSellersOrApplicationsHandler = asyncHandler(async (req, res) => {
  const statusFilter = String(req.query.status || 'ALL').trim().toUpperCase();
  const q = String(req.query.q || '').trim();
  const fromDate = req.query.fromDate;
  const toDate = req.query.toDate;
  const query = {};
  if (statusFilter && statusFilter !== 'ALL') {
    if (statusFilter === 'DOCUMENTS_REQUIRED') {
      query.verificationStatus = SELLER_VERIFICATION_STATUSES.DOCUMENTS_REQUIRED;
    } else if (statusFilter === 'BLOCKED') {
      const blockedUsers = await User.find({ sellerStatus: SELLER_STATUSES.BLOCKED }).select('_id');
      query.userId = { $in: blockedUsers.map((u) => u._id) };
    } else {
      query.approvalStatus =
        statusFilter === 'PENDING_VERIFICATION' ? SELLER_APPROVAL_STATUSES.PENDING : statusFilter;
    }
  }
  const andConditions = [];
  if (q) {
    const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    andConditions.push({
      $or: [
        { displayName: rx },
        { storeName: rx },
        { businessName: rx },
        { businessEmail: rx },
        { phone: rx },
        { city: rx },
      ],
    });
  }
  if (fromDate || toDate) {
    const range = {};
    if (fromDate) {
      const start = new Date(String(fromDate));
      if (!Number.isNaN(start.getTime())) {
        start.setUTCHours(0, 0, 0, 0);
        range.$gte = start;
      }
    }
    if (toDate) {
      const end = new Date(String(toDate));
      if (!Number.isNaN(end.getTime())) {
        end.setUTCHours(23, 59, 59, 999);
        range.$lte = end;
      }
    }
    if (Object.keys(range).length > 0) {
      andConditions.push({
        $or: [{ submittedAt: range }, { createdAt: range }],
      });
    }
  }
  if (andConditions.length > 0) {
    query.$and = andConditions;
  }

  const [sellers, verifications, stores, applications] = await Promise.all([
    Seller.find(query)
      .sort({ createdAt: -1 })
      .limit(120)
      .populate('userId', 'name email isActive roles role activeRole sellerStatus')
      .populate('approvedBy', 'name email')
      .populate('rejectedBy', 'name email')
      .populate('suspendedBy', 'name email'),
    SellerVerification.find(),
    SellerStore.find().select('userId username storeName isFeaturedStore followersCount'),
    SellerApplication.find()
      .populate('reviewedBy', 'name email')
      .populate('history.actorId', 'name email'),
  ]);
  const verMap = new Map(verifications.map((v) => [v.userId.toString(), v]));
  const storeMap = new Map(stores.map((s) => [s.userId.toString(), s]));
  const appMap = new Map(applications.map((a) => [a.user.toString(), a]));

  const items = sellers.map((s) => {
    const uid = s.userId?._id?.toString() || s.userId?.toString();
    return {
      ...s.toObject(),
      verification: verMap.get(uid) || null,
      store: storeMap.get(uid) || null,
      application: appMap.get(uid) || null,
    };
  });

  res.status(200).json(new ApiResponse(200, { sellers: items, applications: items }, 'Sellers fetched'));
});

// @desc    List all seller accounts and onboarding applications with filters
// @route   GET /api/admin/sellers
// @access  Private (Admin: VERIFY_SELLERS / MANAGE_USERS / READ_ONLY)
// Ye route admin module ke 'listSellers' operation se related hai — seller management directory list karta hai.
router.get(
  '/sellers',
  requireAdminPermission(
    ADMIN_PERMISSIONS.VERIFY_SELLERS,
    ADMIN_PERMISSIONS.MANAGE_USERS,
    ADMIN_PERMISSIONS.READ_ONLY
  ),
  listSellersOrApplicationsHandler
);

// @desc    List submitted Become a Seller applications with review history and documents
// @route   GET /api/admin/seller-applications
// @access  Private (Admin: VERIFY_SELLERS / MANAGE_USERS / READ_ONLY)
// Ye route admin module ke 'listSellerApplications' operation se related hai — customer seller verification applications list karta hai.
router.get(
  '/seller-applications',
  requireAdminPermission(
    ADMIN_PERMISSIONS.VERIFY_SELLERS,
    ADMIN_PERMISSIONS.MANAGE_USERS,
    ADMIN_PERMISSIONS.READ_ONLY
  ),
  listSellersOrApplicationsHandler
);

// @desc    Fetch detailed profile, KYC verification docs, store info, and application history of one seller
// @route   GET /api/admin/sellers/:id
// @access  Private (Admin: VERIFY_SELLERS / MANAGE_USERS / READ_ONLY)
// Ye route admin module ke 'getSellerDetail' operation se related hai — single seller application, metrics aur KYC documents load karta hai.
router.get(
  '/sellers/:id',
  requireAdminPermission(
    ADMIN_PERMISSIONS.VERIFY_SELLERS,
    ADMIN_PERMISSIONS.MANAGE_USERS,
    ADMIN_PERMISSIONS.READ_ONLY
  ),
  asyncHandler(async (req, res) => {
    const seller = await resolveAdminSellerRecord(req.params.id);
    const uid = seller.userId.toString();

    const [populated, ver, store, application, listingsCount, ordersCount] = await Promise.all([
      Seller.findById(seller._id)
        .populate('userId', 'name email phone isActive isVerified roles role activeRole sellerStatus createdAt')
        .populate('approvedBy', 'name email')
        .populate('rejectedBy', 'name email')
        .populate('suspendedBy', 'name email'),
      sellerSecurityService.ensureSellerVerification(uid, seller),
      SellerStore.findOne({ userId: uid }).select('username storeName isFeaturedStore followersCount'),
      SellerApplication.findOne({ user: uid })
        .populate('reviewedBy', 'name email')
        .populate('history.actorId', 'name email'),
      Listing.countDocuments({ sellerId: uid }),
      Order.countDocuments({ sellerId: uid }),
    ]);

    res.status(200).json(
      new ApiResponse(
        200,
        {
          seller: {
            ...(populated?.toObject?.() || seller.toObject()),
            verification: ver || null,
            store: store || null,
            application: application || null,
            metrics: { listingsCount, ordersCount },
          },
        },
        'Seller application details fetched'
      )
    );
  })
);

// @desc    Approve seller application, grant SELLER role alongside BUYER, and enable Seller Dashboard access
// @route   PATCH /api/admin/sellers/:id/approve
// @access  Private (Admin: VERIFY_SELLERS / MANAGE_USERS)
// Ye route admin module ke 'approveSeller' operation se related hai — seller approve karke user.roles mein SELLER add karta hai (BUYER role preserve rakhkar).
router.patch(
  '/sellers/:id/approve',
  requireAdminPermission(ADMIN_PERMISSIONS.VERIFY_SELLERS, ADMIN_PERMISSIONS.MANAGE_USERS),
  validate(approveSellerSchema),
  asyncHandler(async (req, res) => {
    const result = await applySellerApprovalState({
      actor: req.user,
      idOrUserId: req.params.id,
      decision: 'APPROVED',
      reason: req.body?.reason,
      isVerifiedSeller: req.body?.isVerifiedSeller ?? true,
      businessVerified: req.body?.businessVerified,
      checklist: req.body?.checklist,
    });
    res.status(200).json(new ApiResponse(200, result, 'Seller approved and activated'));
  })
);

// @desc    Reject pending seller application with documented reason and pause active listings
// @route   PATCH /api/admin/sellers/:id/reject
// @access  Private (Admin: VERIFY_SELLERS / MANAGE_USERS)
// Ye route admin module ke 'rejectSeller' operation se related hai — reason ke saath seller application REJECTED mark karke notification bhejta hai.
router.patch(
  '/sellers/:id/reject',
  requireAdminPermission(ADMIN_PERMISSIONS.VERIFY_SELLERS, ADMIN_PERMISSIONS.MANAGE_USERS),
  validate(rejectSellerSchema),
  asyncHandler(async (req, res) => {
    const result = await applySellerApprovalState({
      actor: req.user,
      idOrUserId: req.params.id,
      decision: 'REJECTED',
      reason: req.body.reason,
      resubmissionAllowed: req.body.resubmissionAllowed,
      isVerifiedSeller: false,
    });
    res.status(200).json(new ApiResponse(200, result, 'Seller application rejected'));
  })
);

// @desc    Request additional KYC documents or clarifications from a pending seller applicant
// @route   PATCH /api/admin/sellers/:id/request-info
// @access  Private (Admin: VERIFY_SELLERS / MANAGE_USERS)
// Ye route admin ko pending seller applicant se extra KYC proof ya clarification maangne aur notification bhejne deta hai.
router.patch(
  '/sellers/:id/request-info',
  requireAdminPermission(ADMIN_PERMISSIONS.VERIFY_SELLERS, ADMIN_PERMISSIONS.MANAGE_USERS),
  validate(requestSellerInfoSchema),
  asyncHandler(async (req, res) => {
    const result = await applySellerApprovalState({
      actor: req.user,
      idOrUserId: req.params.id,
      decision: 'DOCUMENTS_REQUIRED',
      reason: req.body.reason,
      isVerifiedSeller: false,
    });
    res.status(200).json(new ApiResponse(200, result, 'Additional information requested from applicant'));
  })
);

// @desc    Reactivate a previously suspended or rejected seller account back to APPROVED
// @route   PATCH /api/admin/sellers/:id/reactivate
// @access  Private (Admin: VERIFY_SELLERS / MANAGE_USERS)
// Ye route admin module ke 'reactivateSeller' operation se related hai — suspended seller ka account aur Seller Dashboard access restore karta hai.
router.patch(
  '/sellers/:id/reactivate',
  requireAdminPermission(ADMIN_PERMISSIONS.VERIFY_SELLERS, ADMIN_PERMISSIONS.MANAGE_USERS),
  asyncHandler(async (req, res) => {
    const result = await applySellerApprovalState({
      actor: req.user,
      idOrUserId: req.params.id,
      decision: 'REACTIVATE',
      reason: req.body?.reason || '',
      isVerifiedSeller: true,
    });
    res.status(200).json(new ApiResponse(200, result, 'Seller account reactivated'));
  })
);

// @desc    Shared handler for /verify and /approval seller verification decision endpoints
// @layer   Route Handler
// @access  Private (Admin: VERIFY_SELLERS / MANAGE_USERS)
// Ye handler admin KYC verification checklist aur decision apply karke updated seller status return karta hai.
const handleVerifyOrApproveSeller = asyncHandler(async (req, res) => {
  const result = await applySellerApprovalState({
    actor: req.user,
    idOrUserId: req.params.userId,
    decision: req.body.kycDecision || 'APPROVED',
    reason: req.body.reason,
    isVerifiedSeller: req.body.isVerifiedSeller,
    businessVerified: req.body.businessVerified,
    checklist: req.body.checklist,
  });
  res.status(200).json(new ApiResponse(200, result, 'Seller verification updated'));
});

// @desc    Apply KYC verification decision to a seller account
// @route   PATCH /api/admin/sellers/:userId/verify
// @access  Private (Admin: VERIFY_SELLERS / MANAGE_USERS)
// Ye route admin module ke 'verifySeller' operation se related hai — seller KYC status verify ya update karta hai.
router.patch(
  '/sellers/:userId/verify',
  requireAdminPermission(ADMIN_PERMISSIONS.VERIFY_SELLERS, ADMIN_PERMISSIONS.MANAGE_USERS),
  validate(verifySellerSchema),
  handleVerifyOrApproveSeller
);

// @desc    Update seller approval status alias endpoint
// @route   PATCH /api/admin/sellers/:userId/approval
// @access  Private (Admin: VERIFY_SELLERS / MANAGE_USERS)
// Ye route '/verify' ka alias hai jo seller approval decision update karta hai.
router.patch(
  '/sellers/:userId/approval',
  requireAdminPermission(ADMIN_PERMISSIONS.VERIFY_SELLERS, ADMIN_PERMISSIONS.MANAGE_USERS),
  validate(verifySellerSchema),
  handleVerifyOrApproveSeller
);

// @desc    Suspend, block, or adjudicate suspension appeal for a seller account
// @route   PATCH /api/admin/sellers/:userId/suspend
// @access  Private (Admin: VERIFY_SELLERS / MANAGE_USERS)
// Ye route admin module ke 'suspendSeller' operation se related hai — seller ko suspend/block karta hai, live sockets disconnect karta hai ya appeal decision lagata hai.
router.patch(
  '/sellers/:userId/suspend',
  requireAdminPermission(ADMIN_PERMISSIONS.VERIFY_SELLERS, ADMIN_PERMISSIONS.MANAGE_USERS),
  validate(suspendSellerSchema),
  asyncHandler(async (req, res) => {
    const { suspended = true, blocked = false, reason = '', appealDecision, appealAdminNote } = req.body || {};
    const seller = await resolveAdminSellerRecord(req.params.userId);
    const userId = seller.userId.toString();
    const ver = await sellerSecurityService.ensureSellerVerification(userId, seller);

    if (appealDecision) {
      ver.appealStatus = appealDecision;
      ver.appealAdminNote = appealAdminNote || '';
      if (appealDecision === 'APPROVED') {
        const reactivated = await applySellerApprovalState({
          actor: req.user,
          idOrUserId: seller._id.toString(),
          decision: 'REACTIVATE',
          isVerifiedSeller: seller.isVerifiedSeller || seller.kycStatus === 'verified',
        });
        return res
          .status(200)
          .json(new ApiResponse(200, reactivated, 'Seller appeal approved & reactivated'));
      }
      await ver.save();
    }

    const result = suspended || blocked
      ? await applySellerApprovalState({
          actor: req.user,
          idOrUserId: seller._id.toString(),
          decision: blocked ? 'BLOCKED' : 'SUSPENDED',
          reason: reason || (blocked ? 'Blocked by Admin' : 'Policy violation under review'),
        })
      : await applySellerApprovalState({
          actor: req.user,
          idOrUserId: seller._id.toString(),
          decision: seller.approvedAt || seller.kycStatus === 'verified' ? 'REACTIVATE' : 'PENDING',
          isVerifiedSeller: seller.isVerifiedSeller,
        });

    res.status(200).json(new ApiResponse(200, result, 'Seller account status updated'));
  })
);

// @desc    Stream a seller's confidential KYC identity/business verification document for admin compliance audit
// @route   GET /api/admin/sellers/:userId/kyc-document
// @access  Private (Admin: VERIFY_SELLERS / MANAGE_USERS)
// Ye route admin module ke 'viewSellerKycDocument' operation se related hai — private KYC doc read karke audit log mein access record karta hai.
router.get(
  '/sellers/:userId/kyc-document',
  requireAdminPermission(ADMIN_PERMISSIONS.VERIFY_SELLERS, ADMIN_PERMISSIONS.MANAGE_USERS),
  asyncHandler(async (req, res) => {
    const seller = await resolveAdminSellerRecord(req.params.userId);
    const targetUserId = seller.userId.toString();
    const { buffer, mimeType } = await sellerSecurityService.readRestrictedKycDocument(
      req.user,
      targetUserId
    );
    await recordAuditLog({
      actorId: req.user._id,
      actorRole: req.user.role,
      action: 'ADMIN_VIEW_KYC_DOCUMENT',
      entityType: 'SellerVerification',
      entityId: targetUserId,
      metadata: { reason: 'Admin KYC compliance review' },
    });
    res.setHeader('Content-Type', mimeType);
    res.setHeader('Cache-Control', 'no-store');
    res.send(buffer);
  })
);

// @desc    Mark or unmark a seller storefront as a Featured Store on marketplace homepage
// @route   PATCH /api/admin/stores/:userId/featured
// @access  Private (Admin: MANAGE_FEATURED_ADS / VERIFY_SELLERS)
// Ye route admin module ke 'toggleFeaturedStore' operation se related hai — seller store par isFeaturedStore badge toggle karta hai.
router.patch(
  '/stores/:userId/featured',
  requireAdminPermission(ADMIN_PERMISSIONS.MANAGE_FEATURED_ADS, ADMIN_PERMISSIONS.VERIFY_SELLERS),
  asyncHandler(async (req, res) => {
    const store = await SellerStore.findOneAndUpdate(
      { userId: req.params.userId },
      { $set: { isFeaturedStore: Boolean(req.body?.isFeaturedStore) } },
      { returnDocument: 'after' }
    );
    if (!store) throw new ApiError(404, 'Seller store not found');
    res.status(200).json(new ApiResponse(200, { store }, 'Featured store status updated'));
  })
);

// Categories, Subcategories & Platform Config (Commission + Prohibited Keywords)
// @desc    List all product categories including disabled ones for admin management
// @route   GET /api/admin/categories
// @access  Private (Admin)
// Ye route admin module ke 'getCategories' operation se related hai — marketplace ke saare active aur inactive categories fetch karta hai.
router.get(
  '/categories',
  requireAdminPermission(
    ADMIN_PERMISSIONS.MANAGE_CATEGORIES,
    ADMIN_PERMISSIONS.MODERATE_LISTINGS,
    ADMIN_PERMISSIONS.READ_ONLY
  ),
  asyncHandler(async (_req, res) => {
    await ensureDefaultCatalog();
    const categories = await Category.find().sort({ sortOrder: 1 });
    res.status(200).json(new ApiResponse(200, { categories }, 'Admin categories fetched'));
  })
);

// @desc    Update category name, subcategories list, active toggle, or moderation policy note
// @route   PUT /api/admin/categories/:id
// @access  Private (Admin: MANAGE_CATEGORIES)
// Ye route admin module ke 'updateCategory' operation se related hai — category ke subcategories, active state aur policy rules update karta hai.
router.put(
  '/categories/:id',
  requireAdminPermission(ADMIN_PERMISSIONS.MANAGE_CATEGORIES),
  asyncHandler(async (req, res) => {
    const category = await Category.findByIdAndUpdate(
      req.params.id,
      {
        $set: {
          ...(req.body.name ? { name: req.body.name } : {}),
          ...(Array.isArray(req.body.subcategories) ? { subcategories: req.body.subcategories } : {}),
          ...(req.body.isActive !== undefined ? { isActive: Boolean(req.body.isActive) } : {}),
          ...(req.body.policyNote !== undefined ? { policyNote: req.body.policyNote } : {}),
        },
      },
      { returnDocument: 'after' }
    );
    if (!category) throw new ApiError(404, 'Category not found');
    res.status(200).json(new ApiResponse(200, { category }, 'Category updated'));
  })
);

// @desc    Fetch global platform commission & auto-moderation configuration
// @route   GET /api/admin/platform-config
// @access  Private (Admin)
// Ye route admin module ke 'getPlatformConfig' operation se related hai — global commission rate aur moderation keywords config load karta hai.
router.get(
  '/platform-config',
  asyncHandler(async (_req, res) => {
    await ensureDefaultCatalog();
    const config = await PlatformConfig.findOne({ key: 'GLOBAL' });
    res.status(200).json(new ApiResponse(200, { config }, 'Platform config fetched'));
  })
);

// @desc    Update platform commission rate, prohibited keywords, and auto-moderation toggles
// @route   PUT /api/admin/platform-config
// @access  Private (Admin: MANAGE_USERS / MANAGE_CMS)
// Ye route admin module ke 'updatePlatformConfig' operation se related hai — commission rate aur auto-moderation rules update karke audit log banata hai.
router.put(
  '/platform-config',
  requireAdminPermission(ADMIN_PERMISSIONS.MANAGE_USERS),
  validate(platformConfigSchema),
  asyncHandler(async (req, res) => {
    const config = await PlatformConfig.findOneAndUpdate(
      { key: 'GLOBAL' },
      { $set: req.body },
      { upsert: true, returnDocument: 'after' }
    );
    await recordAuditLog({
      actorId: req.user._id,
      actorRole: req.user.role,
      action: 'UPDATE_PLATFORM_CONFIG',
      entityType: 'PlatformConfig',
      entityId: config._id,
      metadata: req.body,
    });
    res.status(200).json(new ApiResponse(200, { config }, 'Platform settings updated'));
  })
);

// Promotion Plans
// @desc    List all promotion boost plans including inactive plans for admin configuration
// @route   GET /api/admin/promotion-plans
// @access  Private (Admin)
// Ye route admin module ke 'listPromotionPlans' operation se related hai — admin edit ke liye saare listing boost plans list karta hai.
router.get(
  '/promotion-plans',
  requireAdminPermission(ADMIN_PERMISSIONS.MANAGE_FEATURED_ADS, ADMIN_PERMISSIONS.READ_ONLY),
  asyncHandler(async (_req, res) => {
    const plans = await paymentService.listPromotionPlans(true);
    res.status(200).json(new ApiResponse(200, { plans }, 'Admin promotion plans fetched'));
  })
);

// @desc    Modify pricing, boost duration, score, or active status of a promotion plan
// @route   PUT /api/admin/promotion-plans/:planKey
// @access  Private (Admin: MANAGE_FEATURED_ADS)
// Ye route admin module ke 'updatePromotionPlan' operation se related hai — specific promotion boost plan ki keemat aur duration update karta hai.
router.put(
  '/promotion-plans/:planKey',
  requireAdminPermission(ADMIN_PERMISSIONS.MANAGE_FEATURED_ADS),
  validate(updatePlanSchema),
  asyncHandler(async (req, res) => {
    const plan = await paymentService.updatePromotionPlanByAdmin(
      req.user,
      req.params.planKey,
      req.body
    );
    res.status(200).json(new ApiResponse(200, { plan }, 'Promotion plan updated'));
  })
);

// Finance, Payout Approvals, Refunds & Transactions Monitoring
// @desc    Fetch recent platform transactions, pending seller payout requests, and latest orders
// @route   GET /api/admin/finance
// @access  Private (Admin: MANAGE_ORDERS_REFUNDS / MANAGE_FINANCE / VIEW_ANALYTICS / READ_ONLY)
// Ye route admin module ke 'getFinanceOverview' operation se related hai — financial transactions, pending payouts aur recent orders list karta hai.
router.get(
  '/finance',
  requireAdminPermission(ADMIN_PERMISSIONS.MANAGE_ORDERS_REFUNDS, ADMIN_PERMISSIONS.MANAGE_FINANCE, ADMIN_PERMISSIONS.VIEW_ANALYTICS, ADMIN_PERMISSIONS.READ_ONLY),
  asyncHandler(async (_req, res) => {
    const [transactions, pendingPayouts, orders, payments, agg] = await Promise.all([
      Transaction.find().sort({ createdAt: -1 }).limit(60).populate('sellerId', 'name email'),
      Transaction.find({ type: TRANSACTION_TYPES.PAYOUT, status: TRANSACTION_STATUSES.PENDING })
        .sort({ createdAt: -1 })
        .populate('sellerId', 'name email'),
      Order.find().sort({ createdAt: -1 }).limit(40).populate('sellerId', 'name').populate('buyerId', 'name'),
      Payment.find()
        .sort({ createdAt: -1 })
        .limit(60)
        .populate('orderId', 'orderNumber status deliveryMethod totalAmount')
        .populate('listingId', 'title price images')
        .populate('buyerId', 'name email')
        .populate('sellerId', 'name email'),
      Payment.aggregate([
        {
          $group: {
            _id: '$status',
            count: { $sum: 1 },
            amount: { $sum: '$amount' },
          },
        },
      ]),
    ]);
    const stats = {
      totalSuccessfulPayments: 0,
      pendingPayments: 0,
      failedPayments: 0,
      refundedPayments: 0,
      totalTransactionAmount: 0,
    };
    for (const row of agg) {
      if (row._id === PAYMENT_RECORD_STATUSES.SUCCESS) {
        stats.totalSuccessfulPayments = row.count;
        stats.totalTransactionAmount = row.amount;
      } else if ([PAYMENT_RECORD_STATUSES.CREATED, PAYMENT_RECORD_STATUSES.PENDING].includes(row._id)) {
        stats.pendingPayments += row.count;
      } else if (row._id === PAYMENT_RECORD_STATUSES.FAILED) {
        stats.failedPayments += row.count;
      } else if (row._id === PAYMENT_RECORD_STATUSES.REFUNDED) {
        stats.refundedPayments += row.count;
      }
    }
    res.status(200).json(
      new ApiResponse(
        200,
        { transactions, pendingPayouts, orders, payments, paymentSummary: stats },
        'Finance overview fetched'
      )
    );
  })
);

// @desc    List customer delivery requests across all 4 methods for admin oversight
// @route   GET /api/admin/delivery-requests
// @access  Private (Admin: MANAGE_DELIVERIES / MANAGE_ORDERS_REFUNDS / READ_ONLY)
// Ye route admin panel mein customer delivery requests (SWAYYSL, Seller Delivery, Self Pickup, Mutual) monitor karta hai.
router.get(
  '/delivery-requests',
  requireAdminPermission(
    ADMIN_PERMISSIONS.MANAGE_DELIVERIES,
    ADMIN_PERMISSIONS.MANAGE_ORDERS_REFUNDS,
    ADMIN_PERMISSIONS.VIEW_ANALYTICS,
    ADMIN_PERMISSIONS.READ_ONLY
  ),
  asyncHandler(async (req, res) => {
    const filter = {};
    if (req.query.method && req.query.method !== 'ALL') {
      filter.deliveryMethod = String(req.query.method).toUpperCase();
    }
    if (req.query.status && req.query.status !== 'ALL') {
      filter.deliveryStatus = String(req.query.status).toUpperCase();
    }
    const deliveryRequests = await DeliveryRequest.find(filter)
      .sort({ createdAt: -1 })
      .limit(80)
      .populate('orderId', 'orderNumber status paymentStatus totalAmount')
      .populate('listingId', 'title price images')
      .populate('buyerId', 'name email')
      .populate('sellerId', 'name email')
      .populate('assignedDeliveryPartnerId', 'fullName phone vehicleType registrationNumber');
    res.status(200).json(new ApiResponse(200, { deliveryRequests }, 'Delivery requests fetched'));
  })
);

// @desc    List marketplace online orders with optional status & paymentStatus filters for admin oversight
// @route   GET /api/admin/orders
// @access  Private (Admin: MANAGE_ORDERS_REFUNDS / MANAGE_FINANCE / VIEW_ANALYTICS / READ_ONLY)
// Ye route admin module ke 'getAdminOrders' operation se related hai — online checkout orders ko payment aur delivery status ke hisaab se monitor karta hai.
router.get(
  '/orders',
  requireAdminPermission(
    ADMIN_PERMISSIONS.MANAGE_ORDERS_REFUNDS,
    ADMIN_PERMISSIONS.MANAGE_FINANCE,
    ADMIN_PERMISSIONS.VIEW_ANALYTICS,
    ADMIN_PERMISSIONS.READ_ONLY
  ),
  asyncHandler(async (req, res) => {
    const filter = {};
    if (req.query.status && req.query.status !== 'ALL') {
      filter.status = String(req.query.status).trim().toUpperCase();
    }
    if (req.query.paymentStatus && req.query.paymentStatus !== 'ALL') {
      filter.paymentStatus = String(req.query.paymentStatus).trim().toUpperCase();
    }
    const orders = await Order.find(filter)
      .sort({ createdAt: -1 })
      .limit(80)
      .populate('listingId', 'title price images category status')
      .populate('buyerId', 'name email')
      .populate('sellerId', 'name email');
    res.status(200).json(new ApiResponse(200, { orders }, 'Marketplace orders fetched'));
  })
);

// @desc    List direct offline buyer-seller deals and dual-confirmation states for admin monitoring
// @route   GET /api/admin/deals
// @access  Private (Admin: VERIFY_SELLERS / MANAGE_ORDERS_REFUNDS / MANAGE_DISPUTES / VIEW_ANALYTICS / READ_ONLY)
// Ye route admin module ke 'getAdminDeals' operation se related hai — offline direct deals aur unki completion history oversee karta hai.
router.get(
  '/deals',
  requireAdminPermission(
    ADMIN_PERMISSIONS.VERIFY_SELLERS,
    ADMIN_PERMISSIONS.MANAGE_ORDERS_REFUNDS,
    ADMIN_PERMISSIONS.MANAGE_DISPUTES,
    ADMIN_PERMISSIONS.VIEW_ANALYTICS,
    ADMIN_PERMISSIONS.READ_ONLY
  ),
  asyncHandler(async (req, res) => {
    const filter = {};
    if (req.query.status && req.query.status !== 'ALL') {
      filter.completionStatus = String(req.query.status).trim().toUpperCase();
    }
    const deals = await Deal.find(filter)
      .sort({ createdAt: -1 })
      .limit(80)
      .populate('listingId', 'title price status location.city')
      .populate('buyerId', 'name email')
      .populate('sellerId', 'name email');
    res.status(200).json(new ApiResponse(200, { deals }, 'Direct deals overview fetched'));
  })
);

// @desc    Fetch recent platform admin/system audit activity timeline
// @route   GET /api/admin/activity
// @access  Private (Admin: VIEW_ANALYTICS / VIEW_SECURITY / MANAGE_USERS / READ_ONLY)
// Ye route admin module ke 'getAdminActivityFeed' operation se related hai — platform ke recent governance actions aur audit logs feed karta hai.
router.get(
  '/activity',
  requireAdminPermission(
    ADMIN_PERMISSIONS.VIEW_ANALYTICS,
    ADMIN_PERMISSIONS.VIEW_SECURITY,
    ADMIN_PERMISSIONS.MANAGE_USERS,
    ADMIN_PERMISSIONS.READ_ONLY
  ),
  asyncHandler(async (_req, res) => {
    const activities = await AuditLog.find()
      .sort({ createdAt: -1 })
      .limit(80)
      .populate('actorId', 'name email role roles');
    res.status(200).json(new ApiResponse(200, { activities }, 'Admin activity feed fetched'));
  })
);

// @desc    Approve or reject a pending seller payout withdrawal request
// @route   PATCH /api/admin/payouts/:transactionId
// @access  Private (Admin: MANAGE_FINANCE / MANAGE_ORDERS_REFUNDS)
// Ye route admin module ke 'decideSellerPayout' operation se related hai — pending payout settle ya reject karke audit log aur seller alert bhejta hai.
router.patch(
  '/payouts/:transactionId',
  requireAdminPermission(ADMIN_PERMISSIONS.MANAGE_FINANCE, ADMIN_PERMISSIONS.MANAGE_ORDERS_REFUNDS),
  asyncHandler(async (req, res) => {
    const decision = req.body.decision === 'REJECT' ? TRANSACTION_STATUSES.FAILED : TRANSACTION_STATUSES.COMPLETED;
    const tx = await Transaction.findOneAndUpdate(
      { _id: req.params.transactionId, type: TRANSACTION_TYPES.PAYOUT, status: TRANSACTION_STATUSES.PENDING },
      { $set: { status: decision } },
      { returnDocument: 'after' }
    );
    if (!tx) throw new ApiError(404, 'Pending payout transaction not found or already processed');

    await recordAuditLog({
      actorId: req.user._id,
      actorRole: req.user.role,
      action: 'ADMIN_PAYOUT_DECISION',
      entityType: 'Transaction',
      entityId: tx._id,
      metadata: { decision, sellerId: tx.sellerId, amount: Math.abs(tx.netAmount) },
    });

    await createNotification({
      userId: tx.sellerId,
      type: NOTIFICATION_TYPES.PAYOUT_UPDATED,
      title: `Payout ${decision === 'COMPLETED' ? 'approved & settled' : 'rejected'}`,
      body: `Payout ${tx.reference} for ₹${Math.abs(tx.netAmount).toLocaleString('en-IN')} is ${decision}.`,
      link: '/seller/payments',
    });

    res.status(200).json(new ApiResponse(200, { transaction: tx }, 'Payout status updated'));
  })
);

const refundOrderSchema = z.object({
  body: z.object({
    reason: z.string().trim().max(500).optional().default(''),
    amount: z.coerce.number().positive().optional(),
  }),
});

// @desc    Initiate an administrative full or partial Razorpay refund
// @route   POST /api/admin/orders/:orderId/refund
// @access  Private (Admin: MANAGE_ORDERS_REFUNDS / MANAGE_FINANCE)
router.post(
  '/orders/:orderId/refund',
  requireAdminPermission(ADMIN_PERMISSIONS.MANAGE_ORDERS_REFUNDS, ADMIN_PERMISSIONS.MANAGE_FINANCE),
  validate(refundOrderSchema),
  asyncHandler(async (req, res) => {
    const order = await Order.findById(req.params.orderId);
    if (!order) throw new ApiError(404, 'Order not found');
    if (order.status === ORDER_STATUSES.REFUNDED || order.paymentStatus === PAYMENT_STATUSES.REFUNDED) {
      throw new ApiError(409, 'This order has already been refunded');
    }
    if (order.paymentStatus === PAYMENT_STATUSES.REFUND_PENDING) {
      throw new ApiError(409, 'A refund is already pending for this order');
    }

    const wasPaid = [
      PAYMENT_STATUSES.PAID,
      PAYMENT_STATUSES.CAPTURED,
      PAYMENT_STATUSES.PARTIALLY_REFUNDED,
    ].includes(order.paymentStatus);

    let refundResult = null;
    if (wasPaid) {
      refundResult = await paymentService.initiateOrderRefund(order._id, {
        amount: req.body.amount,
        reason: req.body.reason || 'Refund initiated by Admin',
      });
    } else {
      order.status = ORDER_STATUSES.CANCELLED;
      order.paymentStatus = PAYMENT_STATUSES.FAILED;
      order.statusHistory.push({
        status: ORDER_STATUSES.CANCELLED,
        note: req.body.reason || 'Unpaid order cancelled by Admin',
        actorId: req.user._id,
        updatedAt: new Date(),
      });
      await order.save();
      await Transaction.updateOne(
        { orderId: order._id, type: TRANSACTION_TYPES.ORDER_PAYMENT },
        { $set: { status: TRANSACTION_STATUSES.FAILED } }
      );
    }

    await recordAuditLog({
      actorId: req.user._id,
      actorRole: req.user.role,
      action: 'ADMIN_REFUND_ORDER',
      entityType: 'Order',
      entityId: order._id,
      metadata: {
        orderNumber: order.orderNumber,
        wasPaid,
        amount: refundResult?.refund?.grossAmount || order.totalAmount,
        reason: req.body.reason || '',
      },
    });

    await Promise.all([
      createNotification({
        userId: order.buyerId,
        type: NOTIFICATION_TYPES.NEW_ORDER,
        title: `Order ${order.orderNumber} ${wasPaid ? 'refund initiated' : 'cancelled'}`,
        body: req.body.reason || 'Order status updated by SWAYYSL Admin team.',
        link: '/buyer?tab=orders',
      }),
      createNotification({
        userId: order.sellerId,
        type: NOTIFICATION_TYPES.NEW_ORDER,
        title: `Order ${order.orderNumber} refund initiated`,
        body: req.body.reason || 'Refund adjustment recorded by Admin team.',
        link: '/seller/orders',
      }),
    ]);

    res.status(200).json(
      new ApiResponse(
        200,
        { order: refundResult?.order || order, refund: refundResult?.refund || null },
        wasPaid ? 'Razorpay refund initiated' : 'Unpaid order cancelled'
      )
    );
  })
);

// Reported Content, Reviews Moderation, Fraud & AI Usage Monitoring, Staff Oversight
// @desc    Aggregate Trust & Safety queue: reported ads/stores/chats, flagged reviews, high-risk sellers, AI logs & staff count
// @route   GET /api/admin/monitoring
// @access  Private (Admin)
// Ye route admin module ke 'getMonitoringOverview' operation se related hai — fraud signals, flagged reviews/chats aur AI usage monitoring data ikattha karta hai.
router.get(
  '/monitoring',
  requireAdminPermission(
    ADMIN_PERMISSIONS.MANAGE_REPORTS,
    ADMIN_PERMISSIONS.MANAGE_SUPPORT,
    ADMIN_PERMISSIONS.VIEW_SECURITY,
    ADMIN_PERMISSIONS.READ_ONLY
  ),
  asyncHandler(async (_req, res) => {
    const [
      reportedListings,
      reportedStores,
      flaggedReviews,
      reportedConversations,
      highRiskSellers,
      aiUsageLogs,
      staffCount,
      staffMembers,
    ] = await Promise.all([
      Listing.find({ $or: [{ reportCount: { $gt: 0 } }, { 'prohibitedFlags.0': { $exists: true } }] })
        .sort({ reportCount: -1 })
        .limit(30)
        .populate('sellerId', 'name email'),
      SellerStore.find({ 'reports.0': { $exists: true } })
        .sort({ updatedAt: -1 })
        .limit(20),
      SellerReview.find({ moderationStatus: 'FLAGGED' })
        .sort({ updatedAt: -1 })
        .limit(30)
        .populate('buyerId', 'name')
        .populate('sellerId', 'name'),
      Conversation.find({ $or: [{ 'reports.0': { $exists: true } }, { suspiciousFlagged: true }] })
        .sort({ updatedAt: -1 })
        .limit(20),
      Seller.find({ riskScore: { $gte: 10 } }).sort({ riskScore: -1 }).limit(20),
      AuditLog.find({ action: 'AI_USAGE' }).sort({ createdAt: -1 }).limit(40),
      SellerStaff.countDocuments({ status: 'ACTIVE' }),
      SellerStaff.find({ status: 'ACTIVE' })
        .sort({ createdAt: -1 })
        .limit(30)
        .populate('ownerUserId', 'name email')
        .populate('staffUserId', 'name email'),
    ]);

    res.status(200).json(
      new ApiResponse(
        200,
        {
          reportedListings,
          reportedStores,
          flaggedReviews,
          reportedConversations,
          highRiskSellers,
          aiUsageLogs,
          staffOverview: { activeStaffCount: staffCount, members: staffMembers },
        },
        'Trust, safety and AI monitoring fetched'
      )
    );
  })
);

// @desc    Moderate a flagged buyer review to VISIBLE, FLAGGED, or HIDDEN
// @route   PATCH /api/admin/reviews/:id/moderate
// @access  Private (Admin: MANAGE_REPORTS / MODERATE_LISTINGS)
// Ye route admin module ke 'moderateReview' operation se related hai — flagged seller review ko approve/visible ya hide mark karta hai.
router.patch(
  '/reviews/:id/moderate',
  requireAdminPermission(ADMIN_PERMISSIONS.MANAGE_REPORTS, ADMIN_PERMISSIONS.MODERATE_LISTINGS),
  asyncHandler(async (req, res) => {
    const status = ['VISIBLE', 'FLAGGED', 'HIDDEN'].includes(req.body.moderationStatus)
      ? req.body.moderationStatus
      : 'VISIBLE';
    const review = await SellerReview.findByIdAndUpdate(
      req.params.id,
      { $set: { moderationStatus: status, moderatedBy: req.user._id } },
      { returnDocument: 'after' }
    );
    if (!review) throw new ApiError(404, 'Review not found');
    res.status(200).json(new ApiResponse(200, { review }, 'Review moderation updated'));
  })
);

// Platform Notification Broadcast
// @desc    Broadcast a platform-wide announcement notification to all active sellers
// @route   POST /api/admin/notifications/broadcast
// @access  Private (Admin: MANAGE_USERS / MANAGE_SUPPORT)
// Ye route admin module ke 'broadcastNotification' operation se related hai — saare non-suspended sellers ko announcement alert bhejta hai.
router.post(
  '/notifications/broadcast',
  requireAdminPermission(ADMIN_PERMISSIONS.MANAGE_USERS, ADMIN_PERMISSIONS.MANAGE_SUPPORT),
  asyncHandler(async (req, res) => {
    const { title, body, link = '/seller/notifications' } = req.body;
    if (!title || !body) throw new ApiError(400, 'Notification title and message required');
    const sellers = await Seller.find({ suspensionStatus: { $ne: 'SUSPENDED' } }).select('userId');
    await Promise.all(
      sellers.map((s) =>
        createNotification({
          userId: s.userId,
          type: NOTIFICATION_TYPES.PLATFORM_ANNOUNCEMENT,
          category: 'SYSTEM',
          title,
          body,
          link,
        })
      )
    );
    res.status(201).json(
      new ApiResponse(201, { recipientCount: sellers.length }, 'Announcement broadcast sent')
    );
  })
);

// Support & Dispute Tickets
// @desc    List all platform support and dispute tickets for admin resolution desk
// @route   GET /api/admin/support-tickets
// @access  Private (Admin)
// Ye route admin module ke 'getSupportTickets' operation se related hai — customer aur seller support/dispute tickets list karta hai.
router.get(
  '/support-tickets',
  requireAdminPermission(
    ADMIN_PERMISSIONS.MANAGE_SUPPORT,
    ADMIN_PERMISSIONS.MANAGE_DISPUTES,
    ADMIN_PERMISSIONS.MANAGE_REPORTS,
    ADMIN_PERMISSIONS.READ_ONLY
  ),
  asyncHandler(async (_req, res) => {
    const tickets = await SupportTicket.find()
      .sort({ createdAt: -1 })
      .limit(80)
      .populate('userId', 'name email');
    res.status(200).json(new ApiResponse(200, { tickets }, 'Support tickets fetched'));
  })
);

// @desc    Fetch single support ticket and full message timeline for admin view
// @route   GET /api/admin/support-tickets/:id
// @access  Private (Admin)
// Ye route admin module ke 'getSupportTicketById' operation se related hai — ticket details aur chronological conversation messages load karta hai.
router.get(
  '/support-tickets/:id',
  requireAdminPermission(
    ADMIN_PERMISSIONS.MANAGE_SUPPORT,
    ADMIN_PERMISSIONS.MANAGE_DISPUTES,
    ADMIN_PERMISSIONS.MANAGE_REPORTS,
    ADMIN_PERMISSIONS.READ_ONLY
  ),
  asyncHandler(async (req, res) => {
    const ticket = await SupportTicket.findById(req.params.id).populate('userId', 'name email');
    if (!ticket) throw new ApiError(404, 'Support ticket not found');
    const messages = await SupportMessage.find({ ticketId: ticket._id })
      .sort({ createdAt: 1 })
      .populate('senderId', 'name role');
    res.status(200).json(new ApiResponse(200, { ticket, messages }, 'Ticket thread fetched'));
  })
);

// @desc    Post official admin reply onto a support ticket and notify ticket owner
// @route   POST /api/admin/support-tickets/:id/reply
// @access  Private (Admin: MANAGE_SUPPORT / MANAGE_DISPUTES)
// Ye route admin module ke 'replySupportTicket' operation se related hai — admin reply post karke requester ko notification bhejta hai.
router.post(
  '/support-tickets/:id/reply',
  requireAdminPermission(ADMIN_PERMISSIONS.MANAGE_SUPPORT, ADMIN_PERMISSIONS.MANAGE_DISPUTES),
  asyncHandler(async (req, res) => {
    const ticket = await SupportTicket.findById(req.params.id);
    if (!ticket) throw new ApiError(404, 'Support ticket not found');
    const msg = await SupportMessage.create({
      ticketId: ticket._id,
      senderId: req.user._id,
      senderRole: req.user.role,
      body: req.body.body,
    });
    if (req.body.status) {
      ticket.status = req.body.status;
    } else if (ticket.status === 'OPEN') {
      ticket.status = 'WAITING_FOR_SELLER';
    }
    await ticket.save();
    await createNotification({
      userId: ticket.userId,
      type: NOTIFICATION_TYPES.ACCOUNT_UPDATE,
      title: `Support reply on ${ticket.ticketNumber}`,
      body: String(req.body.body || '').slice(0, 120),
      link: '/seller/support',
    });
    res.status(201).json(new ApiResponse(201, { ticket, message: msg }, 'Admin reply posted'));
  })
);

// @desc    Update support ticket status and admin resolution notes
// @route   PATCH /api/admin/support-tickets/:id
// @access  Private (Admin: MANAGE_SUPPORT / MANAGE_DISPUTES)
// Ye route admin module ke 'updateSupportTicket' operation se related hai — support ticket status RESOLVED/CLOSED aur internal notes save karta hai.
router.patch(
  '/support-tickets/:id',
  requireAdminPermission(ADMIN_PERMISSIONS.MANAGE_SUPPORT, ADMIN_PERMISSIONS.MANAGE_DISPUTES),
  validate(updateTicketSchema),
  asyncHandler(async (req, res) => {
    const ticket = await SupportTicket.findByIdAndUpdate(
      req.params.id,
      {
        $set: {
          status: req.body.status,
          ...(req.body.status === 'RESOLVED' ? { resolvedAt: new Date() } : {}),
          ...(req.body.adminNotes !== undefined ? { adminNotes: req.body.adminNotes } : {}),
        },
      },
      { returnDocument: 'after' }
    );
    if (!ticket) throw new ApiError(404, 'Support ticket not found');
    res.status(200).json(new ApiResponse(200, { ticket }, 'Ticket updated'));
  })
);

// Customers Directory & Details (Enterprise)
// @desc    Search and list buyer/customer accounts for admin management
// @route   GET /api/admin/customers
// @access  Private (Admin: MANAGE_USERS / READ_ONLY)
// Ye route adminEnterprise module ke 'listCustomersForAdmin' operation se related hai — buyer accounts directory filters ke saath laata hai.
router.get(
  '/customers',
  requireAdminPermission(ADMIN_PERMISSIONS.MANAGE_USERS, ADMIN_PERMISSIONS.READ_ONLY),
  asyncHandler(async (req, res) => {
    const customers = await adminEnterpriseService.listCustomersForAdmin(req.query);
    res.status(200).json(new ApiResponse(200, { customers }, 'Customers fetched'));
  })
);

// @desc    Fetch detailed profile, orders, offers, and risk history of one customer
// @route   GET /api/admin/customers/:userId
// @access  Private (Admin: MANAGE_USERS / READ_ONLY)
// Ye route adminEnterprise module ke 'getCustomerDetailsForAdmin' operation se related hai — single buyer ka full activity aur account detail dikhata hai.
router.get(
  '/customers/:userId',
  requireAdminPermission(ADMIN_PERMISSIONS.MANAGE_USERS, ADMIN_PERMISSIONS.READ_ONLY),
  asyncHandler(async (req, res) => {
    const detail = await adminEnterpriseService.getCustomerDetailsForAdmin(req.params.userId);
    res.status(200).json(new ApiResponse(200, detail, 'Customer details fetched'));
  })
);

// @desc    Activate, suspend, verify, or update customer account flags (never touches SUPER_ADMIN)
// @route   PATCH /api/admin/customers/:userId
// @access  Private (Admin: MANAGE_USERS)
// Ye route adminEnterprise module ke 'updateCustomerByAdmin' operation se related hai — buyer account status aur verification flags safely update karta hai.
router.patch(
  '/customers/:userId',
  requireAdminPermission(ADMIN_PERMISSIONS.MANAGE_USERS),
  asyncHandler(async (req, res) => {
    const customer = await adminEnterpriseService.updateCustomerByAdmin(
      req.user,
      req.params.userId,
      req.body
    );
    res.status(200).json(new ApiResponse(200, { customer }, 'Customer account updated'));
  })
);

// Dynamic Categories Create/Delete & Listing Featured Toggle
// @desc    Create a new marketplace product category with optional subcategories
// @route   POST /api/admin/categories
// @access  Private (Admin: MANAGE_CATEGORIES)
// Ye route adminEnterprise module ke 'createAdminCategory' operation se related hai — naya marketplace product category create karta hai.
router.post(
  '/categories',
  requireAdminPermission(ADMIN_PERMISSIONS.MANAGE_CATEGORIES),
  asyncHandler(async (req, res) => {
    const category = await adminEnterpriseService.createAdminCategory(req.body);
    res.status(201).json(new ApiResponse(201, { category }, 'Category created'));
  })
);

// @desc    Delete a category and optionally reassign its listings to a fallback category
// @route   DELETE /api/admin/categories/:id
// @access  Private (Admin: MANAGE_CATEGORIES)
// Ye route adminEnterprise module ke 'deleteAdminCategory' operation se related hai — category delete karke existing ads ko reassign karta hai.
router.delete(
  '/categories/:id',
  requireAdminPermission(ADMIN_PERMISSIONS.MANAGE_CATEGORIES),
  asyncHandler(async (req, res) => {
    const result = await adminEnterpriseService.deleteAdminCategory(
      req.params.id,
      req.query.reassignTo || req.body?.reassignTo || ''
    );
    res.status(200).json(new ApiResponse(200, result, 'Category deleted'));
  })
);

// @desc    Toggle featured/homepage spotlight status on a specific listing
// @route   PATCH /api/admin/listings/:id/feature
// @access  Private (Admin: MANAGE_FEATURED_ADS / MODERATE_LISTINGS)
// Ye route adminEnterprise module ke 'toggleFeaturedListing' operation se related hai — listing ko featured/unfeatured toggle karta hai.
router.patch(
  '/listings/:id/feature',
  requireAdminPermission(ADMIN_PERMISSIONS.MANAGE_FEATURED_ADS, ADMIN_PERMISSIONS.MODERATE_LISTINGS),
  asyncHandler(async (req, res) => {
    const listing = await adminEnterpriseService.toggleFeaturedListing(
      req.user,
      req.params.id,
      Boolean(req.body?.featured)
    );
    res.status(200).json(new ApiResponse(200, { listing }, 'Listing featured state updated'));
  })
);

// Reports, Disputes, Flagged Conversations Moderation
// @desc    List submitted Trust & Safety complaints across listings, sellers, users, and chats
// @route   GET /api/admin/reports
// @access  Private (Admin: MANAGE_REPORTS / READ_ONLY)
// Ye route adminEnterprise module ke 'listAndUpdateReports' operation se related hai — filterable fraud aur abuse reports list karta hai.
router.get(
  '/reports',
  requireAdminPermission(ADMIN_PERMISSIONS.MANAGE_REPORTS, ADMIN_PERMISSIONS.READ_ONLY),
  asyncHandler(async (req, res) => {
    const reports = await adminEnterpriseService.listAndUpdateReports(null, null, null, req.query);
    res.status(200).json(new ApiResponse(200, { reports }, 'Platform reports fetched'));
  })
);

// @desc    Take moderation action and update status on a Trust & Safety report
// @route   PATCH /api/admin/reports/:id
// @access  Private (Admin: MANAGE_REPORTS)
// Ye route adminEnterprise module ke 'listAndUpdateReports' operation se related hai — report resolution note aur status update karta hai.
router.patch(
  '/reports/:id',
  requireAdminPermission(ADMIN_PERMISSIONS.MANAGE_REPORTS),
  asyncHandler(async (req, res) => {
    const report = await adminEnterpriseService.listAndUpdateReports(
      req.user,
      req.params.id,
      req.body
    );
    res.status(200).json(new ApiResponse(200, { report }, 'Report updated'));
  })
);

// @desc    Resolve or update a customer/seller order dispute ticket
// @route   PATCH /api/admin/disputes/:id
// @access  Private (Admin: MANAGE_DISPUTES / MANAGE_SUPPORT)
// Ye route adminEnterprise module ke 'resolveDisputeTicket' operation se related hai — dispute ticket ka faisla aur status save karta hai.
router.patch(
  '/disputes/:id',
  requireAdminPermission(ADMIN_PERMISSIONS.MANAGE_DISPUTES, ADMIN_PERMISSIONS.MANAGE_SUPPORT),
  asyncHandler(async (req, res) => {
    const ticket = await adminEnterpriseService.resolveDisputeTicket(
      req.user,
      req.params.id,
      req.body
    );
    res.status(200).json(new ApiResponse(200, { ticket }, 'Dispute ticket updated'));
  })
);

// @desc    List suspicious or user-reported buyer-seller chat threads
// @route   GET /api/admin/conversations/flagged
// @access  Private (Admin: MANAGE_REPORTS / MANAGE_SUPPORT)
// Ye route adminEnterprise module ke 'listAndInspectFlaggedConversations' operation se related hai — reported chats list karta hai moderation inspection ke liye.
router.get(
  '/conversations/flagged',
  requireAdminPermission(ADMIN_PERMISSIONS.MANAGE_REPORTS, ADMIN_PERMISSIONS.MANAGE_SUPPORT),
  asyncHandler(async (req, res) => {
    const conversations = await adminEnterpriseService.listAndInspectFlaggedConversations(req.user, null);
    res.status(200).json(new ApiResponse(200, { conversations }, 'Flagged conversations fetched'));
  })
);

// @desc    Inspect message logs inside a flagged chat conversation with mandatory admin audit logging
// @route   GET /api/admin/conversations/:id/messages
// @access  Private (Admin: MANAGE_REPORTS / MANAGE_SUPPORT)
// Ye route adminEnterprise module ke 'inspectFlaggedConversation' operation se related hai — flagged chat ke messages audit trail ke saath read karta hai.
router.get(
  '/conversations/:id/messages',
  requireAdminPermission(ADMIN_PERMISSIONS.MANAGE_REPORTS, ADMIN_PERMISSIONS.MANAGE_SUPPORT),
  asyncHandler(async (req, res) => {
    const data = await adminEnterpriseService.listAndInspectFlaggedConversations(
      req.user,
      req.params.id
    );
    res.status(200).json(new ApiResponse(200, data, 'Flagged conversation messages loaded with audit trail'));
  })
);

// Promotions, Coupons Oversight & CMS & System Settings
// @desc    Monitor active seller coupons and featured promotion campaigns across marketplace
// @route   GET /api/admin/marketing-oversight
// @access  Private (Admin: MANAGE_FEATURED_ADS / READ_ONLY)
// Ye route adminEnterprise module ke 'manageAdminCouponsAndPromotions' operation se related hai — platform ke saare seller coupons aur promotions oversee karta hai.
router.get(
  '/marketing-oversight',
  requireAdminPermission(ADMIN_PERMISSIONS.MANAGE_FEATURED_ADS, ADMIN_PERMISSIONS.READ_ONLY),
  asyncHandler(async (_req, res) => {
    const data = await adminEnterpriseService.manageAdminCouponsAndPromotions();
    res.status(200).json(new ApiResponse(200, data, 'Coupons and promotion campaigns fetched'));
  })
);

// @desc    Administratively enable or disable a seller coupon code
// @route   PATCH /api/admin/coupons/:id/toggle
// @access  Private (Admin: MANAGE_FEATURED_ADS)
// Ye route admin module ke 'toggleCoupon' operation se related hai — admin policy enforcement ke liye seller coupon toggle karta hai.
router.patch(
  '/coupons/:id/toggle',
  requireAdminPermission(ADMIN_PERMISSIONS.MANAGE_FEATURED_ADS),
  asyncHandler(async (req, res) => {
    const coupon = await SellerCoupon.findByIdAndUpdate(
      req.params.id,
      { $set: { isActive: Boolean(req.body?.isActive) } },
      { returnDocument: 'after' }
    );
    if (!coupon) throw new ApiError(404, 'Coupon not found');
    res.status(200).json(new ApiResponse(200, { coupon }, 'Coupon status updated'));
  })
);

// @desc    Cancel or reactivate an active seller listing promotion campaign
// @route   PATCH /api/admin/promotions/:id/status
// @access  Private (Admin: MANAGE_FEATURED_ADS)
// Ye route admin module ke 'updatePromotionStatus' operation se related hai — promoted ad campaign ko ACTIVE ya CANCELLED mark karta hai.
router.patch(
  '/promotions/:id/status',
  requireAdminPermission(ADMIN_PERMISSIONS.MANAGE_FEATURED_ADS),
  asyncHandler(async (req, res) => {
    const promo = await Promotion.findByIdAndUpdate(
      req.params.id,
      { $set: { status: req.body?.status === 'CANCELLED' ? 'CANCELLED' : 'ACTIVE' } },
      { returnDocument: 'after' }
    );
    if (!promo) throw new ApiError(404, 'Promotion not found');
    res.status(200).json(new ApiResponse(200, { promotion: promo }, 'Promotion status updated'));
  })
);

// @desc    List all CMS informational/legal pages for admin editing
// @route   GET /api/admin/cms
// @access  Private (Admin: MANAGE_CMS / READ_ONLY)
// Ye route admin module ke 'listCmsPages' operation se related hai — terms, privacy, help aur safety CMS pages fetch karta hai.
router.get(
  '/cms',
  requireAdminPermission(ADMIN_PERMISSIONS.MANAGE_CMS, ADMIN_PERMISSIONS.READ_ONLY),
  asyncHandler(async (_req, res) => {
    await ensureDefaultCatalog();
    const pages = await CmsContent.find().sort({ slug: 1 });
    res.status(200).json(new ApiResponse(200, { pages }, 'CMS content list fetched'));
  })
);

// @desc    Create or update a CMS page by slug
// @route   PUT /api/admin/cms/:slug
// @access  Private (Admin: MANAGE_CMS)
// Ye route adminEnterprise module ke 'upsertCmsPage' operation se related hai — slug ke basis par CMS content publish ya draft mein save karta hai.
router.put(
  '/cms/:slug',
  requireAdminPermission(ADMIN_PERMISSIONS.MANAGE_CMS),
  asyncHandler(async (req, res) => {
    const page = await adminEnterpriseService.upsertCmsPage(req.user, req.params.slug, req.body);
    res.status(200).json(new ApiResponse(200, { page }, 'CMS page saved'));
  })
);

// @desc    Retrieve global marketplace system settings (branding, uploads, toggles)
// @route   GET /api/admin/system-settings
// @access  Private (Admin)
// Ye route admin module ke 'getSystemSettings' operation se related hai — site settings aur upload/maintenance flags fetch karta hai.
router.get(
  '/system-settings',
  asyncHandler(async (_req, res) => {
    await ensureDefaultCatalog();
    const config = await PlatformConfig.findOne({ key: 'GLOBAL' });
    res.status(200).json(new ApiResponse(200, { config }, 'System settings fetched'));
  })
);

// @desc    Update allowlisted global platform branding, upload limits, and feature flags with audit trail
// @route   PUT /api/admin/system-settings
// @access  Private (Admin: MANAGE_USERS / MANAGE_CMS)
// Ye route admin module ke 'updateSystemSettings' operation se related hai — allowed platform settings update karke AuditLog mein record karta hai.
router.put(
  '/system-settings',
  requireAdminPermission(ADMIN_PERMISSIONS.MANAGE_USERS),
  asyncHandler(async (req, res) => {
    const allowed = [
      'siteName', 'logoUrl', 'faviconUrl', 'contactEmail', 'supportPhone', 'defaultCity',
      'currency', 'timezone', 'maintenanceMode', 'allowRegistrations', 'allowSellerOnboarding',
      'autoApproveListings', 'maxUploadSizeMb', 'allowedFormats', 'seoDefaultTitle',
      'seoDefaultDescription', 'footerTagline', 'socialLinks', 'commissionRate',
      'prohibitedKeywords', 'autoModerationEnabled', 'aiDailyLimitPerSeller',
    ];
    const updates = {};
    for (const k of allowed) {
      if (req.body?.[k] !== undefined) updates[k] = req.body[k];
    }
    const config = await PlatformConfig.findOneAndUpdate(
      { key: 'GLOBAL' },
      { $set: updates },
      { upsert: true, returnDocument: 'after' }
    );
    await recordAuditLog({
      actorId: req.user._id,
      actorRole: req.user.role,
      action: 'UPDATE_SYSTEM_SETTINGS',
      entityType: 'PlatformConfig',
      entityId: config._id,
      metadata: Object.keys(updates),
    });
    res.status(200).json(new ApiResponse(200, { config }, 'System settings saved'));
  })
);

// @desc    List marketplace delivery bookings with filters and admin-scoped serialization
// @route   GET /api/admin/deliveries
// @access  Private (Admin: MANAGE_DELIVERIES / MANAGE_ORDERS / MANAGE_USERS)
// Ye route admin module ke 'listDeliveries' operation se related hai — sabhi delivery bookings filter karke admin panel mein dikhata hai.
router.get(
  '/deliveries',
  requireAdminPermission(
    ADMIN_PERMISSIONS.MANAGE_DELIVERIES,
    ADMIN_PERMISSIONS.MANAGE_ORDERS_REFUNDS,
    ADMIN_PERMISSIONS.VERIFY_SELLERS,
    ADMIN_PERMISSIONS.MANAGE_USERS,
    ADMIN_PERMISSIONS.READ_ONLY
  ),
  asyncHandler(async (req, res) => {
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(100, Math.max(1, Number(req.query.limit || 30)));
    const filter = {};
    if (req.query.status) filter.status = String(req.query.status).toUpperCase();
    if (req.query.vehicleType) filter.vehicleType = String(req.query.vehicleType).toUpperCase();
    if (req.query.city) {
      const safeCity = escapeRegex(String(req.query.city).trim());
      filter.$or = [
        { 'pickup.city': new RegExp(safeCity, 'i') },
        { 'dropoff.city': new RegExp(safeCity, 'i') },
      ];
    }

    const [deliveries, total, pendingAssignmentCount, inTransitCount, deliveredCount, failedCount] =
      await Promise.all([
        Delivery.find(filter)
          .populate('buyerId', 'name email')
          .populate('sellerId', 'name email')
          .populate('listingId', 'title price images location')
          .populate('orderId', 'orderNumber itemPrice totalAmount status paymentStatus')
          .populate('riderId', 'fullName vehicleType registrationNumber verificationStatus isOnline')
          .sort({ createdAt: -1 })
          .skip((page - 1) * limit)
          .limit(limit),
        Delivery.countDocuments(filter),
        Delivery.countDocuments({ status: DELIVERY_STATUSES.PENDING_ASSIGNMENT }),
        Delivery.countDocuments({
          status: {
            $in: [
              DELIVERY_STATUSES.RIDER_ASSIGNED,
              DELIVERY_STATUSES.RIDER_ACCEPTED,
              DELIVERY_STATUSES.REACHED_PICKUP,
              DELIVERY_STATUSES.PICKED_UP,
              DELIVERY_STATUSES.IN_TRANSIT,
              DELIVERY_STATUSES.REACHED_DESTINATION,
            ],
          },
        }),
        Delivery.countDocuments({ status: DELIVERY_STATUSES.DELIVERED }),
        Delivery.countDocuments({ status: DELIVERY_STATUSES.FAILED }),
      ]);

    res.status(200).json(
      new ApiResponse(
        200,
        {
          deliveries: deliveries.map((d) => deliveryService.serializeDeliveryForActor(d, 'ADMIN')),
          summary: {
            total,
            pendingAssignmentCount,
            inTransitCount,
            deliveredCount,
            failedCount,
          },
          pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) },
        },
        'Admin deliveries fetched'
      )
    );
  })
);

// @desc    Compute delivery module analytics (bookings, revenue, failed deliveries, rider pool health)
// @route   GET /api/admin/deliveries/analytics
// @access  Private (Admin: MANAGE_DELIVERIES / MANAGE_ORDERS / VIEW_ANALYTICS)
// Ye route admin module ke 'getDeliveryAnalytics' operation se related hai — delivery revenue, pending queue aur verified rider availability compile karta hai.
router.get(
  '/deliveries/analytics',
  requireAdminPermission(
    ADMIN_PERMISSIONS.MANAGE_DELIVERIES,
    ADMIN_PERMISSIONS.MANAGE_ORDERS_REFUNDS,
    ADMIN_PERMISSIONS.VERIFY_SELLERS,
    ADMIN_PERMISSIONS.MANAGE_USERS,
    ADMIN_PERMISSIONS.VIEW_ANALYTICS,
    ADMIN_PERMISSIONS.READ_ONLY
  ),
  asyncHandler(async (_req, res) => {
    const [
      totalBookings,
      delivered,
      pendingAssignment,
      failed,
      cancelled,
      revenueAgg,
      totalRiders,
      approvedRiders,
      onlineRiders,
      pendingRiders,
    ] = await Promise.all([
      Delivery.countDocuments(),
      Delivery.countDocuments({ status: DELIVERY_STATUSES.DELIVERED }),
      Delivery.countDocuments({ status: DELIVERY_STATUSES.PENDING_ASSIGNMENT }),
      Delivery.countDocuments({ status: DELIVERY_STATUSES.FAILED }),
      Delivery.countDocuments({
        status: { $in: [DELIVERY_STATUSES.CANCELLED, DELIVERY_STATUSES.REFUNDED] },
      }),
      Delivery.aggregate([
        { $match: { paymentStatus: DELIVERY_PAYMENT_STATUSES.PAID } },
        {
          $group: {
            _id: null,
            deliveryRevenue: { $sum: '$quotation.deliveryTotal' },
            riderPayouts: { $sum: '$riderEarningAmount' },
          },
        },
      ]),
      DeliveryBoy.countDocuments(),
      DeliveryBoy.countDocuments({ verificationStatus: RIDER_VERIFICATION_STATUSES.APPROVED }),
      DeliveryBoy.countDocuments({
        verificationStatus: RIDER_VERIFICATION_STATUSES.APPROVED,
        isOnline: true,
      }),
      DeliveryBoy.countDocuments({ verificationStatus: RIDER_VERIFICATION_STATUSES.PENDING }),
    ]);

    res.status(200).json(
      new ApiResponse(
        200,
        {
          totalBookings,
          delivered,
          pendingAssignment,
          failed,
          cancelled,
          deliveryRevenue: revenueAgg[0]?.deliveryRevenue || 0,
          riderPayouts: revenueAgg[0]?.riderPayouts || 0,
          totalRiders,
          approvedRiders,
          onlineRiders,
          pendingRiders,
        },
        'Delivery analytics fetched'
      )
    );
  })
);

// @desc    Manually assign or reassign an eligible verified DeliveryBoy to a booking
// @route   PATCH /api/admin/deliveries/:id/assign
// @access  Private (Admin: MANAGE_DELIVERIES / MANAGE_ORDERS / MANAGE_USERS)
// Ye route admin ko manual rider assignment aur re-assignment ki capability deta hai.
router.patch(
  '/deliveries/:id/assign',
  requireAdminPermission(
    ADMIN_PERMISSIONS.MANAGE_DELIVERIES,
    ADMIN_PERMISSIONS.MANAGE_ORDERS_REFUNDS,
    ADMIN_PERMISSIONS.MANAGE_USERS
  ),
  asyncHandler(async (req, res) => {
    const delivery = await deliveryService.adminManualAssignRider(
      req.params.id,
      req.user,
      req.body || {}
    );
    res.status(200).json(new ApiResponse(200, { delivery }, 'Rider manually assigned'));
  })
);

// @desc    List registered DeliveryBoy accounts and masked KYC status for Admin verification
// @route   GET /api/admin/riders
// @access  Private (Admin: MANAGE_DELIVERIES / VERIFY_SELLERS / MANAGE_USERS)
// Ye route delivery partners aur pending rider applications admin queue mein fetch karta hai.
router.get(
  '/riders',
  requireAdminPermission(
    ADMIN_PERMISSIONS.MANAGE_DELIVERIES,
    ADMIN_PERMISSIONS.MANAGE_ORDERS_REFUNDS,
    ADMIN_PERMISSIONS.VERIFY_SELLERS,
    ADMIN_PERMISSIONS.MANAGE_USERS,
    ADMIN_PERMISSIONS.READ_ONLY
  ),
  asyncHandler(async (req, res) => {
    const filter = {};
    if (req.query.verificationStatus) {
      filter.verificationStatus = String(req.query.verificationStatus).toUpperCase();
    }
    if (req.query.vehicleType) {
      filter.vehicleType = String(req.query.vehicleType).toUpperCase();
    }
    if (req.query.city) {
      filter.city = new RegExp(escapeRegex(String(req.query.city).trim()), 'i');
    }

    const riders = await DeliveryBoy.find(filter)
      .populate('userId', 'name email phone isActive sellerStatus riderStatus roles')
      .sort({ createdAt: -1 });

    const sanitized = riders.map((r) => {
      const obj = r.toObject();
      obj.isPreRegistrationRequest = !obj.userId;
      obj.documents = (obj.documents || []).map((doc) => ({
        documentType: doc.documentType,
        documentLast4: doc.documentLast4,
        status: doc.status,
        uploadedAt: doc.uploadedAt,
      }));
      return obj;
    });

    res.status(200).json(new ApiResponse(200, { riders: sanitized }, 'Riders fetched'));
  })
);

// @desc    Approve, reject, or suspend a DeliveryBoy application with audit trail
// @route   PATCH /api/admin/riders/:id/verify
// @access  Private (Admin: MANAGE_DELIVERIES / VERIFY_SELLERS / MANAGE_USERS)
// Ye route rider KYC application ko APPROVED, REJECTED ya SUSPENDED mark karta hai.
router.patch(
  '/riders/:id/verify',
  requireAdminPermission(
    ADMIN_PERMISSIONS.MANAGE_DELIVERIES,
    ADMIN_PERMISSIONS.VERIFY_SELLERS,
    ADMIN_PERMISSIONS.MANAGE_USERS
  ),
  asyncHandler(async (req, res) => {
    const rider = await deliveryService.adminVerifyRider(req.params.id, req.user, req.body || {});
    res.status(200).json(new ApiResponse(200, { rider }, 'Rider verification status updated'));
  })
);

// @desc    Fetch admin delivery vehicle catalog and pricing configuration rules
// @route   GET /api/admin/delivery-config
// @access  Private (Admin: MANAGE_DELIVERIES / MANAGE_USERS / MANAGE_CMS)
// Ye route admin ko saare vehicle categories, base fares, per-KM rates aur serviceable zones dikhata hai.
// @desc    Securely stream confidential uploaded Rider KYC document to authorized Admins
// @route   GET /api/admin/riders/:id/kyc-document
// @access  Private (Admin: MANAGE_DELIVERIES / VERIFY_SELLERS / MANAGE_USERS)
// Ye route authorized Admin ko delivery rider dwara uploaded KYC file privately inspect karne deta hai.
router.get(
  '/riders/:id/kyc-document',
  requireAdminPermission(
    ADMIN_PERMISSIONS.MANAGE_DELIVERIES,
    ADMIN_PERMISSIONS.VERIFY_SELLERS,
    ADMIN_PERMISSIONS.MANAGE_USERS
  ),
  asyncHandler(async (req, res) => {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      throw new ApiError(400, 'Invalid rider ID');
    }
    const rider = await DeliveryBoy.findById(req.params.id).select('+documents.storagePath');
    if (!rider) throw new ApiError(404, 'Delivery partner not found');
    const firstWithFile = (rider.documents || []).find((d) => d.storagePath);
    if (!firstWithFile?.storagePath) {
      throw new ApiError(404, 'No uploaded KYC document found for this rider');
    }
    const mimeType = firstWithFile.mimeType || 'application/octet-stream';
    const absPath = resolvePrivateUploadPath(firstWithFile.storagePath);
    if (fs.existsSync(absPath)) {
      const buffer = await fs.promises.readFile(absPath);
      res.setHeader('Content-Type', mimeType);
      res.setHeader('Cache-Control', 'no-store');
      return res.send(buffer);
    }
    const fromDb = await readUploadBufferFromGridFS(PRIVATE_UPLOAD_BUCKET, firstWithFile.storagePath);
    if (!fromDb) {
      throw new ApiError(404, 'Rider KYC file missing on storage');
    }
    res.setHeader('Content-Type', mimeType || fromDb.mimeType || 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-store');
    return res.send(fromDb.buffer);
  })
);

router.get(
  '/delivery-config',
  requireAdminPermission(
    ADMIN_PERMISSIONS.MANAGE_DELIVERIES,
    ADMIN_PERMISSIONS.MANAGE_ORDERS_REFUNDS,
    ADMIN_PERMISSIONS.VERIFY_SELLERS,
    ADMIN_PERMISSIONS.MANAGE_USERS,
    ADMIN_PERMISSIONS.MANAGE_CMS,
    ADMIN_PERMISSIONS.READ_ONLY
  ),
  asyncHandler(async (_req, res) => {
    const data = await deliveryPricingService.getDeliveryConfiguration({
      includeInactiveVehicles: true,
    });
    res.status(200).json(new ApiResponse(200, data, 'Delivery configuration fetched'));
  })
);

// @desc    Configure capacity, base fare, per-KM rate, and active cities for a specific delivery vehicle tier
// @route   PUT /api/admin/delivery-config/vehicles/:type
// @access  Private (Admin: MANAGE_DELIVERIES / MANAGE_USERS)
// Ye route kisi vehicle category ke fare, weight limit, dimensions aur supported cities update karta hai.
router.put(
  '/delivery-config/vehicles/:type',
  requireAdminPermission(ADMIN_PERMISSIONS.MANAGE_DELIVERIES, ADMIN_PERMISSIONS.MANAGE_USERS),
  asyncHandler(async (req, res) => {
    const typeKey = String(req.params.type || '').toUpperCase();
    const vehicle = await Vehicle.findOne({ type: typeKey });
    if (!vehicle) throw new ApiError(404, 'Vehicle category not found');

    const fields = [
      'name',
      'description',
      'maxWeightKg',
      'maxDistanceKm',
      'baseFare',
      'perKmRate',
      'handlingCharge',
      'minFare',
      'taxRate',
      'estimatedSpeedKmH',
      'supportedCities',
      'eligibleCategories',
      'restrictedCategories',
      'isActive',
    ];
    for (const k of fields) {
      if (req.body?.[k] !== undefined) vehicle[k] = req.body[k];
    }
    if (req.body?.maxDimensionsCm) {
      vehicle.maxDimensionsCm = {
        ...vehicle.maxDimensionsCm,
        ...req.body.maxDimensionsCm,
      };
    }
    await vehicle.save();

    await recordAuditLog({
      actorId: req.user._id,
      actorRole: req.user.role,
      action: 'UPDATE_DELIVERY_VEHICLE_CONFIG',
      entityType: 'Vehicle',
      entityId: vehicle._id,
      metadata: { type: vehicle.type, baseFare: vehicle.baseFare, perKmRate: vehicle.perKmRate },
    });

    res.status(200).json(new ApiResponse(200, { vehicle }, 'Delivery vehicle config saved'));
  })
);

// @desc    Update global delivery serviceability, tax, platform fee, timeout & COD policy
// @route   PUT /api/admin/delivery-config/pricing
// @access  Private (Admin: MANAGE_DELIVERIES / MANAGE_USERS)
// Ye route delivery service zones, taxes, max radius aur rider timeout rules update karta hai.
router.put(
  '/delivery-config/pricing',
  requireAdminPermission(ADMIN_PERMISSIONS.MANAGE_DELIVERIES, ADMIN_PERMISSIONS.MANAGE_USERS),
  asyncHandler(async (req, res) => {
    const allowed = [
      'serviceableCities',
      'serviceablePincodes',
      'maxServiceDistanceKm',
      'riderSearchRadiusKm',
      'riderAssignmentTimeoutSeconds',
      'waitingChargePerMinute',
      'taxRate',
      'platformDeliveryFeeRate',
      'otpExpiryMinutes',
      'otpMaxAttempts',
      'allowCodDelivery',
      'enforceServiceableZones',
    ];
    const updates = {};
    for (const k of allowed) {
      if (req.body?.[k] !== undefined) updates[k] = req.body[k];
    }
    if (updates.maxServiceDistanceKm === undefined && req.body?.maxDistanceKm !== undefined) {
      updates.maxServiceDistanceKm = Number(req.body.maxDistanceKm);
    }
    const pricingConfig = await DeliveryPricing.findOneAndUpdate(
      { key: 'GLOBAL' },
      { $set: { ...updates, updatedBy: req.user._id } },
      { upsert: true, returnDocument: 'after' }
    );
    await recordAuditLog({
      actorId: req.user._id,
      actorRole: req.user.role,
      action: 'UPDATE_DELIVERY_PRICING_CONFIG',
      entityType: 'DeliveryPricing',
      entityId: pricingConfig._id,
      metadata: Object.keys(updates),
    });
    res.status(200).json(new ApiResponse(200, { pricingConfig }, 'Delivery pricing configuration saved'));
  })
);

export default router;
