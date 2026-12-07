import mongoose from 'mongoose';
import { ApiError } from '../utils/ApiError.js';
import {
  DEFAULT_ROLE_PERMISSIONS,
  STAFF_PERMISSIONS,
  STAFF_ROLES,
  SellerStaff,
} from '../models/SellerStaff.js';
import { SellerVerification } from '../models/SellerVerification.js';
import { Seller } from '../models/Seller.js';

export const ALL_SELLER_PERMISSIONS = Object.values(STAFF_PERMISSIONS);

export async function resolveSellerTenant(req, _res, next) {
  try {
    if (!req.user) {
      return next(new ApiError(401, 'Authentication required'));
    }

    const requestedTenant = req.headers['x-seller-tenant']?.toString().trim();

    if (requestedTenant && requestedTenant !== req.user._id.toString()) {
      if (!mongoose.Types.ObjectId.isValid(requestedTenant)) {
        return next(new ApiError(400, 'Invalid seller tenant header'));
      }
      const staffMembership = await SellerStaff.findOne({
        ownerUserId: requestedTenant,
        staffUserId: req.user._id,
        status: 'ACTIVE',
      });
      if (!staffMembership) {
        return next(new ApiError(403, 'You do not have active staff access to this seller store'));
      }
      req.sellerTenantId = staffMembership.ownerUserId;
      req.sellerStaffRole = staffMembership.role;
      req.sellerPermissions = staffMembership.permissions?.length
        ? staffMembership.permissions
        : DEFAULT_ROLE_PERMISSIONS[staffMembership.role] || [];
      req.sellerBranch = staffMembership.assignedBranch || 'All Branches';
      req.isStaffMember = true;
      return next();
    }

    // Check if user already owns a seller profile or listings; if not and they are staff for one owner, default to their primary staff store
    const ownSeller = await Seller.findOne({ userId: req.user._id }).select('_id suspensionStatus');
    if (!ownSeller) {
      const staffMembership = await SellerStaff.findOne({
        staffUserId: req.user._id,
        status: 'ACTIVE',
      }).sort({ createdAt: 1 });
      if (staffMembership) {
        req.sellerTenantId = staffMembership.ownerUserId;
        req.sellerStaffRole = staffMembership.role;
        req.sellerPermissions = staffMembership.permissions?.length
          ? staffMembership.permissions
          : DEFAULT_ROLE_PERMISSIONS[staffMembership.role] || [];
        req.sellerBranch = staffMembership.assignedBranch || 'All Branches';
        req.isStaffMember = true;
        return next();
      }
    }

    req.sellerTenantId = req.user._id;
    req.sellerStaffRole = STAFF_ROLES.OWNER;
    req.sellerPermissions = ALL_SELLER_PERMISSIONS;
    req.sellerBranch = 'All Branches';
    req.isStaffMember = false;
    return next();
  } catch (err) {
    return next(err);
  }
}

export function requireStaffPermission(...requiredPermissions) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new ApiError(401, 'Authentication required'));
    }
    const role = req.sellerStaffRole || STAFF_ROLES.OWNER;
    if (role === STAFF_ROLES.OWNER) {
      return next();
    }
    const granted = req.sellerPermissions || [];
    const allowed = requiredPermissions.some((p) => granted.includes(p));
    if (!allowed) {
      return next(
        new ApiError(403, `Missing required seller permission: ${requiredPermissions.join(' or ')}`)
      );
    }
    return next();
  };
}

export async function ensureSellerNotSuspended(req, _res, next) {
  try {
    const tenantId = req.sellerTenantId || req.user?._id;
    if (!tenantId) return next();
    const [seller, verification] = await Promise.all([
      Seller.findOne({ userId: tenantId }).select('suspensionStatus suspensionReason'),
      SellerVerification.findOne({ userId: tenantId }).select('suspensionStatus suspensionReason'),
    ]);
    const suspended =
      seller?.suspensionStatus === 'SUSPENDED' ||
      verification?.suspensionStatus === 'SUSPENDED';
    if (suspended) {
      const reason =
        verification?.suspensionReason ||
        seller?.suspensionReason ||
        'Your seller account is currently suspended. Please submit an appeal or contact support.';
      return next(new ApiError(403, reason));
    }
    return next();
  } catch (err) {
    return next(err);
  }
}
