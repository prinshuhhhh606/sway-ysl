import { Router } from 'express';
import * as superAdminController from '../controllers/superAdmin.controller.js';
import * as superAdminService from '../services/superAdmin.service.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { authorizeRoles } from '../middleware/role.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { USER_ROLES } from '../models/User.js';
import {
  createAdminSchema,
  updateAdminAccessSchema,
} from '../validators/superAdmin.validator.js';

const router = Router();

router.use(authenticate, authorizeRoles(USER_ROLES.SUPER_ADMIN));

router.get('/overview', superAdminController.getOverview);
router.get('/admins', superAdminController.getAdmins);
router.post('/admins', validate(createAdminSchema), superAdminController.createAdmin);
router.patch(
  '/admins/:adminId/access',
  validate(updateAdminAccessSchema),
  superAdminController.updateAdminAccess
);
router.get(
  '/audit-logs',
  asyncHandler(async (req, res) => {
    const data = await superAdminService.getAuditLogs(req.query);
    res.status(200).json(new ApiResponse(200, data, 'Audit logs fetched'));
  })
);
router.get(
  '/security-center',
  asyncHandler(async (_req, res) => {
    const data = await superAdminService.getSecurityCenterData();
    res.status(200).json(new ApiResponse(200, data, 'Security center overview fetched'));
  })
);

export default router;
