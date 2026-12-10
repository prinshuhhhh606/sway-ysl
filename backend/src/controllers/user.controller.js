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
import { User, USER_ROLES } from '../models/User.js';
import { SupportTicket } from '../models/SupportTicket.js';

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
  const [
    favouritesCount,
    buyerConversations,
    ordersCount,
    unreadNotificationsCount,
    offersCount,
    openDisputesCount,
    savedSearchesCount,
    priceAlertsCount,
  ] = await Promise.all([
    Listing.countDocuments({ favouritedBy: req.user._id }),
    Conversation.find({ buyerId: req.user._id }).select('unreadByBuyer'),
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

  const activeChatsCount = buyerConversations.length;
  const unreadMessagesCount = buyerConversations.reduce(
    (sum, c) => sum + (c.unreadByBuyer || 0),
    0
  );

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
