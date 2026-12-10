import { Router } from 'express';
import * as sellerController from '../controllers/seller.controller.js';
import * as storeController from '../controllers/store.controller.js';
import { authenticate, optionalAuthenticate, requireActiveAccount } from '../middleware/auth.middleware.js';
import {
  authorizeRoles,
  rejectRestrictedFields,
  requireApprovedSeller,
  requireNonRestrictedSellerForDashboard,
} from '../middleware/role.middleware.js';
import {
  requireStaffPermission,
  resolveSellerTenant,
} from '../middleware/sellerTenant.middleware.js';
import { STAFF_PERMISSIONS } from '../models/SellerStaff.js';
import { authRateLimiter } from '../middleware/rateLimit.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import {
  uploadKycDocumentMiddleware,
  uploadOptionalApplicationDocumentMiddleware,
  uploadSingleImageMiddleware,
} from '../middleware/upload.middleware.js';
import { USER_ROLES } from '../models/User.js';
import {
  changeSellerPasswordSchema,
  deleteSellerAccountSchema,
  onboardSellerSchema,
  resendEmailOtpSchema,
  sellerApplicationSchema,
  sellerLoginSchema,
  sellerRegisterSchema,
  updateSellerProfileSchema,
  verifyEmailOtpSchema,
  verifyPhoneOtpSchema,
} from '../validators/seller.validator.js';
import { forgotPasswordSchema, resetPasswordSchema } from '../validators/auth.validator.js';

const router = Router();

// @desc    Dynamically choose onboard schema for logged-in buyer or register schema for guest seller signup
// @layer   Middleware Helper
// @access  Public / Private
// Ye helper request mein logged-in user hone par onboardSellerSchema aur naye signup par sellerRegisterSchema validate karta hai.
function validateRegisterOrOnboard(req, res, next) {
  const schema = req.user ? onboardSellerSchema : sellerRegisterSchema;
  return validate(schema)(req, res, next);
}

// @desc    Fetch supported seller authentication providers configuration
// @route   GET /api/seller/providers
// @access  Public
// Ye route seller module ke 'getProviders' operation se related hai — seller login/registration options (email, Google OAuth) return karta hai.
router.get('/providers', sellerController.getProviders);

// @desc    Register a new seller account or convert an existing buyer session into a pending seller
// @route   POST /api/seller/register
// @access  Public (Optional Auth)
// Ye route seller module ke 'register' operation se related hai — naya seller signup ya existing customer onboarding submit karta hai.
router.post(
  '/register',
  authRateLimiter,
  optionalAuthenticate,
  validateRegisterOrOnboard,
  sellerController.register
);

// @desc    Authenticate seller credentials and open seller session
// @route   POST /api/seller/login
// @access  Public
// Ye route seller module ke 'login' operation se related hai — seller email/password verify karke JWT session aur tenant access deta hai.
router.post('/login', authRateLimiter, validate(sellerLoginSchema), sellerController.login);

// @desc    Authenticate seller using Google OAuth ID token
// @route   POST /api/seller/google-login
// @access  Public
// Ye route seller module ke 'googleLogin' operation se related hai — Google token verify karke seller account login karta hai.
router.post('/google-login', authRateLimiter, sellerController.googleLogin);

// @desc    Verify seller email address using OTP code
// @route   POST /api/seller/verify-email
// @access  Public
// Ye route seller module ke 'verifyEmail' operation se related hai — email verification OTP check karke account verify mark karta hai.
router.post('/verify-email', authRateLimiter, validate(verifyEmailOtpSchema), sellerController.verifyEmail);

// @desc    Resend email verification OTP code to seller
// @route   POST /api/seller/resend-email-otp
// @access  Public
// Ye route seller module ke 'resendEmailOtp' operation se related hai — seller ko naya email OTP bhejta hai.
router.post('/resend-email-otp', authRateLimiter, validate(resendEmailOtpSchema), sellerController.resendEmailOtp);

// @desc    Send password reset instructions to seller email
// @route   POST /api/seller/forgot-password
// @access  Public
// Ye route seller module ke 'forgotPassword' operation se related hai — seller ke liye password recovery OTP/token generate karta hai.
router.post('/forgot-password', authRateLimiter, validate(forgotPasswordSchema), sellerController.forgotPassword);

