import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import * as paymentService from '../services/payment.service.js';
import * as analyticsService from '../services/analytics.service.js';

// @desc    Get Seller Finance Transactions Ledger (Orders, Refunds, Payouts, Promotions)
// @route   GET /api/payments/seller
// @access  Private (Approved Seller / Finance Staff)
// Ye function finance controller ke 'get seller transactions' operation se related hai — seller tenant ki payment history filter ke hisab se laata hai.
export const getSellerTransactions = asyncHandler(async (req, res) => {
  const transactions = await paymentService.listSellerTransactions(
    req.sellerTenantId || req.user._id,
    req.query
  );
  res.status(200).json(new ApiResponse(200, { transactions }, 'Transactions fetched'));
});

// @desc    Get Seller Earnings Summary, Pending Settlement & Available Payout Balance
// @route   GET /api/payments/earnings
// @access  Private (Approved Seller / Finance Staff)
// Ye function finance controller ke 'get seller earnings' operation se related hai — completed earnings, refunds, fees aur available payout balance calculate karta hai.
export const getSellerEarnings = asyncHandler(async (req, res) => {
  const earnings = await paymentService.getSellerEarnings(req.sellerTenantId || req.user._id);
  res.status(200).json(new ApiResponse(200, earnings, 'Earnings fetched'));
});

// @desc    Submit Seller Bank/UPI Payout Withdrawal Request for Admin Review
// @route   POST /api/payments/payout-request
// @access  Private (Approved Seller / Finance Staff)
// Ye function finance controller ke 'request payout' operation se related hai — bank/UPI details aur balance validate karke pending payout transaction create karta hai.
export const requestPayout = asyncHandler(async (req, res) => {
  const data = await paymentService.requestSellerPayout(
    { ...req.user.toObject(), _id: req.sellerTenantId || req.user._id },
    req.body
  );
  res.status(201).json(new ApiResponse(201, data, 'Payout request submitted for review'));
});

// @desc    Handle & Verify Signed Razorpay Webhook Events (payment.captured, payment.failed, refund)
// @route   POST /api/payments/razorpay/webhook
// @access  Public (HMAC Signed Razorpay Webhook)
// Ye function finance controller ke 'razorpay webhook' operation se related hai — raw body aur x-razorpay-signature verify karke orders, promotions aur refunds idempotently update karta hai.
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

// @desc    Get Active Marketplace Listing Promotion / Boost Plans
// @route   GET /api/promotions/plans
// @access  Private (Authenticated User)
// Ye function finance controller ke 'get promotion plans' operation se related hai — sellers ke ads boost karne ke liye active promotion plans fetch karta hai.
export const getPromotionPlans = asyncHandler(async (_req, res) => {
  const plans = await paymentService.listPromotionPlans(false);
  res.status(200).json(new ApiResponse(200, { plans }, 'Promotion plans fetched'));
});

// @desc    Get Current Seller's Listing Promotion Campaigns
// @route   GET /api/promotions/seller
// @access  Private (Approved Seller / Staff)
// Ye function finance controller ke 'get seller promotions' operation se related hai — seller ke chal rahe aur expire ho chuke paid ad boosts dikhata hai.
export const getSellerPromotions = asyncHandler(async (req, res) => {
  const promotions = await paymentService.listSellerPromotions(
    req.sellerTenantId || req.user._id
  );
  res.status(200).json(new ApiResponse(200, { promotions }, 'Seller promotions fetched'));
});

// @desc    Initialize Checkout Session for Seller Listing Promotion Boost
// @route   POST /api/promotions/checkout
// @access  Private (Approved Seller / Staff)
// Ye function finance controller ke 'checkout promotion' operation se related hai — listing boost ke liye backend payment order aur HMAC checkout signature banata hai.
export const checkoutPromotion = asyncHandler(async (req, res) => {
  const data = await paymentService.initiatePromotionCheckout(
    { ...req.user.toObject(), _id: req.sellerTenantId || req.user._id },
    req.body
  );
  res.status(201).json(new ApiResponse(201, data, 'Promotion checkout initialized'));
});

