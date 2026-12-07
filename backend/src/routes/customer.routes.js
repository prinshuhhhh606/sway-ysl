import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { User } from '../models/User.js';
import { Seller } from '../models/Seller.js';
import { SellerVerification } from '../models/SellerVerification.js';
import { Listing } from '../models/Listing.js';
import { Order } from '../models/Order.js';
import { Offer } from '../models/Offer.js';
import { SavedSearch } from '../models/SavedSearch.js';
import { PriceAlert } from '../models/PriceAlert.js';
import { BrowsingHistory } from '../models/BrowsingHistory.js';
import { PlatformReport, REPORT_TYPES } from '../models/PlatformReport.js';
import { SupportTicket } from '../models/SupportTicket.js';
import { SupportMessage } from '../models/SupportMessage.js';
import { NOTIFICATION_TYPES } from '../models/Notification.js';
import { createNotification } from '../services/notification.service.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import {
  persistValidatedUpload,
  uploadSingleImageMiddleware,
} from '../middleware/upload.middleware.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { ApiError } from '../utils/ApiError.js';
import { emitAdminEvent } from '../socket/index.js';
import { recordAuditLog } from '../services/audit.service.js';

const router = Router();
router.use(authenticate);

const addressSchema = z.object({
  body: z.object({
    label: z.string().trim().min(1).max(30).default('Home'),
    fullName: z.string().trim().min(2).max(80),
    line1: z.string().trim().min(4).max(240),
    city: z.string().trim().min(2).max(80),
    state: z.string().trim().min(2).max(80),
    pincode: z.string().trim().min(4).max(12),
    phone: z.string().trim().min(6).max(16),
    isDefault: z.boolean().optional().default(false),
  }),
});

const updateAddressSchema = z.object({
  body: z.object({
    label: z.string().trim().min(1).max(30).optional(),
    fullName: z.string().trim().min(2).max(80).optional(),
    line1: z.string().trim().min(4).max(240).optional(),
    city: z.string().trim().min(2).max(80).optional(),
    state: z.string().trim().min(2).max(80).optional(),
    pincode: z.string().trim().min(4).max(12).optional(),
    phone: z.string().trim().min(6).max(16).optional(),
    isDefault: z.boolean().optional(),
  }),
});

const priceAlertSchema = z.object({
  body: z.object({
    listingId: z.string().trim().min(1, 'Listing ID is required'),
    targetPrice: z.coerce.number().min(1, 'Target price must be at least ₹1'),
  }),
});

const updatePriceAlertSchema = z.object({
  body: z.object({
    targetPrice: z.coerce.number().min(1).optional(),
    enabled: z.boolean().optional(),
  }),
});

const prefsSchema = z.object({
  body: z.object({
    preferredLocation: z
      .object({
        city: z.string().trim().max(80).optional(),
        state: z.string().trim().max(80).optional(),
        pincode: z.string().trim().max(12).optional(),
        lat: z.number().nullable().optional(),
        lng: z.number().nullable().optional(),
        radiusKm: z.coerce.number().min(1).max(500).optional(),
      })
      .optional(),
    notificationPreferences: z
      .object({
        inApp: z.boolean().optional(),
        email: z.boolean().optional(),
        push: z.boolean().optional(),
        savedSearchAlerts: z.boolean().optional(),
        priceDropAlerts: z.boolean().optional(),
      })
      .optional(),
    privacyPreferences: z
      .object({
        showCityOnly: z.boolean().optional(),
        shareActivityForRecommendations: z.boolean().optional(),
      })
      .optional(),
  }),
});

const reportSchema = z.object({
  body: z.object({
    targetType: z.enum(['LISTING', 'SELLER', 'USER', 'CONVERSATION', 'REVIEW']),
    targetId: z.string().trim().min(1),
    reportType: z.enum(REPORT_TYPES).optional().default('OTHER'),
    description: z.string().trim().min(6, 'Please describe the issue (6+ chars)').max(1500),
    evidenceUrls: z.array(z.string().trim().max(400)).max(5).optional().default([]),
  }),
});

