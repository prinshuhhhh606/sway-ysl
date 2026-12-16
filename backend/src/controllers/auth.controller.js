import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { ApiError } from '../utils/ApiError.js';
import * as authService from '../services/auth.service.js';
import { verifyRefreshToken } from '../services/token.service.js';
import { clearRefreshCookie, setRefreshCookie } from '../utils/cookies.js';

// @desc    Register Unified Marketplace Customer (BUYER) Account
// @route   POST /api/auth/register
// @access  Public
// Ye function auth controller ke 'register' operation se related hai — naya unified user account (default BUYER role) banata hai, refresh cookie set karta hai aur JWT access token bhejta hai.


export const register = asyncHandler(async (req, res) => {
  const { name, email, phone, password, confirmPassword, location } = req.body || {};

  if (!name?.trim() || !email?.trim() || !password) {
    return res.status(400).json({
      success: false,
      statusCode: 400,
      message: 'Name, email, and password are required',
    });
  }

  if (confirmPassword !== undefined && password !== confirmPassword) {
    return res.status(400).json({
      success: false,
      statusCode: 400,
      message: 'Password and confirm password do not match',
    });
  }

  const result = await authService.registerUser({
    name: name.trim(),
    email: email.trim().toLowerCase(),
    phone: phone?.trim() || undefined,
    password,
    location: location || {},
  });

  setRefreshCookie(res, result.refreshToken);

  return res.status(201).json(
    new ApiResponse(
      201,
      {
        user: result.user,
        accessToken: result.accessToken,
      },
      'Account registered successfully'
    )
  );
});



// @desc    Authenticate Existing User (Buyer / Seller / Admin / Super Admin)
// @route   POST /api/auth/login
// @access  Public
// Ye function auth controller ke 'login' operation se related hai — email/password verify karke unified user profile aur fresh tokens issue karta hai.

export const login = asyncHandler(async (req, res) => {
  const { email, phone, password } = req.body;

  // 1. Required field validation
  if ((!email?.trim() && !phone?.trim()) || !password?.trim()) {
    return res.status(400).json({
      success: false,
      statusCode: 400,
      message: 'Email or phone and password are required',
    });
  }

  // 2. Normalize login credentials
  const credentials = {
    ...(email?.trim() && {
      email: email.trim().toLowerCase(),
    }),
    ...(phone?.trim() && {
      phone: phone.trim(),
    }),
    password,
  };

  // 3. Authenticate user through service
  const result = await authService.loginUser(credentials);

  // 4. Set refresh token in secure HTTP-only cookie
  setRefreshCookie(res, result.refreshToken);

  // 5. Send successful response
  return res.status(200).json(
    new ApiResponse(
      200,
      {
        user: result.user,
        accessToken: result.accessToken,
      },
      'Logged in successfully'
    )
  );
});

// @desc    Rotate Refresh Token Cookie & Issue Fresh JWT Access Token
// @route   POST /api/auth/refresh
// @access  Public (Requires Valid Refresh Cookie / Token)
// Ye function auth controller ke 'refresh' operation se related hai — refresh token validate aur rotate karke session active rakhta hai ya invalid cookie clear karta hai.
export const refresh = asyncHandler(async (req, res) => {
  const token = req.cookies?.refreshToken || req.body?.refreshToken;
  if (!token) {
    clearRefreshCookie(res);
    return res.status(204).end();
  }

  let result;
  try {
    result = await authService.refreshAuthTokens(token);
  } catch (error) {
    if (error instanceof ApiError && (error.statusCode === 401 || error.statusCode === 403)) {
      clearRefreshCookie(res);
    }
    throw error;
  }
  setRefreshCookie(res, result.refreshToken, { rememberMe: Boolean(result.rememberMe) });

  res.status(200).json(
    new ApiResponse(
      200,
      {
        user: result.user,
        accessToken: result.accessToken,
      },
      'Token refreshed'
    )
  );
});

// @desc    Logout Authenticated User & Revoke Refresh Session
// @route   POST /api/auth/logout
// @access  Public / Private (Always clears refresh cookie & revokes DB session)
// Ye function auth controller ke 'logout' operation se related hai — expired access token ke case mein bhi cookie refresh token se session revoke aur clear karta hai.
export const logout = asyncHandler(async (req, res) => {
  let targetUserId = req.user?._id;
  if (!targetUserId && req.cookies?.refreshToken) {
    try {
      const decoded = verifyRefreshToken(req.cookies.refreshToken);
      if (decoded?.type === 'refresh' && decoded?.sub) {
        targetUserId = decoded.sub;
      }
    } catch {
      // Invalid or expired refresh token still gets cookie cleared cleanly
    }
  }
  await authService.logoutUser(targetUserId);
  clearRefreshCookie(res);
  res.status(200).json(new ApiResponse(200, null, 'Logged out successfully'));
});

// @desc    Get Current Logged-in User Profile With Synced Seller Status
// @route   GET /api/auth/me
// @access  Private (Authenticated User)
// Ye function auth controller ke 'me' operation se related hai — current user ke roles, activeRole aur latest sellerStatus DB se sync karke return karta hai.
export const me = asyncHandler(async (req, res) => {
  await authService.syncUserSellerStatus(req.user);
  res
    .status(200)
    .json(new ApiResponse(200, { user: req.user.toPublicProfile() }, 'Current user fetched'));
});

// @desc    Switch Active Dashboard Role Securely Between BUYER and Approved SELLER
// @route   PATCH /api/auth/active-role
// @access  Private (Authenticated User)
// Ye function auth controller ke 'switch active role' operation se related hai — server-side roles/sellerStatus check karke BUYER/SELLER dashboard switch aur naya access token issue karta hai.
export const switchActiveRole = asyncHandler(async (req, res) => {
  const result = await authService.switchUserActiveRole(req.user._id, req.body.activeRole);
  res
    .status(200)
    .json(new ApiResponse(200, result, `Switched active dashboard role to ${result.user.activeRole}`));
});

// @desc    Generate Password Reset Token for Forgotten Account Password
// @route   POST /api/auth/forgot-password
// @access  Public
// Ye function auth controller ke 'forgot password' operation se related hai — user email check karke time-limited password reset token generate karta hai.
export const forgotPassword = asyncHandler(async (req, res) => {
  const data = await authService.initiateForgotPassword(req.body.email);
  res
    .status(200)
    .json(
      new ApiResponse(
        200,
        data,
        'If an account exists with that email, password reset instructions have been generated'
      )
    );
});

// @desc    Reset User Password Using Valid Reset Token
// @route   POST /api/auth/reset-password
// @access  Public
// Ye function auth controller ke 'reset password' operation se related hai — reset token verify karke naya hashed password save karta hai aur purane sessions invalidate karta hai.
export const resetPassword = asyncHandler(async (req, res) => {
  await authService.resetUserPassword(req.body);
  res.status(200).json(new ApiResponse(200, null, 'Password has been reset successfully'));
});
