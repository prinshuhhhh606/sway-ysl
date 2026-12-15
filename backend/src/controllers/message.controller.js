import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { ApiError } from '../utils/ApiError.js';
import * as messageService from '../services/message.service.js';
import { persistValidatedUpload } from '../middleware/upload.middleware.js';
import { ACTIVE_PANELS } from '../models/User.js';

// @desc    Start New Buyer-Seller Listing Enquiry or Open Existing Conversation Thread
// @route   POST /api/listings/:id/enquire
// @access  Private (Buyer)
// Ye function message controller ke 'start enquiry' operation se related hai — duplicate thread rokte hue listing conversation banata hai, spam check karta hai aur auto-FAQ reply bhejta hai.
export const startEnquiry = asyncHandler(async (req, res) => {
  const data = await messageService.startOrSendEnquiry(
    req.user,
    req.params.id,
    req.body?.text
  );
  res.status(201).json(new ApiResponse(201, data, 'Enquiry sent to seller'));
});

// @desc    Get Authenticated User's Conversation Inbox (Buyer, Seller or All)
// @route   GET /api/messages/conversations
// @access  Private (Authenticated User)
// Ye function message controller ke 'get conversations' operation se related hai — user ke saare active/archived chats, unread counts aur online status list karta hai.
export const getConversations = asyncHandler(async (req, res) => {
  const conversations = await messageService.listConversations(req.user._id, {
    ...req.query,
    role: req.activePanel === ACTIVE_PANELS.SELLER ? 'seller' : 'buyer',
  });
  res.status(200).json(new ApiResponse(200, { conversations }, 'Conversations fetched'));
});

// @desc    Get Paginated Message History for a Conversation & Mark Incoming Messages Read
// @route   GET /api/messages/:conversationId
// @access  Private (Conversation Participants Only)
// Ye function message controller ke 'get messages' operation se related hai — participant verify karke messages load karta hai aur unread messages READ mark karke socket event emit karta hai.
export const getMessages = asyncHandler(async (req, res) => {
  const data = await messageService.getConversationMessages(
    req.params.conversationId,
    req.user._id,
    req.query
  );
  res.status(200).json(new ApiResponse(200, data, 'Messages fetched'));
});

// @desc    Send Real-Time Chat Message (Text, Image, Voice or Document) in Conversation
// @route   POST /api/messages
// @access  Private (Conversation Participants Only)
// Ye function message controller ke 'post message' operation se related hai — block check aur anti-scam scan ke baad message DB mein save karke Socket.IO par real-time emit karta hai.
export const postMessage = asyncHandler(async (req, res) => {
  const data = await messageService.sendMessage(req.user, req.body, req.activePanel);
  res.status(201).json(new ApiResponse(201, data, 'Message sent'));
});

// @desc    Mark a Single Received Message as Read With Timestamp
// @route   PATCH /api/messages/:id/read
// @access  Private (Message Receiver)
// Ye function message controller ke 'mark read' operation se related hai — specific message ko READ status aur readAt timestamp deta hai.
export const markRead = asyncHandler(async (req, res) => {
  const message = await messageService.markMessageRead(req.params.id, req.user._id);
  res.status(200).json(new ApiResponse(200, { message }, 'Message marked read'));
});

// @desc    Pin or Unpin Important Message Inside Conversation Thread
// @route   PATCH /api/messages/:id/pin
// @access  Private (Conversation Participant)
// Ye function message controller ke 'toggle pin' operation se related hai — deal address ya agreed details wala message thread mein pin/unpin karta hai.
export const togglePin = asyncHandler(async (req, res) => {
  const data = await messageService.togglePinMessage(req.params.id, req.user._id);
  res.status(200).json(new ApiResponse(200, data, 'Message pin updated'));
});

// @desc    Translate Chat Message Between English and Hindi
// @route   POST /api/messages/:id/translate
// @access  Private (Conversation Participant)
// Ye function message controller ke 'translate message' operation se related hai — message text ko target language (Hindi/English) mein translate karke save karta hai.
export const translateMessage = asyncHandler(async (req, res) => {
  const data = await messageService.translateConversationMessage(
    req.params.id,
    req.user._id,
    req.body?.targetLang || 'hi'
  );
  res.status(200).json(new ApiResponse(200, data, 'Message translated'));
});

