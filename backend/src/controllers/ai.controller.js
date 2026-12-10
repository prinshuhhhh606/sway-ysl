import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import * as aiService from '../services/ai.service.js';

// @desc    Get AI Seller Assistant Service Configuration and Usage Limits
// @route   GET /api/ai/status
// @access  Private (Approved Seller / Staff)
// Ye function ai controller ke 'get status' operation se related hai — seller tenant ke liye Gemini/OpenAI config aur daily AI quota details laata hai.
export const getStatus = asyncHandler(async (req, res) => {
  const data = await aiService.getAiServiceStatus(req.sellerTenantId);
  res.status(200).json(new ApiResponse(200, data, 'AI service status fetched'));
});

// @desc    Generate AI Product Listing Title, Description, SEO Tags & Highlights
// @route   POST /api/ai/listing/create
// @access  Private (Approved Seller / Staff)
// Ye function ai controller ke 'create listing with ai' operation se related hai — product category/hints ke base par smart listing draft generate karta hai.
export const createListingWithAi = asyncHandler(async (req, res) => {
  const data = await aiService.generateListingDraftWithAi(
    req.sellerTenantId,
    req.user._id,
    req.body
  );
  res.status(200).json(new ApiResponse(200, data, 'AI listing suggestions generated'));
});

// @desc    Get AI Smart Price Recommendation Using Marketplace Comparables
// @route   POST /api/ai/listing/price-advice
// @access  Private (Approved Seller / Staff)
// Ye function ai controller ke 'price advice' operation se related hai — similar market ads aur AI analysis ke hisab se best selling price suggest karta hai.
export const priceAdvice = asyncHandler(async (req, res) => {
  const data = await aiService.advisePriceWithAi(req.sellerTenantId, req.user._id, req.body);
  res.status(200).json(new ApiResponse(200, data, 'Price advisory generated'));
});

// @desc    Analyze Uploaded Product Image Using AI Vision / Metadata Helpers
// @route   POST /api/ai/listing/analyze-image
// @access  Private (Approved Seller / Staff)
// Ye function ai controller ke 'analyze image' operation se related hai — listing photo check karke condition aur quality improvement tips deta hai.
export const analyzeImage = asyncHandler(async (req, res) => {
  const data = await aiService.analyzeListingImageWithAi(
    req.sellerTenantId,
    req.user._id,
    req.body
  );
  res.status(200).json(new ApiResponse(200, data, 'Image analysis completed'));
});

// @desc    Get Overall Seller Performance Insights & Listing Boost Advice
// @route   POST /api/ai/seller/performance-advice
// @access  Private (Approved Seller / Staff)
// Ye function ai controller ke 'performance advice' operation se related hai — seller ke views, enquiries aur conversion metrics dekh kar actionable tips deta hai.
export const performanceAdvice = asyncHandler(async (req, res) => {
  const data = await aiService.adviseSellerPerformance(req.sellerTenantId, req.user._id);
  res.status(200).json(new ApiResponse(200, data, 'Performance advisory generated'));
});

// @desc    Suggest Smart Seller Chat Reply for Buyer Conversations
// @route   POST /api/ai/chat/reply
// @access  Private (Approved Seller / Staff)
// Ye function ai controller ke 'chat reply' operation se related hai — conversation context padh kar Hindi/English mein negotiation reply options suggest karta hai.
export const chatReply = asyncHandler(async (req, res) => {
  const data = await aiService.suggestChatReplyWithAi(
    req.sellerTenantId,
    req.user._id,
    req.body
  );
  res.status(200).json(new ApiResponse(200, data, 'Reply suggestions generated'));
});
