import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import * as deliveryRequestService from '../services/deliveryRequest.service.js';
import * as deliveryService from '../services/delivery.service.js';

// @desc    Create a DeliveryRequest for an Order (SWAYYSL Delivery, Seller Delivery, Self Pickup, Mutual Arrangement)
// @route   POST /api/delivery-requests
// @access  Private (Order Buyer)
// Ye controller customer ke selected delivery method aur details ke mutabik DeliveryRequest create karta hai.
export const createDeliveryRequest = asyncHandler(async (req, res) => {
  const deliveryRequest = await deliveryRequestService.createDeliveryRequest(req.user, req.body || {});
  res
    .status(201)
    .json(new ApiResponse(201, { deliveryRequest }, 'Delivery request created'));
});

// @desc    List DeliveryRequests belonging to logged-in Buyer
// @route   GET /api/delivery-requests/my
// @access  Private (Buyer)
// Ye controller customer ke sabhi active aur past delivery requests return karta hai.
export const getMyDeliveryRequests = asyncHandler(async (req, res) => {
  const deliveryRequests = await deliveryRequestService.listBuyerDeliveryRequests(req.user._id);
  res
    .status(200)
    .json(new ApiResponse(200, { deliveryRequests }, 'Customer delivery requests fetched'));
});

// @desc    List incoming DeliveryRequests assigned to the logged-in Seller
// @route   GET /api/delivery-requests/seller
// @access  Private (Approved Seller / Staff)
// Ye controller seller ko aane wale Seller Delivery, Self Pickup aur Mutual Arrangement requests list karta hai.
export const getSellerDeliveryRequests = asyncHandler(async (req, res) => {
  const deliveryRequests = await deliveryRequestService.listSellerDeliveryRequests(
    req.sellerTenantId || req.user._id
  );
  res
    .status(200)
    .json(new ApiResponse(200, { deliveryRequests }, 'Seller delivery requests fetched'));
});

// @desc    Fetch single DeliveryRequest details for Buyer, Seller, or Admin
// @route   GET /api/delivery-requests/:id
// @access  Private (Participant / Admin)
// Ye controller specific delivery request ka pura status, schedule aur history authorized viewer ko deta hai.
export const getDeliveryRequestById = asyncHandler(async (req, res) => {
  const deliveryRequest = await deliveryRequestService.getDeliveryRequestById(
    req.params.id,
    req.user,
    req.sellerTenantId || null
  );
  res
    .status(200)
    .json(new ApiResponse(200, { deliveryRequest }, 'Delivery request fetched'));
});

// @desc    Confirm delivery request charges (Buyer) or appointment/meetup arrangement
// @route   PATCH /api/delivery-requests/:id/confirm
// @access  Private (Buyer / Seller)
// Ye controller delivery request charges ya meetup counter-proposal ko confirm karne ke liye use hota hai.
export const confirmDeliveryRequest = asyncHandler(async (req, res) => {
  const deliveryRequest = await deliveryRequestService.confirmDeliveryRequest(
    req.params.id,
    req.user,
    req.body || {},
    req.sellerTenantId || null
  );
  res
    .status(200)
    .json(new ApiResponse(200, { deliveryRequest }, 'Delivery confirmation updated'));
});

// @desc    Seller accepts Seller Delivery (optional fee/ETA), confirms Self Pickup slot (+ OTP), or counters Mutual Arrangement
// @route   PATCH /api/delivery-requests/:id/accept
// @access  Private (Approved Seller / Staff)
// Ye controller seller ko customer ka delivery/pickup request accept karne, charge propose karne ya OTP issue karne deta hai.
export const acceptDeliveryRequest = asyncHandler(async (req, res) => {
  const deliveryRequest = await deliveryRequestService.acceptDeliveryRequest(
    req.params.id,
    req.user,
    req.body || {},
    req.sellerTenantId || null
  );
  res
    .status(200)
    .json(new ApiResponse(200, { deliveryRequest }, 'Delivery request response saved'));
});

// @desc    Seller or Buyer rejects/cancels a pending DeliveryRequest
// @route   PATCH /api/delivery-requests/:id/reject
// @access  Private (Participant)
// Ye controller delivery request ko reason ke saath reject ya cancel karta hai.
export const rejectDeliveryRequest = asyncHandler(async (req, res) => {
  const deliveryRequest = await deliveryRequestService.rejectDeliveryRequest(
    req.params.id,
    req.user,
    req.body || {},
    req.sellerTenantId || null
  );
  res
    .status(200)
    .json(new ApiResponse(200, { deliveryRequest }, 'Delivery request rejected'));
});

// @desc    Verify Self Pickup or Mutual Arrangement 6-digit OTP to complete handover & order
// @route   PATCH /api/delivery-requests/:id/verify-otp
// @access  Private (Approved Seller / Staff)
// Ye controller pickup ya meetup handover par 6-digit OTP verify karke order DELIVERED complete karta hai.
export const verifyHandoverOtp = asyncHandler(async (req, res) => {
  const data = await deliveryRequestService.verifyDeliveryRequestOtp(
    req.params.id,
    req.user,
    req.body || {},
    req.sellerTenantId || null
  );
  res
    .status(200)
    .json(new ApiResponse(200, data, 'Handover OTP verified and order completed'));
});

// @desc    Fetch eligible verified Delivery Boys matching DeliveryRequest vehicle & pickup city
// @route   GET /api/delivery-requests/:id/eligible-riders
// @access  Private (Approved Seller / Staff / Admin)
// Ye controller Seller Delivery request ke customer-selected vehicle ke mutabik verified eligible Delivery Boys list karta hai.
export const getEligibleRidersForRequest = asyncHandler(async (req, res) => {
  const data = await deliveryService.getEligibleRidersForDeliveryRequest(
    req.params.id,
    req.user,
    req.sellerTenantId || null
  );
  res
    .status(200)
    .json(new ApiResponse(200, data, 'Eligible delivery boys fetched for delivery request'));
});

// @desc    Manually assign an eligible verified Delivery Boy to a DeliveryRequest
// @route   POST /api/delivery-requests/:id/assign-rider
// @access  Private (Approved Seller / Staff)
// Ye controller Seller dwara selected Delivery Boy ko delivery request par manually assign karta hai.
export const assignRiderToRequest = asyncHandler(async (req, res) => {
  const data = await deliveryService.sellerAssignRiderForDeliveryRequest(
    req.params.id,
    req.sellerTenantId,
    req.user,
    req.body || {}
  );
  res
    .status(200)
    .json(
      new ApiResponse(
        200,
        data,
        'Delivery boy assigned manually. Waiting for delivery boy acceptance.'
      )
    );
});
