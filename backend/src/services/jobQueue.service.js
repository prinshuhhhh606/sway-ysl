import crypto from 'node:crypto';
import { JOB_TYPES, ScheduledJob } from '../models/ScheduledJob.js';
import { Listing, LISTING_STATUSES, INVENTORY_STATUSES } from '../models/Listing.js';
import { Offer, OFFER_STATUSES } from '../models/Offer.js';
import { Order, ORDER_STATUSES, PAYMENT_STATUSES } from '../models/Order.js';
import { SellerCoupon } from '../models/SellerCoupon.js';
import { Transaction, TRANSACTION_STATUSES, TRANSACTION_TYPES } from '../models/Transaction.js';
import { Reservation, RESERVATION_STATUSES } from '../models/Reservation.js';
import { Promotion, PROMOTION_STATUSES } from '../models/Promotion.js';
import { PlatformConfig } from '../models/PlatformConfig.js';
import { SellerSession } from '../models/SellerSession.js';
import { Deal, DEAL_COMPLETION_STATUSES, DEAL_STATUSES } from '../models/Deal.js';
import { NOTIFICATION_TYPES } from '../models/Notification.js';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { createNotification } from './notification.service.js';
import {
  evaluateSavedSearchesForListing,
  runScheduledSavedSearchDigests,
} from './discovery.service.js';
import { emitToUser } from '../socket/index.js';
import { releaseListingQuantity } from '../utils/listingInventory.js';

let workerTimer = null;
let isSweepRunning = false;
const WORKER_ID = `worker-${process.pid}-${crypto.randomBytes(3).toString('hex')}`;
const LOCK_STALE_MS = 5 * 60 * 1000;
const LISTING_DURATION_DAYS = 30;
const MAX_JOB_ATTEMPTS = 3;

// @desc    Schedule an idempotent delayed background job (cancelling prior pending jobs of same type/entity)
// @layer   Job Queue Service
// @access  Internal
// Ye function jobQueue service ke 'enqueueScheduledJob' operation se related hai — naya scheduled job (listing publish/expire, offer expiry, unpaid order cleanup) queue karta hai.
export async function enqueueScheduledJob({ jobType, entityType, entityId, runAt, payload = {} }) {
  if (!entityId || !runAt) return null;
  await ScheduledJob.updateMany(
    { jobType, entityId, status: 'PENDING' },
    { $set: { status: 'CANCELLED' } }
  );
  return ScheduledJob.create({
    jobType,
    entityType,
    entityId,
    runAt: new Date(runAt),
    status: 'PENDING',
    payload,
  });
}

// @desc    Cancel pending background jobs for an entity (e.g. when sold/verified/withdrawn early)
// @layer   Job Queue Service
// @access  Internal
// Ye function jobQueue service ke 'cancelEntityJobs' operation se related hai — order confirm ya offer cancel hone par pending expiry jobs cancel karta hai.
export async function cancelEntityJobs(entityId, jobTypes = []) {
  const filter = { entityId, status: 'PENDING' };
  if (jobTypes.length) {
    filter.jobType = { $in: jobTypes };
  }
  await ScheduledJob.updateMany(filter, { $set: { status: 'CANCELLED' } });
}