const disputeTicketSchema = z.object({
  body: z.object({
    type: z.enum(['SUPPORT', 'BUG_REPORT', 'DISPUTE']).optional().default('SUPPORT'),
    disputeType: z
      .enum(['PRODUCT_MISMATCH', 'NO_RESPONSE', 'PAYMENT_ISSUE', 'ORDER_ISSUE', 'FRAUD', 'OTHER', ''])
      .optional()
      .default(''),
    category: z.string().trim().min(2).max(60).optional().default('General'),
    subject: z.string().trim().min(4).max(160),
    description: z.string().trim().min(10).max(3000),
    priority: z.enum(['LOW', 'MEDIUM', 'HIGH']).optional().default('MEDIUM'),
    listingId: z.string().trim().optional(),
    orderId: z.string().trim().optional(),
    attachments: z.array(z.string().trim().max(400)).max(5).optional().default([]),
  }),
});

// Safe seller onboarding status without creating a Seller document prematurely
router.get(
  '/seller-status',
  asyncHandler(async (req, res) => {
    const [seller, verification] = await Promise.all([
      Seller.findOne({ userId: req.user._id }).select(
        'displayName kycStatus isVerifiedSeller suspensionStatus suspensionReason'
      ),
      SellerVerification.findOne({ userId: req.user._id }).select(
        'kycStatus kycRejectionReason suspensionStatus'
      ),
    ]);

    res.status(200).json(
      new ApiResponse(
        200,
        {
          hasSellerProfile: Boolean(seller),
          kycStatus: verification?.kycStatus || seller?.kycStatus || 'unverified',
          kycRejectionReason: verification?.kycRejectionReason || '',
          isVerifiedSeller: Boolean(seller?.isVerifiedSeller),
          suspensionStatus: verification?.suspensionStatus || seller?.suspensionStatus || 'ACTIVE',
          suspensionReason: seller?.suspensionReason || '',
        },
        'Seller onboarding status fetched'
      )
    );
  })
);

router.get(
  '/wishlist',
  asyncHandler(async (req, res) => {
    const items = await Listing.find({ favouritedBy: req.user._id })
      .sort({ updatedAt: -1 })
      .populate('sellerId', 'name profileImage location.city')
      .populate('sellerProfileId', 'displayName isVerifiedSeller ratingAverage ratingCount');

    res.status(200).json(new ApiResponse(200, { items }, 'Wishlist fetched'));
  })
);

router.get(
  '/activity',
  asyncHandler(async (req, res) => {
    const history = await BrowsingHistory.findOne({ userId: req.user._id }).populate({
      path: 'recentlyViewed.listingId',
      select: 'title price previousPrice originalPrice images status location.city condition category sellerId',
    });
    res.status(
      200
    ).json(new ApiResponse(200, { history: history || { recentlyViewed: [], searchHistory: [] } }, 'Customer activity fetched'));
  })
);

router.get(
  '/blocked-users',
  asyncHandler(async (req, res) => {
    const user = await User.findById(req.user._id).populate(
      'blockedUsers',
      'name email profileImage location.city'
    );
    res.status(200).json(
      new ApiResponse(200, { blockedUsers: user?.blockedUsers || [] }, 'Blocked users fetched')
    );
  })
);

router.post(
  '/avatar',
  uploadSingleImageMiddleware,
  asyncHandler(async (req, res) => {
    if (!req.file) throw new ApiError(400, 'Select a valid image file');
    const saved = await persistValidatedUpload(req.file, 'avatars');
    const user = await User.findByIdAndUpdate(
      req.user._id,
      { $set: { profileImage: saved.url } },
      { new: true }
    );
    res.status(200).json(new ApiResponse(200, { user: user.toPublicProfile(), url: saved.url }, 'Avatar uploaded'));
  })
);

router.post(
  '/addresses',
  validate(addressSchema),
  asyncHandler(async (req, res) => {
    const user = await User.findById(req.user._id);
    if (!user) throw new ApiError(404, 'User not found');
    if (req.body.isDefault) {
      user.savedAddresses.forEach((a) => {
        a.isDefault = false;
      });
    }
    user.savedAddresses.push(req.body);
    await user.save();
    res.status(201).json(new ApiResponse(201, { savedAddresses: user.savedAddresses }, 'Address saved'));
  })
);

router.patch(
  '/addresses/:addressId',
  validate(updateAddressSchema),
  asyncHandler(async (req, res) => {
    const user = await User.findById(req.user._id);
    if (!user) throw new ApiError(404, 'User not found');
    const addr = (user.savedAddresses || []).find(
      (a) => a._id.toString() === req.params.addressId
    );
    if (!addr) throw new ApiError(404, 'Saved address not found');

    if (req.body.isDefault) {
      user.savedAddresses.forEach((a) => {
        a.isDefault = false;
      });
    }
    Object.assign(addr, req.body);
    await user.save();
    res.status(200).json(new ApiResponse(200, { savedAddresses: user.savedAddresses }, 'Address updated'));
  })
);

