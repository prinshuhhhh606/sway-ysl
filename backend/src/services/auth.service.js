import {
  ACTIVE_PANELS,
  RIDER_STATUSES,
  SELLER_STATUSES,
  USER_ROLES,
  User,
} from '../models/User.js';
import { Seller, SELLER_APPROVAL_STATUSES } from '../models/Seller.js';
import { SellerStaff } from '../models/SellerStaff.js';
import { DeliveryBoy, RIDER_VERIFICATION_STATUSES } from '../models/DeliveryBoy.js';
import { ApiError } from '../utils/ApiError.js';
import { env } from '../config/env.js';
import {
  generateRandomToken,
  hashToken,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} from './token.service.js';
import { disconnectUserSockets } from '../socket/index.js';

// @desc    Map Seller document approval/suspension flags to canonical User.sellerStatus enum
// @layer   Service Helper
// @access  Internal
// Ye helper Seller record ke suspension aur approvalStatus se User.sellerStatus value derive karta hai.
function mapSellerApprovalToStatus(seller) {
  if (!seller) return SELLER_STATUSES.NOT_APPLIED;
  if (seller.suspensionStatus === 'SUSPENDED' || seller.approvalStatus === SELLER_APPROVAL_STATUSES.SUSPENDED) {
    return SELLER_STATUSES.SUSPENDED;
  }
  if (seller.approvalStatus === SELLER_APPROVAL_STATUSES.APPROVED && seller.isActive !== false) {
    return SELLER_STATUSES.APPROVED;
  }
  if (seller.approvalStatus === SELLER_APPROVAL_STATUSES.REJECTED) {
    return SELLER_STATUSES.REJECTED;
  }
  return SELLER_STATUSES.PENDING_VERIFICATION;
}

// @desc    Backfill User.sellerStatus and safely revert activeRole if seller is not APPROVED
// @layer   Service
// @access  Internal
// Ye function auth service ke 'syncUserSellerStatus' operation se related hai — Seller profile status ke saath user.sellerStatus aur safe activeRole sync karta hai.
export async function syncUserSellerStatus(user) {
  if (!user) return user;
  const [seller, rider, staffCount] = await Promise.all([
    Seller.findOne({ userId: user._id }).select(
      'approvalStatus suspensionStatus isActive rejectionReason suspensionReason storeName businessName submittedAt approvedAt rejectedAt'
    ),
    DeliveryBoy.findOne({ userId: user._id }).select('verificationStatus'),
    SellerStaff.countDocuments({ staffUserId: user._id, status: 'ACTIVE' }),
  ]);
  user._hasStaffAccess = staffCount > 0;
  let modified = false;
  if (seller) {
    const derived = mapSellerApprovalToStatus(seller);
    if (derived !== user.sellerStatus) {
      user.sellerStatus = derived;
      if (derived !== SELLER_STATUSES.APPROVED && user.activeRole === USER_ROLES.SELLER) {
        user.activeRole = USER_ROLES.BUYER;
        user.activePanel = ACTIVE_PANELS.CUSTOMER;
      }
      modified = true;
    }
  }
  if (rider) {
    const targetRiderStatus = rider.verificationStatus || RIDER_STATUSES.PENDING;
    if (user.riderStatus !== targetRiderStatus) {
      user.riderStatus = targetRiderStatus;
      modified = true;
    }
    if (targetRiderStatus === RIDER_STATUSES.APPROVED && !user.hasRole(USER_ROLES.RIDER)) {
      user.roles = [...user.getEffectiveRoles(), USER_ROLES.RIDER];
      modified = true;
    } else if (targetRiderStatus !== RIDER_STATUSES.APPROVED && user.hasRole(USER_ROLES.RIDER)) {
      user.roles = user.getEffectiveRoles().filter((r) => r !== USER_ROLES.RIDER);
      if (user.activeRole === USER_ROLES.RIDER) user.activeRole = USER_ROLES.BUYER;
      modified = true;
    }
  }
  if (modified) {
    await user.save({ validateBeforeSave: false });
  }
  return { user, seller };
}

