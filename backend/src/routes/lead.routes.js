import { Router } from 'express';
import { z } from 'zod';
import * as leadController from '../controllers/lead.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { authorizeRoles } from '../middleware/role.middleware.js';
import {
  resolveSellerTenant,
  requireStaffPermission,
} from '../middleware/sellerTenant.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { USER_ROLES } from '../models/User.js';
import { STAFF_PERMISSIONS } from '../models/SellerStaff.js';
import { LEAD_PRIORITIES, LEAD_STATUSES } from '../models/BuyerLead.js';

const router = Router();
router.use(
  authenticate,
  authorizeRoles(USER_ROLES.USER, USER_ROLES.ADMIN, USER_ROLES.SUPER_ADMIN),
  resolveSellerTenant,
  requireStaffPermission(STAFF_PERMISSIONS.MANAGE_LEADS)
);

const updateLeadSchema = z.object({
  body: z.object({
    status: z.enum(Object.values(LEAD_STATUSES)).optional(),
    priority: z.enum(Object.values(LEAD_PRIORITIES)).optional(),
    followUpAt: z.string().nullable().optional(),
  }),
});

const addNoteSchema = z.object({
  body: z.object({
    text: z.string().trim().min(1, 'Note cannot be empty').max(800),
  }),
});

router.get('/seller', leadController.getSellerLeads);
router.get('/export', leadController.exportLeads);
router.get('/:id', leadController.getLeadById);
router.patch('/:id', validate(updateLeadSchema), leadController.updateLead);
router.post('/:id/notes', validate(addNoteSchema), leadController.postLeadNote);

export default router;
