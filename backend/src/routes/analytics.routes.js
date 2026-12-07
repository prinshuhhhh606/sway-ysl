import { Router } from 'express';
import { exportAnalytics, getAnalytics } from '../controllers/finance.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import {
  requireStaffPermission,
  resolveSellerTenant,
} from '../middleware/sellerTenant.middleware.js';
import { STAFF_PERMISSIONS } from '../models/SellerStaff.js';

const router = Router();
router.use(
  authenticate,
  resolveSellerTenant,
  requireStaffPermission(STAFF_PERMISSIONS.VIEW_ANALYTICS)
);
router.get('/seller', getAnalytics);
router.get('/seller/export', exportAnalytics);

export default router;