// @desc    Reset seller password with valid recovery token
// @route   POST /api/seller/reset-password
// @access  Public
// Ye route seller module ke 'resetPassword' operation se related hai — valid reset token verify karke naya seller password save karta hai.
router.post('/reset-password', authRateLimiter, validate(resetPasswordSchema), sellerController.resetPassword);

// @desc    Upgrade existing logged-in BUYER account into seller onboarding flow
// @route   POST /api/seller/onboard
// @access  Private (Buyer)
// Ye route seller module ke 'onboard' operation se related hai — same buyer account par seller profile create karke PENDING_VERIFICATION mark karta hai.
router.post(
  '/onboard',
  authenticate,
  requireActiveAccount,
  authorizeRoles(USER_ROLES.BUYER),
  validate(onboardSellerSchema),
  sellerController.onboard
);

// @desc    Submit "Become a Seller" KYC & business verification application (with optional document upload)
// @route   POST /api/seller/apply
// @access  Private (Buyer)
// Ye route seller module ke 'applyAsSeller' operation se related hai — customer ki Become a Seller application aur KYC documents admin review ke liye submit karta hai.
router.post(
  '/apply',
  authenticate,
  requireActiveAccount,
  authorizeRoles(USER_ROLES.BUYER),
  uploadOptionalApplicationDocumentMiddleware,
  validate(sellerApplicationSchema),
  sellerController.applyAsSeller
);

// @desc    Fetch current user's seller application status and review feedback
// @route   GET /api/seller/applications/me
// @access  Private (Authenticated User)
// Ye route seller module ke 'getMyApplication' operation se related hai — user ke Become a Seller application ka live verification status aur rejection reason laata hai.
router.get(
  '/applications/me',
  authenticate,
  requireActiveAccount,
  sellerController.getMyApplication
);

// @desc    Securely stream or download uploaded KYC verification document (owner or admin only)
// @route   GET /api/seller/kyc-document/:userId?
// @access  Private (Document Owner / Admin / Super Admin)
// Ye route seller module ke 'downloadMyKycDocument' operation se related hai — authorized owner ya admin ko protected KYC document download karne deta hai.
router.get(
  '/kyc-document/:userId?',
  authenticate,
  requireActiveAccount,
  authorizeRoles(USER_ROLES.BUYER, USER_ROLES.SELLER, USER_ROLES.ADMIN, USER_ROLES.SUPER_ADMIN),
  sellerController.downloadMyKycDocument
);

// @desc    Require authenticated active user with SELLER role for subsequent seller-only endpoints
// @layer   Router Middleware
// @access  Private (Seller Role)
// Ye middleware neeche wale saare seller profile, security aur store routes par active SELLER role verify karta hai.
router.use(authenticate, requireActiveAccount, authorizeRoles(USER_ROLES.SELLER));

// @desc    Protected role/approval/audit fields blocked from direct seller profile updates
// @layer   Security Constant
// @access  Internal
// Ye field list client request se self-approval ya privilege escalation attempts block karne ke liye use hoti hai.
const RESTRICTED_SELLER_FIELDS = [
  'role',
  'roles',
  'approvalStatus',
  'verificationStatus',
  'isActive',
  'isVerifiedSeller',
  'businessVerified',
  'suspensionStatus',
  'resubmissionAllowed',
  'approvedBy',
  'approvedAt',
  'rejectedBy',
  'rejectedAt',
  'suspendedBy',
  'suspendedAt',
];

// @desc    Log out seller session and revoke refresh cookies
// @route   POST /api/seller/logout
// @access  Private (Seller)
// Ye route seller module ke 'logout' operation se related hai — seller ka active session terminate karke cookies clear karta hai.
router.post('/logout', sellerController.logout);

// @desc    Get logged-in seller profile and business details
// @route   GET /api/seller/profile
// @access  Private (Seller)
// Ye route seller module ke 'getProfile' operation se related hai — seller ki business profile, bank/address aur KYC summary return karta hai.
router.get('/profile', sellerController.getProfile);

// @desc    Update safe seller profile fields (strictly blocking approval/role escalation fields)
// @route   PUT /api/seller/profile
// @access  Private (Seller)
// Ye route seller module ke 'updateProfile' operation se related hai — restricted fields block karke seller shop/contact details update karta hai.
router.put(
  '/profile',
  rejectRestrictedFields(...RESTRICTED_SELLER_FIELDS),
  validate(updateSellerProfileSchema),
  sellerController.updateProfile
);

