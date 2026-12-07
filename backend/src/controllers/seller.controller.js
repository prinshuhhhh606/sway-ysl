import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { ApiError } from '../utils/ApiError.js';
import { env, getProviderConfigStatus } from '../config/env.js';
import * as sellerService from '../services/seller.service.js';
import * as sellerSecurityService from '../services/sellerSecurity.service.js';
import * as authService from '../services/auth.service.js';
import { persistValidatedUpload } from '../middleware/upload.middleware.js';

function getRefreshCookieOptions(rememberMe = false) {
  return {
    httpOnly: true,
    secure: env.nodeEnv === 'production',
    sameSite: env.nodeEnv === 'production' ? 'none' : 'lax',
    maxAge: (rememberMe ? 30 : 7) * 24 * 60 * 60 * 1000,
    path: '/api/auth',
  };
}

export const register = asyncHandler(async (req, res) => {
  const result = await sellerService.registerSeller(req.body, {
    userAgent: req.headers['user-agent'],
    ip: req.ip,
  });
  res.cookie('refreshToken', result.refreshToken, getRefreshCookieOptions(false));
  res.status(201).json(
    new ApiResponse(
      201,
      {
        user: result.user,
        seller: result.seller,
        accessToken: result.accessToken,
        emailVerificationSent: result.emailVerificationSent,
        ...(result.devEmailOtp ? { devEmailOtp: result.devEmailOtp } : {}),
        providers: result.providers,
      },
      'Seller account registered. Please verify your email with the OTP.'
    )
  );
});

export const onboard = asyncHandler(async (req, res) => {
  const result = await sellerService.onboardExistingUserAsSeller(req.user, req.body, {
    userAgent: req.headers['user-agent'],
    ip: req.ip,
  });
  res.status(201).json(
    new ApiResponse(
      201,
      result,
      result.emailVerificationRequired
        ? 'Seller studio activated. Verify your email OTP to complete verification.'
        : 'Seller studio activated on your SWAYYSL account!'
    )
  );
});

export const login = asyncHandler(async (req, res) => {
  const result = await sellerService.loginSeller(req.body, {
    userAgent: req.headers['user-agent'],
    ip: req.ip,
  });
  if (result.requires2fa) {
    return res
      .status(200)
      .json(new ApiResponse(200, { requires2fa: true }, 'Two-factor code required'));
  }
  res.cookie('refreshToken', result.refreshToken, getRefreshCookieOptions(result.rememberMe));
  res.status(200).json(
    new ApiResponse(
      200,
      {
        requires2fa: false,
        user: result.user,
        seller: result.seller,
        accessToken: result.accessToken,
        sessionId: result.sessionId,
      },
      'Logged in to Seller Studio'
    )
  );
});

export const googleLogin = asyncHandler(async (_req, res) => {
  if (!env.googleClientId) {
    throw new ApiError(400, 'Google login is not configured on this server');
  }
  throw new ApiError(501, 'Google token verification endpoint requires OAuth token exchange');
});

export const logout = asyncHandler(async (req, res) => {
  await authService.logoutUser(req.user?._id);
  res.clearCookie('refreshToken', { path: '/api/auth' });
  res.status(200).json(new ApiResponse(200, null, 'Logged out successfully'));
});

export const verifyEmail = asyncHandler(async (req, res) => {
  const result = await sellerService.verifySellerEmailOtp(req.body);
  res.status(200).json(new ApiResponse(200, result, 'Email verified successfully'));
});

export const resendEmailOtp = asyncHandler(async (req, res) => {
  const result = await sellerService.resendSellerEmailOtp(req.body.email);
  res.status(200).json(new ApiResponse(200, result, 'Verification OTP processed'));
});

export const sendPhoneOtp = asyncHandler(async (req, res) => {
  const result = await sellerService.sendSellerPhoneOtp(req.user._id);
  res.status(200).json(new ApiResponse(200, result, 'Mobile OTP sent'));
});

export const verifyPhoneOtp = asyncHandler(async (req, res) => {
  const result = await sellerService.verifySellerPhoneOtp(req.user._id, req.body);
  res.status(200).json(new ApiResponse(200, result, 'Mobile number verified'));
});

export const forgotPassword = asyncHandler(async (req, res) => {
  const data = await authService.initiateForgotPassword(req.body.email);
  res
    .status(200)
    .json(
      new ApiResponse(
        200,
        data,
        'If an account exists with that email, reset instructions have been sent'
      )
    );
});

export const resetPassword = asyncHandler(async (req, res) => {
  await authService.resetUserPassword(req.body);
  res.status(200).json(new ApiResponse(200, null, 'Password has been reset successfully'));
});

export const getProviders = asyncHandler(async (_req, res) => {
  res.status(200).json(new ApiResponse(200, getProviderConfigStatus(), 'Provider status fetched'));
});

export const getProfile = asyncHandler(async (req, res) => {
  const data = await sellerService.getSellerProfile(req.user._id);
  res.status(200).json(new ApiResponse(200, data, 'Seller profile fetched'));
});

