import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { SupportTicket } from '../models/SupportTicket.js';
import { SupportMessage } from '../models/SupportMessage.js';
import { authenticate, requireActiveAccount } from '../middleware/auth.middleware.js';
import { authorizeRoles } from '../middleware/role.middleware.js';
import {
  requireStaffPermission,
  resolveSellerTenant,
} from '../middleware/sellerTenant.middleware.js';
import { USER_ROLES } from '../models/User.js';
import { validate } from '../middleware/validate.middleware.js';
import {
  persistValidatedUpload,
  uploadDocumentMiddleware,
} from '../middleware/upload.middleware.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { ApiError } from '../utils/ApiError.js';
import { STAFF_PERMISSIONS } from '../models/SellerStaff.js';
import { requireSellerPanel } from '../middleware/panel.middleware.js';

const router = Router();
// @desc    Authenticate user and verify active account on support endpoints
// @layer   Router Middleware
// @access  Private (Authenticated Active Users)
// Ye middleware support module ke routes par active authenticated user verify karta hai; ticket endpoints neeche SELLER role check karte hain.
router.use(authenticate, requireActiveAccount);

// @desc    Validation schema for opening a seller support, bug report, or dispute ticket
// @layer   Validator Schema
// @access  Internal
// Ye schema support ticket create karne ke liye type, subject, description, priority aur attachments validate karta hai.
const createTicketSchema = z.object({
  body: z.object({
    type: z.enum(['SUPPORT', 'BUG_REPORT', 'DISPUTE']).optional().default('SUPPORT'),
    category: z.string().trim().min(2).max(60).optional().default('General'),
    subject: z.string().trim().min(4, 'Subject is required').max(160),
    description: z.string().trim().min(10, 'Description must be at least 10 characters').max(3000),
    priority: z.enum(['LOW', 'MEDIUM', 'HIGH']).optional().default('MEDIUM'),
    listingId: z.string().trim().optional(),
    orderId: z.string().trim().optional(),
    attachments: z.array(z.string().trim().max(500)).max(5).optional().default([]),
  }),
});

// @desc    Validation schema for posting a reply message onto an existing support ticket
// @layer   Validator Schema
// @access  Internal
// Ye schema support ticket reply ka message body aur attachments validate karta hai.
const replyTicketSchema = z.object({
  body: z.object({
    body: z.string().trim().min(2, 'Reply cannot be empty').max(3000),
    attachments: z.array(z.string().trim().max(500)).max(5).optional().default([]),
  }),
});

// @desc    Upload a PDF or image evidence attachment for dispute or support tickets
// @route   POST /api/support/upload-attachment
// @access  Private (Buyer / Seller / Admin / Super Admin)
// Ye route customer dispute aur seller support tickets dono ke liye attachment file validate karke save karta hai.
router.post(
  '/upload-attachment',
  authorizeRoles(USER_ROLES.BUYER, USER_ROLES.SELLER, USER_ROLES.ADMIN, USER_ROLES.SUPER_ADMIN),
  uploadDocumentMiddleware,
  asyncHandler(async (req, res) => {
    if (!req.file) throw new ApiError(400, 'Select a valid PDF or image file');
    const saved = await persistValidatedUpload(req.file, 'support-attachments');
    res.status(200).json(new ApiResponse(200, saved, 'Support attachment uploaded'));
  })
);

// @desc    Require authenticated SELLER account and resolve seller tenant for seller support tickets
// @layer   Router Middleware
// @access  Private (Seller Tenant)
// Ye middleware upload-attachment ke baad wale seller support routes par SELLER role aur tenant ID enforce karta hai.
router.use(requireSellerPanel, authorizeRoles(USER_ROLES.SELLER), resolveSellerTenant);

