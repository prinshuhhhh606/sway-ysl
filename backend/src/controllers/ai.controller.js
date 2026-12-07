import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import * as aiService from '../services/ai.service.js';

export const getStatus = asyncHandler(async (req, res) => {
  const data = await aiService.getAiServiceStatus(req.sellerTenantId);
  res.status(200).json(new ApiResponse(200, data, 'AI service status fetched'));
});

export const createListingWithAi = asyncHandler(async (req, res) => {
  const data = await aiService.generateListingDraftWithAi(
    req.sellerTenantId,
    req.user._id,
    req.body
  );
  res.status(200).json(new ApiResponse(200, data, 'AI listing suggestions generated'));
});

export const priceAdvice = asyncHandler(async (req, res) => {
  const data = await aiService.advisePriceWithAi(req.sellerTenantId, req.user._id, req.body);
  res.status(200).json(new ApiResponse(200, data, 'Price advisory generated'));
});

export const analyzeImage = asyncHandler(async (req, res) => {
  const data = await aiService.analyzeListingImageWithAi(
    req.sellerTenantId,
    req.user._id,
    req.body
  );
  res.status(200).json(new ApiResponse(200, data, 'Image analysis completed'));
});

export const performanceAdvice = asyncHandler(async (req, res) => {
  const data = await aiService.adviseSellerPerformance(req.sellerTenantId, req.user._id);
  res.status(200).json(new ApiResponse(200, data, 'Performance advisory generated'));
});

export const chatReply = asyncHandler(async (req, res) => {
  const data = await aiService.suggestChatReplyWithAi(
    req.sellerTenantId,
    req.user._id,
    req.body
  );
  res.status(200).json(new ApiResponse(200, data, 'Reply suggestions generated'));
});
