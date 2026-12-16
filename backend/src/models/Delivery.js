import mongoose from 'mongoose';
import { VEHICLE_TYPES } from './Vehicle.js';

// @desc    Supported Order Delivery Fulfillment Methods Enum
// @layer   Model / Constants
// @access  Internal (Delivery Workflow)
// Ye constants Delivery model ke 'delivery methods enum' operation se related hai — SWAYYSL_DELIVERY, SELLER_DELIVERY, SELF_PICKUP aur MUTUAL_ARRANGEMENT define karta hai.
export const DELIVERY_METHODS = Object.freeze({
  SWAYYSL_DELIVERY: 'SWAYYSL_DELIVERY',
  SELLER_DELIVERY: 'SELLER_DELIVERY',
  SELF_PICKUP: 'SELF_PICKUP',
  MUTUAL_ARRANGEMENT: 'MUTUAL_ARRANGEMENT',
});

// @desc    Complete Customer-Controlled Delivery Booking Status Lifecycle Enum
// @layer   Model / Constants
// @access  Internal (Delivery State Machine)
// Ye constants Delivery model ke 'delivery lifecycle statuses' operation se related hai — quotation se payment, rider assignment, pickup OTP, transit aur delivery OTP completion tak ke 16 states define karta hai.
export const DELIVERY_STATUSES = Object.freeze({
  QUOTATION_PENDING: 'QUOTATION_PENDING',
  QUOTATION_CONFIRMED: 'QUOTATION_CONFIRMED',
  DELIVERY_REQUESTED: 'DELIVERY_REQUESTED',
  SELLER_ACCEPTED: 'SELLER_ACCEPTED',
  SELLER_REJECTED: 'SELLER_REJECTED',
  AWAITING_CUSTOMER_APPROVAL: 'AWAITING_CUSTOMER_APPROVAL',
  PAYMENT_PENDING: 'PAYMENT_PENDING',
  PAYMENT_VERIFIED: 'PAYMENT_VERIFIED',
  PAYMENT_COMPLETED: 'PAYMENT_COMPLETED',
  PENDING_ASSIGNMENT: 'PENDING_ASSIGNMENT',
  DELIVERY_BOY_ASSIGNED: 'DELIVERY_BOY_ASSIGNED',
  RIDER_ASSIGNED: 'RIDER_ASSIGNED',
  ASSIGNMENT_ACCEPTED: 'ASSIGNMENT_ACCEPTED',
  RIDER_ACCEPTED: 'RIDER_ACCEPTED',
  ASSIGNMENT_REJECTED: 'ASSIGNMENT_REJECTED',
  PICKUP_PENDING: 'PICKUP_PENDING',
  PICKUP_IN_PROGRESS: 'PICKUP_IN_PROGRESS',
  REACHED_PICKUP: 'REACHED_PICKUP',
  PICKED_UP: 'PICKED_UP',
  OUT_FOR_DELIVERY: 'OUT_FOR_DELIVERY',
  IN_TRANSIT: 'IN_TRANSIT',
  REACHED_CUSTOMER_LOCATION: 'REACHED_CUSTOMER_LOCATION',
  REACHED_DESTINATION: 'REACHED_DESTINATION',
  DELIVERED: 'DELIVERED',
  DELIVERY_FAILED: 'DELIVERY_FAILED',
  FAILED: 'FAILED',
  CANCELLED: 'CANCELLED',
  REFUND_PENDING: 'REFUND_PENDING',
  REFUNDED: 'REFUNDED',
});

// @desc    Delivery Payment Processing Statuses Enum
// @layer   Model / Constants
// @access  Internal (Payment Workflow)
// Ye constants Delivery model ke 'delivery payment status enum' operation se related hai — PENDING, PROCESSING, PAID, FAILED aur REFUNDED states define karta hai.
export const DELIVERY_PAYMENT_STATUSES = Object.freeze({
  PENDING: 'PENDING',
  PROCESSING: 'PROCESSING',
  PAID: 'PAID',
  FAILED: 'FAILED',
  REFUNDED: 'REFUNDED',
});

