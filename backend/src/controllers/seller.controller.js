import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { ApiError } from '../utils/ApiError.js';
import { env, getProviderConfigStatus } from '../config/env.js';
import * as sellerService from '../services/seller.service.js';
import * as sellerSecurityService from '../services/sellerSecurity.service.js';
import * as authService from '../services/auth.service.js';
import { persistValidatedUpload } from '../middleware/upload.middleware.js';
import { clearRefreshCookie, setRefreshCookie } from '../utils/cookies.js';

// @desc    Register New Seller Account or Onboard Existing Authenticated Buyer as Seller
// @route   POST /api/seller/register
// @access  Public (or Private Buyer Upgrading Unified Account)
// Ye function seller controller ke 'register' operation se related hai — unified User aur Seller profile create karta hai, duplicate account rokte hue email OTP issue karta hai.
export const register = asyncHandler(async (req, res) => {
  const meta = {
    userAgent: req.headers['user-agent'],
    ip: req.ip,
  };

  if (req.user) {
    const onboarded = await sellerService.onboardExistingUserAsSeller(req.user, req.body, meta);
    if (onboarded.refreshToken) {
      setRefreshCookie(res, onboarded.refreshToken, { rememberMe: false });
    }
    return res.status(201).json(
      new ApiResponse(
        201,
        {
          user: onboarded.user,
          seller: onboarded.seller,
          accessToken: onboarded.accessToken,
          emailVerificationRequired: onboarded.emailVerificationRequired,
          ...(onboarded.devEmailOtp ? { devEmailOtp: onboarded.devEmailOtp } : {}),
          providers: onboarded.providers,
        },
        'Seller profile created and linked to your existing account. Awaiting admin approval.'
      )
    );
  }

  const result = await sellerService.registerSeller(req.body, meta);
  setRefreshCookie(res, result.refreshToken, { rememberMe: false });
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
      'Seller account registered. Please verify your email OTP and await admin approval.'
    )
  );
});

// @desc    Legacy / Direct Onboarding Link for Authenticated Customer Account
// @route   POST /api/seller/onboard
// @access  Private (Authenticated Buyer)
// Ye function seller controller ke 'onboard' operation se related hai — existing buyer ki same User ID se Seller business profile link karta hai aur admin approval pending rakhta hai.
export const onboard = asyncHandler(async (req, res) => {
  const result = await sellerService.onboardExistingUserAsSeller(req.user, req.body, {
    userAgent: req.headers['user-agent'],
    ip: req.ip,
  });
  if (result.refreshToken) {
    setRefreshCookie(res, result.refreshToken, { rememberMe: false });
  }
  const { refreshToken: _rt, ...safeResult } = result;
  res.status(201).json(
    new ApiResponse(
      201,
      safeResult,
      result.emailVerificationRequired
        ? 'Seller studio activated. Verify your email OTP and await admin approval.'
        : 'Seller studio activated on your SWAYYSL account. Awaiting admin approval.'
    )
  );
});

// @desc    Submit Unified "Become a Seller" KYC Application on Same Buyer Account
// @route   POST /api/seller/apply
// @access  Private (Authenticated Buyer)
// Ye function seller controller ke 'apply as seller' operation se related hai — KYC details & doc save karke sellerStatus PENDING_VERIFICATION set karta hai (BUYER role intact rehta hai).
export const applyAsSeller = asyncHandler(async (req, res) => {
  const result = await sellerService.submitSellerApplication(req.user._id, req.body, req.file || null, {
    userAgent: req.headers['user-agent'],
    ip: req.ip,
  });
  res.status(201).json(
    new ApiResponse(
      201,
      result,
      result.user.sellerStatus === 'APPROVED'
        ? 'Your seller account is approved. Start selling!'
        : 'Seller application submitted and is under admin verification.'
    )
  );
});

// @desc    Get Current Logged-in User's Seller Application Status, KYC & History
// @route   GET /api/seller/applications/me
// @access  Private (Authenticated User)
// Ye function seller controller ke 'get my application' operation se related hai — user ke sellerStatus, rejection reason aur SellerApplication history status laata hai.
export const getMyApplication = asyncHandler(async (req, res) => {
  const data = await sellerService.getMySellerApplication(req.user._id);
  res.status(200).json(new ApiResponse(200, data, 'Seller application status fetched'));
});

// @desc    Authenticate Seller Into Seller Studio Using Email or Mobile & Optional 2FA
// @route   POST /api/seller/login
// @access  Public
// Ye function seller controller ke 'login' operation se related hai — seller identity aur TOTP 2FA verify karke session aur tokens issue karta hai.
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
  setRefreshCookie(res, result.refreshToken, { rememberMe: result.rememberMe });
  res.status(200).json(
    new ApiResponse(
      200,
      {
        requires2fa: false,
        user: result.user,
        seller: result.seller,
        sellerApproval: result.sellerApproval,
        accessToken: result.accessToken,
        sessionId: result.sessionId,
      },
      'Logged in to Seller Studio'
    )
  );
});

