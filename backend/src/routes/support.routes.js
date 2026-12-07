import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { SupportTicket } from '../models/SupportTicket.js';
import { SupportMessage } from '../models/SupportMessage.js';
import { authenticate } from '../middleware/auth.middleware.js';
import {
  requireStaffPermission,
  resolveSellerTenant,
} from '../middleware/sellerTenant.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import {
  persistValidatedUpload,
  uploadDocumentMiddleware,
} from '../middleware/upload.middleware.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { ApiError } from '../utils/ApiError.js';
import { STAFF_PERMISSIONS } from '../models/SellerStaff.js';

const router = Router();
router.use(authenticate, resolveSellerTenant);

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

const replyTicketSchema = z.object({
  body: z.object({
    body: z.string().trim().min(2, 'Reply cannot be empty').max(3000),
    attachments: z.array(z.string().trim().max(500)).max(5).optional().default([]),
  }),
});

router.post(
  '/upload-attachment',
  uploadDocumentMiddleware,
  asyncHandler(async (req, res) => {
    if (!req.file) throw new ApiError(400, 'Select a valid PDF or image file');
    const saved = await persistValidatedUpload(req.file, 'support-attachments');
    res.status(200).json(new ApiResponse(200, saved, 'Support attachment uploaded'));
  })
);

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
