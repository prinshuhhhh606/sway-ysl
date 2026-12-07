import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { ApiError } from '../utils/ApiError.js';
import * as messageService from '../services/message.service.js';
import { persistValidatedUpload } from '../middleware/upload.middleware.js';

export const startEnquiry = asyncHandler(async (req, res) => {
  const data = await messageService.startOrSendEnquiry(
    req.user,
    req.params.id,
    req.body?.text
  );
  res.status(201).json(new ApiResponse(201, data, 'Enquiry sent to seller'));
});

export const getConversations = asyncHandler(async (req, res) => {
  const conversations = await messageService.listConversations(req.user._id, req.query);
  res.status(200).json(new ApiResponse(200, { conversations }, 'Conversations fetched'));
});

export const getMessages = asyncHandler(async (req, res) => {
  const data = await messageService.getConversationMessages(
    req.params.conversationId,
    req.user._id,
    req.query
  );
  res.status(200).json(new ApiResponse(200, data, 'Messages fetched'));
});

export const postMessage = asyncHandler(async (req, res) => {
  const data = await messageService.sendMessage(req.user, req.body);
  res.status(201).json(new ApiResponse(201, data, 'Message sent'));
});

export const markRead = asyncHandler(async (req, res) => {
  const message = await messageService.markMessageRead(req.params.id, req.user._id);
  res.status(200).json(new ApiResponse(200, { message }, 'Message marked read'));
});

export const togglePin = asyncHandler(async (req, res) => {
  const data = await messageService.togglePinMessage(req.params.id, req.user._id);
  res.status(200).json(new ApiResponse(200, data, 'Message pin updated'));
});

export const translateMessage = asyncHandler(async (req, res) => {
  const data = await messageService.translateConversationMessage(
    req.params.id,
    req.user._id,
    req.body?.targetLang || 'hi'
  );
  res.status(200).json(new ApiResponse(200, data, 'Message translated'));
});

export const getQuickReplies = asyncHandler(async (req, res) => {
  const data = await messageService.getQuickRepliesAndFaq(req.sellerTenantId || req.user._id);
  res.status(200).json(new ApiResponse(200, data, 'Quick replies fetched'));
});

export const updateQuickReplies = asyncHandler(async (req, res) => {
  const data = await messageService.updateQuickRepliesAndFaq(
    req.sellerTenantId || req.user._id,
    req.body
  );
  res.status(200).json(new ApiResponse(200, data, 'Quick replies updated'));
});

export const toggleArchive = asyncHandler(async (req, res) => {
  const data = await messageService.archiveConversation(
    req.params.conversationId,
    req.user._id,
    req.body?.archived
  );
  res.status(200).json(new ApiResponse(200, data, 'Archive status updated'));
});

export const toggleBlock = asyncHandler(async (req, res) => {
  const data = await messageService.blockConversationUser(
    req.params.conversationId,
    req.user._id,
    req.body?.block !== false
  );
  res.status(200).json(new ApiResponse(200, data, 'Block preference updated'));
});

export const reportConversation = asyncHandler(async (req, res) => {
  const data = await messageService.reportConversationUser(
    req.params.conversationId,
    req.user._id,
    req.body?.reason
  );
  res.status(201).json(new ApiResponse(201, data, 'Conversation reported to moderation team'));
});

export const uploadChatImage = asyncHandler(async (req, res) => {
  if (!req.file) {
    throw new ApiError(400, 'Please choose a valid image file');
  }
  const saved = await persistValidatedUpload(req.file, 'chat-images');
  res.status(200).json(new ApiResponse(200, saved, 'Chat image uploaded'));
});

export const uploadChatVoice = asyncHandler(async (req, res) => {
  if (!req.file) {
    throw new ApiError(400, 'Please record or attach a valid voice audio file');
  }
  const saved = await persistValidatedUpload(req.file, 'chat-voice');
  res.status(200).json(new ApiResponse(200, saved, 'Voice message uploaded'));
});

export const uploadChatDocument = asyncHandler(async (req, res) => {
  if (!req.file) {
    throw new ApiError(400, 'Please choose a valid PDF or image document');
  }
  const saved = await persistValidatedUpload(req.file, 'chat-documents');
  res
    .status(200)
    .json(
      new ApiResponse(
        200,
        { ...saved, originalName: req.file.originalname || saved.filename },
        'Document uploaded'
      )
    );
});
