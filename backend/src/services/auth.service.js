import { User, USER_ROLES } from '../models/User.js';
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

export async function registerUser(payload) {
  const existing = await User.findOne({ email: payload.email });
  if (existing) {
    throw new ApiError(409, 'An account with this email already exists');
  }

  // Public registration always creates a unified USER account (acts as both buyer and seller).
  // ADMIN and SUPER_ADMIN cannot be self-registered.
  const user = await User.create({
    name: payload.name,
    email: payload.email,
    phone: payload.phone || '',
    password: payload.password,
    role: USER_ROLES.USER,
    location: payload.location || {},
  });

  const accessToken = signAccessToken(user);
  const refreshToken = signRefreshToken(user);

  user.refreshTokenHash = hashToken(refreshToken);
  await user.save({ validateBeforeSave: false });

  return {
    user: user.toPublicProfile(),
    accessToken,
    refreshToken,
  };
}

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

  const accessToken = signAccessToken(user);
  const refreshToken = signRefreshToken(user);

  user.refreshTokenHash = hashToken(refreshToken);
  await user.save({ validateBeforeSave: false });

  return {
    user: user.toPublicProfile(),
    accessToken,
    refreshToken,
  };
}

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

  const user = await User.findById(decoded.sub).select('+refreshTokenHash');
  if (!user || !user.refreshTokenHash) {
    throw new ApiError(401, 'Refresh session not found');
  }

  if (!user.isActive) {
    throw new ApiError(403, 'Your account has been suspended');
  }

  const incomingHash = hashToken(rawRefreshToken);
  if (incomingHash !== user.refreshTokenHash) {
    // Possible token reuse: revoke active refresh session
    user.refreshTokenHash = null;
    await user.save({ validateBeforeSave: false });
    disconnectUserSockets(user._id, 'REFRESH_TOKEN_REUSE_DETECTED');
    throw new ApiError(401, 'Refresh token has been revoked');
  }

  const newAccessToken = signAccessToken(user);
  const newRefreshToken = signRefreshToken(user);

  user.refreshTokenHash = hashToken(newRefreshToken);
  await user.save({ validateBeforeSave: false });

  return {
    user: user.toPublicProfile(),
    accessToken: newAccessToken,
    refreshToken: newRefreshToken,
  };
}

export async function logoutUser(userId) {
  if (!userId) return;
  await User.findByIdAndUpdate(userId, { $set: { refreshTokenHash: null } });
  disconnectUserSockets(userId, 'USER_LOGOUT');
}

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
  await user.save();
  disconnectUserSockets(user._id, 'PASSWORD_RESET');

  return { reset: true };
}
