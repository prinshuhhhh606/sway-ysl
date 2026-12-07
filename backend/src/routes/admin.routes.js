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
import { USER_ROLES, User } from '../models/User.js';
import { Seller } from '../models/Seller.js';
import { SellerVerification } from '../models/SellerVerification.js';
import { SellerStore } from '../models/SellerStore.js';
import { SellerStaff } from '../models/SellerStaff.js';
import { SellerReview } from '../models/SellerReview.js';
import { Category } from '../models/Category.js';
import { PlatformConfig } from '../models/PlatformConfig.js';
import { Listing } from '../models/Listing.js';
import { Order, ORDER_STATUSES, PAYMENT_STATUSES } from '../models/Order.js';
import { Transaction, TRANSACTION_STATUSES, TRANSACTION_TYPES } from '../models/Transaction.js';
import { SupportTicket } from '../models/SupportTicket.js';
import { SupportMessage } from '../models/SupportMessage.js';
import { Conversation } from '../models/Conversation.js';
import { AuditLog } from '../models/AuditLog.js';
import { NOTIFICATION_TYPES } from '../models/Notification.js';
import { moderateListingSchema } from '../validators/listing.validator.js';
import * as listingService from '../services/listing.service.js';
import * as paymentService from '../services/payment.service.js';
import * as sellerSecurityService from '../services/sellerSecurity.service.js';
import { recordAuditLog } from '../services/audit.service.js';
import { createNotification } from '../services/notification.service.js';
import { disconnectUserSockets } from '../socket/index.js';
import { ensureDefaultCatalog } from '../config/seedDefaults.js';

const router = Router();
router.use(authenticate, authorizeRoles(USER_ROLES.ADMIN, USER_ROLES.SUPER_ADMIN), requireAdminPermission());

router.get(
  '/permissions',
  asyncHandler(async (req, res) => {
    res.status(200).json(new ApiResponse(200, req.adminRole, 'Admin permissions loaded'));
  })
);

router.get(
  '/analytics/overview',
  asyncHandler(async (req, res) => {
    const data = await adminEnterpriseService.getEnterpriseOverview(req.query);
    res.status(200).json(new ApiResponse(200, data, 'Enterprise analytics fetched'));
  })
);

router.get(
  '/analytics/export',
  asyncHandler(async (req, res) => {
    const { buffer, contentType, extension } = await adminEnterpriseService.exportEnterpriseReport(req.query);
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', `attachment; filename="swayysl-admin-report.${extension}"`);
    res.send(buffer);
  })
);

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

const updateTicketSchema = z.object({
  body: z.object({
    status: z.enum(['OPEN', 'IN_PROGRESS', 'WAITING_FOR_SELLER', 'WAITING_FOR_CUSTOMER', 'RESOLVED', 'CLOSED']),
    adminNotes: z.string().trim().max(1000).optional(),
  }),
});

