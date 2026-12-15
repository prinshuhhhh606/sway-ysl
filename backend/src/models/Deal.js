import mongoose from 'mongoose';

// @desc    Direct Offline Deal Handoff Methods Enum
// @layer   Model / Constants
// @access  Internal (Direct Deal Flow)
// Ye constants Deal model ke 'deal handoff methods enum' operation se related hai — offline meeting, pickup ya delivery method options define karta hai.
export const DEAL_METHODS = Object.freeze({
  MEETUP_CASH: 'MEETUP_CASH',
  UPI_DIRECT: 'UPI_DIRECT',
  BANK_TRANSFER_DIRECT: 'BANK_TRANSFER_DIRECT',
  LOCAL_PICKUP: 'LOCAL_PICKUP',
  DELIVERY_DIRECT: 'DELIVERY_DIRECT',
});

// @desc    Direct Deal Status Lifecycle Enum
// @layer   Model / Constants
// @access  Internal (Direct Deal Flow)
// Ye constants Deal model ke 'deal status enum' operation se related hai — direct deal ke confirmation aur cancellation states define karta hai.
export const DEAL_STATUSES = Object.freeze({
  NEGOTIATING: 'NEGOTIATING',
  PENDING_CONFIRMATION: 'PENDING_CONFIRMATION',
  SELLER_CONFIRMED: 'SELLER_CONFIRMED',
  CUSTOMER_PROCEEDING: 'CUSTOMER_PROCEEDING',
  ORDER_CREATED: 'ORDER_CREATED',
  PAYMENT_PENDING: 'PAYMENT_PENDING',
  PAYMENT_CONFIRMED: 'PAYMENT_CONFIRMED',
  CONFIRMED: 'CONFIRMED',
  REJECTED: 'REJECTED',
  CANCELLED: 'CANCELLED',
  EXPIRED: 'EXPIRED',
  COMPLETED: 'COMPLETED',
});

// @desc    Direct Deal Mutual Completion Enum
// @layer   Model / Constants
// @access  Internal (Direct Deal Flow)
// Ye constants Deal model ke 'two-party completion states' operation se related hai — buyer aur seller dono ki mutual confirmation states track karta hai.
export const DEAL_COMPLETION_STATUSES = Object.freeze({
  NEGOTIATED: 'NEGOTIATED',
  BUYER_CONFIRMED: 'BUYER_CONFIRMED',
  SELLER_CONFIRMED: 'SELLER_CONFIRMED',
  COMPLETED: 'COMPLETED',
  CANCELLED: 'CANCELLED',
});

// @desc    Deal State Transition Audit Sub-Schema
// @layer   Model / Sub-Schema
// @access  Database Layer (MongoDB)
// Ye sub-schema Deal model ke 'deal timeline history' operation se related hai — har confirmation, cancellation ya status change ka actor aur timestamp record karta hai.
const dealHistorySchema = new mongoose.Schema(
  {
    status: {
      type: String,
      enum: [...Object.values(DEAL_STATUSES), ...Object.values(DEAL_COMPLETION_STATUSES)],
      required: true,
    },
    actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    actorRole: { type: String, enum: ['BUYER', 'SELLER', 'ADMIN', 'SUPER_ADMIN'], required: true },
    note: { type: String, trim: true, default: '', maxlength: 500 },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

// @desc    Direct C2C Offline Deal Schema
// @layer   Model / Schema
// @access  Database Layer (MongoDB)
// Ye schema Deal model ke 'offline C2C deal tracking' operation se related hai — agreed price, buyer/seller mutual confirmation timestamps aur deal completion store karta hai.
const dealSchema = new mongoose.Schema(
  {
    dealNumber: { type: String, required: true, unique: true, index: true },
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
    initiatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      index: true,
    },
    initiatedByRole: { type: String, enum: ['BUYER', 'SELLER'] },
    sellerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    offerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Offer',
      default: null,
    },
    orderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Order',
      default: null,
    },
    conversationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Conversation',
      default: null,
    },
    finalAgreedPrice: { type: Number, required: true, min: 1 },
    agreedPrice: { type: Number, min: 1, default: null },
    currency: { type: String, enum: ['INR'], default: 'INR', required: true },
    status: { type: String, enum: Object.values(DEAL_STATUSES), index: true },
    expiresAt: { type: Date, default: null, index: true },
    activeDealKey: { type: String, default: undefined },
    dealMethod: {
      type: String,
      enum: Object.values(DEAL_METHODS),
      default: DEAL_METHODS.MEETUP_CASH,
    },
    completionStatus: {
      type: String,
      enum: Object.values(DEAL_COMPLETION_STATUSES),
      default: DEAL_COMPLETION_STATUSES.NEGOTIATED,
      index: true,
    },
    meetupLocation: { type: String, trim: true, default: '', maxlength: 240 },
    meetupNote: { type: String, trim: true, default: '', maxlength: 500 },
    buyerNote: { type: String, trim: true, default: '', maxlength: 500 },
    sellerNote: { type: String, trim: true, default: '', maxlength: 500 },
    cancellationReason: { type: String, trim: true, default: '', maxlength: 500 },
    buyerConfirmedAt: { type: Date, default: null },
    sellerConfirmedAt: { type: Date, default: null },
    confirmedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    confirmedAt: { type: Date, default: null },
    customerProceededAt: { type: Date, default: null },
    orderCreatedAt: { type: Date, default: null },
    buyerCompletedAt: { type: Date, default: null },
    sellerCompletedAt: { type: Date, default: null },
    completionClaimedAt: { type: Date, default: null },
    rejectionReason: { type: String, trim: true, default: '', maxlength: 500 },
    completedAt: { type: Date, default: null },
    cancelledAt: { type: Date, default: null },
    history: { type: [dealHistorySchema], default: [] },
  },
  { timestamps: true }
);

dealSchema.index({ buyerId: 1, completionStatus: 1, createdAt: -1 });
dealSchema.index({ sellerId: 1, completionStatus: 1, createdAt: -1 });
dealSchema.index({ listingId: 1, buyerId: 1, completionStatus: 1 });
dealSchema.index({ conversationId: 1, status: 1, createdAt: -1 });
dealSchema.index({ activeDealKey: 1 }, { unique: true, sparse: true });

export const Deal = mongoose.model('Deal', dealSchema);