router.delete(
  '/addresses/:addressId',
  asyncHandler(async (req, res) => {
    const user = await User.findById(req.user._id);
    if (!user) throw new ApiError(404, 'User not found');
    user.savedAddresses = (user.savedAddresses || []).filter(
      (a) => a._id.toString() !== req.params.addressId
    );
    await user.save();
    res.status(200).json(new ApiResponse(200, { savedAddresses: user.savedAddresses }, 'Address removed'));
  })
);

// Customer Price Alerts (target price monitoring per listing)
router.get(
  '/price-alerts',
  asyncHandler(async (req, res) => {
    const alerts = await PriceAlert.find({ userId: req.user._id })
      .sort({ updatedAt: -1 })
      .populate('listingId', 'title price previousPrice originalPrice images status location.city category sellerId');

    // Synchronize newly reached price targets cleanly
    await Promise.all(
      alerts.map(async (alert) => {
        const currentPrice = alert.listingId?.price;
        if (
          alert.enabled &&
          alert.listingId?.status === 'ACTIVE' &&
          typeof currentPrice === 'number' &&
          currentPrice <= alert.targetPrice &&
          !alert.triggeredAt
        ) {
          alert.triggeredAt = new Date();
          alert.triggeredPrice = currentPrice;
          await alert.save();
        }
      })
    );

    res.status(200).json(new ApiResponse(200, { alerts }, 'Price alerts fetched'));
  })
);

router.post(
  '/price-alerts',
  validate(priceAlertSchema),
  asyncHandler(async (req, res) => {
    const listing = await Listing.findById(req.body.listingId).select(
      'title price status sellerId'
    );
    if (!listing) throw new ApiError(404, 'Listing not found');
    if (listing.sellerId.toString() === req.user._id.toString()) {
      throw new ApiError(400, 'Cannot create a price alert for your own listing');
    }

    const hitImmediately = listing.status === 'ACTIVE' && listing.price <= req.body.targetPrice;
    const alert = await PriceAlert.findOneAndUpdate(
      { userId: req.user._id, listingId: listing._id },
      {
        $set: {
          listingTitle: listing.title,
          initialPrice: listing.price,
          targetPrice: req.body.targetPrice,
          enabled: true,
          triggeredAt: hitImmediately ? new Date() : null,
          triggeredPrice: hitImmediately ? listing.price : null,
        },
      },
      { upsert: true, new: true }
    );

    if (hitImmediately) {
      await createNotification({
        userId: req.user._id,
        type: NOTIFICATION_TYPES.PRICE_DROP,
        category: 'LISTINGS',
        title: `Target price reached: ${listing.title}`,
        body: `"${listing.title}" is currently ₹${listing.price.toLocaleString('en-IN')} (at or below your ₹${req.body.targetPrice.toLocaleString('en-IN')} target).`,
        link: `/listings/${listing._id}`,
        metadata: { listingId: listing._id, newPrice: listing.price },
      });
    }

    res.status(201).json(new ApiResponse(201, { alert }, 'Price alert saved'));
  })
);

router.patch(
  '/price-alerts/:alertId',
  validate(updatePriceAlertSchema),
  asyncHandler(async (req, res) => {
    const alert = await PriceAlert.findOne({
      _id: req.params.alertId,
      userId: req.user._id,
    }).populate('listingId', 'price status title');
    if (!alert) throw new ApiError(404, 'Price alert not found');

    if (req.body.targetPrice !== undefined) {
      alert.targetPrice = req.body.targetPrice;
      const curPrice = alert.listingId?.price;
      if (typeof curPrice === 'number' && curPrice <= alert.targetPrice && alert.listingId?.status === 'ACTIVE') {
        alert.triggeredAt = new Date();
        alert.triggeredPrice = curPrice;
      } else {
        alert.triggeredAt = null;
        alert.triggeredPrice = null;
      }
    }
    if (req.body.enabled !== undefined) {
      alert.enabled = req.body.enabled;
    }
    await alert.save();
    res.status(200).json(new ApiResponse(200, { alert }, 'Price alert updated'));
  })
);