// @desc    Resubmit rejected seller verification application with updated details
// @route   POST /api/seller/resubmit
// @access  Private (Rejected Seller)
// Ye route seller module ke 'resubmitApplication' operation se related hai — rejected seller application ko corrective updates ke saath admin review ke liye dobara bhejta hai.
router.post(
  '/resubmit',
  rejectRestrictedFields(...RESTRICTED_SELLER_FIELDS),
  validate(updateSellerProfileSchema),
  sellerController.resubmitApplication
);

// @desc    Upload seller profile avatar image
// @route   POST /api/seller/avatar
// @access  Private (Seller)
// Ye route seller module ke 'uploadAvatar' operation se related hai — seller profile avatar image upload aur save karta hai.
router.post('/avatar', uploadSingleImageMiddleware, sellerController.uploadAvatar);

// @desc    Send SMS/phone verification OTP to seller mobile number
// @route   POST /api/seller/send-phone-otp
// @access  Private (Seller)
// Ye route seller module ke 'sendPhoneOtp' operation se related hai — seller phone number verification ke liye OTP dispatch karta hai.
router.post('/send-phone-otp', sellerController.sendPhoneOtp);

// @desc    Verify seller mobile number using submitted OTP
// @route   POST /api/seller/verify-phone
// @access  Private (Seller)
// Ye route seller module ke 'verifyPhoneOtp' operation se related hai — OTP match karke seller mobile number verified mark karta hai.
router.post('/verify-phone', validate(verifyPhoneOtpSchema), sellerController.verifyPhoneOtp);

// @desc    Change seller account password after validating current password
// @route   POST /api/seller/change-password
// @access  Private (Seller)
// Ye route seller module ke 'changePassword' operation se related hai — current password verify karke naya hashed password set karta hai.
router.post('/change-password', validate(changeSellerPasswordSchema), sellerController.changePassword);

// @desc    Revoke a specific logged-in seller device session
// @route   DELETE /api/seller/sessions/:sessionId
// @access  Private (Seller)
// Ye route seller module ke 'revokeSession' operation se related hai — seller ke kisi specific device session ko logout karta hai.
router.delete('/sessions/:sessionId', sellerController.revokeSession);

// @desc    Block a buyer or user from contacting/messaging the seller
// @route   POST /api/seller/block-user/:userId
// @access  Private (Seller)
// Ye route seller module ke 'blockUser' operation se related hai — abusive ya spam buyer ko seller block list mein dalta hai.
router.post('/block-user/:userId', sellerController.blockUser);

// @desc    Remove a user from seller block list
// @route   DELETE /api/seller/block-user/:userId
// @access  Private (Seller)
// Ye route seller module ke 'unblockUser' operation se related hai — blocked user par seller restriction hatata hai.
router.delete('/block-user/:userId', sellerController.unblockUser);

// @desc    Deactivate/delete seller privileges or account after password/confirmation check
// @route   DELETE /api/seller/account
// @access  Private (Seller)
// Ye route seller module ke 'deleteAccount' operation se related hai — seller account close/deactivate request process karta hai.
router.delete('/account', validate(deleteSellerAccountSchema), sellerController.deleteAccount);

// @desc    Fetch seller dashboard overview metrics and onboarding restriction banners
// @route   GET /api/seller/dashboard
// @access  Private (Non-Restricted Seller)
// Ye route seller module ke 'getDashboard' operation se related hai — seller ke orders, listings, offers aur revenue stats laata hai.
router.get(
  '/dashboard',
  resolveSellerTenant,
  requireNonRestrictedSellerForDashboard,
  sellerController.getDashboard
);

// Security, Verification, 2FA, Restricted KYC, Appeals & Notification Preferences
// @desc    Fetch seller account security status, active sessions, 2FA, and KYC alerts
// @route   GET /api/seller/security
// @access  Private (Seller)
// Ye route seller module ke 'getSecurityCenter' operation se related hai — seller ke 2FA state, login sessions aur security checks dikhata hai.
router.get('/security', sellerController.getSecurityCenter);

// @desc    Generate TOTP secret and QR setup URI for seller 2FA activation
// @route   POST /api/seller/2fa/setup
// @access  Private (Seller)
// Ye route seller module ke 'setup2fa' operation se related hai — two-factor authentication ke liye QR secret generate karta hai.
router.post('/2fa/setup', sellerController.setup2fa);

