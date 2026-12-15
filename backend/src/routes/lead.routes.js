import { Router } from 'express';
import { z } from 'zod';
import * as leadController from '../controllers/lead.controller.js';
import { authenticate, requireActiveAccount } from '../middleware/auth.middleware.js';
import { requireApprovedSeller } from '../middleware/role.middleware.js';
import {
  resolveSellerTenant,
  requireStaffPermission,
} from '../middleware/sellerTenant.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { STAFF_PERMISSIONS } from '../models/SellerStaff.js';
import { LEAD_PRIORITIES, LEAD_STATUSES } from '../models/BuyerLead.js';
import { requireSellerPanel } from '../middleware/panel.middleware.js';

const router = Router();
// @desc    Enforce auth, tenant resolution, seller approval & MANAGE_LEADS permission on CRM lead routes
// @layer   Router Middleware
// @access  Private (Approved Seller / MANAGE_LEADS Staff)
// Ye middleware CRM lead management routes par active account aur MANAGE_LEADS staff permission verify karta hai.
router.use(
  authenticate,
  requireActiveAccount,
  requireSellerPanel,
  resolveSellerTenant,
  requireApprovedSeller,
  requireStaffPermission(STAFF_PERMISSIONS.MANAGE_LEADS)
);

// @desc    Validation schema for updating buyer lead stage, priority, or follow-up reminder
// @layer   Validator Schema
// @access  Internal
// Ye schema lead ka CRM pipeline status, priority aur followUpAt timestamp validate karta hai.
const updateLeadSchema = z.object({
  body: z.object({
    status: z.enum(Object.values(LEAD_STATUSES)).optional(),
    priority: z.enum(Object.values(LEAD_PRIORITIES)).optional(),
    followUpAt: z.string().nullable().optional(),
  }),
});

// @desc    Validation schema for appending a private seller CRM note on a lead
// @layer   Validator Schema
// @access  Internal
// Ye schema buyer lead par seller CRM follow-up note text validate karta hai.
const addNoteSchema = z.object({
  body: z.object({
    text: z.string().trim().min(1, 'Note cannot be empty').max(800),
  }),
});

// @desc    List paginated buyer leads captured for the seller tenant
// @route   GET /api/leads/seller
// @access  Private (Approved Seller / MANAGE_LEADS Staff)
// Ye route lead module ke 'getSellerLeads' operation se related hai — seller ko aaye interested buyer leads aur follow-ups list karta hai.
router.get('/seller', leadController.getSellerLeads);

// @desc    Export seller buyer leads as CSV
// @route   GET /api/leads/export
// @access  Private (Approved Seller / MANAGE_LEADS Staff)
// Ye route lead module ke 'exportLeads' operation se related hai — seller ke CRM buyer leads spreadsheet CSV mein export karta hai.
router.get('/export', leadController.exportLeads);

// @desc    Get detailed profile and note history of a specific buyer lead
// @route   GET /api/leads/:id
// @access  Private (Approved Seller / MANAGE_LEADS Staff)
// Ye route lead module ke 'getLeadById' operation se related hai — single buyer lead ke interactions aur notes fetch karta hai.
router.get('/:id', leadController.getLeadById);

// @desc    Update buyer lead pipeline status, priority, or follow-up date
// @route   PATCH /api/leads/:id
// @access  Private (Approved Seller / MANAGE_LEADS Staff)
// Ye route lead module ke 'updateLead' operation se related hai — lead ka conversion status aur priority update karta hai.
router.patch('/:id', validate(updateLeadSchema), leadController.updateLead);

// @desc    Add a private follow-up note to a buyer lead
// @route   POST /api/leads/:id/notes
// @access  Private (Approved Seller / MANAGE_LEADS Staff)
// Ye route lead module ke 'postLeadNote' operation se related hai — buyer lead par internal CRM note add karta hai.
router.post('/:id/notes', validate(addNoteSchema), leadController.postLeadNote);

export default router;
