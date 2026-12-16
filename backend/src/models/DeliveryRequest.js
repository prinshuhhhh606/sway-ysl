import mongoose from 'mongoose';
import { DELIVERY_METHODS } from './Delivery.js';
import { VEHICLE_TYPES } from './Vehicle.js';

// Ye DeliveryRequest model customer ke 4 delivery methods (SWAYYSL, Seller, Self Pickup, Mutual) aur unke confirmation workflow ko track karta hai
export const DELIVERY_REQUEST_STATUSES = Object.freeze({
  DELIVERY_REQUESTED: 'DELIVERY_REQUESTED',
  SELLER_ACCEPTED: 'SELLER_ACCEPTED',
  SELLER_REJECTED: 'SELLER_REJECTED',
  AWAITING_CUSTOMER_APPROVAL: 'AWAITING_CUSTOMER_APPROVAL',
  DELIVERY_BOY_ASSIGNED: 'DELIVERY_BOY_ASSIGNED',
  ASSIGNMENT_ACCEPTED: 'ASSIGNMENT_ACCEPTED',
  ASSIGNMENT_REJECTED: 'ASSIGNMENT_REJECTED',
  PICKUP_PENDING: 'PICKUP_PENDING',
  PICKED_UP: 'PICKED_UP',
  OUT_FOR_DELIVERY: 'OUT_FOR_DELIVERY',
  REACHED_CUSTOMER_LOCATION: 'REACHED_CUSTOMER_LOCATION',
  DELIVERED: 'DELIVERED',
  DELIVERY_FAILED: 'DELIVERY_FAILED',
  REQUESTED: 'REQUESTED',
  PENDING_SELLER_CONFIRMATION: 'PENDING_SELLER_CONFIRMATION',
  PENDING_ASSIGNMENT: 'PENDING_ASSIGNMENT',
  ACCEPTED: 'ACCEPTED',
  ASSIGNED: 'ASSIGNED',
  REJECTED: 'REJECTED',
  CANCELLED: 'CANCELLED',
});

export const TERMINAL_DELIVERY_REQUEST_STATUSES = Object.freeze([
  DELIVERY_REQUEST_STATUSES.REJECTED,
  DELIVERY_REQUEST_STATUSES.SELLER_REJECTED,
  DELIVERY_REQUEST_STATUSES.CANCELLED,
  DELIVERY_REQUEST_STATUSES.DELIVERY_FAILED,
  DELIVERY_REQUEST_STATUSES.DELIVERED,
]);

export const ACTIVE_DELIVERY_REQUEST_STATUSES = Object.freeze([
  DELIVERY_REQUEST_STATUSES.REQUESTED,
  DELIVERY_REQUEST_STATUSES.PENDING_SELLER_CONFIRMATION,
  DELIVERY_REQUEST_STATUSES.PENDING_ASSIGNMENT,
  DELIVERY_REQUEST_STATUSES.DELIVERY_REQUESTED,
  DELIVERY_REQUEST_STATUSES.SELLER_ACCEPTED,
  DELIVERY_REQUEST_STATUSES.ACCEPTED,
  DELIVERY_REQUEST_STATUSES.ASSIGNED,
  DELIVERY_REQUEST_STATUSES.DELIVERY_BOY_ASSIGNED,
  DELIVERY_REQUEST_STATUSES.ASSIGNMENT_ACCEPTED,
  DELIVERY_REQUEST_STATUSES.ASSIGNMENT_REJECTED,
  DELIVERY_REQUEST_STATUSES.PICKUP_PENDING,
  DELIVERY_REQUEST_STATUSES.PICKED_UP,
  DELIVERY_REQUEST_STATUSES.OUT_FOR_DELIVERY,
  DELIVERY_REQUEST_STATUSES.REACHED_CUSTOMER_LOCATION,
]);

export const DELIVERY_SPEEDS = Object.freeze({
  STANDARD: 'STANDARD',
  EXPRESS: 'EXPRESS',
});

export const CHARGE_APPROVAL_STATUSES = Object.freeze({
  NOT_REQUIRED: 'NOT_REQUIRED',
  PENDING_BUYER_APPROVAL: 'PENDING_BUYER_APPROVAL',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
});

const addressDetailSchema = new mongoose.Schema(
  {
    fullName: { type: String, trim: true, default: '' },
    phone: { type: String, trim: true, default: '' },
    addressLine: { type: String, trim: true, default: '' },
    city: { type: String, trim: true, default: '' },
    state: { type: String, trim: true, default: '' },
    postalCode: { type: String, trim: true, default: '' },
    landmark: { type: String, trim: true, default: '' },
  },
  { _id: false }
);

const coordinateSchema = new mongoose.Schema(
  {
    lat: { type: Number, default: null },
    lng: { type: Number, default: null },
  },
  { _id: false }
);

const partyConfirmationSchema = new mongoose.Schema(
  {
    confirmed: { type: Boolean, default: false },
    confirmedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    confirmedAt: { type: Date, default: null },
    note: { type: String, trim: true, default: '' },
  },
  { _id: false }
);

