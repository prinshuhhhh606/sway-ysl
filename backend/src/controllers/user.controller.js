import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiError } from '../utils/ApiError.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import * as authService from '../services/auth.service.js';
import * as userService from '../services/user.service.js';
import { Listing, LISTING_STATUSES } from '../models/Listing.js';
import { Conversation } from '../models/Conversation.js';
import { Order } from '../models/Order.js';
import { Offer } from '../models/Offer.js';
import { Notification } from '../models/Notification.js';
import { SavedSearch } from '../models/SavedSearch.js';
import { PriceAlert } from '../models/PriceAlert.js';
import { BrowsingHistory } from '../models/BrowsingHistory.js';
import { User, USER_ROLES } from '../models/User.js';
import { SupportTicket } from '../models/SupportTicket.js';
import { listConversations } from '../services/message.service.js';
import { getExcludedPublicSellerIds } from '../services/discovery.service.js';

// @desc    Get Authenticated User Profile Details
// @route   GET /api/users/profile
// @access  Private (Authenticated User)
// Ye function user controller ke 'get profile' operation se related hai — logged-in user ka safe profile record database se laata hai.
export const getProfile = asyncHandler(async (req, res) => {
  const profile = await userService.getUserProfile(req.user._id);
  res.status(200).json(new ApiResponse(200, { user: profile }, 'Profile fetched'));
});

// @desc    Update Permitted User Profile Fields (Blocking Role Tampering)
// @route   PUT /api/users/profile
// @access  Private (Authenticated User)
// Ye function user controller ke 'update profile' operation se related hai — name, phone aur location update karta hai aur role/sellerStatus badalne ki koshish par 403 block lagata hai.
export const updateProfile = asyncHandler(async (req, res) => {
  if (
    req.body.role !== undefined ||
    req.body.roles !== undefined ||
    req.body.activeRole !== undefined ||
    req.body.sellerStatus !== undefined
  ) {
    throw new ApiError(403, 'You cannot modify account roles through profile updates');
  }
  const profile = await userService.updateUserProfile(req.user._id, req.body);
  res.status(200).json(new ApiResponse(200, { user: profile }, 'Profile updated'));
});

// @desc    Switch Dashboard Active Role Between BUYER and Approved SELLER
// @route   POST /api/users/switch-role
// @access  Private (Authenticated User)
// Ye function user controller ke 'switch role' operation se related hai — backend DB mein roles + sellerStatus verify karke BUYER/SELLER mode toggle aur token issue karta hai.
export const switchRole = asyncHandler(async (req, res) => {
  const result = await authService.switchUserActiveRole(req.user._id, req.body.activeRole);
  res
    .status(200)
    .json(new ApiResponse(200, result, `Switched active role to ${result.user.activeRole}`));
});

