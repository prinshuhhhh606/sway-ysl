import { Router } from 'express';
import { z } from 'zod';
import * as staffController from '../controllers/staff.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { authorizeRoles } from '../middleware/role.middleware.js';
import {
  requireStaffPermission,
  resolveSellerTenant,
} from '../middleware/sellerTenant.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { USER_ROLES } from '../models/User.js';
import { STAFF_PERMISSIONS, STAFF_ROLES } from '../models/SellerStaff.js';

const router = Router();
router.use(authenticate, authorizeRoles(USER_ROLES.USER, USER_ROLES.ADMIN, USER_ROLES.SUPER_ADMIN));

const inviteSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2).max(80),
    email: z.string().trim().email(),
    role: z.enum(Object.values(STAFF_ROLES)).default(STAFF_ROLES.SUPPORT_AGENT),
    permissions: z.array(z.enum(Object.values(STAFF_PERMISSIONS))).optional(),
    assignedBranch: z.string().trim().max(80).optional().default('All Branches'),
  }),
});

router.post('/accept-invite', staffController.acceptInvite);

router.use(resolveSellerTenant);

router.get(
  '/',
  requireStaffPermission(STAFF_PERMISSIONS.MANAGE_STAFF, STAFF_PERMISSIONS.VIEW_ANALYTICS),
  staffController.getStaff
);
router.post(
  '/invite',
  requireStaffPermission(STAFF_PERMISSIONS.MANAGE_STAFF),
  validate(inviteSchema),
  staffController.inviteStaff
);
router.patch(
  '/:id/permissions',
  requireStaffPermission(STAFF_PERMISSIONS.MANAGE_STAFF),
  staffController.updatePermissions
);
router.delete(
  '/:id',
  requireStaffPermission(STAFF_PERMISSIONS.MANAGE_STAFF),
  staffController.removeStaff
);
router.get(
  '/business/inventory',
  requireStaffPermission(STAFF_PERMISSIONS.MANAGE_LISTINGS, STAFF_PERMISSIONS.VIEW_ANALYTICS),
  staffController.getBusinessInventory
);
router.get(
  '/business/export',
  requireStaffPermission(STAFF_PERMISSIONS.VIEW_ANALYTICS, STAFF_PERMISSIONS.MANAGE_FINANCE),
  staffController.exportBusinessReport
);

export default router;