// @desc    Publish a scheduled listing at runAt time, notify matching saved searches, and enqueue expiry timers
// @layer   Job Processor
// @access  Internal
// Ye processor scheduled publish time par listing ko ACTIVE/PENDING_APPROVAL karta hai aur saved-search alerts trigger karta hai.
async function processPublishListingJob(job) {
  const listing = await Listing.findById(job.entityId);
  if (!listing) return;
  if (![LISTING_STATUSES.DRAFT, LISTING_STATUSES.PENDING_APPROVAL].includes(listing.status)) {
    return;
  }

  const [now, cfg] = [new Date(), await PlatformConfig.findOne({ key: 'GLOBAL' }).select('autoApproveListings')];
  const autoApprove = typeof cfg?.autoApproveListings === 'boolean' ? cfg.autoApproveListings : env.autoApproveListings;
  const nextStatus = autoApprove
    ? LISTING_STATUSES.ACTIVE
    : LISTING_STATUSES.PENDING_APPROVAL;
  const expiresAt = new Date(now.getTime() + LISTING_DURATION_DAYS * 24 * 60 * 60 * 1000);

  listing.status = nextStatus;
  if (nextStatus === LISTING_STATUSES.ACTIVE) {
    listing.publishedAt = now;
  }
  listing.expiresAt = expiresAt;
  listing.scheduledPublishAt = null;
  await listing.save();

  if (nextStatus === LISTING_STATUSES.ACTIVE) {
    await evaluateSavedSearchesForListing(listing);
  }

  await enqueueScheduledJob({
    jobType: JOB_TYPES.EXPIRY_REMINDER,
    entityType: 'Listing',
    entityId: listing._id,
    runAt: new Date(expiresAt.getTime() - 3 * 24 * 60 * 60 * 1000),
  });
  await enqueueScheduledJob({
    jobType: JOB_TYPES.EXPIRE_LISTING,
    entityType: 'Listing',
    entityId: listing._id,
    runAt: expiresAt,
  });

  await createNotification({
    userId: listing.sellerId,
    type: NOTIFICATION_TYPES.LISTING_SCHEDULED_PUBLISHED,
    title: 'Scheduled listing triggered',
    body:
      nextStatus === LISTING_STATUSES.ACTIVE
        ? `"${listing.title}" is now live on SWAYYSL.`
        : `"${listing.title}" has been submitted for approval as scheduled.`,
    link: '/seller/listings',
    metadata: { listingId: listing._id },
  });
}

// @desc    Mark an ACTIVE listing as EXPIRED after its 30-day lifespan and notify seller via socket/in-app
// @layer   Job Processor
// @access  Internal
// Ye processor 30-day listing window complete hone par product ko EXPIRED mark karke seller ko notify karta hai.
async function processExpireListingJob(job) {
  const listing = await Listing.findOneAndUpdate(
    { _id: job.entityId, status: LISTING_STATUSES.ACTIVE },
    {
      $set: { status: LISTING_STATUSES.EXPIRED },
      $push: {
        statusHistory: {
          status: LISTING_STATUSES.EXPIRED,
          actorRole: 'SYSTEM',
          reason: 'Listing validity window elapsed',
        },
      },
    },
    { returnDocument: 'after' }
  );
  if (!listing) return;

  await createNotification({
    userId: listing.sellerId,
    type: NOTIFICATION_TYPES.LISTING_EXPIRED,
    title: 'Listing expired',
    body: `"${listing.title}" reached its 30-day expiry window. Renew it anytime from My Listings.`,
    link: '/seller/listings',
    metadata: { listingId: listing._id },
  });
  emitToUser(listing.sellerId, 'listing:expired', { listingId: listing._id });
}

// @desc    Dispatch once-only 3-day expiry reminder notification before a listing expires
// @layer   Job Processor
// @access  Internal
// Ye processor ad expire hone se 3 din pehle seller ko renewal reminder bhejta hai.
async function processExpiryReminderJob(job) {
  const listing = await Listing.findOneAndUpdate(
    { _id: job.entityId, status: LISTING_STATUSES.ACTIVE, expiryReminderSentAt: null },
    { $set: { expiryReminderSentAt: new Date() } },
    { returnDocument: 'after' }
  );
  if (!listing) return;

  await createNotification({
    userId: listing.sellerId,
    type: NOTIFICATION_TYPES.LISTING_EXPIRING,
    title: 'Listing expiring soon',
    body: `"${listing.title}" will expire soon. Renew now to stay visible in search.`,
    link: '/seller/listings',
    metadata: { listingId: listing._id },
  });
}

