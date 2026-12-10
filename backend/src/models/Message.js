import mongoose from 'mongoose';

// @desc    Real-Time Chat Message Schema
// @layer   Model / Schema
// @access  Database Layer (MongoDB)
// Ye schema Message model ke 'chat messages persistence' operation se related hai — conversation ke text, image attachments, offer payloads aur read receipts store karta hai.
const messageSchema = new mongoose.Schema(
  {
    conversationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Conversation',
      required: true,
      index: true,
    },
    senderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    receiverId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    type: {
      type: String,
      enum: ['text', 'image', 'enquiry', 'system', 'voice', 'document', 'offer'],
      default: 'text',
    },
    text: { type: String, trim: true, default: '', maxlength: 2000 },
    imageUrl: { type: String, default: '' },
    voiceUrl: { type: String, default: '' },
    documentUrl: { type: String, default: '' },
    attachmentName: { type: String, trim: true, default: '', maxlength: 180 },
    offerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Offer', default: null },
    pinned: { type: Boolean, default: false },
    translatedText: { type: String, default: '' },
    spamFlag: { type: Boolean, default: false },
    suspiciousReason: { type: String, default: '' },
    deliveryStatus: {
      type: String,
      enum: ['SENT', 'DELIVERED', 'READ'],
      default: 'SENT',
    },
    deliveredAt: { type: Date, default: null },
    isRead: { type: Boolean, default: false, index: true },
    readAt: { type: Date, default: null },
  },
  { timestamps: true }
);

messageSchema.index({ conversationId: 1, createdAt: 1 });

export const Message = mongoose.model('Message', messageSchema);
