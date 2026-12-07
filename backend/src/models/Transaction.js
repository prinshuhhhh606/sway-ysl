import mongoose from 'mongoose';

export const TRANSACTION_TYPES = Object.freeze({
  ORDER_PAYMENT: 'ORDER_PAYMENT',
  PLATFORM_FEE: 'PLATFORM_FEE',
  PAYOUT: 'PAYOUT',
  REFUND: 'REFUND',
  PROMOTION_PAYMENT: 'PROMOTION_PAYMENT',
});

export const TRANSACTION_STATUSES = Object.freeze({
  PENDING: 'PENDING',
  COMPLETED: 'COMPLETED',
  FAILED: 'FAILED',
  REFUNDED: 'REFUNDED',
});

const transactionSchema = new mongoose.Schema(
  {
    sellerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    orderId: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', default: null },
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

export const Transaction = mongoose.model('Transaction', transactionSchema);