// @desc    Delivery Status Transition & Location History Sub-Schema
// @layer   Model / Sub-Schema
// @access  Database Layer (MongoDB)
// Ye sub-schema Delivery model ke 'status timeline audit log' operation se related hai — har status change ka actor, role, note aur coordinates record karta hai.
const deliveryHistorySchema = new mongoose.Schema(
  {
    previousStatus: { type: String, trim: true, default: '' },
    status: { type: String, required: true },
    note: { type: String, trim: true, default: '', maxlength: 400 },
    actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    actorRole: { type: String, default: 'SYSTEM' },
    lat: { type: Number, default: null },
    lng: { type: Number, default: null },
    timestamp: { type: Date, default: Date.now },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

// @desc    Customer-Controlled SWAYYSL Delivery Booking, Dispatch, Live Tracking & OTP Proof Schema
// @layer   Model / Schema
// @access  Database Layer (MongoDB)
// Ye schema Delivery model ke 'end-to-end delivery orchestration' operation se related hai — order link, vehicle quotation, pickup/drop locations, payment, rider assignment aur dual OTP verification store karta hai.
const deliverySchema = new mongoose.Schema(
  {
    bookingNumber: { type: String, required: true, unique: true, index: true },
    idempotencyKey: { type: String, trim: true, default: '' },
    orderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Order',
      required: true,
    },
    listingId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Listing',
      required: true,
      index: true,
    },
    offerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Offer',
      default: null,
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
    deliveryMethod: {
      type: String,
      enum: Object.values(DELIVERY_METHODS),
      default: DELIVERY_METHODS.SWAYYSL_DELIVERY,
    },
    vehicleType: {
      type: String,
      enum: Object.values(VEHICLE_TYPES),
      required: true,
      index: true,
    },
    quotation: {
      distanceKm: { type: Number, required: true, min: 0 },
      estimatedMinutes: { type: Number, required: true, min: 5 },
      baseFare: { type: Number, required: true, min: 0 },
      distanceCharge: { type: Number, required: true, min: 0 },
      handlingCharge: { type: Number, default: 0, min: 0 },
      waitingCharge: { type: Number, default: 0, min: 0 },
      taxAmount: { type: Number, default: 0, min: 0 },
      deliveryTotal: { type: Number, required: true, min: 0 },
      productAmount: { type: Number, required: true, min: 0 },
      grandTotal: { type: Number, required: true, min: 0 },
      quotedAt: { type: Date, default: Date.now },
      expiresAt: { type: Date, default: null },
    },
    pickup: {
      contactName: { type: String, required: true, trim: true, maxlength: 80 },
      phone: { type: String, select: false, default: '' },
      maskedPhone: { type: String, trim: true, default: '' },
      addressLine: { type: String, required: true, trim: true, maxlength: 240 },
      area: { type: String, trim: true, default: '', maxlength: 100 },
      city: { type: String, required: true, trim: true, maxlength: 80 },
      state: { type: String, trim: true, default: '', maxlength: 80 },
      pincode: { type: String, trim: true, default: '', maxlength: 12 },
      lat: { type: Number, required: true },
      lng: { type: Number, required: true },
    },
    dropoff: {
      fullName: { type: String, required: true, trim: true, maxlength: 80 },
      phone: { type: String, select: false, default: '' },
      maskedPhone: { type: String, trim: true, default: '' },
      addressLine: { type: String, required: true, trim: true, maxlength: 240 },
      city: { type: String, required: true, trim: true, maxlength: 80 },
      state: { type: String, trim: true, default: '', maxlength: 80 },
      pincode: { type: String, trim: true, default: '', maxlength: 12 },
      lat: { type: Number, required: true },
      lng: { type: Number, required: true },
    },
    deliveryRequestId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'DeliveryRequest',
      default: null,
    },
    activeAssignmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'DeliveryAssignment',
      default: null,
    },
    preferredVehicle: {
      type: String,
      enum: [...Object.values(VEHICLE_TYPES), null],
      default: null,
    },
    approvedVehicle: {
      type: String,
      enum: [...Object.values(VEHICLE_TYPES), null],
      default: null,
    },
    proposedAlternativeVehicle: {
      type: String,
      enum: [...Object.values(VEHICLE_TYPES), null],
      default: null,
    },
    vehicleProposalNote: { type: String, trim: true, default: '' },
    vehicleApprovalStatus: {
      type: String,
      enum: ['NOT_REQUIRED', 'PENDING_CUSTOMER_APPROVAL', 'APPROVED', 'REJECTED'],
      default: 'NOT_REQUIRED',
    },
    sellerReviewStatus: {
      type: String,
      enum: ['PENDING_REVIEW', 'ACCEPTED', 'REJECTED', 'AWAITING_CUSTOMER_APPROVAL'],
      default: 'PENDING_REVIEW',
    },
    sellerAcceptedAt: { type: Date, default: null },
    sellerRejectedReason: { type: String, trim: true, default: '', maxlength: 400 },
    assignedBySellerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    packageSpecs: {
      weightKg: { type: Number, default: 0, min: 0 },
      lengthCm: { type: Number, default: 0, min: 0 },
      widthCm: { type: Number, default: 0, min: 0 },
      heightCm: { type: Number, default: 0, min: 0 },
      category: { type: String, trim: true, default: '' },
    },
    preferredDeliveryTime: { type: String, trim: true, default: '', maxlength: 120 },
    instructions: { type: String, trim: true, default: '', maxlength: 400 },
    paymentStatus: {
      type: String,
      enum: Object.values(DELIVERY_PAYMENT_STATUSES),
      default: DELIVERY_PAYMENT_STATUSES.PENDING,
      index: true,
    },
    paymentMethod: {
      type: String,
      enum: ['RAZORPAY', 'COD_DELIVERY'],
      default: 'RAZORPAY',
    },
    razorpayOrderId: { type: String, trim: true, default: '', index: true },
    razorpayPaymentId: { type: String, trim: true, default: '' },
    transactionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Transaction', default: null },
    paidAmount: { type: Number, default: 0, min: 0 },
    paidAt: { type: Date, default: null },
    refundStatus: {
      type: String,
      enum: ['NONE', 'PENDING', 'COMPLETED', 'FAILED'],
      default: 'NONE',
    },
    refundReference: { type: String, trim: true, default: '' },
    riderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'DeliveryBoy',
      default: null,
      index: true,
    },
    riderUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    rejectedRiderIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'DeliveryBoy' }],
    assignmentAttempts: { type: Number, default: 0, min: 0 },
    assignmentRequestedAt: { type: Date, default: null },
    assignmentExpiresAt: { type: Date, default: null },
    assignedAt: { type: Date, default: null },
    assignedVehicle: {
      vehicleType: { type: String, trim: true, default: '' },
      vehicleModel: { type: String, trim: true, default: '' },
      registrationNumber: { type: String, trim: true, default: '' },
      maxWeightKg: { type: Number, default: 0 },
    },
    sellerReadyAt: { type: Date, default: null },
    sellerReadyNote: { type: String, trim: true, default: '', maxlength: 300 },
    assignedByAdminId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    manualAssignmentReason: { type: String, trim: true, default: '' },
    estimatedPickupAt: { type: Date, default: null },
    estimatedArrivalAt: { type: Date, default: null },
    liveLocation: {
      lat: { type: Number, default: null },
      lng: { type: Number, default: null },
      heading: { type: Number, default: 0 },
      speedKmH: { type: Number, default: 0 },
      updatedAt: { type: Date, default: null },
    },
    pickupOtpHash: { type: String, select: false, default: null },
    pickupOtpPreview: { type: String, select: false, default: '' },
    pickupOtpAttempts: { type: Number, default: 0, min: 0 },
    pickupOtpExpiresAt: { type: Date, default: null },
    pickedUpAt: { type: Date, default: null },
    deliveryOtpHash: { type: String, select: false, default: null },
    deliveryOtpPreview: { type: String, select: false, default: '' },
    deliveryOtpAttempts: { type: Number, default: 0, min: 0 },
    deliveryOtpExpiresAt: { type: Date, default: null },
    deliveredAt: { type: Date, default: null },
    proofOfDeliveryNote: { type: String, trim: true, default: '', maxlength: 400 },
    riderEarningAmount: { type: Number, default: 0, min: 0 },
    failureReason: { type: String, trim: true, default: '', maxlength: 400 },
    cancellationReason: { type: String, trim: true, default: '', maxlength: 400 },
    cancelledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    complaintNotes: { type: String, trim: true, default: '', maxlength: 1000 },
    status: {
      type: String,
      enum: Object.values(DELIVERY_STATUSES),
      default: DELIVERY_STATUSES.QUOTATION_CONFIRMED,
      index: true,
    },
    statusHistory: { type: [deliveryHistorySchema], default: [] },
  },
  { timestamps: true }
);