// @desc    Verify TOTP authenticator code to enable seller 2FA
// @route   POST /api/seller/2fa/verify
// @access  Private (Seller)
// Ye route seller module ke 'verify2fa' operation se related hai — 6-digit TOTP code check karke 2FA enable karta hai.
router.post('/2fa/verify', sellerController.verify2fa);

// @desc    Disable two-factor authentication on seller account
// @route   POST /api/seller/2fa/disable
// @access  Private (Seller)
// Ye route seller module ke 'disable2fa' operation se related hai — password/code check ke baad seller 2FA off karta hai.
router.post('/2fa/disable', sellerController.disable2fa);

// @desc    Upload PAN/Aadhaar/GST KYC verification document for seller verification
// @route   POST /api/seller/kyc-upload
// @access  Private (Seller)
// Ye route seller module ke 'uploadKycDocument' operation se related hai — seller ke KYC ID document ko protected storage mein upload karta hai.
router.post('/kyc-upload', uploadKycDocumentMiddleware, sellerController.uploadKycDocument);

// @desc    Submit suspension or rejection appeal message for admin review
// @route   POST /api/seller/appeal
// @access  Private (Seller)
// Ye route seller module ke 'submitAppeal' operation se related hai — suspended/rejected seller ki explanation appeal submit karta hai.
router.post('/appeal', sellerController.submitAppeal);

// @desc    Report suspicious buyer fraud or scam activity from seller account
// @route   POST /api/seller/fraud-report
// @access  Private (Seller)
// Ye route seller module ke 'submitFraudReport' operation se related hai — buyer fraud complaint admin moderation queue mein bhejta hai.
router.post('/fraud-report', sellerController.submitFraudReport);

// @desc    Update seller email/push notification preferences
// @route   PUT /api/seller/notification-preferences
// @access  Private (Seller)
// Ye route seller module ke 'updateNotificationPreferences' operation se related hai — seller ke chat, order aur offer alert preferences save karta hai.
router.put('/notification-preferences', sellerController.updateNotificationPreferences);

// Seller Store Settings (requires APPROVED + active seller account)
// @desc    Fetch seller storefront branding, hours, bio, and slug configuration
// @route   GET /api/seller/store
// @access  Private (Approved Seller / MANAGE_STORE Staff)
// Ye route store module ke 'getSellerStoreSettings' operation se related hai — seller ki public shop page customization settings fetch karta hai.
router.get(
  '/store',
  resolveSellerTenant,
  requireApprovedSeller,
  requireStaffPermission(STAFF_PERMISSIONS.MANAGE_STORE),
  storeController.getSellerStoreSettings
);

// @desc    Update seller storefront banner, bio, social links, and business details
// @route   PUT /api/seller/store
// @access  Private (Approved Seller / MANAGE_STORE Staff)
// Ye route store module ke 'updateSellerStoreSettings' operation se related hai — storefront profile aur theme settings update karta hai.
router.put(
  '/store',
  resolveSellerTenant,
  requireApprovedSeller,
  requireStaffPermission(STAFF_PERMISSIONS.MANAGE_STORE),
  storeController.updateSellerStoreSettings
);

// @desc    Upload seller storefront banner or logo asset image
// @route   POST /api/seller/store/upload
// @access  Private (Approved Seller / MANAGE_STORE Staff)
// Ye route store module ke 'uploadStoreAsset' operation se related hai — seller store ke banner ya logo media upload karta hai.
router.post(
  '/store/upload',
  resolveSellerTenant,
  requireApprovedSeller,
  requireStaffPermission(STAFF_PERMISSIONS.MANAGE_STORE),
  uploadSingleImageMiddleware,
  storeController.uploadStoreAsset
);

// @desc    Get storefront traffic, followers, and conversion analytics
// @route   GET /api/seller/store/analytics
// @access  Private (Approved Seller / MANAGE_STORE or VIEW_ANALYTICS Staff)
// Ye route store module ke 'getSellerStoreAnalytics' operation se related hai — public shop page ke visits aur follower analytics return karta hai.
router.get(
  '/store/analytics',
  resolveSellerTenant,
  requireApprovedSeller,
  requireStaffPermission(STAFF_PERMISSIONS.MANAGE_STORE, STAFF_PERMISSIONS.VIEW_ANALYTICS),
  storeController.getSellerStoreAnalytics
);

export default router;