// @desc    Register a new marketplace customer with default BUYER role and issue JWT pair
// @layer   Service
// @access  Public
// Ye function auth service ke 'registerUser' operation se related hai — duplicate email rokkar strictly BUYER role ke saath naya User aur session tokens banata hai.
export async function registerUser(payload) {
  const existing = await User.findOne({ email: payload.email });
  if (existing) {
    throw new ApiError(409, 'An account with this email already exists');
  }

  // Public registration always creates a BUYER account.
  // Privileged roles (ADMIN, SUPER_ADMIN) and SELLER onboarding cannot be self-assigned here.
  const user = await User.create({
    name: payload.name,
    email: payload.email,
    phone: payload.phone || '',
    password: payload.password,
    roles: [USER_ROLES.BUYER],
    activePanel: ACTIVE_PANELS.CUSTOMER,
    location: payload.location || {},
  });

  await syncUserSellerStatus(user);
  user.activePanel = ACTIVE_PANELS.CUSTOMER;
  user.activeRole = USER_ROLES.BUYER;

  const accessToken = signAccessToken(user);
  const refreshToken = signRefreshToken(user);

  user.refreshTokenHash = hashToken(refreshToken);
  user.lastLoginAt = new Date();
  await user.save({ validateBeforeSave: false });

  return {
    user: user.toPublicProfile(),
    accessToken,
    refreshToken,
  };
}

// @desc    Verify email/password credentials, sync seller status, rotate refresh hash, and issue JWTs
// @layer   Service
// @access  Public
// Ye function auth service ke 'loginUser' operation se related hai — active account aur password verify karke JWT access + refresh tokens return karta hai.
export async function loginUser({ email, password }) {
  const user = await User.findOne({ email }).select('+password +refreshTokenHash');
  if (!user) {
    throw new ApiError(401, 'Invalid email or password');
  }

  if (!user.isActive) {
    throw new ApiError(403, 'Your account has been suspended');
  }

  const isMatch = await user.comparePassword(password);
  if (!isMatch) {
    throw new ApiError(401, 'Invalid email or password');
  }

  await syncUserSellerStatus(user);
  const effectiveRoles = user.getEffectiveRoles();
  const isAdminAccount =
    effectiveRoles.includes(USER_ROLES.SUPER_ADMIN) || effectiveRoles.includes(USER_ROLES.ADMIN);
  user.activePanel = ACTIVE_PANELS.CUSTOMER;
  user.activeRole = isAdminAccount
    ? effectiveRoles.includes(USER_ROLES.SUPER_ADMIN)
      ? USER_ROLES.SUPER_ADMIN
      : USER_ROLES.ADMIN
    : USER_ROLES.BUYER;

  const accessToken = signAccessToken(user);
  const refreshToken = signRefreshToken(user);

  user.refreshTokenHash = hashToken(refreshToken);
  user.lastLoginAt = new Date();
  await user.save({ validateBeforeSave: false });

  return {
    user: user.toPublicProfile(),
    accessToken,
    refreshToken,
  };
}

