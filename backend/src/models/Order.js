import mongoose from 'mongoose';

// @desc    Online Order Status Lifecycle Enum
// @layer   Model / Constants
// @access  Internal (Order Workflow)
// Ye constants Order model ke 'order status enum' operation se related hai — checkout payment se lekar shipping, delivery, cancel aur refund tak ke order states define karta hai.
export const ORDER_STATUSES = Object.freeze({
  AWAITING_DELIVERY_SELECTION: 'AWAITING_DELIVERY_SELECTION',
  PENDING_PAYMENT: 'PENDING_PAYMENT',
  NEW: 'NEW',
  CONFIRMED: 'CONFIRMED',
  ACCEPTED: 'ACCEPTED',
  REJECTED: 'REJECTED',
  PROCESSING: 'PROCESSING',
  READY_FOR_PICKUP: 'READY_FOR_PICKUP',
  SHIPPED: 'SHIPPED',
  OUT_FOR_DELIVERY: 'OUT_FOR_DELIVERY',
  DELIVERED: 'DELIVERED',
  CANCELLED: 'CANCELLED',
  REFUND_PENDING: 'REFUND_PENDING',
  RETURN_REQUESTED: 'RETURN_REQUESTED',
  REFUNDED: 'REFUNDED',
});

// @desc    Order Payment Status Enum
// @layer   Model / Constants
// @access  Internal (Payment Workflow)
// Ye constants Order model ke 'payment status enum' operation se related hai — Razorpay aur checkout payment states (PENDING, PAID, FAILED, REFUNDED) define karta hai.
export const PAYMENT_STATUSES = Object.freeze({
  PENDING: 'PENDING',
  PAID: 'PAID',
  AUTHORIZED: 'AUTHORIZED',
  CAPTURED: 'CAPTURED',
  FAILED: 'FAILED',
  REFUND_PENDING: 'REFUND_PENDING',
  PARTIALLY_REFUNDED: 'PARTIALLY_REFUNDED',
  REFUNDED: 'REFUNDED',
});

// @desc    Order Status Timeline Sub-Schema
// @layer   Model / Sub-Schema
// @access  Database Layer (MongoDB)
// Ye sub-schema Order model ke 'order status audit log' operation se related hai — har order status transition ke saath note, actorId aur timestamp store karta hai.
const statusHistorySchema = new mongoose.Schema(
  {
    status: { type: String, required: true },
    note: { type: String, default: '' },
    actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    updatedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

// @desc    Marketplace Online Order Schema
// @layer   Model / Schema
// @access  Database Layer (MongoDB)
// Ye schema Order model ke 'checkout order & fulfillment storage' operation se related hai — product snapshot, pricing, idempotencyKey, Razorpay reference aur tracking details store karta hai.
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
    offerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Offer',
      default: null,
      index: true,
    },
    dealId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Deal',
      default: null,
    },
    deliveryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Delivery',
      default: null,
      index: true,
    },
    deliveryRequestId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'DeliveryRequest',
      default: null,
      index: true,
    },
    bookingInFlight: { type: Boolean, default: false },
    deliveryRequestInFlight: { type: Boolean, default: false },
    negotiatedPriceLocked: { type: Boolean, default: false },
    checkoutConfirmedAt: { type: Date, default: null },
    checkoutSummary: {
      productPrice: { type: Number, default: 0 },
      deliveryCharges: { type: Number, default: 0 },
      taxAmount: { type: Number, default: 0 },
      discountAmount: { type: Number, default: 0 },
      platformFee: { type: Number, default: 0 },
      totalPayable: { type: Number, default: 0 },
      chargesApprovedByBuyer: { type: Boolean, default: false },
      deliveryRequestStatus: { type: String, default: '' },
      confirmedAt: { type: Date, default: null },
    },
    deliveryMethod: {
      type: String,
      enum: ['', 'SWAYYSL_DELIVERY', 'SELLER_DELIVERY', 'SELF_PICKUP', 'MUTUAL_ARRANGEMENT'],
      default: '',
    },
    productSnapshot: {
      title: { type: String, trim: true, default: '' },
      price: { type: Number, default: 0 },
      originalPrice: { type: Number, default: 0 },
      image: { type: String, trim: true, default: '' },
      condition: { type: String, trim: true, default: '' },
      category: { type: String, trim: true, default: '' },
      sellerName: { type: String, trim: true, default: '' },
      locationCity: { type: String, trim: true, default: '' },
    },
    quantity: { type: Number, default: 1, min: 1 },
    itemPrice: { type: Number, required: true, min: 0 },
    discountAmount: { type: Number, default: 0, min: 0 },
    deliveryCharges: { type: Number, default: 0, min: 0 },
    taxAmount: { type: Number, default: 0, min: 0 },
    platformFee: { type: Number, default: 0, min: 0 },
    totalAmount: { type: Number, required: true, min: 0 },
    deliveryMode: {
      type: String,
      enum: ['STANDARD_COURIER', 'EXPRESS', 'LOCAL_PICKUP'],
      default: 'STANDARD_COURIER',
    },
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
    paymentPreference: {
      type: String,
      enum: ['UPI', 'DEBIT_CARD', 'CREDIT_CARD', 'NET_BANKING', 'COD', ''],
      default: '',
    },
    paymentReference: { type: String, trim: true, default: '' },
    idempotencyKey: { type: String, trim: true, default: '' },
    paymentExpiresAt: { type: Date, default: null },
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

orderSchema.index({ sellerId: 1, createdAt: -1 });
orderSchema.index({ sellerId: 1, status: 1, createdAt: -1 });
orderSchema.index({ sellerId: 1, deliveryId: 1, status: 1, createdAt: -1 });
orderSchema.index({ buyerId: 1, createdAt: -1 });
orderSchema.index(
  { buyerId: 1, listingId: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: 'string', $gt: '' } },
  }
);
// A deal may produce at most one order, including across concurrent API requests.
orderSchema.index(
  { dealId: 1 },
  { unique: true, partialFilterExpression: { dealId: { $type: 'objectId' } } }
);

export const Order = mongoose.model('Order', orderSchema);
