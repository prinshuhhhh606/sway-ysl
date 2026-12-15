import { ApiError } from '../utils/ApiError.js';
import { SELLER_APPROVAL_STATUSES, Seller } from '../models/Seller.js';
import { SellerVerification } from '../models/SellerVerification.js';
import { DeliveryBoy, RIDER_VERIFICATION_STATUSES } from '../models/DeliveryBoy.js';
import { RIDER_STATUSES, SELLER_STATUSES, USER_ROLES } from '../models/User.js';

// @desc    Middleware enforcing that authenticated user owns at least one of the specified roles in DB roles[]
// @layer   Middleware
// @access  Private (Role-Restricted)
// Ye middleware function role module ke 'authorizeRoles' operation se related hai — req.user ke effective roles check karke unauthorized role requests 403 se rokta hai.
export function authorizeRoles(...allowedRoles) {
  // @desc    Express middleware checking user roles intersection with allowedRoles
  // @layer   Express Middleware Handler
  // @access  Internal
  // Ye handler har request par verify karta hai ki user ke paas permitted role DB mein maujood hai.
  return (req, _res, next) => {
    if (!req.user) {
      return next(new ApiError(401, 'Authentication required'));
    }

    if (!req.user.hasAnyRole(...allowedRoles)) {
      return next(new ApiError(403, 'You do not have permission to perform this action'));
    }

    return next();
  };
}

export const requireRole = authorizeRoles;

// @desc    Load Seller profile and SellerVerification docs in parallel for tenant approval/suspension checks
// @layer   Middleware Helper
// @access  Internal
// Ye helper Seller aur SellerVerification documents DB se load karta hai taaki restriction state check ho sake.
async function loadSellerAndVerification(tenantId) {
  return Promise.all([
    Seller.findOne({ userId: tenantId }),
    SellerVerification.findOne({ userId: tenantId }).select('suspensionStatus suspensionReason'),
  ]);
}

// @desc    Inspect User, Seller, and Verification status to return actionable 403 error if rejected, suspended, or blocked
// @layer   Middleware Helper
// @access  Internal
// Ye helper check karta hai ki seller rejected/suspended/blocked toh nahi hai aur exact reason message ke saath 403 error banata hai.
function getSellerRestrictionError(user, seller, verification) {
  if (
    user.sellerStatus === SELLER_STATUSES.REJECTED ||
    seller?.approvalStatus === SELLER_APPROVAL_STATUSES.REJECTED
  ) {
    return new ApiError(
      403,
      seller?.rejectionReason
        ? `Your seller application was rejected: ${seller.rejectionReason}`
        : 'Your seller application was rejected. Check the reason before selling.'
    );
  }

  const isSuspended =
    user.sellerStatus === SELLER_STATUSES.SUSPENDED ||
    user.sellerStatus === SELLER_STATUSES.BLOCKED ||
    seller?.suspensionStatus === 'SUSPENDED' ||
    verification?.suspensionStatus === 'SUSPENDED' ||
    seller?.approvalStatus === SELLER_APPROVAL_STATUSES.SUSPENDED;

  if (isSuspended) {
    return new ApiError(
      403,
      verification?.suspensionReason ||
        seller?.suspensionReason ||
        'Your seller account is temporarily suspended.'
    );
  }

  return null;
}

// @desc    Allow dashboard status view for SELLER holders while blocking REJECTED, SUSPENDED, or BLOCKED accounts
// @layer   Middleware
// @access  Private (Seller / Staff)
// Ye middleware function role module ke 'requireNonRestrictedSellerForDashboard' operation se related hai — non-suspended seller ko dashboard status dekhne deta hai par suspended/rejected ko block karta hai.
export async function requireNonRestrictedSellerForDashboard(req, _res, next) {
  try {
    if (!req.user) {
      return next(new ApiError(401, 'Authentication required'));
    }
    if (!req.user.isActive) {
      return next(new ApiError(403, 'Your account has been suspended'));
    }
    if (!req.isStaffMember && !req.user.hasRole(USER_ROLES.SELLER)) {
      return next(new ApiError(403, 'Seller role required. Apply via Become a Seller first.'));
    }

    const tenantId = req.sellerTenantId || req.user._id;
    const [seller, verification] = await loadSellerAndVerification(tenantId);
    const restrictionError = getSellerRestrictionError(req.user, seller, verification);
    if (restrictionError) {
      return next(restrictionError);
    }
    return next();
  } catch (err) {
    return next(err);
  }
}

