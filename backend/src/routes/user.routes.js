import { Router } from 'express';
import * as userController from '../controllers/user.controller.js';
import { authenticate, requireActiveAccount } from '../middleware/auth.middleware.js';
import { authorizeRoles, rejectRestrictedFields, requireApprovedSeller } from '../middleware/role.middleware.js';
import { resolveSellerTenant } from '../middleware/sellerTenant.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { switchActiveRoleSchema } from '../validators/auth.validator.js';
import { updateProfileSchema } from '../validators/user.validator.js';
import { USER_ROLES } from '../models/User.js';
import { requireCustomerPanel, requireSellerPanel } from '../middleware/panel.middleware.js';

const router = Router();

router.use(authenticate, requireActiveAccount);

// @desc    Fetch authenticated user's profile details
// @route   GET /api/users/profile
// @access  Private (Authenticated User)
// Ye route user module ke 'getProfile' operation se related hai — logged-in user ki profile information fetch karta hai.
router.get('/profile', userController.getProfile);

// @desc    Update safe profile fields while blocking privilege escalation fields
// @route   PUT /api/users/profile
// @access  Private (Authenticated User)
// Ye route user module ke 'updateProfile' operation se related hai — restricted role/status fields ko reject karke sirf safe profile data update karta hai.
router.put(
  '/profile',
  rejectRestrictedFields('role', 'roles', 'activeRole', 'sellerStatus', 'isActive', 'isVerified', 'suspensionReason'),
  validate(updateProfileSchema),
  userController.updateProfile
);

// @desc    Switch user's activeRole securely via DB validation
// @route   POST /api/users/switch-role
// @access  Private (Authenticated User)
// Ye route user module ke 'switchRole' operation se related hai — BUYER aur approved SELLER ke beech active dashboard switch karta hai.
router.post(
  '/switch-role',
  validate(switchActiveRoleSchema),
  userController.switchRole
);

// @desc    Get buyer dashboard summary, wishlist, offers, and recent orders
// @route   GET /api/users/buyer-dashboard
// @access  Private (Buyer)
// Ye route user module ke 'getBuyerDashboard' operation se related hai — customer dashboard widgets aur summary stats load karta hai.
router.get(
  '/buyer-dashboard',
  authorizeRoles(USER_ROLES.BUYER),
  requireCustomerPanel,
  userController.getBuyerDashboard
);

// @desc    Get seller dashboard summary after verifying approved seller tenant access
// @route   GET /api/users/seller-dashboard
// @access  Private (Approved Seller)
// Ye route user module ke 'getSellerDashboard' operation se related hai — verified aur approved seller ko seller dashboard summary deta hai.
router.get(
  '/seller-dashboard',
  resolveSellerTenant,
  requireSellerPanel,
  requireApprovedSeller,
  userController.getSellerDashboard
);

// @desc    Get admin/super-admin platform dashboard summary
// @route   GET /api/users/admin-dashboard
// @access  Private (Admin / Super Admin)
// Ye route user module ke 'getAdminDashboard' operation se related hai — Admin aur Super Admin ke liye platform overview stats fetch karta hai.
router.get(
  '/admin-dashboard',
  authorizeRoles(USER_ROLES.ADMIN, USER_ROLES.SUPER_ADMIN),
  userController.getAdminDashboard
);

export default router;
