import { Router } from 'express';
import { z } from 'zod';
import * as staffController from '../controllers/staff.controller.js';
import { authenticate, requireActiveAccount } from '../middleware/auth.middleware.js';
import { requireApprovedSeller } from '../middleware/role.middleware.js';
import {
  requireStaffPermission,
  resolveSellerTenant,
} from '../middleware/sellerTenant.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { STAFF_PERMISSIONS, STAFF_ROLES } from '../models/SellerStaff.js';
import { requireSellerPanel } from '../middleware/panel.middleware.js';

const router = Router();
// @desc    Require authenticated active account for all seller staff endpoints
// @layer   Router Middleware
// @access  Private (Authenticated User)
// Ye middleware staff invitation accept karne aur team endpoints se pehle active JWT session check karta hai.
router.use(authenticate, requireActiveAccount, requireSellerPanel);

// @desc    Validation schema for inviting a staff team member to a seller store
// @layer   Validator Schema
// @access  Internal
// Ye schema staff member invite ke liye name, email, role, permissions aur assignedBranch validate karta hai.
const inviteSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2).max(80),
    email: z.string().trim().email(),
    role: z.enum(Object.values(STAFF_ROLES)).default(STAFF_ROLES.SUPPORT_AGENT),
    permissions: z.array(z.enum(Object.values(STAFF_PERMISSIONS))).optional(),
    assignedBranch: z.string().trim().max(80).optional().default('All Branches'),
  }),
});

// @desc    Accept a pending seller team invitation token using logged-in user account
// @route   POST /api/seller/staff/accept-invite
// @access  Private (Authenticated Invitee)
// Ye route staff module ke 'acceptInvite' operation se related hai — invited user ko seller tenant ke staff team se link karta hai.
router.post('/accept-invite', staffController.acceptInvite);

// @desc    Enforce approved seller tenant access for team management and branch endpoints
// @layer   Router Middleware
// @access  Private (Approved Seller / Authorized Staff)
// Ye middleware team management aur inventory routes par tenant resolution aur approved seller check lagata hai.
router.use(resolveSellerTenant, requireApprovedSeller);

// @desc    List staff members and roles assigned to the seller tenant
// @route   GET /api/seller/staff
// @access  Private (Approved Seller / MANAGE_STAFF or VIEW_ANALYTICS Staff)
// Ye route staff module ke 'getStaff' operation se related hai — seller business ke team members aur unke permissions fetch karta hai.
router.get(
  '/',
  requireStaffPermission(STAFF_PERMISSIONS.MANAGE_STAFF, STAFF_PERMISSIONS.VIEW_ANALYTICS),
  staffController.getStaff
);

// @desc    Invite a new team member with scoped staff permissions
// @route   POST /api/seller/staff/invite
// @access  Private (Approved Seller / MANAGE_STAFF Staff)
// Ye route staff module ke 'inviteStaff' operation se related hai — naya staff invitation record create aur email dispatch karta hai.
router.post(
  '/invite',
  requireStaffPermission(STAFF_PERMISSIONS.MANAGE_STAFF),
  validate(inviteSchema),
  staffController.inviteStaff
);

// @desc    Update permissions or assigned branch for an existing staff member
// @route   PATCH /api/seller/staff/:id/permissions
// @access  Private (Approved Seller / MANAGE_STAFF Staff)
// Ye route staff module ke 'updatePermissions' operation se related hai — staff member ke permissions aur branch assignment update karta hai.
router.patch(
  '/:id/permissions',
  requireStaffPermission(STAFF_PERMISSIONS.MANAGE_STAFF),
  staffController.updatePermissions
);

// @desc    Revoke and remove a staff member from seller tenant access
// @route   DELETE /api/seller/staff/:id
// @access  Private (Approved Seller / MANAGE_STAFF Staff)
// Ye route staff module ke 'removeStaff' operation se related hai — staff member ki tenant access permanently revoke karta hai.
router.delete(
  '/:id',
  requireStaffPermission(STAFF_PERMISSIONS.MANAGE_STAFF),
  staffController.removeStaff
);

// @desc    Get branch-wise multi-location business inventory overview
// @route   GET /api/seller/staff/business/inventory
// @access  Private (Approved Seller / MANAGE_LISTINGS or VIEW_ANALYTICS Staff)
// Ye route staff module ke 'getBusinessInventory' operation se related hai — seller ke multi-branch stock aur listings breakdown return karta hai.
router.get(
  '/business/inventory',
  requireStaffPermission(STAFF_PERMISSIONS.MANAGE_LISTINGS, STAFF_PERMISSIONS.VIEW_ANALYTICS),
  staffController.getBusinessInventory
);

// @desc    Export consolidated seller business report for staff/managers
// @route   GET /api/seller/staff/business/export
// @access  Private (Approved Seller / VIEW_ANALYTICS or MANAGE_FINANCE Staff)
// Ye route staff module ke 'exportBusinessReport' operation se related hai — inventory aur financial performance CSV report export karta hai.
router.get(
  '/business/export',
  requireStaffPermission(STAFF_PERMISSIONS.VIEW_ANALYTICS, STAFF_PERMISSIONS.MANAGE_FINANCE),
  staffController.exportBusinessReport
);

export default router;
