import mongoose from 'mongoose';

// @desc    Supported Delivery Vehicle Category Keys Enum
// @layer   Model / Constants
// @access  Internal (Delivery Catalog)
// Ye constants Vehicle model ke 'vehicle type catalog' operation se related hai — customer-selectable vehicles (Bicycle, Bike, Scooter, Car, Pickup, E-Rickshaw, Mini Truck) aur compatible aliases define karta hai.
export const VEHICLE_TYPES = Object.freeze({
  BICYCLE: 'BICYCLE',
  BIKE: 'BIKE',
  SCOOTER: 'SCOOTER',
  CAR: 'CAR',
  PICKUP: 'PICKUP',
  E_RICKSHAW: 'E_RICKSHAW',
  MINI_TRUCK: 'MINI_TRUCK',
  TWO_WHEELER: 'TWO_WHEELER',
  THREE_WHEELER: 'THREE_WHEELER',
  MINI_PICKUP: 'MINI_PICKUP',
  LARGE_TRANSPORT: 'LARGE_TRANSPORT',
});

export const PRIMARY_VEHICLE_TYPES = Object.freeze([
  VEHICLE_TYPES.BICYCLE,
  VEHICLE_TYPES.BIKE,
  VEHICLE_TYPES.SCOOTER,
  VEHICLE_TYPES.CAR,
  VEHICLE_TYPES.PICKUP,
  VEHICLE_TYPES.E_RICKSHAW,
  VEHICLE_TYPES.MINI_TRUCK,
]);

// @desc    Map requested vehicle type to eligible DeliveryBoy vehicle classes without downgrading capacity
// @layer   Model Helper
// @access  Internal
// Ye helper customer ki chosen vehicle category ke mutabik eligible rider vehicles return karta hai.
export const VEHICLE_COMPATIBILITY_MAP = Object.freeze({
  BICYCLE: ['BICYCLE'],
  BIKE: ['BIKE', 'TWO_WHEELER'],
  SCOOTER: ['SCOOTER', 'TWO_WHEELER', 'BIKE'],
  CAR: ['CAR'],
  PICKUP: ['PICKUP', 'MINI_PICKUP', 'MINI_TRUCK'],
  E_RICKSHAW: ['E_RICKSHAW', 'THREE_WHEELER'],
  MINI_TRUCK: ['MINI_TRUCK', 'PICKUP', 'MINI_PICKUP', 'LARGE_TRANSPORT'],
  TWO_WHEELER: ['TWO_WHEELER', 'BIKE', 'SCOOTER'],
  THREE_WHEELER: ['THREE_WHEELER', 'E_RICKSHAW'],
  MINI_PICKUP: ['MINI_PICKUP', 'PICKUP', 'MINI_TRUCK'],
  LARGE_TRANSPORT: ['LARGE_TRANSPORT', 'MINI_TRUCK', 'PICKUP'],
});

export function getCompatibleRiderVehicleTypes(requestedType) {
  return VEHICLE_COMPATIBILITY_MAP[requestedType] || [requestedType];
}

// @desc    Admin-Configurable Delivery Vehicle Capacity, Serviceability & Fare Schema
// @layer   Model / Schema
// @access  Database Layer (MongoDB)
// Ye schema Vehicle model ke 'vehicle config & capacity rules' operation se related hai — har vehicle ki max weight, dimensions, fares, tax aur supported cities store karta hai.
const vehicleSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: Object.values(VEHICLE_TYPES),
      required: true,
      unique: true,
      index: true,
    },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    tagline: { type: String, trim: true, default: '', maxlength: 140 },
    description: { type: String, trim: true, default: '', maxlength: 400 },
    imageUrl: { type: String, trim: true, default: '' },
    isPrimaryVehicle: { type: Boolean, default: true },
    maxWeightKg: { type: Number, required: true, min: 1 },
    maxDimensionsCm: {
      length: { type: Number, required: true, min: 1 },
      width: { type: Number, required: true, min: 1 },
      height: { type: Number, required: true, min: 1 },
    },
    eligibleCategories: { type: [String], default: [] },
    restrictedCategories: { type: [String], default: [] },
    baseFare: { type: Number, required: true, min: 0 },
    perKmRate: { type: Number, required: true, min: 0 },
    handlingCharge: { type: Number, default: 0, min: 0 },
    minFare: { type: Number, default: 0, min: 0 },
    waitingChargePerMin: { type: Number, default: 0, min: 0 },
    taxRate: { type: Number, default: 0.05, min: 0, max: 0.5 },
    avgSpeedKmH: { type: Number, default: 28, min: 5 },
    estimatedSpeedKmH: { type: Number, default: 28, min: 5 },
    baseEtaMins: { type: Number, default: 15, min: 5 },
    maxDistanceKm: { type: Number, default: 100, min: 1 },
    supportedCities: { type: [String], default: [] },
    isActive: { type: Boolean, default: true, index: true },
    sortOrder: { type: Number, default: 0 },
  },
  { timestamps: true }
);

export const Vehicle = mongoose.model('Vehicle', vehicleSchema);
