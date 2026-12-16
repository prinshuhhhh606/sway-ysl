import { Delivery, DELIVERY_STATUSES, DELIVERY_PAYMENT_STATUSES } from '../models/Delivery.js';
import { DeliveryBoy, RIDER_VERIFICATION_STATUSES } from '../models/DeliveryBoy.js';
import { DeliveryPricing } from '../models/DeliveryPricing.js';
import { Listing } from '../models/Listing.js';
import { RIDER_STATUSES, User, USER_ROLES } from '../models/User.js';
import { NOTIFICATION_TYPES } from '../models/Notification.js';
import { JOB_TYPES } from '../models/ScheduledJob.js';
import { createNotification } from './notification.service.js';
import { cancelEntityJobs, enqueueScheduledJob } from './jobQueue.service.js';
import { emitAdminEvent, emitToDelivery, emitToUser } from '../socket/index.js';
import {
  haversineDistanceKm,
  normalizeCityName,
  resolveProductPhysicalSpecs,
} from './deliveryPricing.service.js';

// @desc    Find nearest verified, online, and unencumbered DeliveryBoy matching vehicleType, capacity & zone
// @layer   Assignment Engine
// @access  Internal
// Ye function deliveryAssignment service ke 'findNearestEligibleRider' operation se related hai — nearest verified available rider ko Haversine distance aur zone match se select karta hai.
export async function findNearestEligibleRider({ delivery, excludeRiderIds = [] }) {
  const [listing, pricingCfg] = await Promise.all([
    Listing.findById(delivery.listingId).select('category title shippingWeightKg dimensions'),
    DeliveryPricing.findOne({ key: 'GLOBAL' }),
  ]);

  const physicalSpecs = resolveProductPhysicalSpecs(listing || {}, 1, delivery.packageSpecs || {});
  const maxRadiusKm = Number(pricingCfg?.riderSearchRadiusKm || 35);

  const busyAssignedRiderIds = await Delivery.distinct('riderId', {
    _id: { $ne: delivery._id },
    status: {
      $in: [
        DELIVERY_STATUSES.RIDER_ASSIGNED,
        DELIVERY_STATUSES.RIDER_ACCEPTED,
        DELIVERY_STATUSES.PICKUP_IN_PROGRESS,
        DELIVERY_STATUSES.REACHED_PICKUP,
        DELIVERY_STATUSES.PICKED_UP,
        DELIVERY_STATUSES.IN_TRANSIT,
        DELIVERY_STATUSES.REACHED_DESTINATION,
      ],
    },
    riderId: { $ne: null },
  });

  const excludedIds = [
    ...excludeRiderIds.map((id) => id.toString()),
    ...busyAssignedRiderIds.map((id) => id.toString()),
  ];

  const candidates = await DeliveryBoy.find({
    verificationStatus: RIDER_VERIFICATION_STATUSES.APPROVED,
    userId: { $ne: null },
    vehicleType: delivery.vehicleType,
    isOnline: true,
    isAvailable: true,
    activeDeliveryId: null,
    maxWeightKg: { $gte: physicalSpecs.weightKg },
    _id: { $nin: excludedIds },
  });

  // Verify User account actually holds active RIDER role and is not pending/rejected/suspended
  const candidateUserIds = candidates.map((r) => r.userId).filter(Boolean);
  const eligibleUsers = candidateUserIds.length
    ? await User.find({
        _id: { $in: candidateUserIds },
        isActive: true,
        riderStatus: { $nin: [RIDER_STATUSES.PENDING, RIDER_STATUSES.REJECTED, RIDER_STATUSES.SUSPENDED] },
        $or: [{ roles: USER_ROLES.RIDER }, { role: USER_ROLES.RIDER }],
      }).distinct('_id')
    : [];
  const eligibleUserSet = new Set(eligibleUsers.map((id) => id.toString()));

  const pickupLat = delivery.pickup?.lat;
  const pickupLng = delivery.pickup?.lng;
  const pickupCityNorm = normalizeCityName(delivery.pickup?.city || '');

  const scored = candidates
    .map((rider) => {
      if (!rider.userId || !eligibleUserSet.has(rider.userId.toString())) {
        return null;
      }
      const cap = rider.dimensionsCapacity;
      if (cap) {
        const sortedItemDims = [
          physicalSpecs.lengthCm,
          physicalSpecs.widthCm,
          physicalSpecs.heightCm,
        ].sort((a, b) => b - a);
        const sortedRiderDims = [
          Number(cap.lengthCm || 0),
          Number(cap.widthCm || 0),
          Number(cap.heightCm || 0),
        ].sort((a, b) => b - a);
        if (
          sortedRiderDims[0] > 0 &&
          (sortedItemDims[0] > sortedRiderDims[0] ||
            sortedItemDims[1] > sortedRiderDims[1] ||
            sortedItemDims[2] > sortedRiderDims[2])
        ) {
          return null;
        }
      }
      const rLat = rider.currentLocation?.lat;
      const rLng = rider.currentLocation?.lng;
      let distKm = null;

      if (Number.isFinite(rLat) && Number.isFinite(rLng) && Number.isFinite(pickupLat) && Number.isFinite(pickupLng)) {
        distKm = haversineDistanceKm(rLat, rLng, pickupLat, pickupLng);
        if (distKm > maxRadiusKm) return null;
      } else {
        const riderCityNorm = normalizeCityName(rider.city);
        const zoneMatches = (rider.serviceZones || []).some((z) => normalizeCityName(z) === pickupCityNorm);
        if (riderCityNorm !== pickupCityNorm && !zoneMatches) {
          return null;
        }
        distKm = 8;
      }

      const riderZones = (rider.serviceZones || []).map(normalizeCityName);
      if (riderZones.length > 0 && pickupCityNorm && normalizeCityName(rider.city) !== pickupCityNorm && !riderZones.includes(pickupCityNorm)) {
        return null;
      }

      const priorityScore = Number(rider.ratingAverage || 5) * 10 + Math.min(50, Number(rider.completedDeliveries || 0));
      return { rider, distanceKm: distKm, priorityScore };
    })
    .filter(Boolean)
    .sort((a, b) => {
      const distDiff = a.distanceKm - b.distanceKm;
      if (Math.abs(distDiff) > 0.5) return distDiff;
      return b.priorityScore - a.priorityScore;
    });

  return scored[0] || null;
}

