import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { User, USER_ROLES } from '../models/User.js';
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
import { authenticate, requireActiveAccount } from '../middleware/auth.middleware.js';
import { authorizeRoles } from '../middleware/role.middleware.js';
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
import { requireCustomerPanel } from '../middleware/panel.middleware.js';

const router = Router();
// @desc    Authenticate user and ensure active account on all customer endpoints
// @layer   Router Middleware
// @access  Private (Active Authenticated Users)
// Ye middleware customer routes par JWT auth aur active account check enforce karta hai.
router.use(authenticate, requireActiveAccount);

// @desc    Fetch listings saved to logged-in user's wishlist across marketplace roles
// @route   GET /api/customer/wishlist
// @access  Private (Buyer / Seller / Admin / Super Admin)
// Ye route customer module ke 'getWishlist' operation se related hai — logged-in user dwara favourited products seller details ke saath return karta hai bina non-buyer roles ko 403 diye.
router.get(
  '/wishlist',
  asyncHandler(async (req, res) => {
    const items = await Listing.find({ favouritedBy: req.user._id })
      .select(
        'title price previousPrice originalPrice images status location.city condition category sellerId sellerProfileId isFeatured negotiable createdAt updatedAt'
      )
      .sort({ updatedAt: -1 })
      .limit(40)
      .populate('sellerId', 'name profileImage location.city')
      .populate('sellerProfileId', 'displayName isVerifiedSeller ratingAverage ratingCount')
      .lean();

    res.status(200).json(new ApiResponse(200, { items }, 'Wishlist fetched'));
  })
);

// @desc    Allow unified account profile endpoints for BUYER/SELLER/ADMIN/SUPER_ADMIN while enforcing BUYER on buyer-only customer routes
// @layer   Router Middleware
// @access  Private (Scoped)
// Ye middleware unified profile actions (avatar, addresses, preferences, data-export, delete-request) par sabhi active marketplace roles allow karta hai jabki baaki customer routes par BUYER role enforce karta hai.
const allowUnifiedProfileRoles = authorizeRoles(
  USER_ROLES.BUYER,
  USER_ROLES.SELLER,
  USER_ROLES.ADMIN,
  USER_ROLES.SUPER_ADMIN
);
const requireBuyerOnlyRole = authorizeRoles(USER_ROLES.BUYER);
router.use((req, res, next) => {
  const path = req.path || '';
  const isSharedAccountRoute =
    path === '/avatar' ||
    path === '/preferences' ||
    path === '/data-export' ||
    path === '/delete-request' ||
    path === '/addresses' ||
    path.startsWith('/addresses/');
  if (isSharedAccountRoute) {
    return allowUnifiedProfileRoles(req, res, next);
  }
  return requireCustomerPanel(req, res, (panelErr) => {
    if (panelErr) return next(panelErr);
    return requireBuyerOnlyRole(req, res, next);
  });
});

// @desc    Validation schema for adding a buyer shipping address
// @layer   Validator Schema
// @access  Internal
// Ye schema delivery address save karne ke liye fullName, line1, city, state, pincode aur phone validate karta hai.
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

// @desc    Validation schema for partially updating an existing buyer address
// @layer   Validator Schema
// @access  Internal
// Ye schema saved address update karte waqt optional address aur default fields validate karta hai.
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

// @desc    Validation schema for setting a listing price-drop alert target
// @layer   Validator Schema
// @access  Internal
// Ye schema listingId aur targetPrice validate karta hai taaki price kam hone par customer ko alert bheja ja sake.
const priceAlertSchema = z.object({
  body: z.object({
    listingId: z.string().trim().min(1, 'Listing ID is required'),
    targetPrice: z.coerce.number().min(1, 'Target price must be at least ₹1'),
  }),
});

// @desc    Validation schema for toggling or changing target price on an existing alert
// @layer   Validator Schema
// @access  Internal
// Ye schema price alert ke updated targetPrice ya enabled flag ko validate karta hai.
const updatePriceAlertSchema = z.object({
  body: z.object({
    targetPrice: z.coerce.number().min(1).optional(),
    enabled: z.boolean().optional(),
  }),
});

// @desc    Validation schema for updating buyer location, notification, and privacy preferences
// @layer   Validator Schema
// @access  Internal
// Ye schema buyer preferredLocation, alert channels aur privacy toggles validate karta hai.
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

