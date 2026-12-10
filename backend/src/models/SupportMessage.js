import mongoose from 'mongoose';

// @desc    Support Ticket Reply Message Schema
// @layer   Model / Schema
// @access  Database Layer (MongoDB)
// Ye schema SupportMessage model ke 'ticket conversation replies' operation se related hai — seller, admin aur super-admin ke support ticket thread messages aur attachments store karta hai.
const supportMessageSchema = new mongoose.Schema(
  {
    ticketId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'SupportTicket',
      required: true,
      index: true,
    },
    senderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    senderRole: {
      type: String,
      enum: ['SELLER', 'ADMIN', 'SUPER_ADMIN'],
      required: true,
    },
    body: { type: String, required: true, trim: true, maxlength: 3000 },
    attachments: { type: [String], default: [] },
  },
  { timestamps: true }
);

supportMessageSchema.index({ ticketId: 1, createdAt: 1 });

export const SupportMessage = mongoose.model('SupportMessage', supportMessageSchema);
