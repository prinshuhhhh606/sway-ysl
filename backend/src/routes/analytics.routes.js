import { Router } from 'express';
import { exportAnalytics, getAnalytics } from '../controllers/finance.controller.js';
import { authenticate, requireActiveAccount } from '../middleware/auth.middleware.js';
import { requireApprovedSeller } from '../middleware/role.middleware.js';
import {
  requireStaffPermission,
  resolveSellerTenant,
} from '../middleware/sellerTenant.middleware.js';
import { STAFF_PERMISSIONS } from '../models/SellerStaff.js';
import { requireSellerPanel } from '../middleware/panel.middleware.js';

const router = Router();
// @desc    Guard seller analytics routes with auth, tenant context, approved seller check & VIEW_ANALYTICS permission
// @layer   Router Middleware
// @access  Private (Approved Seller / VIEW_ANALYTICS Staff)
// Ye middleware seller analytics routes par active account, approved tenant aur VIEW_ANALYTICS permission enforce karta hai.
router.use(
  authenticate,
  requireActiveAccount,
  requireSellerPanel,
  resolveSellerTenant,
  requireApprovedSeller,
  requireStaffPermission(STAFF_PERMISSIONS.VIEW_ANALYTICS)
);

// @desc    Get seller performance funnel, views, conversion, and revenue analytics
// @route   GET /api/analytics/seller
// @access  Private (Approved Seller / VIEW_ANALYTICS Staff)
// Ye route finance module ke 'getAnalytics' operation se related hai — seller ke views, enquiries, offers aur sales metrics fetch karta hai.
router.get('/seller', getAnalytics);

// @desc    Export seller analytics metrics in CSV/downloadable format
// @route   GET /api/analytics/seller/export
// @access  Private (Approved Seller / VIEW_ANALYTICS Staff)
// Ye route finance module ke 'exportAnalytics' operation se related hai — seller analytics report spreadsheet/CSV mein export karta hai.
router.get('/seller/export', exportAnalytics);

export default router;
