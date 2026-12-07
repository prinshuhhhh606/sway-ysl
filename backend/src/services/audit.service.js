import { AuditLog } from '../models/AuditLog.js';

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
