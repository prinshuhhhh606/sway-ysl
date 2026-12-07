import mongoose from 'mongoose';

export const NOTIFICATION_TYPES = Object.freeze({
  NEW_ENQUIRY: 'NEW_ENQUIRY',
  NEW_MESSAGE: 'NEW_MESSAGE',
  NEW_OFFER: 'NEW_OFFER',
  OFFER_ACCEPTED: 'OFFER_ACCEPTED',
  OFFER_REJECTED: 'OFFER_REJECTED',
  OFFER_COUNTERED: 'OFFER_COUNTERED',
  OFFER_EXPIRED: 'OFFER_EXPIRED',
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
  PAYMENT_RECEIVED: 'PAYMENT_RECEIVED',
  PAYOUT_UPDATED: 'PAYOUT_UPDATED',
  PROMOTION_EXPIRING: 'PROMOTION_EXPIRING',
  VERIFICATION_UPDATED: 'VERIFICATION_UPDATED',
  SUSPICIOUS_LOGIN: 'SUSPICIOUS_LOGIN',
  STAFF_INVITE: 'STAFF_INVITE',
  PLATFORM_ANNOUNCEMENT: 'PLATFORM_ANNOUNCEMENT',
  ACCOUNT_UPDATE: 'ACCOUNT_UPDATE',
});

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
      enum: ['LISTINGS', 'MESSAGES', 'OFFERS', 'ORDERS', 'PAYMENTS', 'SECURITY', 'SYSTEM'],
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