const verifySellerSchema = z.object({
  body: z.object({
    kycDecision: z
      .enum(['verify', 'reject', 'PENDING', 'UNDER_REVIEW', 'DOCUMENTS_REQUIRED', 'APPROVED', 'REJECTED', 'SUSPENDED'])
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

const suspendSellerSchema = z.object({
  body: z.object({
    suspended: z.boolean(),
    reason: z.string().trim().max(500).optional().default(''),
    appealDecision: z.enum(['APPROVED', 'REJECTED']).optional(),
    appealAdminNote: z.string().trim().max(500).optional().default(''),
  }),
});

const platformConfigSchema = z.object({
  body: z.object({
    commissionRate: z.coerce.number().min(0).max(0.5).optional(),
    prohibitedKeywords: z.array(z.string().trim().min(1).max(60)).optional(),
    autoModerationEnabled: z.boolean().optional(),
    aiDailyLimitPerSeller: z.coerce.number().int().min(1).max(1000).optional(),
  }),
});

// Listings Moderation
router.get(
  '/listings',
  requireAdminPermission(ADMIN_PERMISSIONS.MODERATE_LISTINGS, ADMIN_PERMISSIONS.READ_ONLY),
  asyncHandler(async (req, res) => {
    const items = await listingService.listListingsForAdmin(req.query);
    res.status(200).json(new ApiResponse(200, { items }, 'Moderation queue fetched'));
  })
);

router.patch(
  '/listings/:id/moderate',
  requireAdminPermission(ADMIN_PERMISSIONS.MODERATE_LISTINGS),
  validate(moderateListingSchema),
  asyncHandler(async (req, res) => {
    const listing = await listingService.moderateListing(req.user, req.params.id, req.body);
    res.status(200).json(new ApiResponse(200, { listing }, 'Listing moderation updated'));
  })
);

// Seller Management, Verification, Suspension & Appeals
router.get(
  '/sellers',
  asyncHandler(async (_req, res) => {
    const [sellers, verifications, stores] = await Promise.all([
      Seller.find().sort({ createdAt: -1 }).limit(100).populate('userId', 'name email isActive role'),
      SellerVerification.find(),
      SellerStore.find().select('userId username storeName isFeaturedStore followersCount'),
    ]);
    const verMap = new Map(verifications.map((v) => [v.userId.toString(), v]));
    const storeMap = new Map(stores.map((s) => [s.userId.toString(), s]));

    const items = sellers.map((s) => {
      const uid = s.userId?._id?.toString() || s.userId?.toString();
      return {
        ...s.toObject(),
        verification: verMap.get(uid) || null,
        store: storeMap.get(uid) || null,
      };
    });

    res.status(200).json(new ApiResponse(200, { sellers: items }, 'Sellers fetched'));
  })
);

router.patch(
  '/sellers/:userId/verify',
  requireAdminPermission(ADMIN_PERMISSIONS.VERIFY_SELLERS, ADMIN_PERMISSIONS.MANAGE_USERS),
  validate(verifySellerSchema),
  asyncHandler(async (req, res) => {
    const { userId } = req.params;
    const seller = await Seller.findOne({ userId });
    if (!seller) throw new ApiError(404, 'Seller not found');
    const ver = await sellerSecurityService.ensureSellerVerification(userId, seller);

    const dec = req.body.kycDecision || 'verify';
    const verified = ['verify', 'APPROVED'].includes(dec);
    const rejected = ['reject', 'REJECTED', 'SUSPENDED'].includes(dec);
    const docsReq = dec === 'DOCUMENTS_REQUIRED';

    seller.kycStatus = verified ? 'verified' : rejected ? 'rejected' : 'pending';
    seller.isVerifiedSeller =
      req.body.isVerifiedSeller !== undefined ? req.body.isVerifiedSeller : verified;
    seller.businessVerified =
      req.body.businessVerified !== undefined ? req.body.businessVerified : seller.businessVerified;
    if (dec === 'SUSPENDED') {
      seller.suspensionStatus = 'SUSPENDED';
      seller.suspensionReason = req.body.reason || 'Suspended during KYC verification';
    }
    await seller.save();

    ver.kycStatus = verified ? 'verified' : rejected ? 'rejected' : dec;
    ver.businessVerified = seller.businessVerified;
    ver.kycRejectionReason =
      verified ? '' : req.body.reason || (docsReq ? 'Additional documents required' : 'Document unclear');
    ver.verificationBadge = seller.businessVerified
      ? 'VERIFIED_BUSINESS'
      : seller.isVerifiedSeller
        ? 'VERIFIED_SELLER'
        : 'NONE';
    if (req.body.checklist) {
      ver.verificationChecklist = {
        ...ver.verificationChecklist?.toObject?.(),
        ...req.body.checklist,
      };
    }
    ver.reviewedBy = req.user._id;
    ver.reviewedAt = new Date();
    await ver.save();

    await recordAuditLog({
      actorId: req.user._id,
      actorRole: req.user.role,
      action: verified ? 'VERIFY_SELLER' : 'UPDATE_SELLER_KYC',
      entityType: 'Seller',
      entityId: seller._id,
      metadata: { targetUserId: userId, decision: dec, kycStatus: ver.kycStatus },
    });

    await createNotification({
      userId,
      type: NOTIFICATION_TYPES.VERIFICATION_UPDATED,
      title: verified ? 'Seller verification approved!' : `KYC status updated: ${ver.kycStatus}`,
      body: verified
        ? 'Your verified seller badge is now active across your storefront and listings.'
        : `KYC status: ${ver.kycStatus}. ${ver.kycRejectionReason}`.trim(),
      link: '/seller/profile',
    });

    res.status(200).json(new ApiResponse(200, { seller, verification: ver }, 'Seller verification updated'));
  })
);

router.patch(
  '/sellers/:userId/suspend',
  requireAdminPermission(ADMIN_PERMISSIONS.VERIFY_SELLERS, ADMIN_PERMISSIONS.MANAGE_USERS),
  validate(suspendSellerSchema),
  asyncHandler(async (req, res) => {
    const { userId } = req.params;
    const { suspended, reason, appealDecision, appealAdminNote } = req.body;
    const seller = await Seller.findOne({ userId });
    if (!seller) throw new ApiError(404, 'Seller not found');
    const ver = await sellerSecurityService.ensureSellerVerification(userId, seller);

    const nextSuspension = suspended ? 'SUSPENDED' : 'ACTIVE';
    seller.suspensionStatus = nextSuspension;
    seller.suspensionReason = suspended ? reason || 'Policy violation under review' : '';
    await seller.save();

    ver.suspensionStatus = nextSuspension;
    ver.suspensionReason = seller.suspensionReason;
    if (appealDecision) {
      ver.appealStatus = appealDecision;
      ver.appealAdminNote = appealAdminNote || '';
      if (appealDecision === 'APPROVED') {
        seller.suspensionStatus = 'ACTIVE';
        seller.suspensionReason = '';
        ver.suspensionStatus = 'ACTIVE';
        ver.suspensionReason = '';
        await seller.save();
      }
    }
    await ver.save();

    if (seller.suspensionStatus === 'SUSPENDED') {
      disconnectUserSockets(userId, 'SELLER_SUSPENDED');
    }

    await recordAuditLog({
      actorId: req.user._id,
      actorRole: req.user.role,
      action: suspended ? 'SUSPEND_SELLER' : 'UNSUSPEND_SELLER',
      entityType: 'Seller',
      entityId: seller._id,
      metadata: { targetUserId: userId, reason, appealDecision },
    });

    await createNotification({
      userId,
      type: NOTIFICATION_TYPES.ACCOUNT_UPDATE,
      title: seller.suspensionStatus === 'SUSPENDED' ? 'Seller account suspended' : 'Seller account active',
      body:
        seller.suspensionStatus === 'SUSPENDED'
          ? `Your seller operations were suspended: ${seller.suspensionReason}`
          : 'Your seller account restrictions have been lifted.',
      link: '/seller/profile',
    });

    res.status(200).json(new ApiResponse(200, { seller, verification: ver }, 'Seller account status updated'));
  })
);

router.get(
  '/sellers/:userId/kyc-document',
  requireAdminPermission(ADMIN_PERMISSIONS.VERIFY_SELLERS, ADMIN_PERMISSIONS.MANAGE_USERS),
  asyncHandler(async (req, res) => {
    const { buffer, mimeType } = await sellerSecurityService.readRestrictedKycDocument(
      req.user,
      req.params.userId
    );
    await recordAuditLog({
      actorId: req.user._id,
      actorRole: req.user.role,
      action: 'ADMIN_VIEW_KYC_DOCUMENT',
      entityType: 'SellerVerification',
      entityId: req.params.userId,
      metadata: { reason: 'Admin KYC compliance review' },
    });
    res.setHeader('Content-Type', mimeType);
    res.setHeader('Cache-Control', 'no-store');
    res.send(buffer);
  })
);

router.patch(
  '/stores/:userId/featured',
  requireAdminPermission(ADMIN_PERMISSIONS.MANAGE_FEATURED_ADS, ADMIN_PERMISSIONS.VERIFY_SELLERS),
  asyncHandler(async (req, res) => {
    const store = await SellerStore.findOneAndUpdate(
      { userId: req.params.userId },
      { $set: { isFeaturedStore: Boolean(req.body?.isFeaturedStore) } },
      { new: true }
    );
    if (!store) throw new ApiError(404, 'Seller store not found');
    res.status(200).json(new ApiResponse(200, { store }, 'Featured store status updated'));
  })
);

// Categories, Subcategories & Platform Config (Commission + Prohibited Keywords)
router.get(
  '/categories',
  asyncHandler(async (_req, res) => {
    await ensureDefaultCatalog();
    const categories = await Category.find().sort({ sortOrder: 1 });
    res.status(200).json(new ApiResponse(200, { categories }, 'Admin categories fetched'));
  })
);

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
      { new: true }
    );
    if (!category) throw new ApiError(404, 'Category not found');
    res.status(200).json(new ApiResponse(200, { category }, 'Category updated'));
  })
);

