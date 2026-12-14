import mongoose from 'mongoose';

// @desc    Background Scheduled Job Types Enum
// @layer   Model / Constants
// @access  Internal (Job Queue)
// Ye constants ScheduledJob model ke 'job type catalog' operation se related hai — scheduled publish, offer/listing expiry aur notification dispatch jobs define karta hai.
export const JOB_TYPES = Object.freeze({
  PUBLISH_LISTING: 'PUBLISH_LISTING',
  EXPIRE_LISTING: 'EXPIRE_LISTING',
  EXPIRY_REMINDER: 'EXPIRY_REMINDER',
  EXPIRE_OFFER: 'EXPIRE_OFFER',
  EXPIRE_RESERVATION: 'EXPIRE_RESERVATION',
  EXPIRE_UNPAID_ORDER: 'EXPIRE_UNPAID_ORDER',
  EXPIRE_RIDER_ASSIGNMENT: 'EXPIRE_RIDER_ASSIGNMENT',
  PROMOTION_EXPIRY_REMINDER: 'PROMOTION_EXPIRY_REMINDER',
  NOTIFICATION_DISPATCH: 'NOTIFICATION_DISPATCH',
});

// @desc    Database-Backed Scheduled Background Job Schema
// @layer   Model / Schema
// @access  Database Layer (MongoDB)
// Ye schema ScheduledJob model ke 'delayed/recurring job persistence' operation se related hai — job runAt time, distributed worker lock aur retry attempts track karta hai.
const scheduledJobSchema = new mongoose.Schema(
  {
    jobType: {
      type: String,
      enum: Object.values(JOB_TYPES),
      required: true,
      index: true,
    },
    entityType: { type: String, required: true },
    entityId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    runAt: { type: Date, required: true, index: true },
    status: {
      type: String,
      enum: ['PENDING', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED'],
      default: 'PENDING',
      index: true,
    },
    payload: { type: mongoose.Schema.Types.Mixed, default: {} },
    attempts: { type: Number, default: 0 },
    lockedAt: { type: Date, default: null },
    lockedBy: { type: String, default: '' },
    lastError: { type: String, default: '' },
    completedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

scheduledJobSchema.index({ status: 1, runAt: 1 });
scheduledJobSchema.index({ status: 1, lockedAt: 1 });
scheduledJobSchema.index({ jobType: 1, entityId: 1, status: 1 });

export const ScheduledJob = mongoose.model('ScheduledJob', scheduledJobSchema);
