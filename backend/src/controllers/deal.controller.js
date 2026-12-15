import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import * as dealService from '../services/deal.service.js';

// @desc    Initiate Offline / Direct Buyer-Seller Deal Without Online Payment
// @route   POST /api/deals
// @access  Private (Buyer or Approved Seller)
// Ye function deal controller ke 'create deal' operation se related hai — buyer aur seller ke beech negotiated price par offline meetup/direct deal record shuru karta hai.
export const createDeal = asyncHandler(async (req, res) => {
  const deal = await dealService.initiateDirectDeal(req.user, req.sellerTenantId, req.body);
  res.status(201).json(new ApiResponse(201, { deal }, 'Direct deal initiated'));
});

// @desc    Get All Direct Deals Associated With Logged-in Buyer
// @route   GET /api/deals/buyer
// @access  Private (Buyer)
// Ye function deal controller ke 'get buyer deals' operation se related hai — buyer ke saare offline/direct deals unke status ke hisab se fetch karta hai.
export const getBuyerDeals = asyncHandler(async (req, res) => {
  const deals = await dealService.listBuyerDeals(req.user._id, req.query);
  res.status(200).json(new ApiResponse(200, { deals }, 'Buyer direct deals fetched'));
});

// @desc    Get All Direct Deals Associated With Approved Seller Store
// @route   GET /api/deals/seller
// @access  Private (Approved Seller / Authorized Staff)
// Ye function deal controller ke 'get seller deals' operation se related hai — seller tenant ke direct/meetup deals fetch karta hai taaki seller completion track kar sake.
export const getSellerDeals = asyncHandler(async (req, res) => {
  const deals = await dealService.listSellerDeals(req.sellerTenantId, req.query);
  res.status(200).json(new ApiResponse(200, { deals }, 'Seller direct deals fetched'));
});

// @desc    Get Direct Deals Linked to a Specific Conversation Thread
// @route   GET /api/deals/conversation/:conversationId
// @access  Private (Conversation Buyer or Seller)
// Ye function deal controller ke 'get conversation deals' operation se related hai — chat thread ke andar chal rahe direct deals fetch karta hai.
export const getConversationDeals = asyncHandler(async (req, res) => {
  const deals = await dealService.listConversationDeals(
    req.params.conversationId,
    req.user._id,
    req.sellerTenantId
  );
  res.status(200).json(new ApiResponse(200, { deals }, 'Conversation deals fetched'));
});

// @desc    Get Single Direct Deal Details With Audit & Confirmation Timestamps
// @route   GET /api/deals/:id
// @access  Private (Deal Buyer, Seller, Admin, Super Admin)
// Ye function deal controller ke 'get deal' operation se related hai — participant ya admin check ke baad specific direct deal ki complete detail deta hai.
export const getDeal = asyncHandler(async (req, res) => {
  const deal = await dealService.getDealById(
    req.params.id,
    req.user._id,
    req.user.role,
    req.sellerTenantId
  );
  res.status(200).json(new ApiResponse(200, { deal }, 'Direct deal fetched'));
});

// @desc    Accept Deal Proposal Request From Counterparty
// @route   PATCH /api/deals/:id/accept
// @access  Private (Deal Buyer or Seller)
// Ye function deal controller ke 'accept deal' operation se related hai — counterparty ke direct deal proposal ko accept karta hai aur dono confirm hone par deal finalize karta hai.
export const acceptDeal = asyncHandler(async (req, res) => {
  const deal = await dealService.respondToDealRequest(
    req.params.id,
    req.user,
    req.sellerTenantId,
    'ACCEPT',
    req.body
  );
  res.status(200).json(new ApiResponse(200, { deal }, 'Deal confirmed by both participants'));
});

// @desc    Seller confirms negotiated deal and reserves listing inventory
// @route   PATCH /api/deals/:id/seller-confirm
// @access  Private (Approved Seller)
export const confirmSellerDeal = asyncHandler(async (req, res) => {
  const deal = await dealService.confirmSellerDeal(
    req.params.id,
    req.user,
    req.sellerTenantId,
    req.body
  );
  res.status(200).json(new ApiResponse(200, { deal }, 'Seller deal confirmation recorded'));
});

// @desc    Reject Deal Proposal Request From Counterparty
// @route   PATCH /api/deals/:id/reject
// @access  Private (Deal Buyer or Seller)
// Ye function deal controller ke 'reject deal' operation se related hai — direct deal request ko reject karke participant ko notify karta hai.
export const rejectDeal = asyncHandler(async (req, res) => {
  const deal = await dealService.respondToDealRequest(
    req.params.id,
    req.user,
    req.sellerTenantId,
    'REJECT',
    req.body
  );
  res.status(200).json(new ApiResponse(200, { deal }, 'Deal request rejected'));
});

// @desc    Confirm Direct Deal Completion (Requires Dual Buyer + Seller Confirmation)
// @route   PATCH /api/deals/:id/confirm
// @access  Private (Deal Buyer or Seller)
// Ye function deal controller ke 'confirm deal' operation se related hai — ek side ki confirmation record karta hai aur dono confirm hone par hi deal COMPLETED aur listing SOLD karta hai.
export const confirmDeal = asyncHandler(async (req, res) => {
  const deal = await dealService.confirmDealCompletion(
    req.params.id,
    req.user,
    req.sellerTenantId,
    req.body
  );
  res.status(200).json(
    new ApiResponse(
      200,
      { deal },
      deal.status === 'COMPLETED'
        ? 'Deal completed after both participants confirmed the exchange'
        : 'Completion confirmation recorded; waiting for the other participant'
    )
  );
});

// @desc    Cancel Pending Direct Deal Before Both Parties Complete
// @route   PATCH /api/deals/:id/cancel
// @access  Private (Deal Buyer or Seller)
// Ye function deal controller ke 'cancel deal' operation se related hai — final completion se pehle buyer ya seller ko direct deal cancel karne aur listing free karne deta hai.
export const cancelDeal = asyncHandler(async (req, res) => {
  const deal = await dealService.cancelDirectDeal(
    req.params.id,
    req.user,
    req.sellerTenantId,
    req.body?.reason
  );
  res.status(200).json(new ApiResponse(200, { deal }, 'Direct deal cancelled'));
});