router.delete(
  '/price-alerts/:alertId',
  asyncHandler(async (req, res) => {
    const removed = await PriceAlert.findOneAndDelete({
      _id: req.params.alertId,
      userId: req.user._id,
    });
    if (!removed) throw new ApiError(404, 'Price alert not found');
    res.status(200).json(new ApiResponse(200, { deleted: true }, 'Price alert deleted'));
  })
);

router.put(
  '/preferences',
  validate(prefsSchema),
  asyncHandler(async (req, res) => {
    const user = await User.findById(req.user._id);
    if (!user) throw new ApiError(404, 'User not found');
    if (req.body.preferredLocation) {
      user.preferredLocation = { ...user.preferredLocation?.toObject?.(), ...req.body.preferredLocation };
      if (req.body.preferredLocation.city) {
        user.location = { ...user.location?.toObject?.(), city: req.body.preferredLocation.city };
      }
    }
    if (req.body.notificationPreferences) {
      user.notificationPreferences = {
        ...user.notificationPreferences?.toObject?.(),
        ...req.body.notificationPreferences,
      };
    }
    if (req.body.privacyPreferences) {
      user.privacyPreferences = {
        ...user.privacyPreferences?.toObject?.(),
        ...req.body.privacyPreferences,
      };
    }
    await user.save();
    res.status(200).json(new ApiResponse(200, { user: user.toPublicProfile() }, 'Preferences updated'));
  })
);

router.post(
  '/block/:targetUserId',
  asyncHandler(async (req, res) => {
    const user = await User.findById(req.user._id);
    if (!user) throw new ApiError(404, 'User not found');
    if (req.params.targetUserId === req.user._id.toString()) {
      throw new ApiError(400, 'Cannot block your own account');
    }
    const already = (user.blockedUsers || []).some((id) => id.toString() === req.params.targetUserId);
    if (!already) {
      user.blockedUsers.push(req.params.targetUserId);
      await user.save();
    }
    res.status(200).json(new ApiResponse(200, { blockedUsers: user.blockedUsers }, 'User blocked'));
  })
);

router.delete(
  '/block/:targetUserId',
  asyncHandler(async (req, res) => {
    const user = await User.findById(req.user._id);
    if (!user) throw new ApiError(404, 'User not found');
    user.blockedUsers = (user.blockedUsers || []).filter(
      (id) => id.toString() !== req.params.targetUserId
    );
    await user.save();
    res.status(200).json(new ApiResponse(200, { blockedUsers: user.blockedUsers }, 'User unblocked'));
  })
);

router.get(
  '/data-export',
  asyncHandler(async (req, res) => {
    const [user, orders, offers, savedSearches, reports] = await Promise.all([
      User.findById(req.user._id),
      Order.find({ buyerId: req.user._id }).select('orderNumber itemPrice totalAmount status createdAt'),
      Offer.find({ buyerId: req.user._id }).select('offeredPrice counterPrice status createdAt'),
      SavedSearch.find({ userId: req.user._id }).select('name query category city createdAt'),
      PlatformReport.find({ reporterId: req.user._id }).select('targetType reportType status createdAt'),
    ]);

    res.status(200).json(
      new ApiResponse(
        200,
        {
          exportedAt: new Date().toISOString(),
          profile: user.toPublicProfile(),
          orders,
          offers,
          savedSearches,
          reports,
        },
        'Account data exported safely'
      )
    );
  })
);

router.post(
  '/delete-request',
  asyncHandler(async (req, res) => {
    const user = await User.findById(req.user._id).select('+password');
    if (!user) throw new ApiError(404, 'User not found');
    if (req.body.password) {
      const ok = await user.comparePassword(req.body.password);
      if (!ok) throw new ApiError(401, 'Current password is incorrect');
    }
    user.deletionRequestedAt = new Date();
    await user.save({ validateBeforeSave: false });
    await recordAuditLog({
      actorId: req.user._id,
      actorRole: req.user.role,
      action: 'CUSTOMER_DELETE_REQUEST',
      entityType: 'User',
      entityId: req.user._id,
      metadata: { reason: req.body.reason || '' },
    });
    res.status(200).json(new ApiResponse(200, { requestedAt: user.deletionRequestedAt }, 'Account deletion request recorded'));
  })
);