// @desc    Google OAuth Entry Endpoint for Seller Studio
// @route   POST /api/seller/google-login
// @access  Public
// Ye function seller controller ke 'google login' operation se related hai — server par Google OAuth client configuration check karta hai.
export const googleLogin = asyncHandler(async (_req, res) => {
  if (!env.googleClientId) {
    throw new ApiError(400, 'Google login is not configured on this server');
  }
  throw new ApiError(501, 'Google token verification endpoint requires OAuth token exchange');
});

// @desc    Logout From Seller Studio & Clear Refresh Cookie
// @route   POST /api/seller/logout
// @access  Private (Seller)
// Ye function seller controller ke 'logout' operation se related hai — user refresh session terminate karta hai aur cookie clear karta hai.
export const logout = asyncHandler(async (req, res) => {
  await authService.logoutUser(req.user?._id);
  clearRefreshCookie(res);
  res.status(200).json(new ApiResponse(200, null, 'Logged out successfully'));
});

// @desc    Verify Seller Email Address Using 6-Digit OTP
// @route   POST /api/seller/verify-email
// @access  Public
// Ye function seller controller ke 'verify email' operation se related hai — email OTP validate karke User/Seller emailVerified flags true karta hai.
export const verifyEmail = asyncHandler(async (req, res) => {
  const result = await sellerService.verifySellerEmailOtp(req.body);
  res.status(200).json(new ApiResponse(200, result, 'Email verified successfully'));
});

// @desc    Resend Seller Email Verification OTP With Cooldown Guard
// @route   POST /api/seller/resend-email-otp
// @access  Public
// Ye function seller controller ke 'resend email otp' operation se related hai — rate-limited cooldown ke baad naya email OTP issue karta hai.
export const resendEmailOtp = asyncHandler(async (req, res) => {
  const result = await sellerService.resendSellerEmailOtp(req.body.email);
  res.status(200).json(new ApiResponse(200, result, 'Verification OTP processed'));
});

// @desc    Generate Mobile Verification OTP for Seller Account
// @route   POST /api/seller/send-phone-otp
// @access  Private (Seller)
// Ye function seller controller ke 'send phone otp' operation se related hai — seller ke registered phone ke liye verification OTP banata hai.
export const sendPhoneOtp = asyncHandler(async (req, res) => {
  const result = await sellerService.sendSellerPhoneOtp(req.user._id);
  res.status(200).json(new ApiResponse(200, result, 'Mobile OTP sent'));
});

// @desc    Verify Seller Mobile Number Using OTP Code
// @route   POST /api/seller/verify-phone
// @access  Private (Seller)
// Ye function seller controller ke 'verify phone otp' operation se related hai — phone OTP match hone par seller phoneVerified true mark karta hai.
export const verifyPhoneOtp = asyncHandler(async (req, res) => {
  const result = await sellerService.verifySellerPhoneOtp(req.user._id, req.body);
  res.status(200).json(new ApiResponse(200, result, 'Mobile number verified'));
});

// @desc    Initiate Forgot Password Reset Flow for Seller Studio
// @route   POST /api/seller/forgot-password
// @access  Public
// Ye function seller controller ke 'forgot password' operation se related hai — email lookup karke seller account ka reset token banata hai.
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

// @desc    Complete Seller Password Reset Using Reset Token
// @route   POST /api/seller/reset-password
// @access  Public
// Ye function seller controller ke 'reset password' operation se related hai — reset token validate karke password update karta hai.
export const resetPassword = asyncHandler(async (req, res) => {
  await authService.resetUserPassword(req.body);
  res.status(200).json(new ApiResponse(200, null, 'Password has been reset successfully'));
});

// @desc    Check External Integration Provider Readiness Status (Razorpay, Google, AI, etc.)
// @route   GET /api/seller/providers
// @access  Public
// Ye function seller controller ke 'get providers' operation se related hai — frontend ko batata hai kaunsi gateway/AI/SMS integrations configured hain (bina secrets bheje).
export const getProviders = asyncHandler(async (_req, res) => {
  res.status(200).json(new ApiResponse(200, getProviderConfigStatus(), 'Provider status fetched'));
});

// @desc    Get Logged-in Seller Profile & Verification Details
// @route   GET /api/seller/profile
// @access  Private (Seller)
// Ye function seller controller ke 'get profile' operation se related hai — seller business details, masked bank info, privacy settings aur sessions fetch karta hai.
export const getProfile = asyncHandler(async (req, res) => {
  const data = await sellerService.getSellerProfile(req.user._id);
  res.status(200).json(new ApiResponse(200, data, 'Seller profile fetched'));
});

