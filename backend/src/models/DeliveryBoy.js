import mongoose from 'mongoose';
import { VEHICLE_TYPES } from './Vehicle.js';

// @desc    Delivery Partner Verification Statuses Enum
// @layer   Model / Constants
// @access  Internal (Rider Onboarding)
// Ye constants DeliveryBoy model ke 'rider verification lifecycle' operation se related hai — PENDING, UNDER_REVIEW, APPROVED, REJECTED aur SUSPENDED states define karta hai.
export const RIDER_VERIFICATION_STATUSES = Object.freeze({
  PENDING: 'PENDING',
  UNDER_REVIEW: 'UNDER_REVIEW',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  SUSPENDED: 'SUSPENDED',
});

// @desc    Delivery Partner KYC Document Sub-Schema
// @layer   Model / Sub-Schema
// @access  Database Layer (MongoDB)
// Ye sub-schema DeliveryBoy model ke 'rider KYC & license attachment' operation se related hai — driving license/RC/ID doc ke masked number aur verification status store karta hai.
const riderDocumentSchema = new mongoose.Schema(
  {
    documentType: { type: String, required: true, trim: true, maxlength: 60 },
    documentLast4: { type: String, trim: true, default: '', maxlength: 10 },
    storagePath: { type: String, select: false, default: '' },
    mimeType: { type: String, trim: true, default: '', maxlength: 80 },
    status: {
      type: String,
      enum: ['PENDING', 'VERIFIED', 'REJECTED'],
      default: 'PENDING',
    },
    uploadedAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

// @desc    Verified SWAYYSL Delivery Partner (Rider) Schema
// @layer   Model / Schema
// @access  Database Layer (MongoDB)
// Ye schema DeliveryBoy model ke 'delivery partner profile, vehicle capacity & geo dispatch' operation se related hai — verified riders, vehicle specs, online availability aur 2dsphere GPS track karta hai.
const deliveryBoySchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    pendingPasswordHash: { type: String, select: false, default: '' },
    fullName: { type: String, required: true, trim: true, maxlength: 80 },
    phone: { type: String, required: true, trim: true, maxlength: 20 },
    email: { type: String, trim: true, lowercase: true, default: '', maxlength: 160, index: true },
    profileImage: { type: String, default: '' },
    city: { type: String, required: true, trim: true, index: true, maxlength: 80 },
    state: { type: String, trim: true, default: '', maxlength: 80 },
    pincode: { type: String, trim: true, default: '', maxlength: 12 },
    serviceZones: { type: [String], default: [] },
    vehicleType: {
      type: String,
      enum: Object.values(VEHICLE_TYPES),
      required: true,
      index: true,
    },
    vehicleModel: { type: String, trim: true, default: '', maxlength: 100 },
    registrationNumber: { type: String, required: true, uppercase: true, trim: true, maxlength: 24 },
    maxWeightKg: { type: Number, required: true, min: 1 },
    dimensionsCapacity: {
      lengthCm: { type: Number, default: 60, min: 1 },
      widthCm: { type: Number, default: 45, min: 1 },
      heightCm: { type: Number, default: 45, min: 1 },
    },
    isOnline: { type: Boolean, default: false, index: true },
    isAvailable: { type: Boolean, default: true, index: true },
    activeDeliveryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Delivery',
      default: null,
      index: true,
    },
    currentLocation: {
      lat: { type: Number, default: null },
      lng: { type: Number, default: null },
      updatedAt: { type: Date, default: null },
    },
    geo: {
      type: {
        type: String,
        enum: ['Point'],
      },
      coordinates: {
        type: [Number],
      },
    },
    verificationStatus: {
      type: String,
      enum: Object.values(RIDER_VERIFICATION_STATUSES),
      default: RIDER_VERIFICATION_STATUSES.PENDING,
      index: true,
    },
    rejectionReason: { type: String, trim: true, default: '', maxlength: 400 },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    reviewedAt: { type: Date, default: null },
    documents: { type: [riderDocumentSchema], default: [] },
    totalDeliveries: { type: Number, default: 0, min: 0 },
    completedDeliveries: { type: Number, default: 0, min: 0 },
    rejectedRequestsCount: { type: Number, default: 0, min: 0 },
    totalEarnings: { type: Number, default: 0, min: 0 },
    ratingAverage: { type: Number, default: 5, min: 0, max: 5 },
    ratingCount: { type: Number, default: 0, min: 0 },
    deliveryHistory: {
      type: [
        new mongoose.Schema(
          {
            deliveryId: { type: mongoose.Schema.Types.ObjectId, ref: 'Delivery' },
            orderId: { type: mongoose.Schema.Types.ObjectId, ref: 'Order' },
            bookingNumber: { type: String, default: '' },
            status: { type: String, default: '' },
            vehicleType: { type: String, default: '' },
            earningAmount: { type: Number, default: 0 },
            completedAt: { type: Date, default: Date.now },
          },
          { _id: false }
        ),
      ],
      default: [],
    },
  },
  { timestamps: true }
);

deliveryBoySchema.index({ geo: '2dsphere' }, { sparse: true });
deliveryBoySchema.index({ verificationStatus: 1, vehicleType: 1, isOnline: 1, isAvailable: 1 });
deliveryBoySchema.index(
  { userId: 1 },
  { unique: true, partialFilterExpression: { userId: { $type: 'objectId' } } }
);

// @desc    Keep 2dsphere GeoJSON Point synced when DeliveryBoy lat/lng updates
// @layer   Model / Mongoose Pre-Save Hook
// @access  Internal (Geo-Indexing)
// Ye hook rider ke currentLocation lat/lng update hone par 2dsphere geo coordinates sync karta hai taaki nearest-rider search accurate chale.
deliveryBoySchema.pre('save', function syncRiderGeo() {
  const rawLat = this.currentLocation?.lat;
  const rawLng = this.currentLocation?.lng;
  const lat = rawLat !== null && rawLat !== undefined && rawLat !== '' ? Number(rawLat) : NaN;
  const lng = rawLng !== null && rawLng !== undefined && rawLng !== '' ? Number(rawLng) : NaN;
  if (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180 &&
    (lat !== 0 || lng !== 0)
  ) {
    this.geo = { type: 'Point', coordinates: [lng, lat] };
  } else {
    this.geo = undefined;
  }
});

export const DeliveryBoy = mongoose.model('DeliveryBoy', deliveryBoySchema);