// @desc    Auto-expire unresponded buyer offers/counter-offers once deadline passes and notify both sides
// @layer   Job Processor
// @access  Internal
// Ye processor deadline nikalne par pending ya countered offer ko EXPIRED mark karke buyer-seller ko alert bhejta hai.
async function processExpireOfferJob(job) {
  const offer = await Offer.findOneAndUpdate(
    { _id: job.entityId, status: { $in: [OFFER_STATUSES.PENDING, OFFER_STATUSES.COUNTERED] } },
    { $set: { status: OFFER_STATUSES.EXPIRED } },
    { new: false }
  );
  if (!offer) return;

  await Offer.updateOne(
    { _id: offer._id },
    {
      $push: {
        history: {
          action: 'EXPIRED',
          actorId: offer.sellerId,
          actorRole: 'SYSTEM',
          price: offer.counterPrice || offer.offeredPrice,
          note: 'Offer expired automatically after deadline',
        },
      },
    }
  );

  await Promise.all([
    createNotification({
      userId: offer.sellerId,
      type: NOTIFICATION_TYPES.OFFER_EXPIRED,
      title: 'Offer expired',
      body: 'An unresponded offer on your listing has expired.',
      link: '/seller/offers',
      metadata: { offerId: offer._id, listingId: offer.listingId },
    }),
    createNotification({
      userId: offer.buyerId,
      type: NOTIFICATION_TYPES.OFFER_EXPIRED,
      title: 'Offer expired',
      body: 'Your offer validity window has elapsed.',
      link: '/buyer',
      metadata: { offerId: offer._id, listingId: offer.listingId },
    }),
  ]);
}

// @desc    Expire overdue listing inventory reservations and restore available stock count
// @layer   Job Processor
// @access  Internal
// Ye processor reservation expire hone par reservedQuantity ghatakar listing stock phir se AVAILABLE karta hai.
async function processExpireReservationJob(job) {
  const reservation = await Reservation.findOneAndUpdate(
    { _id: job.entityId, status: RESERVATION_STATUSES.ACTIVE },
    { $set: { status: RESERVATION_STATUSES.EXPIRED, releasedAt: new Date() } },
    { returnDocument: 'after' }
  );
  if (!reservation) return;

  await releaseListingQuantity(reservation.listingId, reservation.quantity);
}

// @desc    Cancel unpaid pending online checkout orders past paymentExpiresAt and release locked inventory/coupon
// @layer   Job Processor
// @access  Internal
// Ye processor timeout ke baad unpaid online orders cancel karke coupon usage aur listing inventory restore karta hai.
async function processExpireUnpaidOrderJob(job) {
  const order = await Order.findOneAndUpdate(
    {
      _id: job.entityId,
      status: ORDER_STATUSES.PENDING_PAYMENT,
      paymentStatus: PAYMENT_STATUSES.PENDING,
    },
    {
      $set: {
        status: ORDER_STATUSES.CANCELLED,
        paymentStatus: PAYMENT_STATUSES.FAILED,
        cancellationReason: 'Unpaid online checkout expired automatically',
        paymentExpiresAt: null,
      },
      $push: {
        statusHistory: {
          status: ORDER_STATUSES.CANCELLED,
          note: 'Unpaid online order expired automatically and stock released',
          updatedAt: new Date(),
        },
      },
    },
    { returnDocument: 'after' }
  );
  if (!order) return;

  const tx = await Transaction.findOneAndUpdate(
    { orderId: order._id, type: TRANSACTION_TYPES.ORDER_PAYMENT, status: TRANSACTION_STATUSES.PENDING },
    { $set: { status: TRANSACTION_STATUSES.FAILED } },
    { returnDocument: 'after' }
  );
  if (tx?.metadata?.couponId) {
    await SellerCoupon.updateOne(
      { _id: tx.metadata.couponId, usedCount: { $gt: 0 } },
      { $inc: { usedCount: -1 } }
    ).catch(() => {});
  }
  await Listing.findByIdAndUpdate(order.listingId, {
    $inc: { inventoryQuantity: order.quantity || 1 },
    $set: { status: LISTING_STATUSES.ACTIVE, inventoryStatus: INVENTORY_STATUSES.AVAILABLE },
  });
}