router.get(
  '/platform-config',
  asyncHandler(async (_req, res) => {
    await ensureDefaultCatalog();
    const config = await PlatformConfig.findOne({ key: 'GLOBAL' });
    res.status(200).json(new ApiResponse(200, { config }, 'Platform config fetched'));
  })
);

router.put(
  '/platform-config',
  requireAdminPermission(ADMIN_PERMISSIONS.MANAGE_USERS, ADMIN_PERMISSIONS.MANAGE_CMS),
  validate(platformConfigSchema),
  asyncHandler(async (req, res) => {
    const config = await PlatformConfig.findOneAndUpdate(
      { key: 'GLOBAL' },
      { $set: req.body },
      { upsert: true, new: true }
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
router.get(
  '/promotion-plans',
  asyncHandler(async (_req, res) => {
    const plans = await paymentService.listPromotionPlans(true);
    res.status(200).json(new ApiResponse(200, { plans }, 'Admin promotion plans fetched'));
  })
);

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
router.get(
  '/finance',
  requireAdminPermission(ADMIN_PERMISSIONS.MANAGE_ORDERS_REFUNDS, ADMIN_PERMISSIONS.MANAGE_FINANCE, ADMIN_PERMISSIONS.VIEW_ANALYTICS, ADMIN_PERMISSIONS.READ_ONLY),
  asyncHandler(async (_req, res) => {
    const [transactions, pendingPayouts, orders] = await Promise.all([
      Transaction.find().sort({ createdAt: -1 }).limit(60).populate('sellerId', 'name email'),
      Transaction.find({ type: TRANSACTION_TYPES.PAYOUT, status: TRANSACTION_STATUSES.PENDING })
        .sort({ createdAt: -1 })
        .populate('sellerId', 'name email'),
      Order.find().sort({ createdAt: -1 }).limit(40).populate('sellerId', 'name').populate('buyerId', 'name'),
    ]);
    res.status(200).json(
      new ApiResponse(200, { transactions, pendingPayouts, orders }, 'Finance overview fetched')
    );
  })
);

router.patch(
  '/payouts/:transactionId',
  requireAdminPermission(ADMIN_PERMISSIONS.MANAGE_FINANCE, ADMIN_PERMISSIONS.MANAGE_ORDERS_REFUNDS),
  asyncHandler(async (req, res) => {
    const decision = req.body.decision === 'REJECT' ? TRANSACTION_STATUSES.FAILED : TRANSACTION_STATUSES.COMPLETED;
    const tx = await Transaction.findOneAndUpdate(
      { _id: req.params.transactionId, type: TRANSACTION_TYPES.PAYOUT, status: TRANSACTION_STATUSES.PENDING },
      { $set: { status: decision } },
      { new: true }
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

router.post(
  '/orders/:orderId/refund',
  requireAdminPermission(ADMIN_PERMISSIONS.MANAGE_ORDERS_REFUNDS, ADMIN_PERMISSIONS.MANAGE_FINANCE),
  asyncHandler(async (req, res) => {
    const order = await Order.findById(req.params.orderId);
    if (!order) throw new ApiError(404, 'Order not found');
    if (order.status === ORDER_STATUSES.REFUNDED || order.paymentStatus === PAYMENT_STATUSES.REFUNDED) {
      throw new ApiError(409, 'This order has already been refunded');
    }

    const wasPaid = order.paymentStatus === PAYMENT_STATUSES.PAID;
    order.status = ORDER_STATUSES.REFUNDED;
    order.paymentStatus = wasPaid ? PAYMENT_STATUSES.REFUNDED : PAYMENT_STATUSES.FAILED;
    order.statusHistory.push({
      status: ORDER_STATUSES.REFUNDED,
      note: req.body.reason || 'Refund processed by Admin',
      actorId: req.user._id,
      updatedAt: new Date(),
    });
    await order.save();

    if (wasPaid) {
      await Transaction.updateOne(
        { orderId: order._id, type: TRANSACTION_TYPES.ORDER_PAYMENT },
        { $set: { status: TRANSACTION_STATUSES.REFUNDED } }
      );
      await Transaction.create({
        sellerId: order.sellerId,
        orderId: order._id,
        type: TRANSACTION_TYPES.REFUND,
        grossAmount: order.totalAmount,
        platformFee: 0,
        netAmount: -order.totalAmount,
        status: TRANSACTION_STATUSES.COMPLETED,
        provider: 'PLATFORM',
        reference: `ADM-REF-${order.orderNumber}`,
      });
    } else {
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
      metadata: { orderNumber: order.orderNumber, wasPaid, amount: order.totalAmount, reason: req.body.reason || '' },
    });

    await Promise.all([
      createNotification({
        userId: order.buyerId,
        type: NOTIFICATION_TYPES.NEW_ORDER,
        title: `Order ${order.orderNumber} ${wasPaid ? 'refunded' : 'cancelled'}`,
        body: req.body.reason || 'Order status updated by SWAYYSL Admin team.',
        link: '/buyer?tab=orders',
      }),
      createNotification({
        userId: order.sellerId,
        type: NOTIFICATION_TYPES.NEW_ORDER,
        title: `Order ${order.orderNumber} marked refunded`,
        body: req.body.reason || 'Refund adjustment recorded by Admin team.',
        link: '/seller/orders',
      }),
    ]);

    res.status(200).json(new ApiResponse(200, { order }, 'Order refunded cleanly'));
  })
);

// Reported Content, Reviews Moderation, Fraud & AI Usage Monitoring, Staff Oversight
router.get(
  '/monitoring',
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
      { new: true }
    );
    if (!review) throw new ApiError(404, 'Review not found');
    res.status(200).json(new ApiResponse(200, { review }, 'Review moderation updated'));
  })
);

// Platform Notification Broadcast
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
router.get(
  '/support-tickets',
  asyncHandler(async (_req, res) => {
    const tickets = await SupportTicket.find()
      .sort({ createdAt: -1 })
      .limit(80)
      .populate('userId', 'name email');
    res.status(200).json(new ApiResponse(200, { tickets }, 'Support tickets fetched'));
  })
);

router.get(
  '/support-tickets/:id',
  asyncHandler(async (req, res) => {
    const ticket = await SupportTicket.findById(req.params.id).populate('userId', 'name email');
    if (!ticket) throw new ApiError(404, 'Support ticket not found');
    const messages = await SupportMessage.find({ ticketId: ticket._id })
      .sort({ createdAt: 1 })
      .populate('senderId', 'name role');
    res.status(200).json(new ApiResponse(200, { ticket, messages }, 'Ticket thread fetched'));
  })
);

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
      { new: true }
    );
    if (!ticket) throw new ApiError(404, 'Support ticket not found');
    res.status(200).json(new ApiResponse(200, { ticket }, 'Ticket updated'));
  })
);