// @desc    Dispatch confirmed paid delivery booking to nearest eligible rider or move to PENDING_ASSIGNMENT cleanly
// @layer   Assignment Engine
// @access  Internal
// Ye function deliveryAssignment service ke 'dispatchDeliveryToNextRider' operation se related hai — verified nearest rider ko request bhejta hai bina rider ke accept kiye confirmed maane.
export async function dispatchDeliveryToNextRider(deliveryId, { note = '', excludeRiderId = null } = {}) {
  const delivery = await Delivery.findById(deliveryId);
  if (!delivery) return null;

  if (
    delivery.paymentStatus !== DELIVERY_PAYMENT_STATUSES.PAID &&
    delivery.paymentMethod !== 'COD_DELIVERY'
  ) {
    return delivery;
  }

  if (
    ![
      DELIVERY_STATUSES.PAYMENT_COMPLETED,
      DELIVERY_STATUSES.PENDING_ASSIGNMENT,
      DELIVERY_STATUSES.RIDER_ASSIGNED,
    ].includes(delivery.status)
  ) {
    return delivery;
  }

  const pricingCfg = await DeliveryPricing.findOne({ key: 'GLOBAL' });
  const timeoutSec = Number(pricingCfg?.riderAssignmentTimeoutSeconds || 180);

  const excludeList = [...(delivery.rejectedRiderIds || [])];
  if (excludeRiderId) excludeList.push(excludeRiderId);

  const nearest = await findNearestEligibleRider({
    delivery,
    excludeRiderIds: excludeList,
  });

  if (!nearest) {
    await cancelEntityJobs(delivery._id, [JOB_TYPES.EXPIRE_RIDER_ASSIGNMENT]);
    const updated = await Delivery.findByIdAndUpdate(
      delivery._id,
      {
        $set: {
          status: DELIVERY_STATUSES.PENDING_ASSIGNMENT,
          riderId: null,
          riderUserId: null,
          assignmentExpiresAt: null,
        },
        $push: {
          statusHistory: {
            status: DELIVERY_STATUSES.PENDING_ASSIGNMENT,
            note: note || 'No nearby verified riders currently available; queued for manual assignment or retry',
            actorRole: 'SYSTEM',
            createdAt: new Date(),
          },
        },
      },
      { returnDocument: 'after' }
    );

    await createNotification({
      userId: delivery.buyerId,
      type: NOTIFICATION_TYPES.DELIVERY_BOOKED,
      category: 'DELIVERY',
      title: `Searching for rider (${delivery.bookingNumber})`,
      body: 'No rider is free near pickup right now. Your booking stays safely queued — Admin can assign manually or you may cancel.',
      link: `/buyer/delivery?booking=${delivery._id}`,
      metadata: { deliveryId: delivery._id },
    });

    emitToUser(delivery.buyerId, 'delivery:updated', {
      deliveryId: delivery._id.toString(),
      status: DELIVERY_STATUSES.PENDING_ASSIGNMENT,
    });
    const failedPayload = {
      deliveryId: delivery._id.toString(),
      bookingNumber: delivery.bookingNumber,
      status: DELIVERY_STATUSES.PENDING_ASSIGNMENT,
      vehicleType: delivery.vehicleType,
      reason: 'No matching verified online rider available right now',
    };
    emitToDelivery(delivery._id, 'delivery:assignment-failed', failedPayload);
    emitToUser(delivery.buyerId, 'delivery:assignment-failed', failedPayload);
    emitToUser(delivery.sellerId, 'delivery:assignment-failed', failedPayload);
    emitAdminEvent('DELIVERY_PENDING_ASSIGNMENT', {
      deliveryId: delivery._id.toString(),
      bookingNumber: delivery.bookingNumber,
      vehicleType: delivery.vehicleType,
      city: delivery.pickup?.city,
    });

    return updated;
  }

  const { rider, distanceKm } = nearest;
  const now = new Date();
  const expiresAt = new Date(now.getTime() + timeoutSec * 1000);

  const updated = await Delivery.findOneAndUpdate(
    {
      _id: delivery._id,
      status: {
        $in: [
          DELIVERY_STATUSES.PAYMENT_COMPLETED,
          DELIVERY_STATUSES.PENDING_ASSIGNMENT,
          DELIVERY_STATUSES.RIDER_ASSIGNED,
        ],
      },
    },
    {
      $set: {
        status: DELIVERY_STATUSES.RIDER_ASSIGNED,
        riderId: rider._id,
        riderUserId: rider.userId,
        assignmentRequestedAt: now,
        assignmentExpiresAt: expiresAt,
      },
      $inc: { assignmentAttempts: 1 },
      $push: {
        statusHistory: {
          status: DELIVERY_STATUSES.RIDER_ASSIGNED,
          note: note || `Delivery request dispatched to ${rider.fullName} (~${distanceKm} km away); awaiting rider acceptance`,
          actorRole: 'SYSTEM',
          createdAt: now,
        },
      },
    },
    { returnDocument: 'after' }
  );

  if (!updated) return delivery;

  await enqueueScheduledJob({
    jobType: JOB_TYPES.EXPIRE_RIDER_ASSIGNMENT,
    entityType: 'Delivery',
    entityId: delivery._id,
    runAt: expiresAt,
    payload: { riderId: rider._id.toString(), attempt: updated.assignmentAttempts },
  });

  await createNotification({
    userId: rider.userId,
    type: NOTIFICATION_TYPES.RIDER_ASSIGNED,
    category: 'DELIVERY',
    title: `New ${delivery.vehicleType.replace('_', ' ')} delivery request`,
    body: `Pickup in ${delivery.pickup.city} -> ${delivery.dropoff.city} (${delivery.quotation.distanceKm} km). Accept before timeout.`,
    link: '/rider',
    metadata: { deliveryId: delivery._id, expiresAt },
  });

  emitToUser(rider.userId, 'delivery:request', {
    deliveryId: delivery._id.toString(),
    bookingNumber: delivery.bookingNumber,
    vehicleType: delivery.vehicleType,
    pickupCity: delivery.pickup.city,
    dropoffCity: delivery.dropoff.city,
    distanceKm: delivery.quotation.distanceKm,
    expiresAt,
  });

  emitToUser(delivery.buyerId, 'delivery:updated', {
    deliveryId: delivery._id.toString(),
    status: DELIVERY_STATUSES.RIDER_ASSIGNED,
  });
  const offeredPayload = {
    deliveryId: delivery._id.toString(),
    bookingNumber: delivery.bookingNumber,
    status: DELIVERY_STATUSES.RIDER_ASSIGNED,
    vehicleType: delivery.vehicleType,
    riderId: rider._id.toString(),
    riderUserId: rider.userId.toString(),
    riderName: rider.fullName,
    expiresAt,
  };
  emitToDelivery(delivery._id, 'delivery:rider-assigned', offeredPayload);
  emitToUser(delivery.buyerId, 'delivery:rider-assigned', offeredPayload);
  emitToUser(delivery.sellerId, 'delivery:rider-assigned', offeredPayload);
  emitToUser(rider.userId, 'delivery:rider-assigned', offeredPayload);

  return updated;
}

