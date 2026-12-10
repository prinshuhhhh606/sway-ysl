import mongoose from 'mongoose';

// @desc    Customer/Seller Support & Dispute Ticket Schema
// @layer   Model / Schema
// @access  Database Layer (MongoDB)
// Ye schema SupportTicket model ke 'support & dispute resolution tracking' operation se related hai — bug reports, order/payment disputes, priority, assignee aur resolution notes store karta hai.
const supportTicketSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    ticketNumber: { type: String, required: true, unique: true },
    requesterRole: {
      type: String,
      enum: ['CUSTOMER', 'SELLER'],
      default: 'SELLER',
    },
    type: {
      type: String,
      enum: ['SUPPORT', 'BUG_REPORT', 'DISPUTE'],
      default: 'SUPPORT',
    },
    disputeType: {
      type: String,
      enum: ['PRODUCT_MISMATCH', 'NO_RESPONSE', 'PAYMENT_ISSUE', 'ORDER_ISSUE', 'FRAUD', 'OTHER', ''],
      default: '',
    },
    disputeStatus: {
      type: String,
      enum: ['OPEN', 'UNDER_REVIEW', 'WAITING_FOR_EVIDENCE', 'ESCALATED', 'RESOLVED', 'CLOSED', ''],
      default: '',
    },
    category: { type: String, trim: true, default: 'General' },
    subject: { type: String, required: true, trim: true, maxlength: 160 },
    description: { type: String, required: true, trim: true, maxlength: 3000 },
    listingId: { type: mongoose.Schema.Types.ObjectId, ref: 'Listing', default: null },
    orderId: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', default: null },
    priority: {
      type: String,
      enum: ['LOW', 'MEDIUM', 'HIGH'],
      default: 'MEDIUM',
    },
    status: {
      type: String,
      enum: ['OPEN', 'IN_PROGRESS', 'WAITING_FOR_SELLER', 'WAITING_FOR_CUSTOMER', 'RESOLVED', 'CLOSED'],
      default: 'OPEN',
      index: true,
    },
    attachments: { type: [String], default: [] },
    assignedAdminId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    escalatedAt: { type: Date, default: null },
    resolvedAt: { type: Date, default: null },
    internalNotes: { type: String, trim: true, default: '' },
    resolutionNote: { type: String, trim: true, default: '' },
    adminNotes: { type: String, trim: true, default: '' },
  },
  { timestamps: true }
);

export const SupportTicket = mongoose.model('SupportTicket', supportTicketSchema);