// Trust & Safety Reports
router.get(
  '/reports',
  asyncHandler(async (req, res) => {
    const reports = await PlatformReport.find({ reporterId: req.user._id })
      .sort({ createdAt: -1 })
      .limit(50);
    res.status(200).json(new ApiResponse(200, { reports }, 'Complaint history fetched'));
  })
);

router.post(
  '/reports',
  validate(reportSchema),
  asyncHandler(async (req, res) => {
    if (
      ['SELLER', 'USER'].includes(req.body.targetType) &&
      req.body.targetId === req.user._id.toString()
    ) {
      throw new ApiError(400, 'Cannot submit a report against your own account');
    }
    const duplicate = await PlatformReport.findOne({
      reporterId: req.user._id,
      targetType: req.body.targetType,
      targetId: req.body.targetId,
      status: { $in: ['NEW', 'UNDER_REVIEW', 'ACTION_REQUIRED'] },
    });
    if (duplicate) {
      throw new ApiError(409, 'You already submitted an open report for this item');
    }

    const report = await PlatformReport.create({
      reporterId: req.user._id,
      ...req.body,
    });
    emitAdminEvent('NEW_REPORT', {
      reportId: report._id,
      targetType: report.targetType,
      reportType: report.reportType,
    });

    res.status(201).json(new ApiResponse(201, { report }, 'Report submitted to Trust & Safety'));
  })
);

// Customer Support & Dispute Tickets
router.get(
  '/disputes',
  asyncHandler(async (req, res) => {
    const tickets = await SupportTicket.find({ userId: req.user._id })
      .sort({ createdAt: -1 })
      .limit(60);
    res.status(200).json(new ApiResponse(200, { tickets }, 'Support & dispute tickets fetched'));
  })
);

router.post(
  '/disputes',
  validate(disputeTicketSchema),
  asyncHandler(async (req, res) => {
    const isDispute = req.body.type === 'DISPUTE';
    const ticket = await SupportTicket.create({
      userId: req.user._id,
      requesterRole: 'CUSTOMER',
      ticketNumber: `${isDispute ? 'DSP' : 'TKT'}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
      type: req.body.type,
      disputeType: req.body.disputeType || (isDispute ? 'ORDER_ISSUE' : ''),
      disputeStatus: isDispute ? 'OPEN' : '',
      category: req.body.category,
      subject: req.body.subject,
      description: req.body.description,
      priority: req.body.priority,
      listingId: req.body.listingId || null,
      orderId: req.body.orderId || null,
      attachments: req.body.attachments || [],
    });

    await SupportMessage.create({
      ticketId: ticket._id,
      senderId: req.user._id,
      senderRole: 'SELLER', // schema enum represents non-admin participant cleanly
      body: req.body.description,
      attachments: req.body.attachments || [],
    });

    emitAdminEvent(isDispute ? 'NEW_DISPUTE' : 'NEW_TICKET', {
      ticketId: ticket._id,
      ticketNumber: ticket.ticketNumber,
      subject: ticket.subject,
    });

    res.status(201).json(new ApiResponse(201, { ticket }, 'Ticket created'));
  })
);

router.get(
  '/disputes/:id',
  asyncHandler(async (req, res) => {
    const ticket = await SupportTicket.findOne({ _id: req.params.id, userId: req.user._id });
    if (!ticket) throw new ApiError(404, 'Ticket not found');
    const messages = await SupportMessage.find({ ticketId: ticket._id })
      .sort({ createdAt: 1 })
      .populate('senderId', 'name role');
    res.status(200).json(new ApiResponse(200, { ticket, messages }, 'Ticket thread fetched'));
  })
);

router.post(
  '/disputes/:id/reply',
  asyncHandler(async (req, res) => {
    const body = String(req.body?.body || '').trim();
    if (!body) throw new ApiError(400, 'Reply message required');
    const ticket = await SupportTicket.findOne({ _id: req.params.id, userId: req.user._id });
    if (!ticket) throw new ApiError(404, 'Ticket not found');
    const message = await SupportMessage.create({
      ticketId: ticket._id,
      senderId: req.user._id,
      senderRole: 'SELLER',
      body,
    });
    if (['WAITING_FOR_CUSTOMER', 'WAITING_FOR_SELLER'].includes(ticket.status)) {
      ticket.status = 'IN_PROGRESS';
      await ticket.save();
    }
    res.status(201).json(new ApiResponse(201, { ticket, message }, 'Reply added'));
  })
);

export default router;
