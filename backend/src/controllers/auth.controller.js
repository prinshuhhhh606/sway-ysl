import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { ApiError } from '../utils/ApiError.js';
import { env } from '../config/env.js';
import * as authService from '../services/auth.service.js';

function clearRefreshCookie(res) {
  res.clearCookie('refreshToken', { path: '/api/auth' });
}

function getRefreshCookieOptions() {
  return {
    httpOnly: true,
    secure: env.nodeEnv === 'production',
    sameSite: env.nodeEnv === 'production' ? 'none' : 'lax',
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/api/auth',
  };
}

export const register = asyncHandler(async (req, res) => {
  const result = await authService.registerUser(req.body);
  res.cookie('refreshToken', result.refreshToken, getRefreshCookieOptions());

  res.status(201).json(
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

export const login = asyncHandler(async (req, res) => {
  const result = await authService.loginUser(req.body);
  res.cookie('refreshToken', result.refreshToken, getRefreshCookieOptions());

  res.status(200).json(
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
  res.cookie('refreshToken', result.refreshToken, getRefreshCookieOptions());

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

export const logout = asyncHandler(async (req, res) => {
  await authService.logoutUser(req.user?._id);
  clearRefreshCookie(res);
  res.status(200).json(new ApiResponse(200, null, 'Logged out successfully'));
});

export const me = asyncHandler(async (req, res) => {
  res
    .status(200)
    .json(new ApiResponse(200, { user: req.user.toPublicProfile() }, 'Current user fetched'));
});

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

export const resetPassword = asyncHandler(async (req, res) => {
  await authService.resetUserPassword(req.body);
  res.status(200).json(new ApiResponse(200, null, 'Password has been reset successfully'));
});