// @desc    Validate refresh token, detect token-reuse attacks, and rotate both JWT tokens securely
// @layer   Service
// @access  Public (Refresh Token Required)
// Ye function auth service ke 'refreshAuthTokens' operation se related hai — refresh token hash verify karke token reuse detect karta hai aur naye tokens rotate karta hai.
export async function refreshAuthTokens(rawRefreshToken) {
  if (!rawRefreshToken) {
    throw new ApiError(401, 'Refresh token is required');
  }

  let decoded;
  try {
    decoded = verifyRefreshToken(rawRefreshToken);
  } catch {
    throw new ApiError(401, 'Invalid or expired refresh token');
  }

  if (decoded?.type !== 'refresh' || !decoded?.sub) {
    throw new ApiError(401, 'Invalid refresh token type');
  }

  const user = await User.findById(decoded.sub).select('+refreshTokenHash');
  if (!user || !user.refreshTokenHash) {
    throw new ApiError(401, 'Refresh session not found');
  }

  if (!user.isActive) {
    throw new ApiError(403, 'Your account has been suspended');
  }

  if (decoded.tv !== undefined && Number(decoded.tv) !== Number(user.tokenVersion ?? 0)) {
    throw new ApiError(401, 'Refresh session has been invalidated');
  }

  const incomingHash = hashToken(rawRefreshToken);
  if (incomingHash !== user.refreshTokenHash) {
    // Possible token reuse: revoke active refresh session
    await User.updateOne({ _id: user._id }, { $set: { refreshTokenHash: null } });
    disconnectUserSockets(user._id, 'REFRESH_TOKEN_REUSE_DETECTED');
    throw new ApiError(401, 'Refresh token has been revoked');
  }

  await syncUserSellerStatus(user);
  user.activePanel = user.activePanel || ACTIVE_PANELS.CUSTOMER;

  const rememberMe = Boolean(decoded.rem);
  const newAccessToken = signAccessToken(user);
  const newRefreshToken = signRefreshToken(user, { rememberMe });
  const nextRefreshHash = hashToken(newRefreshToken);

  const rotatedUser = await User.findOneAndUpdate(
    {
      _id: user._id,
      refreshTokenHash: incomingHash,
      isActive: true,
      tokenVersion: Number(user.tokenVersion ?? 0),
    },
    {
      $set: {
        refreshTokenHash: nextRefreshHash,
        sellerStatus: user.sellerStatus,
        riderStatus: user.riderStatus,
        activeRole: user.activeRole,
        activePanel: user.activePanel,
        roles: user.getEffectiveRoles(),
      },
    },
    { returnDocument: 'after' }
  );

  if (!rotatedUser) {
    await User.updateOne({ _id: user._id }, { $set: { refreshTokenHash: null } });
    disconnectUserSockets(user._id, 'REFRESH_TOKEN_REUSE_DETECTED');
    throw new ApiError(401, 'Refresh token has been revoked');
  }

  rotatedUser._hasStaffAccess = user._hasStaffAccess;

  return {
    user: rotatedUser.toPublicProfile(),
    accessToken: newAccessToken,
    refreshToken: newRefreshToken,
    rememberMe,
  };
}