// Customers Directory & Details (Enterprise)
router.get(
  '/customers',
  requireAdminPermission(ADMIN_PERMISSIONS.MANAGE_USERS, ADMIN_PERMISSIONS.READ_ONLY),
  asyncHandler(async (req, res) => {
    const customers = await adminEnterpriseService.listCustomersForAdmin(req.query);
    res.status(200).json(new ApiResponse(200, { customers }, 'Customers fetched'));
  })
);

router.get(
  '/customers/:userId',
  requireAdminPermission(ADMIN_PERMISSIONS.MANAGE_USERS, ADMIN_PERMISSIONS.READ_ONLY),
  asyncHandler(async (req, res) => {
    const detail = await adminEnterpriseService.getCustomerDetailsForAdmin(req.params.userId);
    res.status(200).json(new ApiResponse(200, detail, 'Customer details fetched'));
  })
);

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
router.post(
  '/categories',
  requireAdminPermission(ADMIN_PERMISSIONS.MANAGE_CATEGORIES),
  asyncHandler(async (req, res) => {
    const category = await adminEnterpriseService.createAdminCategory(req.body);
    res.status(201).json(new ApiResponse(201, { category }, 'Category created'));
  })
);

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
router.get(
  '/reports',
  requireAdminPermission(ADMIN_PERMISSIONS.MANAGE_REPORTS, ADMIN_PERMISSIONS.READ_ONLY),
  asyncHandler(async (req, res) => {
    const reports = await adminEnterpriseService.listAndUpdateReports(null, null, null, req.query);
    res.status(200).json(new ApiResponse(200, { reports }, 'Platform reports fetched'));
  })
);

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

