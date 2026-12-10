import { Notification, NOTIFICATION_TYPES } from '../models/Notification.js';
import { Seller } from '../models/Seller.js';
import { SellerNotificationPreference } from '../models/SellerNotificationPreference.js';
import { emitToUser } from '../socket/index.js';

// @desc    Derive notification category bucket (OFFERS, MESSAGES, LISTINGS, ORDERS, PAYMENTS, SECURITY, SYSTEM)
// @layer   Service Helper
// @access  Internal
// Ye helper NOTIFICATION_TYPES ke basis par user notification preferences ki category resolve karta hai.
function resolveNotificationCategory(type) {
  if (
    [
      NOTIFICATION_TYPES.NEW_OFFER,
      NOTIFICATION_TYPES.OFFER_ACCEPTED,
      NOTIFICATION_TYPES.OFFER_REJECTED,
      NOTIFICATION_TYPES.OFFER_COUNTERED,
      NOTIFICATION_TYPES.OFFER_EXPIRED,
    ].includes(type)
  ) {
    return 'OFFERS';
  }
  if ([NOTIFICATION_TYPES.NEW_MESSAGE, NOTIFICATION_TYPES.NEW_ENQUIRY].includes(type)) {
    return 'MESSAGES';
  }
  if (
    [
      NOTIFICATION_TYPES.LISTING_APPROVED,
      NOTIFICATION_TYPES.LISTING_REJECTED,
      NOTIFICATION_TYPES.LISTING_EXPIRING,
      NOTIFICATION_TYPES.LISTING_EXPIRED,
      NOTIFICATION_TYPES.LISTING_RENEWED,
      NOTIFICATION_TYPES.LISTING_SCHEDULED_PUBLISHED,
      NOTIFICATION_TYPES.LOW_INVENTORY,
      NOTIFICATION_TYPES.SAVED_SEARCH_MATCH,
      NOTIFICATION_TYPES.PRICE_DROP,
    ].includes(type)
  ) {
    return 'LISTINGS';
  }
  if ([NOTIFICATION_TYPES.NEW_ORDER, NOTIFICATION_TYPES.TICKET_UPDATED, NOTIFICATION_TYPES.DISPUTE_UPDATED].includes(type)) {
    return 'ORDERS';
  }
  if (
    [
      NOTIFICATION_TYPES.PAYMENT_RECEIVED,
      NOTIFICATION_TYPES.PAYOUT_UPDATED,
      NOTIFICATION_TYPES.PROMOTION_EXPIRING,
    ].includes(type)
  ) {
    return 'PAYMENTS';
  }
  if (
    [
      NOTIFICATION_TYPES.SUSPICIOUS_LOGIN,
      NOTIFICATION_TYPES.VERIFICATION_UPDATED,
      NOTIFICATION_TYPES.STAFF_INVITE,
      NOTIFICATION_TYPES.ACCOUNT_UPDATE,
    ].includes(type)
  ) {
    return 'SECURITY';
  }
  return 'SYSTEM';
}

// @desc    Check per-category toggle inside SellerNotificationPreference document
// @layer   Service Helper
// @access  Internal
// Ye helper check karta hai ki user ne is notification category ke alerts enable rakhe hain ya mute kiye hain.
function isCategoryEnabled(prefDoc, category) {
  if (!prefDoc?.categories) return true;
  const map = {
    LISTINGS: prefDoc.categories.listings,
    MESSAGES: prefDoc.categories.messages,
    OFFERS: prefDoc.categories.offers,
    ORDERS: prefDoc.categories.orders,
    PAYMENTS: prefDoc.categories.payments,
    SECURITY: prefDoc.categories.security,
    SYSTEM: true,
  };
  return map[category] !== false;
}

// @desc    Persist in-app notification respecting user preferences and push live via Socket.IO
// @layer   Service
// @access  Internal
// Ye function notification service ke 'createNotification' operation se related hai — user preferences check karke Notification save karta hai aur real-time socket emit karta hai.
export async function createNotification({
  userId,
  type,
  category,
  title,
  body,
  link = '/seller',
  metadata = {},
}) {
  if (!userId) return null;

  const [sellerProfile, detailedPref] = await Promise.all([
    Seller.findOne({ userId }).select('notificationPreferences'),
    SellerNotificationPreference.findOne({ userId }),
  ]);

  const inAppEnabled = detailedPref
    ? detailedPref.inApp !== false
    : sellerProfile?.notificationPreferences?.inApp !== false;
  const emailEnabled = detailedPref
    ? Boolean(detailedPref.email)
    : Boolean(sellerProfile?.notificationPreferences?.email ?? true);
  const pushEnabled = detailedPref
    ? Boolean(detailedPref.push)
    : Boolean(sellerProfile?.notificationPreferences?.push);

  const resolvedCategory = category || resolveNotificationCategory(type);

  if (!inAppEnabled || !isCategoryEnabled(detailedPref, resolvedCategory)) {
    return null;
  }

  const notification = await Notification.create({
    userId,
    type,
    category: resolvedCategory,
    title,
    body,
    link,
    channels: {
      inApp: true,
      email: emailEnabled,
      push: pushEnabled,
    },
    metadata,
  });

  emitToUser(userId, 'notification:new', notification);
  return notification;
}
