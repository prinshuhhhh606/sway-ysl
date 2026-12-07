import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import * as paymentService from '../services/payment.service.js';
import * as analyticsService from '../services/analytics.service.js';

export const getSellerTransactions = asyncHandler(async (req, res) => {
  const transactions = await paymentService.listSellerTransactions(
    req.sellerTenantId || req.user._id,
    req.query
  );
  res.status(200).json(new ApiResponse(200, { transactions }, 'Transactions fetched'));
});

export const getSellerEarnings = asyncHandler(async (req, res) => {
  const earnings = await paymentService.getSellerEarnings(req.sellerTenantId || req.user._id);
  res.status(200).json(new ApiResponse(200, earnings, 'Earnings fetched'));
});

export const requestPayout = asyncHandler(async (req, res) => {
  const data = await paymentService.requestSellerPayout(
    { ...req.user.toObject(), _id: req.sellerTenantId || req.user._id },
    req.body
  );
  res.status(201).json(new ApiResponse(201, data, 'Payout request submitted for review'));
});

export const razorpayWebhook = asyncHandler(async (req, res) => {
  const signature = req.headers['x-razorpay-signature'];
  const rawBody =
    typeof req.rawBody === 'string'
      ? req.rawBody
      : typeof req.body === 'string'
        ? req.body
        : JSON.stringify(req.body);
  const data = await paymentService.processRazorpayWebhookEvent(rawBody, signature);
  res.status(200).json(new ApiResponse(200, data, 'Webhook processed'));
});

export const getPromotionPlans = asyncHandler(async (_req, res) => {
  const plans = await paymentService.listPromotionPlans(false);
  res.status(200).json(new ApiResponse(200, { plans }, 'Promotion plans fetched'));
});

export const getSellerPromotions = asyncHandler(async (req, res) => {
  const promotions = await paymentService.listSellerPromotions(
    req.sellerTenantId || req.user._id
  );
  res.status(200).json(new ApiResponse(200, { promotions }, 'Seller promotions fetched'));
});

export const checkoutPromotion = asyncHandler(async (req, res) => {
  const data = await paymentService.initiatePromotionCheckout(
    { ...req.user.toObject(), _id: req.sellerTenantId || req.user._id },
    req.body
  );
  res.status(201).json(new ApiResponse(201, data, 'Promotion checkout initialized'));
});

export const verifyPromotion = asyncHandler(async (req, res) => {
  const data = await paymentService.verifyAndActivatePromotion(
    { ...req.user.toObject(), _id: req.sellerTenantId || req.user._id },
    req.body
  );
  res.status(200).json(new ApiResponse(200, data, 'Promotion verified and activated'));
});

export const getAnalytics = asyncHandler(async (req, res) => {
  const data = await analyticsService.getSellerAnalytics(
    req.sellerTenantId || req.user._id,
    req.query
  );
  res.status(200).json(new ApiResponse(200, data, 'Seller analytics fetched'));
});

export const exportAnalytics = asyncHandler(async (req, res) => {
  const { buffer, contentType, extension } = await analyticsService.exportSellerAnalytics(
    req.sellerTenantId || req.user._id,
    req.query
  );
  res.setHeader('Content-Type', contentType);
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="swayysl-analytics.${extension}"`
  );
  res.send(buffer);
});