// @desc    Trigger automatic dispatch for queued PENDING_ASSIGNMENT bookings when a verified rider comes online or frees up
// @layer   Assignment Engine
// @access  Internal
// Ye helper rider ke online/free hote hi PENDING_ASSIGNMENT queue me wait kar rahi matching bookings ko auto-dispatch karta hai.
export async function retryPendingDeliveriesForRider(rider) {
  if (
    !rider ||
    rider.verificationStatus !== RIDER_VERIFICATION_STATUSES.APPROVED ||
    !rider.isOnline ||
    !rider.isAvailable ||
    rider.activeDeliveryId
  ) {
    return null;
  }

  const queued = await Delivery.find({
    status: DELIVERY_STATUSES.PENDING_ASSIGNMENT,
    vehicleType: rider.vehicleType,
    rejectedRiderIds: { $ne: rider._id },
  })
    .sort({ createdAt: 1 })
    .limit(5);

  for (const candidateDelivery of queued) {
    const dispatched = await dispatchDeliveryToNextRider(candidateDelivery._id, {
      note: `Auto-dispatched once rider ${rider.fullName} came online/available`,
    });
    if (dispatched?.riderId && dispatched.riderId.toString() === rider._id.toString()) {
      return dispatched;
    }
  }
  return null;
}