export const updateProfile = asyncHandler(async (req, res) => {
  const data = await sellerService.updateSellerProfile(req.user._id, req.body);
  res.status(200).json(new ApiResponse(200, data, 'Seller profile updated'));
});

export const uploadAvatar = asyncHandler(async (req, res) => {
  if (!req.file) {
    throw new ApiError(400, 'Profile image file is required');
  }
  const saved = await persistValidatedUpload(req.file, 'avatars');
  if (req.user) {
    const data = await sellerService.updateSellerProfile(req.user._id, {
      profileImage: saved.url,
    });
    return res.status(200).json(new ApiResponse(200, { ...saved, ...data }, 'Avatar updated'));
  }
  return res.status(200).json(new ApiResponse(200, saved, 'Avatar uploaded'));
});

export const changePassword = asyncHandler(async (req, res) => {
  const data = await sellerService.changeSellerPassword(req.user._id, req.body);
  res.status(200).json(new ApiResponse(200, data, 'Password updated successfully'));
});

export const revokeSession = asyncHandler(async (req, res) => {
  const data = await sellerService.revokeSellerSession(req.user._id, req.params.sessionId);
  res.status(200).json(new ApiResponse(200, data, 'Session revoked'));
});

export const blockUser = asyncHandler(async (req, res) => {
  const data = await sellerService.toggleBlockedUser(req.user._id, req.params.userId, true);
  res.status(200).json(new ApiResponse(200, data, 'User blocked'));
});

export const unblockUser = asyncHandler(async (req, res) => {
  const data = await sellerService.toggleBlockedUser(req.user._id, req.params.userId, false);
  res.status(200).json(new ApiResponse(200, data, 'User unblocked'));
});

export const deleteAccount = asyncHandler(async (req, res) => {
  await sellerService.deleteSellerAccount(req.user._id, req.body.password);
  res.clearCookie('refreshToken', { path: '/api/auth' });
  res.status(200).json(new ApiResponse(200, { deleted: true }, 'Account deleted successfully'));
});

export const getDashboard = asyncHandler(async (req, res) => {
  const data = await sellerService.getSellerDashboardData(req.sellerTenantId || req.user._id);
  res.status(200).json(new ApiResponse(200, data, 'Seller dashboard fetched'));
});

export const getSecurityCenter = asyncHandler(async (req, res) => {
  const data = await sellerSecurityService.getSellerSecurityCenter(req.user._id);
  res.status(200).json(new ApiResponse(200, data, 'Security center fetched'));
});

export const setup2fa = asyncHandler(async (req, res) => {
  const data = await sellerSecurityService.setupSellerTwoFactor(req.user._id);
  res.status(200).json(new ApiResponse(200, data, 'Two-factor secret initialized'));
});

export const verify2fa = asyncHandler(async (req, res) => {
  const data = await sellerSecurityService.verifyAndEnableTwoFactor(req.user._id, req.body.code);
  res.status(200).json(new ApiResponse(200, data, 'Two-factor authentication enabled'));
});

export const disable2fa = asyncHandler(async (req, res) => {
  const data = await sellerSecurityService.disableTwoFactor(req.user._id, req.body.password);
  res.status(200).json(new ApiResponse(200, data, 'Two-factor authentication disabled'));
});

export const uploadKycDocument = asyncHandler(async (req, res) => {
  const data = await sellerSecurityService.submitPrivateKyc(req.user._id, {
    documentType: req.body.documentType,
    documentNumber: req.body.documentNumber,
    gstNumber: req.body.gstNumber,
    file: req.file || null,
  });
  res.status(200).json(new ApiResponse(200, data, 'KYC verification submitted securely'));
});

export const downloadMyKycDocument = asyncHandler(async (req, res) => {
  const targetUserId = req.params.userId || req.user._id;
  const { buffer, mimeType } = await sellerSecurityService.readRestrictedKycDocument(
    req.user,
    targetUserId
  );
  res.setHeader('Content-Type', mimeType);
  res.setHeader('Cache-Control', 'no-store');
  res.send(buffer);
});

export const submitAppeal = asyncHandler(async (req, res) => {
  const verification = await sellerSecurityService.submitAccountAppeal(
    req.user._id,
    req.body.appealMessage
  );
  res.status(200).json(new ApiResponse(200, { verification }, 'Appeal submitted for review'));
});

export const submitFraudReport = asyncHandler(async (req, res) => {
  const ticket = await sellerSecurityService.submitFraudOrFakeReport(req.user, req.body);
  res.status(201).json(new ApiResponse(201, { ticket }, 'Report submitted to trust & safety'));
});

export const updateNotificationPreferences = asyncHandler(async (req, res) => {
  const preferences = await sellerSecurityService.updateNotificationPreferences(
    req.user._id,
    req.body
  );
  res.status(200).json(new ApiResponse(200, { preferences }, 'Notification preferences updated'));
});
