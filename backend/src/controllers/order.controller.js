import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import * as orderService from '../services/order.service.js';

// @desc    Create Pending Order From Listing Checkout With Atomic Stock & Idempotency Lock
// @route   POST /api/orders/listing/:listingId | POST /api/listings/:id/order
// @access  Private (Buyer)
// Ye function order controller ke 'create order' operation se related hai — server-side price/coupon/delivery calculate karke duplicate-safe order aur pending transaction create karta hai.
export const createOrder = asyncHandler(async (req, res) => {
  const order = await orderService.createOrderForListing(req.user, req.params.listingId, req.body, {
    idempotencyKey: req.headers['idempotency-key'],
  });
  res.status(201).json(new ApiResponse(201, { order }, 'Order placed successfully'));
});

// @desc    Get Incoming Orders List and Status Counts for Approved Seller Store
// @route   GET /api/orders/seller
// @access  Private (Approved Seller / Order Staff)
// Ye function order controller ke 'get seller orders' operation se related hai — seller ke saare incoming orders filter aur status tab counts ke sath laata hai.
export const getSellerOrders = asyncHandler(async (req, res) => {
  const data = await orderService.listSellerOrders(req.sellerTenantId, req.query);
  res.status(200).json(new ApiResponse(200, data, 'Seller orders fetched'));
});

// @desc    Get Logged-in Buyer's Online Orders & Purchases History
// @route   GET /api/orders/buyer
// @access  Private (Buyer)
// Ye function order controller ke 'get buyer orders' operation se related hai — buyer ki saari purchases aur tracking status chronological order mein deta hai.
export const getBuyerOrders = asyncHandler(async (req, res) => {
  const orders = await orderService.listBuyerOrders(req.user._id);
  res.status(200).json(new ApiResponse(200, { orders }, 'Buyer orders fetched'));
});

// @desc    Get Single Order Full Details With Participant/Admin Authorization
// @route   GET /api/orders/:id
// @access  Private (Order Buyer, Seller, Admin, Super Admin)
// Ye function order controller ke 'get order' operation se related hai — order item snapshot, payment reference, tracking aur status timeline fetch karta hai.
export const getOrder = asyncHandler(async (req, res) => {
  const order = await orderService.getOrderById(
    req.params.id,
    req.user._id,
    req.user.role,
    req.sellerTenantId,
    Boolean(req.isStaffMember),
    req.sellerPermissions || []
  );
  res.status(200).json(new ApiResponse(200, { order }, 'Order details fetched'));
});

// @desc    Update Order Lifecycle Status & Courier Tracking by Seller
// @route   PATCH /api/orders/:id/status
// @access  Private (Approved Seller / Order Staff)
// Ye function order controller ke 'update order status' operation se related hai — allowed transitions validate karke ACCEPTED/PROCESSING/SHIPPED/OUT_FOR_DELIVERY/DELIVERED update karta hai.
export const updateOrderStatus = asyncHandler(async (req, res) => {
  const order = await orderService.updateOrderStatusBySeller(
    req.params.id,
    req.sellerTenantId,
    req.body,
    req.user._id
  );
  res.status(200).json(new ApiResponse(200, { order }, 'Order status updated'));
});

// @desc    Request Order Return / Refund for Delivered Purchase by Buyer
// @route   POST /api/orders/:id/return
// @access  Private (Buyer)
// Ye function order controller ke 'request return' operation se related hai — delivered order par return reason submit karke RETURN_REQUESTED mark karta hai.
export const requestReturn = asyncHandler(async (req, res) => {
  const order = await orderService.requestOrderReturn(
    req.params.id,
    req.user._id,
    req.body?.reason
  );
  res.status(200).json(new ApiResponse(200, { order }, 'Return request submitted'));
});

// @desc    Cancel Eligible Unshipped Order & Auto-Refund / Release Inventory
// @route   POST /api/orders/:id/cancel
// @access  Private (Buyer)
// Ye function order controller ke 'cancel order' operation se related hai — shipment se pehle buyer ko order cancel karne deta hai, paid ho toh refund TX aur stock restore karta hai.
export const cancelOrder = asyncHandler(async (req, res) => {
  const order = await orderService.cancelOrderByBuyer(
    req.params.id,
    req.user._id,
    req.body?.reason
  );
  res.status(200).json(new ApiResponse(200, { order }, 'Order cancelled'));
});

// @desc    Generate Structured Order Invoice Summary
// @route   GET /api/orders/:id/invoice
// @access  Private (Order Buyer, Seller, Admin, Super Admin)
// Ye function order controller ke 'get invoice' operation se related hai — GST/seller/buyer metadata ke sath itemized invoice JSON banata hai.
export const getInvoice = asyncHandler(async (req, res) => {
  const invoice = await orderService.generateOrderInvoice(
    req.params.id,
    req.user._id,
    req.user.role,
    req.sellerTenantId,
    Boolean(req.isStaffMember),
    req.sellerPermissions || []
  );
  res.status(200).json(new ApiResponse(200, { invoice }, 'Invoice generated'));
});

// @desc    Initialize Razorpay Payment Order on Backend Using Server Credentials
// @route   POST /api/orders/:id/payment/initiate
// @access  Private (Buyer)
// Ye function order controller ke 'initiate payment' operation se related hai — server-to-server Razorpay Order API call karta hai aur existing providerOrderId idempotently reuse karta hai.
export const initiatePayment = asyncHandler(async (req, res) => {
  const data = await orderService.initializeOrderPayment(req.params.id, req.user._id);
  res.status(200).json(new ApiResponse(200, data, 'Payment initialization processed'));
});

