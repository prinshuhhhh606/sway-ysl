import mongoose from 'mongoose';

// @desc    Platform Notification Types Enum
// @layer   Model / Constants
// @access  Internal (Notification Engine)
// Ye constants Notification model ke 'notification event types catalog' operation se related hai — chats, offers, deals, orders aur security alerts ke event types define karta hai.
export const NOTIFICATION_TYPES = Object.freeze({
  NEW_ENQUIRY: 'NEW_ENQUIRY',
  NEW_MESSAGE: 'NEW_MESSAGE',
  NEW_OFFER: 'NEW_OFFER',
  OFFER_ACCEPTED: 'OFFER_ACCEPTED',
  OFFER_REJECTED: 'OFFER_REJECTED',
  OFFER_COUNTERED: 'OFFER_COUNTERED',
  OFFER_EXPIRED: 'OFFER_EXPIRED',
  DEAL_CREATED: 'DEAL_CREATED',
  DEAL_CONFIRMED: 'DEAL_CONFIRMED',
  DEAL_COMPLETED: 'DEAL_COMPLETED',
  DEAL_CANCELLED: 'DEAL_CANCELLED',
  LISTING_APPROVED: 'LISTING_APPROVED',
  LISTING_REJECTED: 'LISTING_REJECTED',
  LISTING_EXPIRING: 'LISTING_EXPIRING',
  LISTING_EXPIRED: 'LISTING_EXPIRED',
  LISTING_RENEWED: 'LISTING_RENEWED',
  LISTING_SCHEDULED_PUBLISHED: 'LISTING_SCHEDULED_PUBLISHED',
  LOW_INVENTORY: 'LOW_INVENTORY',
  SAVED_SEARCH_MATCH: 'SAVED_SEARCH_MATCH',
  PRICE_DROP: 'PRICE_DROP',
  TICKET_UPDATED: 'TICKET_UPDATED',
  DISPUTE_UPDATED: 'DISPUTE_UPDATED',
  NEW_ORDER: 'NEW_ORDER',
  ORDER_CONFIRMED: 'ORDER_CONFIRMED',
  PAYMENT_RECEIVED: 'PAYMENT_RECEIVED',
  PAYMENT_FAILED: 'PAYMENT_FAILED',
  PAYOUT_UPDATED: 'PAYOUT_UPDATED',
  PROMOTION_EXPIRING: 'PROMOTION_EXPIRING',
  VERIFICATION_UPDATED: 'VERIFICATION_UPDATED',
  SUSPICIOUS_LOGIN: 'SUSPICIOUS_LOGIN',
  STAFF_INVITE: 'STAFF_INVITE',
  PLATFORM_ANNOUNCEMENT: 'PLATFORM_ANNOUNCEMENT',
  ACCOUNT_UPDATE: 'ACCOUNT_UPDATE',
  ORDER_AWAITING_DELIVERY: 'ORDER_AWAITING_DELIVERY',
  DELIVERY_BOOKED: 'DELIVERY_BOOKED',
  RIDER_ASSIGNED: 'RIDER_ASSIGNED',
  RIDER_ACCEPTED: 'RIDER_ACCEPTED',
  DELIVERY_PICKED_UP: 'DELIVERY_PICKED_UP',
  DELIVERY_IN_TRANSIT: 'DELIVERY_IN_TRANSIT',
  DELIVERY_OTP: 'DELIVERY_OTP',
  DELIVERY_COMPLETED: 'DELIVERY_COMPLETED',
  DELIVERY_FAILED: 'DELIVERY_FAILED',
  DELIVERY_CANCELLED: 'DELIVERY_CANCELLED',
  RIDER_VERIFICATION_UPDATED: 'RIDER_VERIFICATION_UPDATED',
});

// @desc    User Notification Storage Schema
// @layer   Model / Schema
// @access  Database Layer (MongoDB)
// Ye schema Notification model ke 'in-app & multi-channel notifications' operation se related hai — har user ki notifications, category, read state aur channels store karta hai.
const notificationSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    type: {
      type: String,
      enum: Object.values(NOTIFICATION_TYPES),
      required: true,
      index: true,
    },
    category: {
      type: String,
      enum: ['LISTINGS', 'MESSAGES', 'OFFERS', 'ORDERS', 'DELIVERY', 'PAYMENTS', 'SECURITY', 'SYSTEM'],
      default: 'SYSTEM',
      index: true,
    },
    title: { type: String, required: true, trim: true, maxlength: 140 },
    body: { type: String, required: true, trim: true, maxlength: 600 },
    link: { type: String, default: '/seller' },
    isRead: { type: Boolean, default: false, index: true },
    readAt: { type: Date, default: null },
    channels: {
      inApp: { type: Boolean, default: true },
      email: { type: Boolean, default: false },
      push: { type: Boolean, default: false },
    },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: true }
);

notificationSchema.index({ userId: 1, createdAt: -1 });

export const Notification = mongoose.model('Notification', notificationSchema);
