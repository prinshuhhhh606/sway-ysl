import mongoose from 'mongoose';

export const ORDER_STATUSES = Object.freeze({
  NEW: 'NEW',
  ACCEPTED: 'ACCEPTED',
  REJECTED: 'REJECTED',
  PROCESSING: 'PROCESSING',
  SHIPPED: 'SHIPPED',
  DELIVERED: 'DELIVERED',
  CANCELLED: 'CANCELLED',
  RETURN_REQUESTED: 'RETURN_REQUESTED',
  REFUNDED: 'REFUNDED',
});

export const PAYMENT_STATUSES = Object.freeze({
  PENDING: 'PENDING',
  PAID: 'PAID',
  FAILED: 'FAILED',
  REFUNDED: 'REFUNDED',
});

const statusHistorySchema = new mongoose.Schema(
  {
    status: { type: String, required: true },
    note: { type: String, default: '' },
    actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    updatedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const orderSchema = new mongoose.Schema(
  {
    orderNumber: { type: String, required: true, unique: true, index: true },
    listingId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Listing',
      required: true,
      index: true,
    },
    sellerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    buyerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    quantity: { type: Number, default: 1, min: 1 },
    itemPrice: { type: Number, required: true, min: 0 },
    platformFee: { type: Number, default: 0, min: 0 },
    totalAmount: { type: Number, required: true, min: 0 },
    status: {
      type: String,
      enum: Object.values(ORDER_STATUSES),
      default: ORDER_STATUSES.NEW,
      index: true,
    },
    paymentStatus: {
      type: String,
      enum: Object.values(PAYMENT_STATUSES),
      default: PAYMENT_STATUSES.PENDING,
    },
    paymentMethod: {
      type: String,
      enum: ['RAZORPAY', 'UPI_ESCROW', 'COD'],
      default: 'UPI_ESCROW',
    },
    shippingAddress: {
      fullName: { type: String, trim: true, default: '' },
      line1: { type: String, trim: true, default: '' },
      city: { type: String, trim: true, default: '' },
      state: { type: String, trim: true, default: '' },
      pincode: { type: String, trim: true, default: '' },
      maskedPhone: { type: String, trim: true, default: '' },
    },
    tracking: {
      carrier: { type: String, trim: true, default: '' },
      trackingNumber: { type: String, trim: true, default: '' },
      trackingUrl: { type: String, trim: true, default: '' },
      shippedAt: { type: Date, default: null },
      deliveredAt: { type: Date, default: null },
    },
    rejectionReason: { type: String, trim: true, default: '' },
    cancellationReason: { type: String, trim: true, default: '' },
    returnReason: { type: String, trim: true, default: '' },
    statusHistory: { type: [statusHistorySchema], default: [] },
  },
  { timestamps: true }
);

orderSchema.index({ sellerId: 1, status: 1, createdAt: -1 });

export const Order = mongoose.model('Order', orderSchema);