router.get(
  '/conversations/flagged',
  requireAdminPermission(ADMIN_PERMISSIONS.MANAGE_REPORTS, ADMIN_PERMISSIONS.MANAGE_SUPPORT),
  asyncHandler(async (req, res) => {
    const conversations = await adminEnterpriseService.listAndInspectFlaggedConversations(req.user, null);
    res.status(200).json(new ApiResponse(200, { conversations }, 'Flagged conversations fetched'));
  })
);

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
router.get(
  '/marketing-oversight',
  requireAdminPermission(ADMIN_PERMISSIONS.MANAGE_FEATURED_ADS, ADMIN_PERMISSIONS.READ_ONLY),
  asyncHandler(async (_req, res) => {
    const data = await adminEnterpriseService.manageAdminCouponsAndPromotions();
    res.status(200).json(new ApiResponse(200, data, 'Coupons and promotion campaigns fetched'));
  })
);

router.patch(
  '/coupons/:id/toggle',
  requireAdminPermission(ADMIN_PERMISSIONS.MANAGE_FEATURED_ADS),
  asyncHandler(async (req, res) => {
    const coupon = await SellerCoupon.findByIdAndUpdate(
      req.params.id,
      { $set: { isActive: Boolean(req.body?.isActive) } },
      { new: true }
    );
    if (!coupon) throw new ApiError(404, 'Coupon not found');
    res.status(200).json(new ApiResponse(200, { coupon }, 'Coupon status updated'));
  })
);

