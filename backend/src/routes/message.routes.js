import { Router } from 'express';
import { z } from 'zod';
import * as messageController from '../controllers/message.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { resolveSellerTenant } from '../middleware/sellerTenant.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import {
  uploadDocumentMiddleware,
  uploadSingleImageMiddleware,
  uploadVoiceMiddleware,
} from '../middleware/upload.middleware.js';
import {
  requirePanelRole,
  requireSellerPanel,
} from '../middleware/panel.middleware.js';

const router = Router();
// @desc    Require authenticated user for all messaging and conversation routes
// @layer   Router Middleware
// @access  Private (Authenticated User)
// Ye middleware chat module ke sabhi endpoints par JWT authentication enforce karta hai.
router.use(authenticate, requirePanelRole);

// @desc    Validation schema for sending chat text or media attachments
// @layer   Validator Schema
// @access  Internal
// Ye schema outgoing chat message ke text, imageUrl, voiceUrl aur documentUrl fields validate karta hai.
const sendMessageSchema = z.object({
  body: z.object({
    conversationId: z.string().trim().optional(),
    listingId: z.string().trim().optional(),
    text: z.string().trim().max(2000).optional().default(''),
    imageUrl: z.string().trim().max(500).optional().default(''),
    voiceUrl: z.string().trim().max(500).optional().default(''),
    documentUrl: z.string().trim().max(500).optional().default(''),
    attachmentName: z.string().trim().max(180).optional().default(''),
  }),
});

// @desc    Get user's chat conversation threads with unread counts
// @route   GET /api/messages/conversations
// @access  Private (Authenticated User)
// Ye route message module ke 'getConversations' operation se related hai — buyer/seller ke active conversations aur unread badge counts fetch karta hai.
router.get('/conversations', messageController.getConversations);

// @desc    Get seller's saved quick-reply templates
// @route   GET /api/messages/quick-replies
// @access  Private (Seller Tenant)
// Ye route message module ke 'getQuickReplies' operation se related hai — seller ke saved fast-reply chat templates load karta hai.
router.get(
  '/quick-replies',
  requireSellerPanel,
  resolveSellerTenant,
  messageController.getQuickReplies
);

// @desc    Update seller's saved quick-reply templates
// @route   PUT /api/messages/quick-replies
// @access  Private (Seller Tenant)
// Ye route message module ke 'updateQuickReplies' operation se related hai — seller ke custom quick-reply templates save/update karta hai.
router.put(
  '/quick-replies',
  requireSellerPanel,
  resolveSellerTenant,
  messageController.updateQuickReplies
);

// @desc    Upload an image attachment for chat sharing
// @route   POST /api/messages/upload-image
// @access  Private (Authenticated User)
// Ye route message module ke 'uploadChatImage' operation se related hai — chat mein bhejne ke liye image upload aur optimize karta hai.
router.post('/upload-image', uploadSingleImageMiddleware, messageController.uploadChatImage);

// @desc    Upload a voice note attachment for chat
// @route   POST /api/messages/upload-voice
// @access  Private (Authenticated User)
// Ye route message module ke 'uploadChatVoice' operation se related hai — audio voice clip upload karke URL deta hai.
router.post('/upload-voice', uploadVoiceMiddleware, messageController.uploadChatVoice);

// @desc    Upload a document attachment (PDF/bill) for chat sharing
// @route   POST /api/messages/upload-document
// @access  Private (Authenticated User)
// Ye route message module ke 'uploadChatDocument' operation se related hai — chat document attachment securely upload karta hai.
router.post('/upload-document', uploadDocumentMiddleware, messageController.uploadChatDocument);

// @desc    Send a new message inside an existing or listing-linked conversation
// @route   POST /api/messages
// @access  Private (Authenticated Participant)
// Ye route message module ke 'postMessage' operation se related hai — message DB mein save karke real-time Socket.IO event emit karta hai.
router.post('/', validate(sendMessageSchema), messageController.postMessage);

// @desc    Get paginated message history for a specific conversation
// @route   GET /api/messages/:conversationId
// @access  Private (Conversation Participant)
// Ye route message module ke 'getMessages' operation se related hai — participant verify karke conversation ki chat history laata hai.
router.get('/:conversationId', messageController.getMessages);

// @desc    Mark a chat message as read by the recipient
// @route   PATCH /api/messages/:id/read
// @access  Private (Conversation Participant)
// Ye route message module ke 'markRead' operation se related hai — message read receipt update karke unread count ghatata hai.
router.patch('/:id/read', messageController.markRead);

// @desc    Pin or unpin an important message in a conversation
// @route   PATCH /api/messages/:id/pin
// @access  Private (Conversation Participant)
// Ye route message module ke 'togglePin' operation se related hai — chat message ko pin/unpin toggle karta hai.
router.patch('/:id/pin', messageController.togglePin);

// @desc    Translate a message text into target language
// @route   POST /api/messages/:id/translate
// @access  Private (Conversation Participant)
// Ye route message module ke 'translateMessage' operation se related hai — message text ko requested bhasha mein translate karta hai.
router.post('/:id/translate', messageController.translateMessage);

// @desc    Archive or unarchive a chat conversation for the current user
// @route   PATCH /api/messages/conversations/:conversationId/archive
// @access  Private (Conversation Participant)
// Ye route message module ke 'toggleArchive' operation se related hai — user ke liye chat thread ko archive/unarchive karta hai.
router.patch('/conversations/:conversationId/archive', messageController.toggleArchive);

// @desc    Block or unblock the other participant in a conversation
// @route   POST /api/messages/conversations/:conversationId/block
// @access  Private (Conversation Participant)
// Ye route message module ke 'toggleBlock' operation se related hai — chat thread mein doosre user ko block/unblock karta hai.
router.post('/conversations/:conversationId/block', messageController.toggleBlock);

// @desc    Report an abusive or fraudulent chat conversation to moderation
// @route   POST /api/messages/conversations/:conversationId/report
// @access  Private (Conversation Participant)
// Ye route message module ke 'reportConversation' operation se related hai — spam/fraud complaint moderation queue mein submit karta hai.
router.post('/conversations/:conversationId/report', messageController.reportConversation);

export default router;
