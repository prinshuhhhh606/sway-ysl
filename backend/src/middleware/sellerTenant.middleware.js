import mongoose from 'mongoose';
import { ApiError } from '../utils/ApiError.js';
import {
  DEFAULT_ROLE_PERMISSIONS,
  STAFF_PERMISSIONS,
  STAFF_ROLES,
  SellerStaff,
} from '../models/SellerStaff.js';
import { SellerVerification } from '../models/SellerVerification.js';
import { SELLER_APPROVAL_STATUSES, Seller } from '../models/Seller.js';
export { requireApprovedSeller } from './role.middleware.js';

export const ALL_SELLER_PERMISSIONS = Object.values(STAFF_PERMISSIONS);

// @desc    Resolve seller workspace tenant owner ID and scoped staff permissions from x-seller-tenant header or active staff membership
// @layer   Middleware
// @access  Private (Authenticated Seller / Active Staff)
// Ye middleware function sellerTenant module ke 'resolveSellerTenant' operation se related hai — owner ke liye khud ka userId aur team staff ke liye verified SellerStaff tenant ID aur permissions set karta hai.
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

// @desc    Require tenant owner role or at least one matching granular staff permission
// @layer   Middleware Factory
// @access  Private (Seller Owner / Permitted Staff)
// Ye middleware function sellerTenant module ke 'requireStaffPermission' operation se related hai — store owner ko allow karta hai aur staff ke assigned permissions[] verify karta hai.
export function requireStaffPermission(...requiredPermissions) {
  // @desc    Evaluate sellerStaffRole owner bypass or granted staff permissions array
  // @layer   Express Middleware Handler
  // @access  Internal
  // Ye handler check karta hai ki acting staff user ke paas required module permission maujood hai.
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

// @desc    Block write mutations when the target seller tenant is currently suspended
// @layer   Middleware
// @access  Private (Non-Suspended Seller Tenant)
// Ye middleware function sellerTenant module ke 'ensureSellerNotSuspended' operation se related hai — suspended seller account par naya listing create/edit hone se rokta hai.
export async function ensureSellerNotSuspended(req, _res, next) {
  try {
    const tenantId = req.sellerTenantId || req.user?._id;
    if (!tenantId) return next();
    const [seller, verification] = await Promise.all([
      Seller.findOne({ userId: tenantId }).select('suspensionStatus suspensionReason approvalStatus isActive'),
      SellerVerification.findOne({ userId: tenantId }).select('suspensionStatus suspensionReason'),
    ]);
    const suspended =
      seller?.suspensionStatus === 'SUSPENDED' ||
      seller?.approvalStatus === SELLER_APPROVAL_STATUSES.SUSPENDED ||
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