// @desc    Get Customer Buyer Dashboard Aggregated KPI Counts
// @route   GET /api/users/buyer-dashboard
// @access  Private (Buyer)
// Ye function user controller ke 'get buyer dashboard' operation se related hai — wishlist, unread chats, orders, offers, disputes, saved searches aur price alerts counts laata hai.
export const getBuyerDashboard = asyncHandler(async (req, res) => {
  const isFull = req.query.full === '1' || req.query.full === 'true';
  const city = typeof req.query.city === 'string' ? req.query.city.trim().toLowerCase() : '';
  const now = new Date();

  const summaryPromise = Promise.all([
    Listing.countDocuments({ favouritedBy: req.user._id }),
    Conversation.find({ buyerId: req.user._id }).select('unreadByBuyer').lean(),
    Order.countDocuments({ buyerId: req.user._id }),
    Notification.countDocuments({ userId: req.user._id, isRead: false }),
    Offer.countDocuments({ buyerId: req.user._id }),
    SupportTicket.countDocuments({
      userId: req.user._id,
      status: { $nin: ['RESOLVED', 'CLOSED'] },
    }),
    SavedSearch.countDocuments({ userId: req.user._id }),
    PriceAlert.countDocuments({ userId: req.user._id, enabled: true }),
  ]);

  const overviewPromise = isFull
    ? Promise.all([
        listConversations(req.user._id, { role: 'buyer' }).catch(() => []),
        Offer.find({ buyerId: req.user._id })
          .sort({ createdAt: -1 })
          .limit(6)
          .populate('listingId', 'title price images status inventoryStatus location.city')
          .populate('sellerId', 'name profileImage')
          .lean(),
        Order.find({ buyerId: req.user._id })
          .sort({ createdAt: -1 })
          .limit(6)
          .populate('listingId', 'title price images category')
          .populate('sellerId', 'name location.city')
          .lean(),
        Notification.find({ userId: req.user._id }).sort({ createdAt: -1 }).limit(6).lean(),
        Listing.find({ favouritedBy: req.user._id })
          .select(
            'title price previousPrice originalPrice images status location.city condition category sellerId sellerProfileId isFeatured negotiable createdAt updatedAt'
          )
          .sort({ updatedAt: -1 })
          .limit(8)
          .populate('sellerId', 'name profileImage location.city')
          .lean(),
        BrowsingHistory.findOne({ userId: req.user._id })
          .select('recentlyViewed')
          .populate({
            path: 'recentlyViewed.listingId',
            select:
              'title price previousPrice originalPrice images status location.city condition category sellerId',
          })
          .lean(),
        getExcludedPublicSellerIds().catch(() => []),
        Listing.find({
          status: LISTING_STATUSES.ACTIVE,
          sellerId: { $ne: req.user._id },
          $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
        })
          .select(
            'title price previousPrice originalPrice images status location.city condition category sellerId negotiable viewsCount createdAt'
          )
          .sort({ viewsCount: -1, createdAt: -1 })
          .limit(18)
          .populate('sellerId', 'name profileImage location.city')
          .lean(),
      ])
    : Promise.resolve(null);

  const [
    [
      favouritesCount,
      buyerConversations,
      ordersCount,
      unreadNotificationsCount,
      offersCount,
      openDisputesCount,
      savedSearchesCount,
      priceAlertsCount,
    ],
    overviewResults,
  ] = await Promise.all([summaryPromise, overviewPromise]);

  const activeChatsCount = buyerConversations.length;
  const unreadMessagesCount = buyerConversations.reduce(
    (sum, c) => sum + (c.unreadByBuyer || 0),
    0
  );

  let overview;
  if (overviewResults) {
    const [
      recentConversations,
      recentOffers,
      recentOrders,
      recentNotifications,
      recentWishlist,
      historyDoc,
      excludedSellerIds,
      candidateRecommendations,
    ] = overviewResults;

    const excludedSet = new Set((excludedSellerIds || []).map((id) => id.toString()));
    const eligibleRecs = (candidateRecommendations || []).filter((item) => {
      const sid =
        item?.sellerId && typeof item.sellerId === 'object'
          ? item.sellerId._id?.toString()
          : item?.sellerId?.toString();
      return !sid || !excludedSet.has(sid);
    });

    if (city) {
      eligibleRecs.sort((a, b) => {
        const aMatch = (a?.location?.city || '').toLowerCase() === city ? 1 : 0;
        const bMatch = (b?.location?.city || '').toLowerCase() === city ? 1 : 0;
        return bMatch - aMatch;
      });
    }

    overview = {
      conversations: (recentConversations || []).slice(0, 8),
      offers: recentOffers || [],
      orders: recentOrders || [],
      notifications: recentNotifications || [],
      wishlist: recentWishlist || [],
      recentlyViewed: (historyDoc?.recentlyViewed || []).filter((r) => r?.listingId).slice(0, 6),
      recommendations: eligibleRecs.slice(0, 6),
    };
  }

  res.status(200).json(
    new ApiResponse(
      200,
      {
        roles: req.user.getEffectiveRoles(),
        role: req.user.role,
        summary: {
          favouritesCount,
          activeChatsCount,
          enquiriesCount: activeChatsCount,
          unreadMessagesCount,
          ordersCount,
          unreadNotificationsCount,
          offersCount,
          openDisputesCount,
          savedSearchesCount,
          priceAlertsCount,
          voiceSessionsCount: 0,
        },
        ...(overview ? { overview } : {}),
      },
      'Buyer dashboard summary'
    )
  );
});

// @desc    Get Approved Seller Listing Summary Dashboard Counts
// @route   GET /api/users/seller-dashboard
// @access  Private (Approved Seller Only)
// Ye function user controller ke 'get seller dashboard' operation se related hai — approved seller ke total, active, pending, sold ads aur favourites totals return karta hai.
export const getSellerDashboard = asyncHandler(async (req, res) => {
  const listings = await Listing.find({ sellerId: req.user._id }).select('status favouritesCount');
  const totalListings = listings.length;
  const activeListings = listings.filter((l) => l.status === LISTING_STATUSES.ACTIVE).length;
  const pendingListings = listings.filter((l) => l.status === LISTING_STATUSES.PENDING_APPROVAL).length;
  const soldListings = listings.filter((l) => l.status === LISTING_STATUSES.SOLD).length;
  const totalFavourites = listings.reduce((sum, l) => sum + (l.favouritesCount || 0), 0);

  res.status(200).json(
    new ApiResponse(
      200,
      {
        roles: req.user.getEffectiveRoles(),
        role: req.user.role,
        summary: {
          totalListings,
          activeListings,
          pendingListings,
          soldListings,
          totalFavourites,
        },
      },
      'Seller dashboard summary'
    )
  );
});

// @desc    Get High-Level Admin Overview Summary Counters
// @route   GET /api/users/admin-dashboard
// @access  Private (Admin / Super Admin)
// Ye function user controller ke 'get admin dashboard' operation se related hai — total buyers, total listings, pending approvals aur open disputes counts Admin ko deta hai.
export const getAdminDashboard = asyncHandler(async (req, res) => {
  const [totalUsers, totalListings, pendingApprovals, openReports] = await Promise.all([
    User.countDocuments({ roles: USER_ROLES.BUYER }),
    Listing.countDocuments(),
    Listing.countDocuments({ status: LISTING_STATUSES.PENDING_APPROVAL }),
    SupportTicket.countDocuments({ status: { $in: ['OPEN', 'IN_PROGRESS'] } }),
  ]);

  res.status(200).json(
    new ApiResponse(
      200,
      {
        roles: req.user.getEffectiveRoles(),
        role: req.user.role,
        summary: {
          totalUsers,
          totalListings,
          pendingApprovals,
          openReports,
          riskAlerts: 0,
        },
      },
      'Admin dashboard summary'
    )
  );
});
