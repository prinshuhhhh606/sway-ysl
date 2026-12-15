import { ApiError } from '../utils/ApiError.js';
import { ACTIVE_PANELS, USER_ROLES } from '../models/User.js';
import { authorizeRoles, requireApprovedSeller } from './role.middleware.js';

export function requireActivePanel(requiredPanel) {
  if (!Object.values(ACTIVE_PANELS).includes(requiredPanel)) {
    throw new TypeError(`Unknown active panel: ${requiredPanel}`);
  }

  return (req, _res, next) => {
    if (!req.user) {
      return next(new ApiError(401, 'Authentication required'));
    }
    if (req.activePanel !== requiredPanel) {
      return next(
        new ApiError(
          403,
          requiredPanel === ACTIVE_PANELS.SELLER
            ? 'Seller Dashboard access requires Seller panel mode.'
            : 'Customer Panel access requires Customer panel mode.'
        )
      );
    }
    return next();
  };
}

export function requirePanelRole(req, _res, next) {
  const requiredRole =
    req.activePanel === ACTIVE_PANELS.SELLER ? USER_ROLES.SELLER : USER_ROLES.BUYER;
  return authorizeRoles(requiredRole)(req, _res, next);
}

export function requirePermission(...requiredPermissions) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new ApiError(401, 'Authentication required'));
    }
    if (req.sellerStaffRole === 'OWNER') {
      return next();
    }
    const granted = req.sellerPermissions || [];
    if (!requiredPermissions.some((permission) => granted.includes(permission))) {
      return next(
        new ApiError(403, `Missing required permission: ${requiredPermissions.join(' or ')}`)
      );
    }
    return next();
  };
}

export async function requireSellerApproval(req, res, next) {
  if (req.activePanel !== ACTIVE_PANELS.SELLER) {
    return next(new ApiError(403, 'Seller approval is required in Seller panel mode.'));
  }
  return requireApprovedSeller(req, res, next);
}

export const requireCustomerPanel = requireActivePanel(ACTIVE_PANELS.CUSTOMER);
export const requireSellerPanel = requireActivePanel(ACTIVE_PANELS.SELLER);
