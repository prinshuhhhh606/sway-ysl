import mongoose from 'mongoose';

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

export const REPORT_STATUSES = ['NEW', 'UNDER_REVIEW', 'ACTION_REQUIRED', 'RESOLVED', 'DISMISSED'];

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