// @desc    Validation schema for submitting a Trust & Safety report on listing, user, review, or chat
// @layer   Validator Schema
// @access  Internal
// Ye schema buyer fraud/violation complaint ke targetType, targetId, description aur evidence URLs validate karta hai.
const reportSchema = z.object({
  body: z.object({
    targetType: z.enum(['LISTING', 'SELLER', 'USER', 'CONVERSATION', 'REVIEW']),
    targetId: z.string().trim().min(1),
    reportType: z.enum(REPORT_TYPES).optional().default('OTHER'),
    description: z.string().trim().min(6, 'Please describe the issue (6+ chars)').max(1500),
    evidenceUrls: z.array(z.string().trim().max(400)).max(5).optional().default([]),
  }),
});

// @desc    Validation schema for creating a buyer support or order dispute ticket
// @layer   Validator Schema
// @access  Internal
// Ye schema customer support/dispute ticket type, disputeType, subject, description aur listing/order links validate karta hai.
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
// @desc    Check logged-in buyer's seller KYC & onboarding verification status safely
// @route   GET /api/customer/seller-status
// @access  Private (Buyer)
// Ye route customer module ke 'getSellerStatus' operation se related hai — naya Seller doc banaye bina buyer ka current KYC/suspension status return karta hai.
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

// @desc    Fetch buyer's recently viewed products and search history
// @route   GET /api/customer/activity
// @access  Private (Buyer)
// Ye route customer module ke 'getActivity' operation se related hai — user ki recentlyViewed listings aur search history load karta hai.
router.get(
  '/activity',
  asyncHandler(async (req, res) => {
    const history = await BrowsingHistory.findOne({ userId: req.user._id })
      .populate({
        path: 'recentlyViewed.listingId',
        select: 'title price previousPrice originalPrice images status location.city condition category sellerId',
      })
      .lean();
    res.status(
      200
    ).json(new ApiResponse(200, { history: history || { recentlyViewed: [], searchHistory: [] } }, 'Customer activity fetched'));
  })
);

// @desc    Fetch users blocked by the logged-in buyer
// @route   GET /api/customer/blocked-users
// @access  Private (Buyer)
// Ye route customer module ke 'getBlockedUsers' operation se related hai — customer dwara block kiye gaye accounts ki list laata hai.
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

// @desc    Upload and set buyer profile avatar photo
// @route   POST /api/customer/avatar
// @access  Private (Buyer)
// Ye route customer module ke 'uploadAvatar' operation se related hai — avatar image save karke user profileImage update karta hai.
router.post(
  '/avatar',
  uploadSingleImageMiddleware,
  asyncHandler(async (req, res) => {
    if (!req.file) throw new ApiError(400, 'Select a valid image file');
    const saved = await persistValidatedUpload(req.file, 'avatars');
    const user = await User.findByIdAndUpdate(
      req.user._id,
      { $set: { profileImage: saved.url } },
      { returnDocument: 'after' }
    );
    res.status(200).json(new ApiResponse(200, { user: user.toPublicProfile(), url: saved.url }, 'Avatar uploaded'));
  })
);

// @desc    Add a new saved shipping address to buyer account
// @route   POST /api/customer/addresses
// @access  Private (Buyer)
// Ye route customer module ke 'addAddress' operation se related hai — naya delivery address savedAddresses list mein push karta hai.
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

// @desc    Update an existing buyer saved address
// @route   PATCH /api/customer/addresses/:addressId
// @access  Private (Buyer)
// Ye route customer module ke 'updateAddress' operation se related hai — specific address fields ya default address flag update karta hai.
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

// @desc    Delete a saved address from buyer profile
// @route   DELETE /api/customer/addresses/:addressId
// @access  Private (Buyer)
// Ye route customer module ke 'deleteAddress' operation se related hai — matching saved address array se remove karta hai.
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
// @desc    Fetch buyer price-drop alerts and synchronize newly triggered target hits
// @route   GET /api/customer/price-alerts
// @access  Private (Buyer)
// Ye route customer module ke 'getPriceAlerts' operation se related hai — active listings ki current price se compare karke price alerts return karta hai.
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

// @desc    Create or update a price-drop watch alert for a listing (with instant trigger check)
// @route   POST /api/customer/price-alerts
// @access  Private (Buyer)
// Ye route customer module ke 'upsertPriceAlert' operation se related hai — target price set karke agar daam pehle se kam hai toh turant notification bhejta hai.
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
      { upsert: true, returnDocument: 'after' }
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