deliverySchema.index({ buyerId: 1, createdAt: -1 });
deliverySchema.index({ sellerId: 1, createdAt: -1 });
deliverySchema.index({ sellerId: 1, status: 1, createdAt: -1 });
deliverySchema.index({ riderUserId: 1, status: 1, createdAt: -1 });
deliverySchema.index(
  { orderId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      status: {
        $in: [
          DELIVERY_STATUSES.QUOTATION_PENDING,
          DELIVERY_STATUSES.QUOTATION_CONFIRMED,
          DELIVERY_STATUSES.DELIVERY_REQUESTED,
          DELIVERY_STATUSES.SELLER_ACCEPTED,
          DELIVERY_STATUSES.AWAITING_CUSTOMER_APPROVAL,
          DELIVERY_STATUSES.PAYMENT_PENDING,
          DELIVERY_STATUSES.PAYMENT_VERIFIED,
          DELIVERY_STATUSES.PAYMENT_COMPLETED,
          DELIVERY_STATUSES.PENDING_ASSIGNMENT,
          DELIVERY_STATUSES.DELIVERY_BOY_ASSIGNED,
          DELIVERY_STATUSES.RIDER_ASSIGNED,
          DELIVERY_STATUSES.ASSIGNMENT_ACCEPTED,
          DELIVERY_STATUSES.RIDER_ACCEPTED,
          DELIVERY_STATUSES.PICKUP_PENDING,
          DELIVERY_STATUSES.PICKUP_IN_PROGRESS,
          DELIVERY_STATUSES.REACHED_PICKUP,
          DELIVERY_STATUSES.PICKED_UP,
          DELIVERY_STATUSES.OUT_FOR_DELIVERY,
          DELIVERY_STATUSES.IN_TRANSIT,
          DELIVERY_STATUSES.REACHED_CUSTOMER_LOCATION,
          DELIVERY_STATUSES.REACHED_DESTINATION,
        ],
      },
    },
  }
);
deliverySchema.index(
  { buyerId: 1, orderId: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: 'string', $gt: '' } },
  }
);

export const Delivery = mongoose.model('Delivery', deliverySchema);