// @desc    List support and dispute tickets opened under seller tenant
// @route   GET /api/support/tickets
// @access  Private (Seller / MANAGE_SUPPORT Staff)
// Ye route support module ke 'getTickets' operation se related hai — seller tenant ke saare support aur dispute tickets list karta hai.
router.get(
  '/tickets',
  requireStaffPermission(STAFF_PERMISSIONS.MANAGE_SUPPORT),
  asyncHandler(async (req, res) => {
    const ownerIds = Array.from(
      new Set([req.user._id.toString(), req.sellerTenantId.toString()])
    );
    const tickets = await SupportTicket.find({ userId: { $in: ownerIds } })
      .sort({ createdAt: -1 })
      .limit(80);
    res.status(200).json(new ApiResponse(200, { tickets }, 'Support tickets fetched'));
  })
);

// @desc    Create a new seller support ticket and initial message thread entry
// @route   POST /api/support/tickets
// @access  Private (Seller / MANAGE_SUPPORT Staff)
// Ye route support module ke 'createTicket' operation se related hai — unique ticketNumber ke saath support ticket aur initial SupportMessage create karta hai.
router.post(
  '/tickets',
  requireStaffPermission(STAFF_PERMISSIONS.MANAGE_SUPPORT),
  validate(createTicketSchema),
  asyncHandler(async (req, res) => {
    const ticket = await SupportTicket.create({
      userId: req.sellerTenantId,
      ticketNumber: `TKT-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
      type: req.body.type,
      category: req.body.category,
      subject: req.body.subject,
      description: req.body.description,
      priority: req.body.priority,
      listingId: req.body.listingId || null,
      orderId: req.body.orderId || null,
      attachments: req.body.attachments || [],
    });

    await SupportMessage.create({
      ticketId: ticket._id,
      senderId: req.user._id,
      senderRole: 'SELLER',
      body: req.body.description,
      attachments: req.body.attachments || [],
    });

    res.status(201).json(new ApiResponse(201, { ticket }, 'Support ticket submitted'));
  })
);

// @desc    Get single support ticket details with chronological reply thread
// @route   GET /api/support/tickets/:id
// @access  Private (Seller Tenant / MANAGE_SUPPORT Staff)
// Ye route support module ke 'getTicketById' operation se related hai — ownership check karke ticket aur uske messages fetch karta hai.
router.get(
  '/tickets/:id',
  requireStaffPermission(STAFF_PERMISSIONS.MANAGE_SUPPORT),
  asyncHandler(async (req, res) => {
    const ownerIds = [req.user._id.toString(), req.sellerTenantId.toString()];
    const ticket = await SupportTicket.findById(req.params.id);
    if (!ticket || !ownerIds.includes(ticket.userId.toString())) {
      throw new ApiError(404, 'Support ticket not found');
    }
    const messages = await SupportMessage.find({ ticketId: ticket._id })
      .sort({ createdAt: 1 })
      .populate('senderId', 'name role');
    res.status(200).json(new ApiResponse(200, { ticket, messages }, 'Ticket details fetched'));
  })
);

// @desc    Append a seller reply to an open support ticket and reopen if resolved/waiting
// @route   POST /api/support/tickets/:id/reply
// @access  Private (Seller Tenant / MANAGE_SUPPORT Staff)
// Ye route support module ke 'replyTicket' operation se related hai — support ticket thread mein naya reply add karke status IN_PROGRESS update karta hai.
router.post(
  '/tickets/:id/reply',
  requireStaffPermission(STAFF_PERMISSIONS.MANAGE_SUPPORT),
  validate(replyTicketSchema),
  asyncHandler(async (req, res) => {
    const ownerIds = [req.user._id.toString(), req.sellerTenantId.toString()];
    const ticket = await SupportTicket.findById(req.params.id);
    if (!ticket || !ownerIds.includes(ticket.userId.toString())) {
      throw new ApiError(404, 'Support ticket not found');
    }

    const message = await SupportMessage.create({
      ticketId: ticket._id,
      senderId: req.user._id,
      senderRole: 'SELLER',
      body: req.body.body,
      attachments: req.body.attachments || [],
    });

    if (ticket.status === 'WAITING_FOR_SELLER' || ticket.status === 'RESOLVED') {
      ticket.status = 'IN_PROGRESS';
      await ticket.save();
    }

    res.status(201).json(new ApiResponse(201, { ticket, message }, 'Reply added to ticket'));
  })
);

export default router;
