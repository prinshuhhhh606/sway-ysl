import { Router } from 'express';
import * as sellerController from '../controllers/seller.controller.js';
import * as storeController from '../controllers/store.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { authorizeRoles } from '../middleware/role.middleware.js';
import {
  requireStaffPermission,
  resolveSellerTenant,
} from '../middleware/sellerTenant.middleware.js';
import { STAFF_PERMISSIONS } from '../models/SellerStaff.js';
import { authRateLimiter } from '../middleware/rateLimit.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import {
  uploadKycDocumentMiddleware,
  uploadSingleImageMiddleware,
} from '../middleware/upload.middleware.js';
import { USER_ROLES } from '../models/User.js';
import {
  changeSellerPasswordSchema,
  deleteSellerAccountSchema,
  onboardSellerSchema,
  resendEmailOtpSchema,
  sellerLoginSchema,
  sellerRegisterSchema,
  updateSellerProfileSchema,
  verifyEmailOtpSchema,
  verifyPhoneOtpSchema,
} from '../validators/seller.validator.js';
import { forgotPasswordSchema, resetPasswordSchema } from '../validators/auth.validator.js';

const router = Router();

router.get('/providers', sellerController.getProviders);
router.post('/register', authRateLimiter, validate(sellerRegisterSchema), sellerController.register);
router.post('/login', authRateLimiter, validate(sellerLoginSchema), sellerController.login);
router.post('/google-login', authRateLimiter, sellerController.googleLogin);
router.post('/verify-email', authRateLimiter, validate(verifyEmailOtpSchema), sellerController.verifyEmail);
router.post('/resend-email-otp', authRateLimiter, validate(resendEmailOtpSchema), sellerController.resendEmailOtp);
router.post('/forgot-password', authRateLimiter, validate(forgotPasswordSchema), sellerController.forgotPassword);
router.post('/reset-password', authRateLimiter, validate(resetPasswordSchema), sellerController.resetPassword);

router.use(authenticate, authorizeRoles(USER_ROLES.USER, USER_ROLES.ADMIN, USER_ROLES.SUPER_ADMIN));

router.post('/onboard', validate(onboardSellerSchema), sellerController.onboard);
router.post('/logout', sellerController.logout);
router.get('/profile', sellerController.getProfile);
router.put('/profile', validate(updateSellerProfileSchema), sellerController.updateProfile);
router.post('/avatar', uploadSingleImageMiddleware, sellerController.uploadAvatar);
router.post('/send-phone-otp', sellerController.sendPhoneOtp);
router.post('/verify-phone', validate(verifyPhoneOtpSchema), sellerController.verifyPhoneOtp);
router.post('/change-password', validate(changeSellerPasswordSchema), sellerController.changePassword);
router.delete('/sessions/:sessionId', sellerController.revokeSession);
router.post('/block-user/:userId', sellerController.blockUser);
router.delete('/block-user/:userId', sellerController.unblockUser);
router.delete('/account', validate(deleteSellerAccountSchema), sellerController.deleteAccount);
router.get('/dashboard', resolveSellerTenant, sellerController.getDashboard);

// Security, Verification, 2FA, Restricted KYC, Appeals & Notification Preferences
router.get('/security', sellerController.getSecurityCenter);
router.post('/2fa/setup', sellerController.setup2fa);
router.post('/2fa/verify', sellerController.verify2fa);
router.post('/2fa/disable', sellerController.disable2fa);
router.post('/kyc-upload', uploadKycDocumentMiddleware, sellerController.uploadKycDocument);
router.get('/kyc-document/:userId?', sellerController.downloadMyKycDocument);
router.post('/appeal', sellerController.submitAppeal);
router.post('/fraud-report', sellerController.submitFraudReport);
router.put('/notification-preferences', sellerController.updateNotificationPreferences);

// Seller Store Settings (resolved via seller tenant & staff permissions)
router.get(
  '/store',
  resolveSellerTenant,
  requireStaffPermission(STAFF_PERMISSIONS.MANAGE_STORE),
  storeController.getSellerStoreSettings
);
router.put(
  '/store',
  resolveSellerTenant,
  requireStaffPermission(STAFF_PERMISSIONS.MANAGE_STORE),
  storeController.updateSellerStoreSettings
);
router.post(
  '/store/upload',
  resolveSellerTenant,
  requireStaffPermission(STAFF_PERMISSIONS.MANAGE_STORE),
  uploadSingleImageMiddleware,
  storeController.uploadStoreAsset
);
router.get(
  '/store/analytics',
  resolveSellerTenant,
  requireStaffPermission(STAFF_PERMISSIONS.MANAGE_STORE, STAFF_PERMISSIONS.VIEW_ANALYTICS),
  storeController.getSellerStoreAnalytics
);

export default router;
