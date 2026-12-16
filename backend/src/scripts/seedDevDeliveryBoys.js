import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import { connectDB, disconnectDB } from '../config/db.js';
import { ensureDefaultCatalog } from '../config/seedDefaults.js';
import { logger } from '../config/logger.js';
import { DeliveryBoy, RIDER_VERIFICATION_STATUSES } from '../models/DeliveryBoy.js';
import { VEHICLE_TYPES } from '../models/Vehicle.js';
import { RIDER_STATUSES, User, USER_ROLES } from '../models/User.js';

export const DEV_SAMPLE_DELIVERY_BOYS = Object.freeze([
  {
    fullName: 'Rahul',
    email: 'rahul.bike.rider@dev.swayysl.local',
    phone: '+919826500101',
    vehicleType: VEHICLE_TYPES.BIKE,
    vehicleModel: 'Honda Shine 125',
    registrationNumber: 'MP09BK1001',
    maxWeightKg: 15,
    dimensionsCapacity: { lengthCm: 50, widthCm: 40, heightCm: 40 },
    documentType: 'DRIVING_LICENSE',
    documentLast4: '1001',
    city: 'Indore',
    serviceZones: ['Indore', 'Bhopal'],
    currentLocation: { lat: 22.7525, lng: 75.8932 },
  },
  {
    fullName: 'Amit',
    email: 'amit.scooter.rider@dev.swayysl.local',
    phone: '+919826500102',
    vehicleType: VEHICLE_TYPES.SCOOTER,
    vehicleModel: 'Honda Activa 6G',
    registrationNumber: 'MP09SC2002',
    maxWeightKg: 28,
    dimensionsCapacity: { lengthCm: 60, widthCm: 45, heightCm: 48 },
    documentType: 'DRIVING_LICENSE',
    documentLast4: '2002',
    city: 'Indore',
    serviceZones: ['Indore', 'Bhopal'],
    currentLocation: { lat: 22.748, lng: 75.89 },
  },
  {
    fullName: 'Vijay',
    email: 'vijay.car.rider@dev.swayysl.local',
    phone: '+919826500103',
    vehicleType: VEHICLE_TYPES.CAR,
    vehicleModel: 'Maruti Swift',
    registrationNumber: 'MP09CR3003',
    maxWeightKg: 120,
    dimensionsCapacity: { lengthCm: 130, widthCm: 95, heightCm: 80 },
    documentType: 'DRIVING_LICENSE',
    documentLast4: '3003',
    city: 'Indore',
    serviceZones: ['Indore', 'Bhopal'],
    currentLocation: { lat: 22.745, lng: 75.885 },
  },
  {
    fullName: 'Mohan',
    email: 'mohan.pickup.rider@dev.swayysl.local',
    phone: '+919826500104',
    vehicleType: VEHICLE_TYPES.PICKUP,
    vehicleModel: 'Mahindra Bolero Pickup',
    registrationNumber: 'MP09PK4004',
    maxWeightKg: 650,
    dimensionsCapacity: { lengthCm: 225, widthCm: 145, heightCm: 150 },
    documentType: 'DRIVING_LICENSE',
    documentLast4: '4004',
    city: 'Indore',
    serviceZones: ['Indore', 'Bhopal'],
    currentLocation: { lat: 22.74, lng: 75.88 },
  },
  {
    fullName: 'Rohit',
    email: 'rohit.minitruck.rider@dev.swayysl.local',
    phone: '+919826500105',
    vehicleType: VEHICLE_TYPES.MINI_TRUCK,
    vehicleModel: 'Tata Ace Gold',
    registrationNumber: 'MP09MT5005',
    maxWeightKg: 900,
    dimensionsCapacity: { lengthCm: 245, widthCm: 155, heightCm: 165 },
    documentType: 'DRIVING_LICENSE',
    documentLast4: '5005',
    city: 'Indore',
    serviceZones: ['Indore', 'Bhopal'],
    currentLocation: { lat: 22.735, lng: 75.875 },
  },
]);

function assertNotProductionEnvironment() {
  if (String(process.env.NODE_ENV || '').toLowerCase() === 'production') {
    throw new Error('Refusing to seed dev delivery partner test accounts when NODE_ENV=production');
  }
}

