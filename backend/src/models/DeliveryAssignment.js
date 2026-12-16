import mongoose from 'mongoose';
import { VEHICLE_TYPES } from './Vehicle.js';

// @desc    DeliveryAssignment Lifecycle Status Constants
// @layer   Model / Constants
// @access  Internal
// Ye constants Seller-controlled delivery assignment se lekar Delivery Boy pickup, transit aur doorstep completion tak ke status track karte hain.
export const DELIVERY_ASSIGNMENT_STATUSES = Object.freeze({
  DELIVERY_BOY_ASSIGNED: 'DELIVERY_BOY_ASSIGNED',
  ASSIGNMENT_ACCEPTED: 'ASSIGNMENT_ACCEPTED',
  ASSIGNMENT_REJECTED: 'ASSIGNMENT_REJECTED',
  PICKUP_PENDING: 'PICKUP_PENDING',
  PICKED_UP: 'PICKED_UP',
  OUT_FOR_DELIVERY: 'OUT_FOR_DELIVERY',
  REACHED_CUSTOMER_LOCATION: 'REACHED_CUSTOMER_LOCATION',
  DELIVERED: 'DELIVERED',
  DELIVERY_FAILED: 'DELIVERY_FAILED',
  CANCELLED: 'CANCELLED',
});

const ACTIVE_ASSIGNMENT_STATUSES = [
  DELIVERY_ASSIGNMENT_STATUSES.DELIVERY_BOY_ASSIGNED,
  DELIVERY_ASSIGNMENT_STATUSES.ASSIGNMENT_ACCEPTED,
  DELIVERY_ASSIGNMENT_STATUSES.PICKUP_PENDING,
  DELIVERY_ASSIGNMENT_STATUSES.PICKED_UP,
  DELIVERY_ASSIGNMENT_STATUSES.OUT_FOR_DELIVERY,
  DELIVERY_ASSIGNMENT_STATUSES.REACHED_CUSTOMER_LOCATION,
];

const assignmentHistorySchema = new mongoose.Schema(
  {
    status: { type: String, required: true },
    changedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    role: { type: String, default: 'SYSTEM' },
    note: { type: String, trim: true, default: '', maxlength: 400 },
    lat: { type: Number, default: null },
    lng: { type: Number, default: null },
    timestamp: { type: Date, default: Date.now },
  },
  { _id: false }
);

// @desc    Seller-Assigned Delivery Boy Task, Proof of Delivery & Timeline Schema
// @layer   Model / Schema
// @access  Database Layer (MongoDB)
// Ye model har Seller-controlled rider assignment ka full audit record (assignedVehicle, timestamps, OTP proof aur statusHistory) store karta hai.
const deliveryAssignmentSchema = new mongoose.Schema(
  {
    deliveryRequestId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'DeliveryRequest',
      default: null,
      index: true,
    },
    deliveryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Delivery',
      default: null,
    },
    orderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Order',
      required: true,
      index: true,
    },
    deliveryBoyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'DeliveryBoy',
      required: true,
      index: true,
    },
    deliveryBoyUserId: {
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
    buyerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    assignedById: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    assignedVehicle: {
      vehicleType: { type: String, enum: Object.values(VEHICLE_TYPES), required: true },
      vehicleModel: { type: String, trim: true, default: '' },
      registrationNumber: { type: String, trim: true, default: '' },
      maxWeightKg: { type: Number, default: 0 },
    },
    assignedAt: { type: Date, default: Date.now },
    acceptedAt: { type: Date, default: null },
    reachedPickupAt: { type: Date, default: null },
    pickupAt: { type: Date, default: null },
    outForDeliveryAt: { type: Date, default: null },
    reachedCustomerAt: { type: Date, default: null },
    deliveredAt: { type: Date, default: null },
    rejectedAt: { type: Date, default: null },
    failedAt: { type: Date, default: null },
    assignmentStatus: {
      type: String,
      enum: Object.values(DELIVERY_ASSIGNMENT_STATUSES),
      default: DELIVERY_ASSIGNMENT_STATUSES.DELIVERY_BOY_ASSIGNED,
      index: true,
    },
    rejectionReason: { type: String, trim: true, default: '', maxlength: 400 },
    failureReason: { type: String, trim: true, default: '', maxlength: 400 },
    proofOfDelivery: {
      otpVerified: { type: Boolean, default: false },
      verifiedAt: { type: Date, default: null },
      note: { type: String, trim: true, default: '', maxlength: 400 },
      lat: { type: Number, default: null },
      lng: { type: Number, default: null },
    },
    statusHistory: {
      type: [assignmentHistorySchema],
      default: [],
    },
  },
  { timestamps: true }
);

deliveryAssignmentSchema.index({ sellerId: 1, assignmentStatus: 1, createdAt: -1 });
deliveryAssignmentSchema.index({ deliveryBoyUserId: 1, assignmentStatus: 1, createdAt: -1 });
deliveryAssignmentSchema.index(
  { deliveryId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      deliveryId: { $type: 'objectId' },
      assignmentStatus: { $in: ACTIVE_ASSIGNMENT_STATUSES },
    },
  }
);

export const DeliveryAssignment =
  mongoose.models.DeliveryAssignment ||
  mongoose.model('DeliveryAssignment', deliveryAssignmentSchema);
export default DeliveryAssignment;
