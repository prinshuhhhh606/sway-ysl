import mongoose from 'mongoose';

// @desc    Conversation Abuse Report Sub-Schema
// @layer   Model / Sub-Schema
// @access  Database Layer (MongoDB)
// Ye sub-schema Conversation model ke 'chat report logging' operation se related hai — user dwara conversation ke against submit ki gayi report details store karta hai.
const reportSchema = new mongoose.Schema(
  {
    reporterId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    reason: { type: String, required: true, trim: true, maxlength: 500 },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

// @desc    Buyer-Seller Real-Time Chat Conversation Schema
// @layer   Model / Schema
// @access  Database Layer (MongoDB)
// Ye schema Conversation model ke 'listing chat thread storage' operation se related hai — listing, buyer, seller, unread counts aur block/report state maintain karta hai.
const conversationSchema = new mongoose.Schema(
  {
    listingId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Listing',
      required: true,
      index: true,
    },
    buyerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    sellerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    lastMessageText: { type: String, default: '' },
    lastMessageAt: { type: Date, default: Date.now, index: true },
    lastSenderId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    unreadBySeller: { type: Number, default: 0, min: 0 },
    unreadByBuyer: { type: Number, default: 0, min: 0 },
    archivedBySeller: { type: Boolean, default: false },
    archivedByBuyer: { type: Boolean, default: false },
    blockedBy: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    pinnedMessageIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Message' }],
    spamScore: { type: Number, default: 0 },
    suspiciousFlagged: { type: Boolean, default: false },
    autoFaqEnabled: { type: Boolean, default: true },
    reports: { type: [reportSchema], default: [] },
  },
  { timestamps: true }
);

conversationSchema.index({ listingId: 1, buyerId: 1, sellerId: 1 }, { unique: true });
conversationSchema.index({ sellerId: 1, lastMessageAt: -1 });
conversationSchema.index({ buyerId: 1, lastMessageAt: -1 });

export const Conversation = mongoose.model('Conversation', conversationSchema);
