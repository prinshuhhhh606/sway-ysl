import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import * as orderService from '../services/order.service.js';

export const createOrder = asyncHandler(async (req, res) => {
  const order = await orderService.createOrderForListing(req.user, req.params.listingId, req.body);
  res.status(201).json(new ApiResponse(201, { order }, 'Order placed successfully'));
});

export const getSellerOrders = asyncHandler(async (req, res) => {
  const data = await orderService.listSellerOrders(req.sellerTenantId, req.query);
  res.status(200).json(new ApiResponse(200, data, 'Seller orders fetched'));
});

export const getBuyerOrders = asyncHandler(async (req, res) => {
  const orders = await orderService.listBuyerOrders(req.user._id);
  res.status(200).json(new ApiResponse(200, { orders }, 'Buyer orders fetched'));
});

export const getOrder = asyncHandler(async (req, res) => {
  const order = await orderService.getOrderById(
    req.params.id,
    req.user._id,
    req.user.role,
    req.sellerTenantId
  );
  res.status(200).json(new ApiResponse(200, { order }, 'Order details fetched'));
});

export const updateOrderStatus = asyncHandler(async (req, res) => {
  const order = await orderService.updateOrderStatusBySeller(
    req.params.id,
    req.sellerTenantId,
    req.body,
    req.user._id
  );
  res.status(200).json(new ApiResponse(200, { order }, 'Order status updated'));
});

export const requestReturn = asyncHandler(async (req, res) => {
  const order = await orderService.requestOrderReturn(
    req.params.id,
    req.user._id,
    req.body?.reason
  );
  res.status(200).json(new ApiResponse(200, { order }, 'Return request submitted'));
});

export const cancelOrder = asyncHandler(async (req, res) => {
  const order = await orderService.cancelOrderByBuyer(
    req.params.id,
    req.user._id,
    req.body?.reason
  );
  res.status(200).json(new ApiResponse(200, { order }, 'Order cancelled'));
});

export const getInvoice = asyncHandler(async (req, res) => {
  const invoice = await orderService.generateOrderInvoice(
    req.params.id,
    req.user._id,
    req.user.role,
    req.sellerTenantId
  );
  res.status(200).json(new ApiResponse(200, { invoice }, 'Invoice generated'));
});

export const initiatePayment = asyncHandler(async (req, res) => {
  const data = await orderService.initializeOrderPayment(req.params.id, req.user._id);
  res.status(200).json(new ApiResponse(200, data, 'Payment initialization processed'));
});

export const verifyPayment = asyncHandler(async (req, res) => {
  const data = await orderService.verifyOrderPaymentSignature(
    req.params.id,
    req.user._id,
    req.body
  );
  res.status(200).json(new ApiResponse(200, data, 'Order payment verified'));
});
