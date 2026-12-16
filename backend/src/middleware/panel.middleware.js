import mongoose from 'mongoose';
import { ApiError } from '../utils/ApiError.js';
import { ACTIVE_PANELS, USER_ROLES } from '../models/User.js';
import { SellerStaff } from '../models/SellerStaff.js';
import { authorizeRoles, requireApprovedSeller } from './role.middleware.js';

export function requireActivePanel(requiredPanel) {
  if (!Object.values(ACTIVE_PANELS).includes(requiredPanel)) {
    throw new TypeError(`Unknown active panel: ${requiredPanel}`);
  }

  return async (req, _res, next) => {
    try {
      if (!req.user) {
        return next(new ApiError(401, 'Authentication required'));
      }
      if (req.activePanel !== requiredPanel) {
        // Allow verified active store staff delegating into an employer store tenant via x-seller-tenant
        if (requiredPanel === ACTIVE_PANELS.SELLER) {
          const requestedTenant = req.headers['x-seller-tenant']?.toString().trim();
          if (
            requestedTenant &&
            requestedTenant !== req.user._id.toString() &&
            mongoose.Types.ObjectId.isValid(requestedTenant)
          ) {
            const hasStaffAccess = await SellerStaff.exists({
              ownerUserId: requestedTenant,
              staffUserId: req.user._id,
              status: 'ACTIVE',
            });
            if (hasStaffAccess) {
              return next();
            }
          }
        }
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
    } catch (err) {
      return next(err);
    }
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