// @desc    Update Permitted Seller Profile, Bank, Quick Replies & Privacy Fields
// @route   PUT /api/seller/profile
// @access  Private (Seller)
// Ye function seller controller ke 'update profile' operation se related hai — restricted approval fields chhod kar store details, bank/UPI aur privacy preferences save karta hai.
export const updateProfile = asyncHandler(async (req, res) => {
  const data = await sellerService.updateSellerProfile(req.user._id, req.body);
  res.status(200).json(new ApiResponse(200, data, 'Seller profile updated'));
});

// @desc    Resubmit Rejected Seller Application With Corrected Details
// @route   POST /api/seller/resubmit
// @access  Private (Rejected Seller)
// Ye function seller controller ke 'resubmit application' operation se related hai — reject hui seller application ko update karke wapas PENDING verification mein bhejta hai.
export const resubmitApplication = asyncHandler(async (req, res) => {
  const data = await sellerService.resubmitSellerApplication(req.user._id, req.body);
  res
    .status(200)
    .json(new ApiResponse(200, data, 'Seller application resubmitted for admin approval'));
});

// @desc    Upload Profile Avatar Image for Seller / Onboarding User
// @route   POST /api/seller/avatar
// @access  Private (Seller)
// Ye function seller controller ke 'upload avatar' operation se related hai — uploaded avatar save karke user/seller profile photo update karta hai.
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

// @desc    Change Seller Password Using Current Password Verification
// @route   POST /api/seller/change-password
// @access  Private (Seller)
// Ye function seller controller ke 'change password' operation se related hai — purana password verify karke naya hashed password save karta hai.
export const changePassword = asyncHandler(async (req, res) => {
  const data = await sellerService.changeSellerPassword(req.user._id, req.body);
  res.status(200).json(new ApiResponse(200, data, 'Password updated successfully'));
});

// @desc    Revoke a Specific Seller Studio Login Session
// @route   DELETE /api/seller/sessions/:sessionId
// @access  Private (Seller)
// Ye function seller controller ke 'revoke session' operation se related hai — kisi bhi active device session ko logout/revoke karta hai.
export const revokeSession = asyncHandler(async (req, res) => {
  const data = await sellerService.revokeSellerSession(req.user._id, req.params.sessionId);
  res.status(200).json(new ApiResponse(200, data, 'Session revoked'));
});

// @desc    Block a Buyer or User From Messaging Seller
// @route   POST /api/seller/block-user/:userId
// @access  Private (Seller)
// Ye function seller controller ke 'block user' operation se related hai — target user ID ko seller aur user blocklists mein add karta hai.
export const blockUser = asyncHandler(async (req, res) => {
  const data = await sellerService.toggleBlockedUser(req.user._id, req.params.userId, true);
  res.status(200).json(new ApiResponse(200, data, 'User blocked'));
});

// @desc    Unblock Previously Blocked User on Seller Account
// @route   DELETE /api/seller/block-user/:userId
// @access  Private (Seller)
// Ye function seller controller ke 'unblock user' operation se related hai — target user ko seller blocklist se remove karta hai.
export const unblockUser = asyncHandler(async (req, res) => {
  const data = await sellerService.toggleBlockedUser(req.user._id, req.params.userId, false);
  res.status(200).json(new ApiResponse(200, data, 'User unblocked'));
});

// @desc    Permanently Deactivate / Delete Seller Profile After Password Check
// @route   DELETE /api/seller/account
// @access  Private (Seller)
// Ye function seller controller ke 'delete account' operation se related hai — password verify karke account disable aur active refresh cookies clear karta hai.
export const deleteAccount = asyncHandler(async (req, res) => {
  await sellerService.deleteSellerAccount(req.user._id, req.body.password);
  clearRefreshCookie(res);
  res.status(200).json(new ApiResponse(200, { deleted: true }, 'Account deleted successfully'));
});

// @desc    Get Seller Studio Overview Dashboard Metrics, Recent Ads & Enquiries
// @route   GET /api/seller/dashboard
// @access  Private (Non-Restricted Seller / Staff)
// Ye function seller controller ke 'get dashboard' operation se related hai — seller tenant ke total ads, views, leads, orders, revenue aur monthly chart data laata hai.
export const getDashboard = asyncHandler(async (req, res) => {
  const data = await sellerService.getSellerDashboardData(req.sellerTenantId || req.user._id);
  res.status(200).json(new ApiResponse(200, data, 'Seller dashboard fetched'));
});