const statusHistorySchema = new mongoose.Schema(
  {
    previousStatus: { type: String, default: '' },
    status: { type: String, required: true },
    changedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    role: { type: String, default: 'SYSTEM' },
    note: { type: String, default: '' },
    timestamp: { type: Date, default: Date.now },
  },
  { _id: false }
);

const deliveryRequestSchema = new mongoose.Schema(
  {
    orderReference: { type: String, trim: true, required: true, index: true },
    idempotencyKey: { type: String, trim: true, default: '' },
    orderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Order',
      required: true,
      index: true,
    },
    dealId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Deal',
      default: null,
      index: true,
    },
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
    sellerProfileId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Seller',
      default: null,
      index: true,
    },
    deliveryMethod: {
      type: String,
      enum: Object.values(DELIVERY_METHODS),
      required: true,
      index: true,
    },
    deliverySpeed: {
      type: String,
      enum: Object.values(DELIVERY_SPEEDS),
      default: DELIVERY_SPEEDS.STANDARD,
    },
    vehicleCategory: {
      type: String,
      enum: [...Object.values(VEHICLE_TYPES), null],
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
    deliveryInstructions: { type: String, trim: true, default: '' },
    preferredDeliveryTime: { type: String, trim: true, default: '' },
    pickupAddress: {
      type: addressDetailSchema,
      default: () => ({}),
    },
    deliveryAddress: {
      type: addressDetailSchema,
      default: () => ({}),
    },
    pickupCoordinates: {
      type: coordinateSchema,
      default: () => ({}),
    },
    deliveryCoordinates: {
      type: coordinateSchema,
      default: () => ({}),
    },
    distanceKm: { type: Number, default: 0, min: 0 },
    serviceable: { type: Boolean, default: true },
    deliveryCharge: { type: Number, default: 0, min: 0 },
    sellerProposedCharge: { type: Number, default: null, min: 0 },
    taxAmount: { type: Number, default: 0, min: 0 },
    handlingFee: { type: Number, default: 0, min: 0 },
    chargeApprovalStatus: {
      type: String,
      enum: Object.values(CHARGE_APPROVAL_STATUSES),
      default: CHARGE_APPROVAL_STATUSES.NOT_REQUIRED,
    },
    estimatedDeliveryAt: { type: Date, default: null },
    deliveryStatus: {
      type: String,
      enum: Object.values(DELIVERY_REQUEST_STATUSES),
      default: DELIVERY_REQUEST_STATUSES.REQUESTED,
      index: true,
    },
    // Ye field sirf SWAYYSL_DELIVERY ke liye populate hoti hai; baki 3 methods me hamesha null rahegi
    assignedDeliveryPartnerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'DeliveryBoy',
      default: null,
      index: true,
    },
    assignedDeliveryBoyUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    activeAssignmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'DeliveryAssignment',
      default: null,
    },
    deliveryBookingId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Delivery',
      default: null,
      index: true,
    },
    pickupSchedule: {
      preferredDate: { type: String, trim: true, default: '' },
      timeSlot: { type: String, trim: true, default: '' },
      notes: { type: String, trim: true, default: '' },
      confirmedAt: { type: Date, default: null },
    },
    mutualArrangement: {
      meetingLocation: { type: String, trim: true, default: '' },
      proposedDate: { type: String, trim: true, default: '' },
      proposedTime: { type: String, trim: true, default: '' },
      lastProposedBy: { type: String, enum: ['BUYER', 'SELLER', null], default: null },
      notes: { type: String, trim: true, default: '' },
      confirmedAt: { type: Date, default: null },
    },
    pickupOtpHash: { type: String, default: '', select: false },
    pickupOtpEncrypted: { type: String, default: '', select: false },
    pickupOtpExpiresAt: { type: Date, default: null },
    pickupOtpAttempts: { type: Number, default: 0 },
    pickupOtpVerifiedAt: { type: Date, default: null },
    rejectionReason: { type: String, trim: true, default: '' },
    cancellationReason: { type: String, trim: true, default: '' },
    buyerConfirmation: {
      type: partyConfirmationSchema,
      default: () => ({ confirmed: false }),
    },
    sellerConfirmation: {
      type: partyConfirmationSchema,
      default: () => ({ confirmed: false }),
    },
    statusHistory: {
      type: [statusHistorySchema],
      default: [],
    },
  },
  { timestamps: true }
);

deliveryRequestSchema.index({ buyerId: 1, deliveryStatus: 1, createdAt: -1 });
deliveryRequestSchema.index({ sellerId: 1, createdAt: -1 });
deliveryRequestSchema.index({ sellerId: 1, deliveryStatus: 1, createdAt: -1 });
deliveryRequestSchema.index({ sellerId: 1, deliveryMethod: 1, deliveryStatus: 1, createdAt: -1 });
deliveryRequestSchema.index({ deliveryMethod: 1, deliveryStatus: 1, createdAt: -1 });
deliveryRequestSchema.index(
  { orderId: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: 'string', $gt: '' } },
  }
);

export const DeliveryRequest =
  mongoose.models.DeliveryRequest || mongoose.model('DeliveryRequest', deliveryRequestSchema);
export default DeliveryRequest;
