import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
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

export const getProfile = asyncHandler(async (req, res) => {
  const profile = await userService.getUserProfile(req.user._id);
  res.status(200).json(new ApiResponse(200, { user: profile }, 'Profile fetched'));
});

export const updateProfile = asyncHandler(async (req, res) => {
  const profile = await userService.updateUserProfile(req.user._id, req.body);
  res.status(200).json(new ApiResponse(200, { user: profile }, 'Profile updated'));
});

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

export const getAdminDashboard = asyncHandler(async (req, res) => {
  const [totalUsers, totalListings, pendingApprovals, openReports] = await Promise.all([
    User.countDocuments({ role: USER_ROLES.USER }),
    Listing.countDocuments(),
    Listing.countDocuments({ status: LISTING_STATUSES.PENDING_APPROVAL }),
    SupportTicket.countDocuments({ status: { $in: ['OPEN', 'IN_PROGRESS'] } }),
  ]);

  res.status(200).json(
    new ApiResponse(
      200,
      {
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