// @desc    Seed sample Delivery Boys across BIKE, SCOOTER, CAR, PICKUP, MINI_TRUCK in non-production DBs
// @layer   Dev / Test Utility Script
// @access  CLI / Development Only (Blocked in NODE_ENV=production)
// Ye dev-only helper testing ke liye 5 alag vehicle types (Rahul/BIKE, Amit/SCOOTER, Vijay/CAR, Mohan/PICKUP, Rohit/MINI_TRUCK) ke verified rider accounts idempotently seed karta hai.
export async function seedDevDeliveryBoys({ password = process.env.DEV_RIDER_SEED_PASSWORD } = {}) {
  assertNotProductionEnvironment();
  if (!password || String(password).length < 6) {
    throw new Error(
      'DEV_RIDER_SEED_PASSWORD env var (min 6 characters) is required to seed dev test delivery boys.'
    );
  }

  await ensureDefaultCatalog();

  const summary = [];
  for (const sample of DEV_SAMPLE_DELIVERY_BOYS) {
    let user = await User.findOne({ email: sample.email });
    if (!user) {
      user = await User.create({
        name: sample.fullName,
        email: sample.email,
        phone: sample.phone,
        password: String(password),
        role: USER_ROLES.RIDER,
        roles: [USER_ROLES.BUYER, USER_ROLES.RIDER],
        activeRole: USER_ROLES.RIDER,
        riderStatus: RIDER_STATUSES.APPROVED,
        isActive: true,
        location: {
          city: sample.city,
          state: 'Madhya Pradesh',
          pincode: '452001',
          lat: sample.currentLocation.lat,
          lng: sample.currentLocation.lng,
        },
      });
    } else {
      user.roles = Array.from(new Set([...(user.roles || []), USER_ROLES.BUYER, USER_ROLES.RIDER]));
      user.activeRole = USER_ROLES.RIDER;
      user.riderStatus = RIDER_STATUSES.APPROVED;
      user.isActive = true;
      await user.save();
    }

    let riderProfile = await DeliveryBoy.findOne({ userId: user._id });
    if (!riderProfile) {
      riderProfile = await DeliveryBoy.create({
        userId: user._id,
        fullName: sample.fullName,
        phone: sample.phone,
        email: sample.email,
        city: sample.city,
        state: 'Madhya Pradesh',
        pincode: '452001',
        serviceZones: sample.serviceZones,
        vehicleType: sample.vehicleType,
        vehicleModel: sample.vehicleModel,
        registrationNumber: sample.registrationNumber,
        maxWeightKg: sample.maxWeightKg,
        dimensionsCapacity: sample.dimensionsCapacity,
        documents: [
          {
            documentType: sample.documentType,
            documentLast4: sample.documentLast4,
            storagePath: `dev-seed/${sample.registrationNumber.toLowerCase()}.pdf`,
            uploadedAt: new Date(),
          },
        ],
        verificationStatus: RIDER_VERIFICATION_STATUSES.APPROVED,
        verifiedAt: new Date(),
        isOnline: true,
        isAvailable: true,
        currentLocation: {
          lat: sample.currentLocation.lat,
          lng: sample.currentLocation.lng,
          updatedAt: new Date(),
        },
      });
    } else {
      riderProfile.vehicleType = sample.vehicleType;
      riderProfile.vehicleModel = sample.vehicleModel;
      riderProfile.registrationNumber = sample.registrationNumber;
      riderProfile.maxWeightKg = sample.maxWeightKg;
      riderProfile.dimensionsCapacity = sample.dimensionsCapacity;
      riderProfile.verificationStatus = RIDER_VERIFICATION_STATUSES.APPROVED;
      riderProfile.isOnline = true;
      riderProfile.isAvailable = true;
      await riderProfile.save();
    }

    summary.push({
      fullName: sample.fullName,
      email: sample.email,
      vehicleType: sample.vehicleType,
      registrationNumber: sample.registrationNumber,
      riderId: riderProfile._id.toString(),
    });
  }

  return summary;
}

const isCliEntry =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isCliEntry) {
  assertNotProductionEnvironment();
  connectDB()
    .then(async () => {
      const seeded = await seedDevDeliveryBoys();
      logger.info('Seeded dev test delivery boys successfully', { count: seeded.length, seeded });
      if (mongoose.connection.readyState === 1) {
        await disconnectDB();
      }
      process.exit(0);
    })
    .catch(async (err) => {
      logger.error('Dev delivery boy seed aborted', { error: err.message });
      if (mongoose.connection.readyState === 1) {
        await disconnectDB().catch(() => {});
      }
      process.exit(1);
    });
}
