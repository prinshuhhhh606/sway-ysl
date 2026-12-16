import { Router } from 'express';
import * as authController from '../controllers/auth.controller.js';
import { authenticate, optionalAuthenticate } from '../middleware/auth.middleware.js';
import { authRateLimiter, refreshRateLimiter } from '../middleware/rateLimit.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import {
  forgotPasswordSchema,
  loginSchema,
  refreshTokenSchema,
  registerSchema,
  resetPasswordSchema,
  switchActiveRoleSchema,
} from '../validators/auth.validator.js';

const router = Router();

// @desc    Register a new marketplace buyer account (default BUYER role)
// @route   POST /api/auth/register
// @access  Public
// Ye route auth module ke 'register' operation se related hai — rate limit aur payload validate karke naya customer account create karta hai.
router.post('/register', authRateLimiter, validate(registerSchema), authController.register);

// @desc    Authenticate user credentials and issue JWT session cookies/tokens
// @route   POST /api/auth/login
// @access  Public
// Ye route auth module ke 'login' operation se related hai — email/password verify karke access aur refresh token issue karta hai.
router.post('/login', authRateLimiter, validate(loginSchema), authController.login);

// @desc    Rotate refresh token and issue fresh access token
// @route   POST /api/auth/refresh
// @access  Public (Requires valid refresh token)
// Ye route auth module ke 'refresh' operation se related hai — expired access token ko valid refresh token ke base par renew karta hai.
router.post('/refresh', refreshRateLimiter, validate(refreshTokenSchema), authController.refresh);

// @desc    Revoke current user session and clear auth cookies
// @route   POST /api/auth/logout
// @access  Public / Private (Always clears cookies & revokes DB session)
// Ye route auth module ke 'logout' operation se related hai — current session/refresh token invalidate karke cookies clear karta hai.
router.post('/logout', optionalAuthenticate, authController.logout);

// @desc    Get currently logged-in user profile, roles, activeRole, and permissions
// @route   GET /api/auth/me
// @access  Private (Authenticated User)
// Ye route auth module ke 'me' operation se related hai — logged-in user ki current profile, roles aur active dashboard role return karta hai.
router.get('/me', authenticate, authController.me);

// @desc    Switch logged-in user activeRole between BUYER and approved SELLER
// @route   PATCH /api/auth/active-role
// @access  Private (Authenticated User)
// Ye route auth module ke 'switchActiveRole' operation se related hai — DB ke actual roles aur sellerStatus check karke activeRole switch karta hai.
router.patch(
  '/active-role',
  authenticate,
  validate(switchActiveRoleSchema),
  authController.switchActiveRole
);

// @desc    Initiate password reset flow and issue reset instructions/token
// @route   POST /api/auth/forgot-password
// @access  Public
// Ye route auth module ke 'forgotPassword' operation se related hai — registered email par password reset token/link generate karta hai.
router.post(
  '/forgot-password',
  authRateLimiter,
  validate(forgotPasswordSchema),
  authController.forgotPassword
);

// @desc    Complete password reset using valid reset token
// @route   POST /api/auth/reset-password
// @access  Public
// Ye route auth module ke 'resetPassword' operation se related hai — valid token verify karke naya hashed password save karta hai.
router.post(
  '/reset-password',
  authRateLimiter,
  validate(resetPasswordSchema),
  authController.resetPassword
);

export default router;