// @desc    Update target price or enabled flag on an existing buyer price alert
// @route   PATCH /api/customer/price-alerts/:alertId
// @access  Private (Buyer Owner)
// Ye route customer module ke 'updatePriceAlert' operation se related hai — alert target threshold modify aur re-evaluate karta hai.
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

// @desc    Delete a buyer price alert
// @route   DELETE /api/customer/price-alerts/:alertId
// @access  Private (Buyer Owner)
// Ye route customer module ke 'deletePriceAlert' operation se related hai — buyer ka price alert DB se remove karta hai.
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

// @desc    Save buyer preferred city, notification channels, and privacy settings
// @route   PUT /api/customer/preferences
// @access  Private (Buyer)
// Ye route customer module ke 'updatePreferences' operation se related hai — buyer ki location aur privacy preferences user document mein update karta hai.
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

// @desc    Block another user/seller from contacting the logged-in buyer
// @route   POST /api/customer/block/:targetUserId
// @access  Private (Buyer)
// Ye route customer module ke 'blockUser' operation se related hai — targetUserId ko buyer ki blockedUsers list mein add karta hai.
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

// @desc    Unblock a previously blocked user/seller
// @route   DELETE /api/customer/block/:targetUserId
// @access  Private (Buyer)
// Ye route customer module ke 'unblockUser' operation se related hai — blockedUsers array se targetUserId ko remove karta hai.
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

// @desc    Export portable JSON snapshot of buyer's profile, orders, offers, searches, and reports
// @route   GET /api/customer/data-export
// @access  Private (Buyer)
// Ye route customer module ke 'exportData' operation se related hai — buyer ka saara personal aur transaction data safely JSON snapshot mein export karta hai.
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

// @desc    Record an account deletion request after optional password verification and audit log it
// @route   POST /api/customer/delete-request
// @access  Private (Buyer)
// Ye route customer module ke 'requestAccountDeletion' operation se related hai — password check aur audit log ke saath account deletion request flag set karta hai.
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
// @desc    Fetch Trust & Safety complaint reports filed by logged-in buyer
// @route   GET /api/customer/reports
// @access  Private (Buyer)
// Ye route customer module ke 'getReports' operation se related hai — buyer dwara file ki gayi moderation complaints list karta hai.
router.get(
  '/reports',
  asyncHandler(async (req, res) => {
    const reports = await PlatformReport.find({ reporterId: req.user._id })
      .sort({ createdAt: -1 })
      .limit(50);
    res.status(200).json(new ApiResponse(200, { reports }, 'Complaint history fetched'));
  })
);

// @desc    Submit a duplicate-checked Trust & Safety complaint and notify live admin socket room
// @route   POST /api/customer/reports
// @access  Private (Buyer)
// Ye route customer module ke 'createReport' operation se related hai — listing/seller/chat report save karke live admin dashboard par alert bhejta hai.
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
// @desc    Fetch customer support and order dispute tickets opened by logged-in buyer
// @route   GET /api/customer/disputes
// @access  Private (Buyer)
// Ye route customer module ke 'getDisputes' operation se related hai — buyer ke support aur dispute tickets list karta hai.
router.get(
  '/disputes',
  asyncHandler(async (req, res) => {
    const tickets = await SupportTicket.find({ userId: req.user._id })
      .sort({ createdAt: -1 })
      .limit(60);
    res.status(200).json(new ApiResponse(200, { tickets }, 'Support & dispute tickets fetched'));
  })
);

// @desc    Open a customer support or order dispute ticket and alert admin room
// @route   POST /api/customer/disputes
// @access  Private (Buyer)
// Ye route customer module ke 'createDispute' operation se related hai — naya DSP/TKT ticket aur initial message banakar admin ko notify karta hai.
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

// @desc    Get single customer support/dispute ticket and full conversation thread
// @route   GET /api/customer/disputes/:id
// @access  Private (Ticket Owner Buyer)
// Ye route customer module ke 'getDisputeById' operation se related hai — ticket owner check karke message thread fetch karta hai.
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

// @desc    Post a follow-up customer reply inside a dispute/support ticket thread
// @route   POST /api/customer/disputes/:id/reply
// @access  Private (Ticket Owner Buyer)
// Ye route customer module ke 'replyDispute' operation se related hai — buyer ka reply message save karke waiting tickets ko IN_PROGRESS karta hai.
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
