import crypto from 'node:crypto';
import { JOB_TYPES, ScheduledJob } from '../models/ScheduledJob.js';
import { Listing, LISTING_STATUSES, INVENTORY_STATUSES } from '../models/Listing.js';
import { Offer, OFFER_STATUSES } from '../models/Offer.js';
import { Reservation, RESERVATION_STATUSES } from '../models/Reservation.js';
import { Promotion, PROMOTION_STATUSES } from '../models/Promotion.js';
import { NOTIFICATION_TYPES } from '../models/Notification.js';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { createNotification } from './notification.service.js';
import {
  evaluateSavedSearchesForListing,
  runScheduledSavedSearchDigests,
} from './discovery.service.js';
import { emitToUser } from '../socket/index.js';

let workerTimer = null;
let isSweepRunning = false;
const WORKER_ID = `worker-${process.pid}-${crypto.randomBytes(3).toString('hex')}`;
const LOCK_STALE_MS = 5 * 60 * 1000;
const LISTING_DURATION_DAYS = 30;
const MAX_JOB_ATTEMPTS = 3;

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

export async function cancelEntityJobs(entityId, jobTypes = []) {
  const filter = { entityId, status: 'PENDING' };
  if (jobTypes.length) {
    filter.jobType = { $in: jobTypes };
  }
  await ScheduledJob.updateMany(filter, { $set: { status: 'CANCELLED' } });
}

async function processPublishListingJob(job) {
  const listing = await Listing.findById(job.entityId);
  if (!listing) return;
  if (![LISTING_STATUSES.DRAFT, LISTING_STATUSES.PENDING_APPROVAL].includes(listing.status)) {
    return;
  }

  const now = new Date();
  const nextStatus = env.autoApproveListings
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

async function processExpireListingJob(job) {
  const listing = await Listing.findOneAndUpdate(
    { _id: job.entityId, status: LISTING_STATUSES.ACTIVE },
    { $set: { status: LISTING_STATUSES.EXPIRED } },
    { new: true }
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

async function processExpiryReminderJob(job) {
  const listing = await Listing.findOneAndUpdate(
    { _id: job.entityId, status: LISTING_STATUSES.ACTIVE, expiryReminderSentAt: null },
    { $set: { expiryReminderSentAt: new Date() } },
    { new: true }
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

async function processExpireReservationJob(job) {
  const reservation = await Reservation.findOneAndUpdate(
    { _id: job.entityId, status: RESERVATION_STATUSES.ACTIVE },
    { $set: { status: RESERVATION_STATUSES.EXPIRED, releasedAt: new Date() } },
    { new: true }
  );
  if (!reservation) return;

  const listing = await Listing.findById(reservation.listingId);
  if (listing) {
    listing.reservedQuantity = Math.max(0, (listing.reservedQuantity || 0) - reservation.quantity);
    if (
      listing.status !== LISTING_STATUSES.SOLD &&
      listing.inventoryQuantity > listing.reservedQuantity
    ) {
      listing.inventoryStatus = INVENTORY_STATUSES.AVAILABLE;
    }
    await listing.save();
  }
}

async function processPromotionExpiryJob(job) {
  const promo = await Promotion.findOneAndUpdate(
    { _id: job.entityId, status: PROMOTION_STATUSES.ACTIVE },
    { $set: { status: PROMOTION_STATUSES.EXPIRED } },
    { new: true }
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
        { sort: { runAt: 1 }, new: true }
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
        } else if (locked.jobType === JOB_TYPES.PROMOTION_EXPIRY_REMINDER) {
          await processPromotionExpiryJob(locked);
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

    // Fallback sweeps for overdue listings, offers, reservations without explicit job rows
    const expiredListings = await Listing.find({
      status: LISTING_STATUSES.ACTIVE,
      expiresAt: { $ne: null, $lte: now },
    }).limit(30);
    for (const lst of expiredListings) {
      await processExpireListingJob({ entityId: lst._id });
      processed += 1;
    }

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

    const digestSent = await runScheduledSavedSearchDigests(now).catch(() => 0);
    processed += digestSent;

    return { processed };
  } finally {
    isSweepRunning = false;
  }
}

export function startJobWorker(intervalMs = 30000) {
  if (workerTimer) return workerTimer;
  workerTimer = setInterval(() => {
    runDueJobs().catch((err) => {
      logger.warn('Job worker sweep error', { error: err.message });
    });
  }, intervalMs);
  if (typeof workerTimer.unref === 'function') {
    workerTimer.unref();
  }
  return workerTimer;
}

export function stopJobWorker() {
  if (workerTimer) {
    clearInterval(workerTimer);
    workerTimer = null;
  }
}
