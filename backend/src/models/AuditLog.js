import mongoose from 'mongoose';

// @desc    Immutable Audit Log Schema Definition
// @layer   Model / Schema
// @access  Database Layer (MongoDB)
// Ye schema AuditLog model ke 'tamper-proof activity logging' operation se related hai — admin/super-admin actions ka immutable audit trail store karta hai.
const auditLogSchema = new mongoose.Schema(
  {
    actorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    actorRole: {
      type: String,
      required: true,
    },
    action: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    entityType: {
      type: String,
      required: true,
      trim: true,
    },
    entityId: {
      type: String,
      default: '',
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  }
);

auditLogSchema.index({ createdAt: -1 });

// @desc    Audit Log Mutation Guard Hook
// @layer   Model / Mongoose Pre-Hook
// @access  Internal (Schema Protection)
// Ye hook AuditLog model ke 'immutability enforcement' operation se related hai — update ya delete attempt hone par error throw karke log tamper hone se rokta hai.
function blockAuditMutation(next) {
  next(new Error('Audit logs are immutable and cannot be modified'));
}
auditLogSchema.pre('findOneAndUpdate', blockAuditMutation);
auditLogSchema.pre('updateOne', blockAuditMutation);
auditLogSchema.pre('updateMany', blockAuditMutation);

export const AuditLog = mongoose.model('AuditLog', auditLogSchema);