// @desc    Verify Razorpay HMAC Signature & Confirm Paid Order on Server
// @route   POST /api/orders/:id/payment/verify
// @access  Private (Buyer)
// Ye function order controller ke 'verify payment' operation se related hai — HMAC SHA-256 signature verify karke order CONFIRMED + PAID aur stock SOLD update karta hai.
export const verifyPayment = asyncHandler(async (req, res) => {
  const data = await orderService.verifyOrderPaymentSignature(
    req.params.id,
    req.user._id,
    req.body
  );
  res.status(200).json(new ApiResponse(200, data, 'Order payment verified'));
});

// @desc    Record Razorpay Checkout Failure / Cancellation & Restore Inventory
// @route   POST /api/orders/:id/payment/fail
// @access  Private (Buyer)
// Ye function order controller ke 'fail payment' operation se related hai — online payment fail ya abort hone par unpaid order cancel karke locked stock/coupon turant release karta hai.
export const failPayment = asyncHandler(async (req, res) => {
  const data = await orderService.failOrderPayment(
    req.params.id,
    req.user._id,
    req.body || {}
  );
  res.status(200).json(new ApiResponse(200, data, 'Order payment failure recorded'));
});

// @desc    Create a price-locked order in AWAITING_DELIVERY_SELECTION from an ACCEPTED negotiation offer
// @route   POST /api/orders/from-offer/:offerId
// @access  Private (Buyer)
// Ye controller Proceed to Buy flow ke liye accepted offer se price-locked AWAITING_DELIVERY_SELECTION order create karta hai.
export const createOrderFromOffer = asyncHandler(async (req, res) => {
  const data = await orderService.createOrderFromAcceptedOffer(
    req.user,
    req.params.offerId,
    req.body || {}
  );
  const statusCode = data.idempotent ? 200 : 201;
  res
    .status(statusCode)
    .json(new ApiResponse(statusCode, data, 'Negotiated order ready for delivery selection'));
});

// @desc    Create a price-locked order in AWAITING_DELIVERY_SELECTION from a CONFIRMED deal
// @route   POST /api/orders/from-deal/:dealId
// @access  Private (Buyer)
// Ye controller confirmed deal ke baad Proceed to Buy click karne par price-locked order create karta hai.
export const createOrderFromDeal = asyncHandler(async (req, res) => {
  const data = await orderService.createOrderFromConfirmedDeal(
    req.user,
    req.params.dealId,
    req.body || {}
  );
  const statusCode = data.idempotent ? 200 : 201;
  res
    .status(statusCode)
    .json(new ApiResponse(statusCode, data, 'Confirmed deal order ready for delivery selection'));
});

// @desc    Select delivery method for an order awaiting fulfillment choice
// @route   PATCH /api/orders/:id/delivery-method
// @access  Private (Buyer)
// Ye controller customer dwara choose kiya gaya delivery method (SWAYYSL_DELIVERY, SELLER_DELIVERY, SELF_PICKUP, MUTUAL_ARRANGEMENT) save karta hai.
export const selectDeliveryMethod = asyncHandler(async (req, res) => {
  const data = await orderService.selectOrderDeliveryMethod(
    req.params.id,
    req.user,
    req.body || {}
  );
  res.status(200).json(new ApiResponse(200, data, 'Order delivery method saved'));
});


// @desc    Unified Process-to-Buy endpoint (handles dealId, offerId, or Buy Now listingId cleanly)
// @route   POST /api/orders/process-to-buy
// @access  Private (Buyer)
// Ye controller Step 1 Process-to-Buy action par atomic order session initialize karta hai.
export const processToBuy = asyncHandler(async (req, res) => {
  const data = await orderService.processToBuyOrder(req.user, req.body || {});
  const statusCode = data.idempotent ? 200 : 201;
  res
    .status(statusCode)
    .json(new ApiResponse(statusCode, data, 'Order ready for delivery method selection'));
});

// @desc    Verify confirmed delivery arrangement & lock authoritative backend totals for Final Checkout
// @route   POST /api/orders/checkout
// @access  Private (Order Buyer)
// Ye controller Step 5 Final Checkout summary calculate aur lock karta hai delivery confirmation verify karne ke baad.
export const checkoutOrder = asyncHandler(async (req, res) => {
  const data = await orderService.prepareFinalCheckout(req.user, req.body || {});
  res.status(200).json(new ApiResponse(200, data, 'Final checkout summary confirmed'));
});

// @desc    Get method-specific live tracking timeline & verified OTP for Buyer / Seller / Admin
// @route   GET /api/orders/:id/tracking
// @access  Private (Participant / Admin)
// Ye controller customer, seller aur admin ko selected delivery method ke hisab se exact live tracking steps deta hai.
export const getOrderTracking = asyncHandler(async (req, res) => {
  const data = await orderService.getOrderTrackingTimeline(
    req.params.id,
    req.user._id,
    req.user.role,
    req.sellerTenantId,
    req.isSellerStaff,
    req.sellerPermissions || []
  );
  res.status(200).json(new ApiResponse(200, data, 'Order tracking timeline fetched'));
});
