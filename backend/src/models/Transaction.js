import mongoose from 'mongoose';

// @desc    Financial Ledger Transaction Types Enum
// @layer   Model / Constants
// @access  Internal (Payments & Ledger)
// Ye constants Transaction model ke 'ledger transaction types enum' operation se related hai — order payment, platform fee, seller payout, refund aur promotion spend types define karta hai.
export const TRANSACTION_TYPES = Object.freeze({
  ORDER_PAYMENT: 'ORDER_PAYMENT',
  DELIVERY_PAYMENT: 'DELIVERY_PAYMENT',
  DELIVERY_REFUND: 'DELIVERY_REFUND',
  RIDER_EARNING: 'RIDER_EARNING',
  PLATFORM_FEE: 'PLATFORM_FEE',
  PAYOUT: 'PAYOUT',
  REFUND: 'REFUND',
  PROMOTION_PAYMENT: 'PROMOTION_PAYMENT',
});

// @desc    Transaction Settlement Statuses Enum
// @layer   Model / Constants
// @access  Internal (Payments & Ledger)
// Ye constants Transaction model ke 'settlement status enum' operation se related hai — transaction ke PENDING, COMPLETED, FAILED aur REFUNDED states define karta hai.
export const TRANSACTION_STATUSES = Object.freeze({
  PENDING: 'PENDING',
  COMPLETED: 'COMPLETED',
  FAILED: 'FAILED',
  REFUNDED: 'REFUNDED',
});

// @desc    Seller Financial Transaction Ledger Schema
// @layer   Model / Schema
// @access  Database Layer (MongoDB)
// Ye schema Transaction model ke 'financial ledger persistence' operation se related hai — grossAmount, platformFee, netAmount, Razorpay payment IDs aur payout destination store karta hai.
const transactionSchema = new mongoose.Schema(
  {
    sellerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    orderId: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', default: null },
    deliveryId: { type: mongoose.Schema.Types.ObjectId, ref: 'Delivery', default: null, index: true },
    promotionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Promotion', default: null },
    type: {
      type: String,
      enum: Object.values(TRANSACTION_TYPES),
      required: true,
      index: true,
    },
    grossAmount: { type: Number, required: true, min: 0 },
    platformFee: { type: Number, default: 0, min: 0 },
    netAmount: { type: Number, required: true },
    currency: { type: String, default: 'INR' },
    status: {
      type: String,
      enum: Object.values(TRANSACTION_STATUSES),
      default: TRANSACTION_STATUSES.PENDING,
      index: true,
    },
    provider: {
      type: String,
      enum: ['RAZORPAY', 'PLATFORM', 'BANK_PAYOUT'],
      default: 'PLATFORM',
    },
    providerOrderId: { type: String, default: '' },
    providerPaymentId: { type: String, default: '' },
    providerRefundId: { type: String },
    verifiedSignature: { type: Boolean, default: false },
    reference: { type: String, default: '' },
    payoutDestination: {
      method: { type: String, enum: ['BANK', 'UPI', ''], default: '' },
      maskedTarget: { type: String, default: '' },
    },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: true }
);

transactionSchema.index({ sellerId: 1, createdAt: -1 });
transactionSchema.index({ sellerId: 1, type: 1, status: 1 });
transactionSchema.index({ providerRefundId: 1 }, { unique: true, sparse: true });

export const Transaction = mongoose.model('Transaction', transactionSchema);