// @desc    Strictly require BOTH SELLER role in DB AND Seller approvalStatus === APPROVED + isActive === true
// @layer   Middleware
// @access  Private (Approved Active Seller)
// Ye middleware function role module ke 'requireApprovedSeller' operation se related hai — pending, rejected ya suspended seller ko selling/listing APIs se strictly 403 block karta hai.
export async function requireApprovedSeller(req, _res, next) {
  try {
    if (!req.user) {
      return next(new ApiError(401, 'Authentication required'));
    }
    if (!req.user.isActive) {
      return next(new ApiError(403, 'Your account has been suspended'));
    }

    if (!req.isStaffMember && !req.user.hasRole(USER_ROLES.SELLER)) {
      return next(
        new ApiError(403, 'Seller role required. Apply via Become a Seller first.')
      );
    }

    const tenantId = req.sellerTenantId || req.user._id;
    const [seller, verification] = await loadSellerAndVerification(tenantId);

    const restrictionError = getSellerRestrictionError(req.user, seller, verification);
    if (restrictionError) {
      return next(restrictionError);
    }

    if (!seller) {
      return next(new ApiError(403, 'Seller profile not found. Complete seller registration first.'));
    }

    if (seller.approvalStatus !== SELLER_APPROVAL_STATUSES.APPROVED) {
      return next(
        new ApiError(
          403,
          `Seller account is ${seller.approvalStatus}. Selling operations unlock after admin approval.`
        )
      );
    }

    if (seller.isActive !== true) {
      return next(
        new ApiError(403, 'Seller profile is inactive. Contact marketplace Admin for activation.')
      );
    }

    req.sellerProfile = seller;
    return next();
  } catch (err) {
    return next(err);
  }
}

// @desc    Strictly require BOTH RIDER role in DB AND DeliveryBoy verificationStatus === APPROVED
// @layer   Middleware
// @access  Private (Approved Delivery Partner)
// Ye middleware pending, rejected, ya suspended delivery partners ko Delivery Panel endpoints se 403 block karta hai jab tak Admin approve na kar de.
export async function requireApprovedRider(req, _res, next) {
  try {
    if (!req.user) {
      return next(new ApiError(401, 'Authentication required'));
    }
    if (!req.user.isActive) {
      return next(new ApiError(403, 'Your account has been suspended'));
    }

    const rider = await DeliveryBoy.findOne({ userId: req.user._id });
    if (!rider) {
      return next(
        new ApiError(403, 'Delivery partner registration required. Submit KYC and wait for Admin approval.')
      );
    }

    if (rider.verificationStatus === RIDER_VERIFICATION_STATUSES.REJECTED) {
      return next(
        new ApiError(
          403,
          rider.rejectionReason
            ? `Your delivery partner application was rejected: ${rider.rejectionReason}`
            : 'Your delivery partner application was rejected by Admin.'
        )
      );
    }

    if (rider.verificationStatus === RIDER_VERIFICATION_STATUSES.SUSPENDED) {
      return next(new ApiError(403, 'Your delivery partner account is temporarily suspended by Admin.'));
    }

    if (
      rider.verificationStatus !== RIDER_VERIFICATION_STATUSES.APPROVED ||
      !req.user.hasRole(USER_ROLES.RIDER) ||
      req.user.riderStatus === RIDER_STATUSES.PENDING
    ) {
      return next(
        new ApiError(
          403,
          `Delivery partner status is ${rider.verificationStatus}. Delivery panel unlocks only after Admin approval.`
        )
      );
    }

    req.riderProfile = rider;
    return next();
  } catch (err) {
    return next(err);
  }
}

// @desc    Reject request payloads attempting to self-modify protected role, approval, or moderation fields
// @layer   Security Middleware
// @access  Private
// Ye middleware function role module ke 'rejectRestrictedFields' operation se related hai — body se roles/sellerStatus/approvalStatus bhejne par 403 error dekar privilege escalation rokta hai.
export function rejectRestrictedFields(...fields) {
  // @desc    Inspect req.body keys against restricted field list
  // @layer   Express Middleware Handler
  // @access  Internal
  // Ye handler restricted keys dikhte hi immediately 403 Forbidden error pass karta hai.
  return (req, _res, next) => {
    if (!req.body || typeof req.body !== 'object') {
      return next();
    }
    const attempted = fields.filter((field) =>
      Object.prototype.hasOwnProperty.call(req.body, field)
    );
    if (attempted.length > 0) {
      return next(
        new ApiError(
          403,
          `Modification of restricted field(s) not permitted: ${attempted.join(', ')}`
        )
      );
    }
    return next();
  };
}