// @desc    End expired paid listing promotions, clear listing boostScore, and alert seller
// @layer   Job Processor
// @access  Internal
// Ye processor promotion duration khatam hone par listing spotlight/boost reset karta hai.
async function processPromotionExpiryJob(job) {
  const promo = await Promotion.findOneAndUpdate(
    { _id: job.entityId, status: PROMOTION_STATUSES.ACTIVE },
    { $set: { status: PROMOTION_STATUSES.EXPIRED } },
    { returnDocument: 'after' }
  );
  if (!promo) return;

  await Listing.updateOne(
    { _id: promo.listingId, 'activePromotion.promotionId': promo._id },
    {
      $set: {
        activePromotion: {
          planKey: '',
          planTitle: '',
          promotionId: null,
          boostScore: 0,
          expiresAt: null,
        },
      },
    }
  );

  await createNotification({
    userId: promo.sellerId,
    type: NOTIFICATION_TYPES.PROMOTION_EXPIRING,
    title: 'Listing promotion ended',
    body: `Your ${promo.planTitle} campaign has ended.`,
    link: '/seller/promotions',
    metadata: { promotionId: promo._id, listingId: promo.listingId },
  });
}

// @desc    Recover crashed RUNNING job locks past LOCK_STALE_MS (re-queueing or failing after MAX_JOB_ATTEMPTS)
// @layer   Job Queue Recovery
// @access  Internal
// Ye helper server restart ya crash ke baad stuck RUNNING jobs ke locks release ya fail mark karta hai.
async function recoverStaleLocks(now) {
  const staleCutoff = new Date(now.getTime() - LOCK_STALE_MS);
  await ScheduledJob.updateMany(
    { status: 'RUNNING', lockedAt: { $lte: staleCutoff }, attempts: { $gte: MAX_JOB_ATTEMPTS } },
    {
      $set: {
        status: 'FAILED',
        lastError: 'Worker lock timed out after max retries',
        lockedAt: null,
        lockedBy: '',
      },
    }
  );
  await ScheduledJob.updateMany(
    { status: 'RUNNING', lockedAt: { $lte: staleCutoff }, attempts: { $lt: MAX_JOB_ATTEMPTS } },
    {
      $set: {
        status: 'PENDING',
        lastError: 'Recovered stale worker lock after unexpected restart',
        lockedAt: null,
        lockedBy: '',
      },
    }
  );
}

