import mongoose from 'mongoose';

// @desc    Moderation Report Category Constants
// @layer   Model / Constants
// @access  Internal (Trust & Safety)
// Ye constants PlatformReport model ke 'report reason enum' operation se related hai — fraud, fake product, spam aur harassment jaise report categories define karta hai.
export const REPORT_TYPES = [
  'FAKE_PRODUCT',
  'FRAUDULENT_SELLER',
  'SPAM',
  'INAPPROPRIATE_IMAGES',
  'MISLEADING_DESCRIPTION',
  'SUSPICIOUS_ACTIVITY',
  'HARASSMENT',
  'FAKE_REVIEWS',
  'OTHER',
];

// @desc    Moderation Report Resolution Statuses
// @layer   Model / Constants
// @access  Internal (Trust & Safety)
// Ye constants PlatformReport model ke 'report ticket lifecycle' operation se related hai — admin moderation queue me report resolution stages define karta hai.
export const REPORT_STATUSES = ['NEW', 'UNDER_REVIEW', 'ACTION_REQUIRED', 'RESOLVED', 'DISMISSED'];

// @desc    Platform Abuse & Fraud Report Schema
// @layer   Model / Schema
// @access  Database Layer (MongoDB)
// Ye schema PlatformReport model ke 'user/listing/seller safety reports' operation se related hai — reporter, target entity, evidence URLs aur admin resolution note store karta hai.
const platformReportSchema = new mongoose.Schema(
  {
    reporterId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    targetType: {
      type: String,
      enum: ['LISTING', 'SELLER', 'USER', 'CONVERSATION', 'REVIEW'],
      required: true,
      index: true,
    },
    targetId: { type: String, required: true, index: true },
    reportType: { type: String, enum: REPORT_TYPES, default: 'OTHER' },
    description: { type: String, required: true, trim: true, maxlength: 1500 },
    evidenceUrls: { type: [String], default: [] },
    status: { type: String, enum: REPORT_STATUSES, default: 'NEW', index: true },
    assignedAdminId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    internalNotes: { type: String, trim: true, default: '' },
    resolutionNote: { type: String, trim: true, default: '' },
    resolvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    resolvedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

platformReportSchema.index({ reporterId: 1, targetType: 1, targetId: 1, status: 1 });

export const PlatformReport = mongoose.model('PlatformReport', platformReportSchema);
