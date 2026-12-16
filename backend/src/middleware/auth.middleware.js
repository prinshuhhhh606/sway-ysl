import { ApiError } from '../utils/ApiError.js';
import { verifyAccessToken } from '../services/token.service.js';
import { User } from '../models/User.js';
import { ACTIVE_PANELS } from '../models/User.js';

// @desc    Verify mandatory JWT Bearer or accessToken cookie and attach active User & effective roles to req
// @layer   Middleware
// @access  Private (Authenticated User)
// Ye middleware function auth module ke 'authenticate' operation se related hai — token decode karke active User ko req.user par attach karta hai.
export async function authenticate(req, _res, next) {
  try {
    const authHeader = req.headers.authorization;
    const cookieToken = req.cookies?.accessToken;
    const token = authHeader?.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : cookieToken;

    if (!token) {
      return next(new ApiError(401, 'Authentication required'));
    }

    const decoded = verifyAccessToken(token);
    const user = await User.findById(decoded.sub);

    if (!user) {
      return next(new ApiError(401, 'User account no longer exists'));
    }

    if (!user.isActive) {
      return next(new ApiError(403, 'Your account has been suspended'));
    }

    if (decoded.tv !== undefined && Number(decoded.tv) !== Number(user.tokenVersion ?? 0)) {
      return next(new ApiError(401, 'Session expired or invalidated; please sign in again'));
    }

    req.user = user;
    req.userRoles = user.getEffectiveRoles();
    req.activePanel = user.activePanel || ACTIVE_PANELS.CUSTOMER;
    return next();
  } catch (error) {
    return next(new ApiError(401, 'Invalid or expired access token'));
  }
}

// @desc    Ensure authenticated user account is present and active (not suspended/deactivated)
// @layer   Middleware
// @access  Private (Authenticated Active User)
// Ye middleware function auth module ke 'requireActiveAccount' operation se related hai — suspended users ko protected endpoints se 403 ke saath rokta hai.
export function requireActiveAccount(req, _res, next) {
  if (!req.user) {
    return next(new ApiError(401, 'Authentication required'));
  }

  if (!req.user.isActive) {
    return next(new ApiError(403, 'Your account has been suspended'));
  }

  return next();
}

export const authenticateUser = authenticate;

// @desc    Opportunistically parse valid JWT token for public routes without failing guest requests
// @layer   Middleware
// @access  Public (Optional Auth)
// Ye middleware function auth module ke 'optionalAuthenticate' operation se related hai — token valid ho toh req.user set karta hai warna guest ko aage badhne deta hai.
export async function optionalAuthenticate(req, _res, next) {
  try {
    const authHeader = req.headers.authorization;
    const cookieToken = req.cookies?.accessToken;
    const token = authHeader?.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : cookieToken;

    if (!token) return next();
    const decoded = verifyAccessToken(token);
    const user = await User.findById(decoded.sub);
    const isTokenCurrent =
      decoded.tv === undefined || Number(decoded.tv) === Number(user.tokenVersion ?? 0);
    if (user && user.isActive && isTokenCurrent) {
      req.user = user;
      req.userRoles = user.getEffectiveRoles();
    }
  } catch {
    // Public guest request proceeds without user context
  }
  return next();
}