// @desc    Atomically claim & execute due ScheduledJobs, run overdue fallback expiry sweeps & saved-search digests
// @layer   Job Queue Worker
// @access  Internal / Admin Trigger
// Ye function jobQueue service ke 'runDueJobs' operation se related hai — due background jobs lock karke execute karta hai aur expired offers/orders/listings sweep karta hai.
export async function runDueJobs(asOfDate = new Date()) {
  if (isSweepRunning) {
    return { processed: 0, skippedConcurrentSweep: true };
  }
  isSweepRunning = true;
  const now = new Date(asOfDate);

  try {
    await recoverStaleLocks(now);

    let processed = 0;
    // Atomically claim due pending jobs one by one so multi-instance workers never double-execute
    for (let i = 0; i < 50; i += 1) {
      const locked = await ScheduledJob.findOneAndUpdate(
        { status: 'PENDING', runAt: { $lte: now } },
        {
          $set: { status: 'RUNNING', lockedAt: now, lockedBy: WORKER_ID },
          $inc: { attempts: 1 },
        },
        { sort: { runAt: 1 }, returnDocument: 'after' }
      );
      if (!locked) break;

      try {
        if (locked.jobType === JOB_TYPES.PUBLISH_LISTING) {
          await processPublishListingJob(locked);
        } else if (locked.jobType === JOB_TYPES.EXPIRE_LISTING) {
          await processExpireListingJob(locked);
        } else if (locked.jobType === JOB_TYPES.EXPIRY_REMINDER) {
          await processExpiryReminderJob(locked);
        } else if (locked.jobType === JOB_TYPES.EXPIRE_OFFER) {
          await processExpireOfferJob(locked);
        } else if (locked.jobType === JOB_TYPES.EXPIRE_RESERVATION) {
          await processExpireReservationJob(locked);
        } else if (locked.jobType === JOB_TYPES.EXPIRE_UNPAID_ORDER) {
          await processExpireUnpaidOrderJob(locked);
        } else if (locked.jobType === JOB_TYPES.PROMOTION_EXPIRY_REMINDER) {
          await processPromotionExpiryJob(locked);
        } else if (locked.jobType === JOB_TYPES.EXPIRE_RIDER_ASSIGNMENT) {
          await processExpireRiderAssignmentJob(locked);
        } else if (locked.jobType === JOB_TYPES.NOTIFICATION_DISPATCH && locked.payload?.userId) {
          const { userId, type, title, body, link, metadata } = locked.payload;
          await createNotification({ userId, type, title, body, link, metadata });
        }

        locked.status = 'COMPLETED';
        locked.completedAt = new Date();
        locked.lockedAt = null;
        locked.lockedBy = '';
        await locked.save();
        processed += 1;
      } catch (err) {
        const exhausted = locked.attempts >= MAX_JOB_ATTEMPTS;
        const backoffMs = Math.min(3600 * 1000, Math.pow(2, locked.attempts) * 30 * 1000);
        locked.status = exhausted ? 'FAILED' : 'PENDING';
        if (!exhausted) {
          locked.runAt = new Date(Date.now() + backoffMs);
        }
        locked.lockedAt = null;
        locked.lockedBy = '';
        locked.lastError = err.message;
        await locked.save();
        logger.warn('Scheduled job error', { jobId: locked._id, attempts: locked.attempts, error: err.message });
      }
    }

    // Fallback sweeps for overdue listings, offers, reservations, deals & promotions (isolated try/catch per sweep)
    try {
      const dueScheduled = await Listing.find({
        status: LISTING_STATUSES.DRAFT,
        scheduledPublishAt: { $ne: null, $lte: now },
      })
        .select('_id')
        .limit(20);
      for (const lst of dueScheduled) {
        await processPublishListingJob({ entityId: lst._id });
        processed += 1;
      }
    } catch (err) {
      logger.warn('Fallback sweep PUBLISH_LISTING failed', { error: err.message });
    }

    try {
      const dueReminders = await Listing.find({
        status: LISTING_STATUSES.ACTIVE,
        expiryReminderSentAt: null,
        expiresAt: { $ne: null, $gt: now, $lte: new Date(now.getTime() + 3 * 86400000) },
      })
        .select('_id')
        .limit(20);
      for (const lst of dueReminders) {
        await processExpiryReminderJob({ entityId: lst._id });
        processed += 1;
      }
    } catch (err) {
      logger.warn('Fallback sweep EXPIRY_REMINDER failed', { error: err.message });
    }

    try {
      const expiredListings = await Listing.find({
        status: LISTING_STATUSES.ACTIVE,
        expiresAt: { $ne: null, $lte: now },
      }).limit(30);
      for (const lst of expiredListings) {
        await processExpireListingJob({ entityId: lst._id });
        processed += 1;
      }
    } catch (err) {
      logger.warn('Fallback sweep EXPIRE_LISTING failed', { error: err.message });
    }

    try {
      const expiredOffers = await Offer.find({
        status: { $in: [OFFER_STATUSES.PENDING, OFFER_STATUSES.COUNTERED] },
        expiresAt: { $ne: null, $lte: now },
      })
        .select('_id')
        .limit(30);
      for (const off of expiredOffers) {
        await processExpireOfferJob({ entityId: off._id });
        processed += 1;
      }
    } catch (err) {
      logger.warn('Fallback sweep EXPIRE_OFFER failed', { error: err.message });
    }

    try {
      const expiredReservations = await Reservation.find({
        status: RESERVATION_STATUSES.ACTIVE,
        expiresAt: { $ne: null, $lte: now },
      })
        .select('_id')
        .limit(30);
      for (const resv of expiredReservations) {
        await processExpireReservationJob({ entityId: resv._id });
        processed += 1;
      }
    } catch (err) {
      logger.warn('Fallback sweep EXPIRE_RESERVATION failed', { error: err.message });
    }

    try {
      const expiredPromos = await Promotion.find({
        status: PROMOTION_STATUSES.ACTIVE,
        expiresAt: { $ne: null, $lte: now },
      })
        .select('_id')
        .limit(25);
      for (const promo of expiredPromos) {
        await processPromotionExpiryJob({ entityId: promo._id });
        processed += 1;
      }
    } catch (err) {
      logger.warn('Fallback sweep PROMOTION_EXPIRY failed', { error: err.message });
    }

    try {
      await Deal.updateMany(
        {
          status: DEAL_STATUSES.PENDING_CONFIRMATION,
          expiresAt: { $ne: null, $lte: now },
        },
        {
          $set: {
            status: DEAL_STATUSES.CANCELLED,
            completionStatus: DEAL_COMPLETION_STATUSES.CANCELLED,
            cancellationReason: 'Deal confirmation request expired',
            cancelledAt: now,
          },
          $unset: { activeDealKey: 1 },
        }
      );
    } catch (err) {
      logger.warn('Fallback sweep EXPIRE_DEALS failed', { error: err.message });
    }

    try {
      const expiredUnpaidOrders = await Order.find({
        status: ORDER_STATUSES.PENDING_PAYMENT,
        paymentStatus: PAYMENT_STATUSES.PENDING,
        paymentExpiresAt: { $ne: null, $lte: now },
      })
        .select('_id')
        .limit(30);
      for (const ord of expiredUnpaidOrders) {
        await processExpireUnpaidOrderJob({ entityId: ord._id });
        processed += 1;
      }
    } catch (err) {
      logger.warn('Fallback sweep EXPIRE_UNPAID_ORDER failed', { error: err.message });
    }

    try {
      const { Delivery, DELIVERY_STATUSES } = await import('../models/Delivery.js');
      const timedOutDeliveries = await Delivery.find({
        status: DELIVERY_STATUSES.RIDER_ASSIGNED,
        assignmentExpiresAt: { $ne: null, $lte: now },
      })
        .select('_id riderId')
        .limit(20);
      for (const deliv of timedOutDeliveries) {
        await processExpireRiderAssignmentJob({
          entityId: deliv._id,
          payload: { riderId: deliv.riderId?.toString() },
          _fromSweep: true,
        });
        processed += 1;
      }
    } catch (err) {
      logger.warn('Fallback sweep EXPIRE_RIDER_ASSIGNMENT failed', { error: err.message });
    }

    try {
      const thirtyDaysAgo = new Date(now.getTime() - 30 * 86400000);
      await ScheduledJob.deleteMany({
        status: { $in: ['COMPLETED', 'CANCELLED'] },
        updatedAt: { $lt: thirtyDaysAgo },
      });
      await SellerSession.deleteMany({ expiresAt: { $ne: null, $lt: now } }).catch(() => {});
    } catch (err) {
      logger.warn('Temporary job/session cleanup failed', { error: err.message });
    }

    const digestSent = await runScheduledSavedSearchDigests(now).catch(() => 0);
    processed += digestSent;

    return { processed };
  } finally {
    isSweepRunning = false;
  }
}

