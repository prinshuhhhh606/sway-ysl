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

const router = Router();
router.use(authenticate);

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

router.get('/conversations', messageController.getConversations);
router.get('/quick-replies', resolveSellerTenant, messageController.getQuickReplies);
router.put('/quick-replies', resolveSellerTenant, messageController.updateQuickReplies);

router.post('/upload-image', uploadSingleImageMiddleware, messageController.uploadChatImage);
router.post('/upload-voice', uploadVoiceMiddleware, messageController.uploadChatVoice);
router.post('/upload-document', uploadDocumentMiddleware, messageController.uploadChatDocument);

router.post('/', validate(sendMessageSchema), messageController.postMessage);
router.get('/:conversationId', messageController.getMessages);
router.patch('/:id/read', messageController.markRead);
router.patch('/:id/pin', messageController.togglePin);
router.post('/:id/translate', messageController.translateMessage);
router.patch('/conversations/:conversationId/archive', messageController.toggleArchive);
router.post('/conversations/:conversationId/block', messageController.toggleBlock);
router.post('/conversations/:conversationId/report', messageController.reportConversation);

export default router;
