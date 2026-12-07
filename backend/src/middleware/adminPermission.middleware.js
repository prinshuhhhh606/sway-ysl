import { AdminRole } from '../models/AdminRole.js';
import { USER_ROLES } from '../models/User.js';
import { ApiError } from '../utils/ApiError.js';

export function requireAdminPermission(...requiredPermissions) {
  return async (req, _res, next) => {
    try {
      if (!req.user) {
        return next(new ApiError(401, 'Authentication required'));
      }
      if (req.user.role === USER_ROLES.SUPER_ADMIN) {
        req.adminRole = { roleTitle: 'Super Admin', permissions: ['ALL'], isReadOnly: false };
        return next();
      }
      if (req.user.role !== USER_ROLES.ADMIN) {
        return next(new ApiError(403, 'Admin access required'));
      }

      const roleDoc = await AdminRole.findOne({ userId: req.user._id });
      // Legacy admins created without AdminRole document retain base access unless deactivated or Read-only
      const perms = roleDoc?.permissions || [];
      if (roleDoc && !roleDoc.isActive) {
        return next(new ApiError(403, 'Your admin access has been suspended'));
      }

      const isReadOnly = perms.includes('READ_ONLY') && perms.every((p) => ['READ_ONLY', 'VIEW_ANALYTICS', 'VIEW_SECURITY'].includes(p));
      if (isReadOnly && req.method !== 'GET') {
        return next(new ApiError(403, 'Read-only analyst accounts cannot modify records'));
      }

      if (roleDoc && requiredPermissions.length > 0) {
        const hasPerm = requiredPermissions.some((p) => perms.includes(p));
        if (!hasPerm) {
          return next(
            new ApiError(403, `Missing required admin permission: ${requiredPermissions.join(' or ')}`)
          );
        }
      }

      req.adminRole = {
        roleTitle: roleDoc?.roleTitle || 'Admin',
        permissions: perms,
        isReadOnly,
      };
      return next();
    } catch (err) {
      return next(err);
    }
  };
}