// @desc    Verify Payment Signature & Activate Listing Promotion Boost
// @route   POST /api/promotions/verify
// @access  Private (Approved Seller / Staff)
// Ye function finance controller ke 'verify promotion' operation se related hai — signature verify karke promotion ACTIVE karta hai aur listing ka boostScore badhata hai.
export const verifyPromotion = asyncHandler(async (req, res) => {
  const data = await paymentService.verifyAndActivatePromotion(
    { ...req.user.toObject(), _id: req.sellerTenantId || req.user._id },
    req.body
  );
  res.status(200).json(new ApiResponse(200, data, 'Promotion verified and activated'));
});

// @desc    Get Seller Performance, Views, Enquiries & Revenue Analytics
// @route   GET /api/analytics/seller
// @access  Private (Approved Seller / Staff)
// Ye function finance controller ke 'get analytics' operation se related hai — selected date range ke seller funnel, top ads aur earnings chart laata hai.
export const getAnalytics = asyncHandler(async (req, res) => {
  const data = await analyticsService.getSellerAnalytics(
    req.sellerTenantId || req.user._id,
    req.query
  );
  res.status(200).json(new ApiResponse(200, data, 'Seller analytics fetched'));
});

// @desc    Export Seller Analytics Report in CSV or Excel (XLSX) Format
// @route   GET /api/analytics/seller/export
// @access  Private (Approved Seller / Staff)
// Ye function finance controller ke 'export analytics' operation se related hai — analytics metrics ka downloadable CSV ya XLSX file buffer bana kar bhejta hai.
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


// @desc    Create a Razorpay payment order on backend with server-verified amount
// @route   POST /api/payments/create-order
// @access  Private (Buyer)
// Ye controller final checkout confirm karke backend se Razorpay Test Mode order create karta hai.
export const createPaymentOrder = asyncHandler(async (req, res) => {
  const data = await paymentService.createRazorpayPaymentOrder(req.user, req.body || {});
  const statusCode = data.idempotent || data.alreadyPaid ? 200 : 201;
  res
    .status(statusCode)
    .json(new ApiResponse(statusCode, data, 'Razorpay payment order initialized'));
});

// @desc    Verify Razorpay HMAC-SHA256 payment signature, confirm Order & dispatch SWAYYSL delivery
// @route   POST /api/payments/verify
// @access  Private (Buyer)
// Ye controller HMAC SHA-256 signature verify karke payment SUCCESS, order CONFIRMED aur rider dispatch trigger karta hai.
export const verifyOrderPayment = asyncHandler(async (req, res) => {
  const data = await paymentService.verifyRazorpayOrderPayment(req.user, req.body || {});
  res
    .status(200)
    .json(new ApiResponse(200, data, 'Payment verified and order confirmed'));
});

// @desc    Record failed Razorpay payment attempt while keeping checkout retry-safe
// @route   POST /api/payments/fail
// @access  Private (Buyer)
// Ye controller failed payment attempt ko log karta hai taaki customer same order par safe retry kar sake.
export const failOrderPayment = asyncHandler(async (req, res) => {
  const data = await paymentService.recordRazorpayPaymentFailure(req.user, req.body || {});
  res
    .status(200)
    .json(new ApiResponse(200, data, 'Payment failure recorded cleanly'));
});

// @desc    List payment attempts belonging to logged-in customer
// @route   GET /api/payments/my
// @access  Private (Buyer)
// Ye controller customer ki saari payment attempts aur retry history return karta hai.
export const getBuyerPayments = asyncHandler(async (req, res) => {
  const payments = await paymentService.listBuyerPayments(req.user._id);
  res
    .status(200)
    .json(new ApiResponse(200, { payments }, 'Customer payments fetched'));
});

// @desc    Fetch single Payment record for authorized Buyer, Seller, or Admin
// @route   GET /api/payments/:paymentId
// @access  Private (Participant / Admin)
// Ye controller ownership verify karke ek single Payment attempt ka detail dikhata hai.
export const getPaymentById = asyncHandler(async (req, res) => {
  const payment = await paymentService.getAuthorizedPaymentById(
    req.params.paymentId,
    req.user,
    req.sellerTenantId || null
  );
  res.status(200).json(new ApiResponse(200, { payment }, 'Payment details fetched'));
});
