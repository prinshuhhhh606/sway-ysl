import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import {
  ACTIVE_PANELS,
  SELLER_STATUSES,
  getPrimaryRole,
  normalizeUserRoles,
  resolveSafeActiveRole,
} from '../models/User.js';

// @desc    Sign short-lived JWT access token embedding sub, normalized roles[], resolved activeRole & sellerStatus
// @layer   Service
// @access  Internal
// Ye function token service ke 'signAccessToken' operation se related hai — user ke roles aur sellerStatus verify karke JWT access token generate karta hai.
export function signAccessToken(user) {
  const roles = normalizeUserRoles(user.roles, user.role);
  const sellerStatus = user.sellerStatus || SELLER_STATUSES.NOT_APPLIED;
  return jwt.sign(
    {
      sub: user._id.toString(),
      roles,
      role: getPrimaryRole(roles),
      activeRole: resolveSafeActiveRole(roles, user.activeRole, sellerStatus),
      activePanel: user.activePanel === ACTIVE_PANELS.SELLER ? ACTIVE_PANELS.SELLER : ACTIVE_PANELS.CUSTOMER,
      sellerStatus,
      tv: Number(user.tokenVersion ?? 0),
    },
    env.jwtSecret,
    { expiresIn: env.jwtExpiresIn }
  );
}

// @desc    Sign rotating refresh token with unique jti identifier
// @layer   Service
// @access  Internal
// Ye function token service ke 'signRefreshToken' operation se related hai — unique jti ke saath long-lived refresh token sign karta hai.
export function signRefreshToken(user, { rememberMe = false } = {}) {
  return jwt.sign(
    {
      sub: user._id.toString(),
      type: 'refresh',
      jti: crypto.randomUUID(),
      tv: Number(user.tokenVersion ?? 0),
      rem: Boolean(rememberMe),
    },
    env.jwtRefreshSecret,
    { expiresIn: rememberMe ? '30d' : env.jwtRefreshExpiresIn }
  );
}

// @desc    Verify and decode JWT access token signature against env.jwtSecret
// @layer   Service
// @access  Internal
// Ye helper incoming access token ki authenticity verify karke decoded payload deta hai.
export function verifyAccessToken(token) {
  return jwt.verify(token, env.jwtSecret);
}

// @desc    Verify and decode JWT refresh token signature against env.jwtRefreshSecret
// @layer   Service
// @access  Internal
// Ye helper refresh token signature verify karta hai token rotation se pehle.
export function verifyRefreshToken(token) {
  return jwt.verify(token, env.jwtRefreshSecret);
}

// @desc    Compute SHA-256 digest of refresh or reset token before DB storage
// @layer   Service
// @access  Internal
// Ye security helper raw refresh/reset tokens ko SHA-256 hash karta hai taaki DB compromise hone par raw token expose na ho.
export function hashToken(rawToken) {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

// @desc    Generate 64-char cryptographically random hex token for resets & invitations
// @layer   Service
// @access  Internal
// Ye helper password reset ya staff invites ke liye high-entropy random hex token generate karta hai.
export function generateRandomToken() {
  return crypto.randomBytes(32).toString('hex');
}