// @desc    Get Seller Quick Reply Templates & Auto-FAQ Configuration
// @route   GET /api/messages/quick-replies
// @access  Private (Seller Tenant)
// Ye function message controller ke 'get quick replies' operation se related hai — seller ke saved instant chat templates aur welcome auto-FAQ settings laata hai.
export const getQuickReplies = asyncHandler(async (req, res) => {
  const data = await messageService.getQuickRepliesAndFaq(req.sellerTenantId || req.user._id);
  res.status(200).json(new ApiResponse(200, data, 'Quick replies fetched'));
});

// @desc    Update Seller Quick Reply Templates & Auto-FAQ Greeting
// @route   PUT /api/messages/quick-replies
// @access  Private (Seller Tenant)
// Ye function message controller ke 'update quick replies' operation se related hai — seller ke quick reply snippets aur auto-FAQ reply DB mein save karta hai.
export const updateQuickReplies = asyncHandler(async (req, res) => {
  const data = await messageService.updateQuickRepliesAndFaq(
    req.sellerTenantId || req.user._id,
    req.body
  );
  res.status(200).json(new ApiResponse(200, data, 'Quick replies updated'));
});

// @desc    Archive or Unarchive Conversation Thread for Current User
// @route   PATCH /api/messages/conversations/:conversationId/archive
// @access  Private (Conversation Participant)
// Ye function message controller ke 'toggle archive' operation se related hai — sirf current user ke inbox view se chat archive ya unarchive karta hai.
export const toggleArchive = asyncHandler(async (req, res) => {
  const data = await messageService.archiveConversation(
    req.params.conversationId,
    req.user._id,
    req.body?.archived
  );
  res.status(200).json(new ApiResponse(200, data, 'Archive status updated'));
});

// @desc    Block or Unblock Counterparty Inside a Chat Conversation
// @route   POST /api/messages/conversations/:conversationId/block
// @access  Private (Conversation Participant)
// Ye function message controller ke 'toggle block' operation se related hai — blockedBy aur blockedUsers sync karta hai taaki blocked user naye messages na bhej sake.
export const toggleBlock = asyncHandler(async (req, res) => {
  const data = await messageService.blockConversationUser(
    req.params.conversationId,
    req.user._id,
    req.body?.block !== false
  );
  res.status(200).json(new ApiResponse(200, data, 'Block preference updated'));
});

// @desc    Report Suspicious or Abusive Conversation to Admin Moderation
// @route   POST /api/messages/conversations/:conversationId/report
// @access  Private (Conversation Participant)
// Ye function message controller ke 'report conversation' operation se related hai — chat report save karke conversation ko flagged mark karta hai Admin audit ke liye.
export const reportConversation = asyncHandler(async (req, res) => {
  const data = await messageService.reportConversationUser(
    req.params.conversationId,
    req.user._id,
    req.body?.reason
  );
  res.status(201).json(new ApiResponse(201, data, 'Conversation reported to moderation team'));
});

// @desc    Upload Image Attachment for Real-Time Chat
// @route   POST /api/messages/upload-image
// @access  Private (Authenticated User)
// Ye function message controller ke 'upload chat image' operation se related hai — valid chat image validate aur persist karke attachment URL return karta hai.
export const uploadChatImage = asyncHandler(async (req, res) => {
  if (!req.file) {
    throw new ApiError(400, 'Please choose a valid image file');
  }
  const saved = await persistValidatedUpload(req.file, 'chat-images');
  res.status(200).json(new ApiResponse(200, saved, 'Chat image uploaded'));
});

// @desc    Upload Audio Voice Note Attachment for Real-Time Chat
// @route   POST /api/messages/upload-voice
// @access  Private (Authenticated User)
// Ye function message controller ke 'upload chat voice' operation se related hai — recorded voice audio file store karke playable URL return karta hai.
export const uploadChatVoice = asyncHandler(async (req, res) => {
  if (!req.file) {
    throw new ApiError(400, 'Please record or attach a valid voice audio file');
  }
  const saved = await persistValidatedUpload(req.file, 'chat-voice');
  res.status(200).json(new ApiResponse(200, saved, 'Voice message uploaded'));
});

// @desc    Upload PDF or Document Attachment for Real-Time Chat
// @route   POST /api/messages/upload-document
// @access  Private (Authenticated User)
// Ye function message controller ke 'upload chat document' operation se related hai — chat PDF ya doc attachment store karke URL aur file name deta hai.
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
