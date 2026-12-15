import mongoose from 'mongoose';

// @desc    Global Admin/Super-Admin Delivery Pricing, Zone Serviceability & Policy Config Schema
// @layer   Model / Schema
// @access  Database Layer (MongoDB)
// Ye schema DeliveryPricing model ke 'global delivery pricing & zones config' operation se related hai — serviceable cities, pincodes, distance limits, tax aur OTP/assignment rules store karta hai.
const deliveryPricingSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true, default: 'GLOBAL' },
    serviceableCities: {
      type: [String],
      default: [
        'Indore',
        'Bhopal',
        'Mumbai',
        'Delhi',
        'New Delhi',
        'Bengaluru',
        'Bangalore',
        'Pune',
        'Hyderabad',
        'Jaipur',
        'Ahmedabad',
        'Chennai',
        'Kolkata',
        'Surat',
        'Lucknow',
        'Chandigarh',
      ],
    },
    serviceablePincodes: { type: [String], default: [] },
    maxServiceDistanceKm: { type: Number, default: 150, min: 5, max: 1000 },
    waitingChargePerMinute: { type: Number, default: 2, min: 0, max: 200 },
    enforceServiceableZones: { type: Boolean, default: true },
    taxRate: { type: Number, default: 0.05, min: 0, max: 0.5 },
    platformDeliveryFeeRate: { type: Number, default: 0.1, min: 0, max: 0.5 },
    riderAssignmentTimeoutSeconds: { type: Number, default: 180, min: 30, max: 3600 },
    riderSearchRadiusKm: { type: Number, default: 35, min: 2, max: 250 },
    otpExpiryMinutes: { type: Number, default: 180, min: 15, max: 1440 },
    otpMaxAttempts: { type: Number, default: 5, min: 2, max: 15 },
    allowCodDelivery: { type: Boolean, default: false },
    freeCancellationWindowMinutes: { type: Number, default: 30, min: 0, max: 1440 },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    policySummary: {
      type: String,
      trim: true,
      default: 'Customer selects vehicle, reviews live fare breakdown, and confirms payment before rider dispatch.',
      maxlength: 600,
    },
  },
  { timestamps: true }
);

export const DeliveryPricing = mongoose.model('DeliveryPricing', deliveryPricingSchema);