// @desc    Switch logged-in user's activeRole securely after validating DB roles[] & APPROVED Seller status
// @layer   Service
// @access  Private (Authenticated User)
// Ye function auth service ke 'switchUserActiveRole' operation se related hai — DB roles[] aur approved active Seller check ke bina kisi user ko SELLER dashboard mein switch nahi karne deta.
export async function switchUserActiveRole(userId, requestedRole) {
  const user = await User.findById(userId);
  if (!user) {
    throw new ApiError(404, 'User account not found');
  }
  if (!user.isActive) {
    throw new ApiError(403, 'Suspended accounts cannot switch dashboard roles');
  }

  await syncUserSellerStatus(user);

  if (!user.hasRole(requestedRole)) {
    throw new ApiError(
      403,
      `You do not hold the ${requestedRole} role on this account.`
    );
  }

  if (requestedRole === USER_ROLES.SELLER) {
    const seller = await Seller.findOne({ userId: user._id });
    if (
      user.sellerStatus !== SELLER_STATUSES.APPROVED ||
      !seller ||
      seller.approvalStatus !== SELLER_APPROVAL_STATUSES.APPROVED ||
      seller.isActive !== true ||
      seller.suspensionStatus === 'SUSPENDED'
    ) {
      throw new ApiError(
        403,
        user.sellerStatus === SELLER_STATUSES.REJECTED
          ? 'Seller access denied: your seller application was rejected.'
          : user.sellerStatus === SELLER_STATUSES.SUSPENDED || user.sellerStatus === SELLER_STATUSES.BLOCKED
            ? 'Seller access denied: your seller account is suspended or blocked.'
            : 'Seller dashboard access unlocks only after admin approval.'
      );
    }
  }

  if (requestedRole === USER_ROLES.RIDER) {
    const rider = await DeliveryBoy.findOne({ userId: user._id });
    if (
      user.riderStatus !== RIDER_STATUSES.APPROVED ||
      !rider ||
      rider.verificationStatus !== RIDER_VERIFICATION_STATUSES.APPROVED
    ) {
      throw new ApiError(
        403,
        rider?.verificationStatus === RIDER_VERIFICATION_STATUSES.REJECTED
          ? 'Rider access denied: your delivery partner application was rejected.'
          : rider?.verificationStatus === RIDER_VERIFICATION_STATUSES.SUSPENDED
            ? 'Rider access denied: your delivery partner account is suspended.'
            : 'Rider dashboard access unlocks only after admin approval.'
      );
    }
  }

  user.activeRole = requestedRole;
  user.activePanel =
    requestedRole === USER_ROLES.SELLER ? ACTIVE_PANELS.SELLER : ACTIVE_PANELS.CUSTOMER;
  await user.save({ validateBeforeSave: false });

  const accessToken = signAccessToken(user);
  return {
    user: user.toPublicProfile(),
    accessToken,
  };
}

// @desc    Invalidate stored refresh token hash and disconnect user's active Socket.IO sessions
// @layer   Service
// @access  Private (Authenticated User)
// Ye function auth service ke 'logoutUser' operation se related hai — refresh session DB se clear aur sockets disconnect karta hai.
export async function logoutUser(userId) {
  if (!userId) return;
  await User.findByIdAndUpdate(userId, { $set: { refreshTokenHash: null } });
  disconnectUserSockets(userId, 'USER_LOGOUT');
}

// @desc    Generate 15-minute password reset token without leaking whether email exists
// @layer   Service
// @access  Public
// Ye function auth service ke 'initiateForgotPassword' operation se related hai — user dhoondhkar hashed reset token aur 15-min expiry save karta hai.
export async function initiateForgotPassword(email) {
  const user = await User.findOne({ email });
  // Always return generic response to prevent account enumeration
  if (!user) {
    return { sent: true };
  }

  const rawToken = generateRandomToken();
  user.resetPasswordTokenHash = hashToken(rawToken);
  user.resetPasswordExpiresAt = new Date(Date.now() + 15 * 60 * 1000);
  await user.save({ validateBeforeSave: false });

  // In production, deliver rawToken via configured email provider.
  // In development/test, return it in payload for verification.
  if (env.nodeEnv !== 'production') {
    return { sent: true, resetToken: rawToken };
  }
  return { sent: true };
}

// @desc    Verify non-expired reset token, hash new password, revoke sessions & kick active sockets
// @layer   Service
// @access  Public
// Ye function auth service ke 'resetUserPassword' operation se related hai — token verify karke naya password save karta hai aur purane sessions revoke karta hai.
export async function resetUserPassword({ token, password }) {
  const tokenHash = hashToken(token);
  const user = await User.findOne({
    resetPasswordTokenHash: tokenHash,
    resetPasswordExpiresAt: { $gt: new Date() },
  }).select('+password +resetPasswordTokenHash +resetPasswordExpiresAt');

  if (!user) {
    throw new ApiError(400, 'Reset token is invalid or has expired');
  }

  user.password = password;
  user.resetPasswordTokenHash = null;
  user.resetPasswordExpiresAt = null;
  user.refreshTokenHash = null;
  user.tokenVersion = Number(user.tokenVersion ?? 0) + 1;
  await user.save();
  disconnectUserSockets(user._id, 'PASSWORD_RESET');

  return { reset: true };
}
