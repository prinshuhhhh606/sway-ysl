import { AdminRole } from '../models/AdminRole.js';
import { USER_ROLES } from '../models/User.js';
import { ApiError } from '../utils/ApiError.js';

// @desc    Enforce RBAC + granular AdminRole permission matrix (bypassed for SUPER_ADMIN, read-only guard on mutations)
// @layer   Middleware
// @access  Private (Admin / Super Admin)
// Ye middleware function adminPermission module ke 'requireAdminPermission' operation se related hai — SUPER_ADMIN ko full access deta hai aur ADMIN ke AdminRole permissions[] check karta hai.
export function requireAdminPermission(...requiredPermissions) {
  // @desc    Express request handler validating admin role, active permission document, and write restrictions
  // @layer   Express Middleware Handler
  // @access  Private (Admin / Super Admin)
  // Ye handler har admin API request par permission list aur READ_ONLY mutation block enforce karta hai.
  return async (req, _res, next) => {
    try {
      if (!req.user) {
        return next(new ApiError(401, 'Authentication required'));
      }
      if (req.user.hasRole(USER_ROLES.SUPER_ADMIN)) {
        req.adminRole = { roleTitle: 'Super Admin', permissions: ['ALL'], isReadOnly: false };
        return next();
      }
      if (!req.user.hasRole(USER_ROLES.ADMIN)) {
        return next(new ApiError(403, 'Admin access required'));
      }

      const roleDoc = await AdminRole.findOne({ userId: req.user._id });
      // Legacy admins created without AdminRole document retain base access; AdminRole records enforce exact permissions[]
      const perms = roleDoc ? roleDoc.permissions || [] : ['ALL'];
      if (roleDoc && !roleDoc.isActive) {
        return next(new ApiError(403, 'Your admin access has been suspended'));
      }

      const isReadOnly =
        Boolean(roleDoc) &&
        perms.includes('READ_ONLY') &&
        perms.every((p) => ['READ_ONLY', 'VIEW_ANALYTICS', 'VIEW_SECURITY'].includes(p));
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