// @desc    Get Seller Account Security Center, Sessions, KYC & 2FA Status
// @route   GET /api/seller/security
// @access  Private (Seller)
// Ye function seller controller ke 'get security center' operation se related hai — 2FA state, KYC summary, suspension status aur active sessions return karta hai.
export const getSecurityCenter = asyncHandler(async (req, res) => {
  const data = await sellerSecurityService.getSellerSecurityCenter(req.user._id);
  res.status(200).json(new ApiResponse(200, data, 'Security center fetched'));
});

// @desc    Initialize TOTP Two-Factor Authentication Secret for Seller
// @route   POST /api/seller/2fa/setup
// @access  Private (Seller)
// Ye function seller controller ke 'setup2fa' operation se related hai — authenticator app ke liye encrypted/base32 TOTP secret aur otpauth URI generate karta hai.
export const setup2fa = asyncHandler(async (req, res) => {
  const data = await sellerSecurityService.setupSellerTwoFactor(req.user._id);
  res.status(200).json(new ApiResponse(200, data, 'Two-factor secret initialized'));
});

// @desc    Verify TOTP Code & Enable Two-Factor Authentication on Seller Account
// @route   POST /api/seller/2fa/verify
// @access  Private (Seller)
// Ye function seller controller ke 'verify2fa' operation se related hai — 6-digit TOTP code check karke Seller account par 2FA enable karta hai.
export const verify2fa = asyncHandler(async (req, res) => {
  const data = await sellerSecurityService.verifyAndEnableTwoFactor(req.user._id, req.body.code);
  res.status(200).json(new ApiResponse(200, data, 'Two-factor authentication enabled'));
});

// @desc    Disable Two-Factor Authentication After Password Confirmation
// @route   POST /api/seller/2fa/disable
// @access  Private (Seller)
// Ye function seller controller ke 'disable2fa' operation se related hai — account password verify karne ke baad hi 2FA band karta hai.
export const disable2fa = asyncHandler(async (req, res) => {
  const data = await sellerSecurityService.disableTwoFactor(req.user._id, req.body.password);
  res.status(200).json(new ApiResponse(200, data, 'Two-factor authentication disabled'));
});

// @desc    Upload Private KYC Verification Document Securely (PAN/Aadhaar/GSTIN/Passport)
// @route   POST /api/seller/kyc-upload
// @access  Private (Seller)
// Ye function seller controller ke 'upload kyc document' operation se related hai — KYC doc number aur file GridFS/private folder mein store karta hai public URL expose kiye bina.
export const uploadKycDocument = asyncHandler(async (req, res) => {
  const data = await sellerSecurityService.submitPrivateKyc(req.user._id, {
    documentType: req.body.documentType,
    documentNumber: req.body.documentNumber,
    gstNumber: req.body.gstNumber,
    file: req.file || null,
  });
  res.status(200).json(new ApiResponse(200, data, 'KYC verification submitted securely'));
});

// @desc    Stream Private KYC Verification Document to Owner or Authorized Admin
// @route   GET /api/seller/kyc-document/:userId?
// @access  Private (Document Owner or Admin / Super Admin)
// Ye function seller controller ke 'download my kyc document' operation se related hai — strict owner/admin check ke baad private KYC image/PDF no-store headers ke sath stream karta hai.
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

// @desc    Submit Account Reactivation Appeal for Suspended Seller
// @route   POST /api/seller/appeal
// @access  Private (Suspended Seller)
// Ye function seller controller ke 'submit appeal' operation se related hai — suspended seller ka explanation/appeal Admin review ke liye save karta hai.
export const submitAppeal = asyncHandler(async (req, res) => {
  const verification = await sellerSecurityService.submitAccountAppeal(
    req.user._id,
    req.body.appealMessage
  );
  res.status(200).json(new ApiResponse(200, { verification }, 'Appeal submitted for review'));
});

// @desc    Report Suspicious Buyer or Fake Listing From Seller Studio
// @route   POST /api/seller/fraud-report
// @access  Private (Seller)
// Ye function seller controller ke 'submit fraud report' operation se related hai — seller ke dwara spam buyer ya fake ad report Admin trust queue mein create karta hai.
export const submitFraudReport = asyncHandler(async (req, res) => {
  const ticket = await sellerSecurityService.submitFraudOrFakeReport(req.user, req.body);
  res.status(201).json(new ApiResponse(201, { ticket }, 'Report submitted to trust & safety'));
});

// @desc    Update Seller Notification Channels & Alert Preferences
// @route   PUT /api/seller/notification-preferences
// @access  Private (Seller)
// Ye function seller controller ke 'update notification preferences' operation se related hai — in-app, email, push aur sound notification settings save karta hai.
export const updateNotificationPreferences = asyncHandler(async (req, res) => {
  const preferences = await sellerSecurityService.updateNotificationPreferences(
    req.user._id,
    req.body
  );
  res.status(200).json(new ApiResponse(200, { preferences }, 'Notification preferences updated'));
});