// @desc    Start unref'd polling interval worker to execute background marketplace jobs continuously
// @layer   Job Queue Lifecycle
// @access  Internal
// Ye function har 30s mein due jobs run karne ke liye background interval worker start karta hai.
export function startJobWorker(intervalMs = 30000) {
  if (workerTimer) return workerTimer;
  workerTimer = setInterval(() => {
    // @desc    Trigger asynchronous job sweep inside polling timer logging transient errors safely
    // @layer   Job Timer Callback
    // @access  Internal
    // Ye callback background sweep chalata hai aur worker crash se bachne ke liye errors log karta hai.
    runDueJobs().catch((err) => {
      logger.warn('Job worker sweep error', { error: err.message });
    });
  }, intervalMs);
  if (typeof workerTimer.unref === 'function') {
    workerTimer.unref();
  }
  return workerTimer;
}

// @desc    Clear background job polling timer during graceful shutdown
// @layer   Job Queue Lifecycle
// @access  Internal
// Ye function shutdown ke dauran job worker interval cleanly band karta hai.
export function stopJobWorker() {
  if (workerTimer) {
    clearInterval(workerTimer);
    workerTimer = null;
  }
}

// @desc    Re-dispatch timed-out RIDER_ASSIGNED delivery to the next nearest eligible rider
// @layer   Job Worker Handler
// @access  Internal
// Ye job handler rider response timeout hone par agle nearest available rider ko delivery request bhejta hai.
async function processExpireRiderAssignmentJob(job) {
  const [{ Delivery, DELIVERY_STATUSES }, { DeliveryBoy }, { DeliveryAssignment, DELIVERY_ASSIGNMENT_STATUSES }] = await Promise.all([
    import('../models/Delivery.js'),
    import('../models/DeliveryBoy.js'),
    import('../models/DeliveryAssignment.js'),
  ]);

  const assignablePending = [
    DELIVERY_STATUSES.RIDER_ASSIGNED,
    DELIVERY_STATUSES.DELIVERY_BOY_ASSIGNED,
  ];
  const current = await Delivery.findOne({
    _id: job.entityId,
    status: { $in: assignablePending },
  });
  if (!current) return { skipped: true };

  if (
    job.payload?.riderId &&
    current.riderId &&
    current.riderId.toString() !== String(job.payload.riderId)
  ) {
    return { skipped: true, reason: 'Assignment already moved to a different rider' };
  }
  if (!job._fromSweep && current.assignmentExpiresAt && current.assignmentExpiresAt > new Date()) {
    return { skipped: true, reason: 'Assignment timeout not yet reached' };
  }

  const timedOutRiderId = current.riderId;
  const timedOutRiderUserId = current.riderUserId;
  const now = new Date();
  const reset = await Delivery.findOneAndUpdate(
    {
      _id: current._id,
      status: { $in: assignablePending },
      riderId: timedOutRiderId,
    },
    {
      $set: {
        status: DELIVERY_STATUSES.ASSIGNMENT_REJECTED,
        riderId: null,
        riderUserId: null,
        assignmentExpiresAt: null,
      },
      ...(timedOutRiderId ? { $addToSet: { rejectedRiderIds: timedOutRiderId } } : {}),
      $push: {
        statusHistory: {
          status: DELIVERY_STATUSES.ASSIGNMENT_REJECTED,
          note: 'Assigned delivery boy did not respond before timeout; Seller must assign another verified rider',
          actorRole: 'SYSTEM',
          createdAt: now,
        },
      },
    },
    { returnDocument: 'after' }
  );

  if (!reset) return { skipped: true };

  if (timedOutRiderId) {
    await DeliveryBoy.updateOne(
      { _id: timedOutRiderId, activeDeliveryId: current._id },
      { $set: { activeDeliveryId: null, isAvailable: true } }
    );
  }
  await DeliveryAssignment.updateMany(
    {
      deliveryId: current._id,
      deliveryBoyId: timedOutRiderId,
      assignmentStatus: DELIVERY_ASSIGNMENT_STATUSES.DELIVERY_BOY_ASSIGNED,
    },
    {
      $set: {
        assignmentStatus: DELIVERY_ASSIGNMENT_STATUSES.ASSIGNMENT_REJECTED,
        rejectedAt: now,
        rejectionReason: 'Assignment request timed out without rider acceptance',
      },
      $push: {
        statusHistory: {
          status: DELIVERY_ASSIGNMENT_STATUSES.ASSIGNMENT_REJECTED,
          role: 'SYSTEM',
          note: 'Assignment timed out',
          timestamp: now,
        },
      },
    }
  );

  if (timedOutRiderUserId) {
    const rejectPayload = {
      deliveryId: reset._id.toString(),
      bookingNumber: reset.bookingNumber,
      rejectedByRiderId: timedOutRiderId?.toString() || '',
      reason: 'Rider assignment timed out — awaiting Seller reassignment',
      timedOut: true,
    };
    emitToUser(timedOutRiderUserId, 'delivery:updated', {
      deliveryId: reset._id.toString(),
      status: 'ASSIGNMENT_REJECTED',
      timedOut: true,
    });
    emitToUser(reset.buyerId, 'delivery:rider-rejected', rejectPayload);
    emitToUser(reset.sellerId, 'delivery:rider-rejected', rejectPayload);
  }

  return { reassigned: false, awaitingSellerAssignment: true };
}