router.patch(
  '/promotions/:id/status',
  requireAdminPermission(ADMIN_PERMISSIONS.MANAGE_FEATURED_ADS),
  asyncHandler(async (req, res) => {
    const promo = await Promotion.findByIdAndUpdate(
      req.params.id,
      { $set: { status: req.body?.status === 'CANCELLED' ? 'CANCELLED' : 'ACTIVE' } },
      { new: true }
    );
    if (!promo) throw new ApiError(404, 'Promotion not found');
    res.status(200).json(new ApiResponse(200, { promotion: promo }, 'Promotion status updated'));
  })
);

router.get(
  '/cms',
  requireAdminPermission(ADMIN_PERMISSIONS.MANAGE_CMS, ADMIN_PERMISSIONS.READ_ONLY),
  asyncHandler(async (_req, res) => {
    await ensureDefaultCatalog();
    const pages = await CmsContent.find().sort({ slug: 1 });
    res.status(200).json(new ApiResponse(200, { pages }, 'CMS content list fetched'));
  })
);

router.put(
  '/cms/:slug',
  requireAdminPermission(ADMIN_PERMISSIONS.MANAGE_CMS),
  asyncHandler(async (req, res) => {
    const page = await adminEnterpriseService.upsertCmsPage(req.user, req.params.slug, req.body);
    res.status(200).json(new ApiResponse(200, { page }, 'CMS page saved'));
  })
);

router.get(
  '/system-settings',
  asyncHandler(async (_req, res) => {
    await ensureDefaultCatalog();
    const config = await PlatformConfig.findOne({ key: 'GLOBAL' });
    res.status(200).json(new ApiResponse(200, { config }, 'System settings fetched'));
  })
);

router.put(
  '/system-settings',
  requireAdminPermission(ADMIN_PERMISSIONS.MANAGE_USERS, ADMIN_PERMISSIONS.MANAGE_CMS),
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
      { upsert: true, new: true }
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

export default router;
