import { AuditLog } from '../models/AuditLog.js';

// @desc    Append an immutable audit log entry recording privileged/compliance actions across marketplace
// @layer   Service
// @access  Internal
// Ye function audit service ke 'recordAuditLog' operation se related hai — actorId, actorRole, action, entityType aur metadata ko AuditLog collection mein save karta hai.
export async function recordAuditLog({
  actorId,
  actorRole,
  action,
  entityType,
  entityId = '',
  metadata = {},
}) {
  return AuditLog.create({
    actorId,
    actorRole,
    action,
    entityType,
    entityId: String(entityId),
    metadata,
  });
}
