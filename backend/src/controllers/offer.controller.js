import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import * as offerService from '../services/offer.service.js';

// @desc    Create New Buyer Price Offer on a Negotiable Listing
// @route   POST /api/offers
// @access  Private (Buyer)
// Ye function offer controller ke 'create offer' operation se related hai — buyer ka negotiated price offer DB mein save karke chat card aur seller notification bhejta hai.
export const createOffer = asyncHandler(async (req, res) => {
  const offer = await offerService.createBuyerOffer(req.user, req.body);
  res.status(201).json(new ApiResponse(201, { offer }, 'Offer submitted'));
});

// @desc    Get All Buyer Offers Received by Approved Seller Store
// @route   GET /api/offers/seller
// @access  Private (Approved Seller / Offers Staff)
// Ye function offer controller ke 'get seller offers' operation se related hai — seller ko aaye saare offers filter aur pagination ke sath return karta hai.
export const getSellerOffers = asyncHandler(async (req, res) => {
  const data = await offerService.listSellerOffers(req.sellerTenantId, req.query);
  res.status(200).json(new ApiResponse(200, data, 'Seller offers fetched'));
});

// @desc    Get All Price Offers Sent by Logged-in Buyer
// @route   GET /api/offers/buyer
// @access  Private (Buyer)
// Ye function offer controller ke 'get buyer offers' operation se related hai — buyer ke bheje hue saare offers aur unki negotiation history laata hai.
export const getBuyerOffers = asyncHandler(async (req, res) => {
  const offers = await offerService.listBuyerOffers(req.user._id);
  res.status(200).json(new ApiResponse(200, { offers }, 'Buyer offers fetched'));
});

// @desc    Get Single Offer Details With Participant Authorization
// @route   GET /api/offers/:id
// @access  Private (Offer Buyer or Seller)
// Ye function offer controller ke 'get offer by id' operation se related hai — sirf buyer ya seller ko specific offer aur counter-offer history dekhne deta hai.
export const getOfferById = asyncHandler(async (req, res) => {
  const offer = await offerService.getOfferById(
    req.params.id,
    req.user._id,
    req.sellerTenantId
  );
  res.status(200).json(new ApiResponse(200, { offer }, 'Offer fetched'));
});

// @desc    Accept Pending Offer (Seller) or Counter-Offer (Counterparty) Without Marking SOLD
// @route   PATCH /api/offers/:id/accept
// @access  Private (Offer Buyer or Seller)
// Ye function offer controller ke 'accept offer' operation se related hai — mutually agreed price confirm karta hai aur optional reservation rakhta hai (listing SOLD nahi hoti).
export const acceptOffer = asyncHandler(async (req, res) => {
  const data = await offerService.acceptOffer(
    req.params.id,
    req.user,
    req.sellerTenantId,
    req.body
  );
  res.status(200).json(new ApiResponse(200, data, 'Offer accepted'));
});

// @desc    Reject Active Offer or Counter-Offer With Optional Reason
// @route   PATCH /api/offers/:id/reject
// @access  Private (Offer Buyer or Seller)
// Ye function offer controller ke 'reject offer' operation se related hai — active offer decline karke chat card aur notification update karta hai.
export const rejectOffer = asyncHandler(async (req, res) => {
  const offer = await offerService.rejectOffer(
    req.params.id,
    req.user,
    req.sellerTenantId,
    req.body?.reason
  );
  res.status(200).json(new ApiResponse(200, { offer }, 'Offer rejected'));
});

// @desc    Send Two-Way Counter-Offer Between Seller and Buyer
// @route   PATCH /api/offers/:id/counter
// @access  Private (Offer Buyer or Seller on Their Turn)
// Ye function offer controller ke 'counter offer' operation se related hai — turn-based counter price chain aur history update karke samne wali party ko notify karta hai.
export const counterOffer = asyncHandler(async (req, res) => {
  const offer = await offerService.counterOffer(
    req.params.id,
    req.user,
    req.sellerTenantId,
    req.body
  );
  res.status(200).json(new ApiResponse(200, { offer }, 'Counter-offer sent'));
});

// @desc    Withdraw / Cancel Pending Offer by Buyer
// @route   PATCH /api/offers/:id/withdraw | /api/offers/:id/cancel
// @access  Private (Buyer)
// Ye function offer controller ke 'withdraw offer' operation se related hai — buyer ko apna pending ya countered offer cancel karne deta hai aur expiry job band karta hai.
export const withdrawOffer = asyncHandler(async (req, res) => {
  const offer = await offerService.withdrawOffer(req.params.id, req.user._id);
  res.status(200).json(new ApiResponse(200, { offer }, 'Offer withdrawn'));
});

// @desc    Manually Reserve Listing Inventory for Serious Buyer
// @route   POST /api/offers/listings/:listingId/reserve
// @access  Private (Approved Seller / Staff)
// Ye function offer controller ke 'reserve listing' operation se related hai — seller ko limited time hold/reservation lagane deta hai taaki conflicting orders ruk sakein.
export const reserveListing = asyncHandler(async (req, res) => {
  const data = await offerService.reserveListingManually(
    req.sellerTenantId,
    req.params.listingId,
    req.body
  );
  res.status(201).json(new ApiResponse(201, data, 'Listing reserved'));
});

// @desc    Release Active Listing Reservation Manually Back to Public Stock
// @route   PATCH /api/offers/reservations/:reservationId/release
// @access  Private (Approved Seller / Staff)
// Ye function offer controller ke 'release reservation' operation se related hai — manual ya expired reservation hata kar listing inventory wapas AVAILABLE karta hai.
export const releaseReservation = asyncHandler(async (req, res) => {
  const data = await offerService.releaseReservation(
    req.sellerTenantId,
    req.params.reservationId
  );
  res.status(200).json(new ApiResponse(200, data, 'Reservation released'));
});

// @desc    Extend an active reservation for an authorized seller or buyer
// @route   PATCH /api/offers/reservations/:reservationId/extend
// @access  Private (Reservation Seller / Buyer)
export const extendReservation = asyncHandler(async (req, res) => {
  const reservation = await offerService.extendReservation(
    req.user._id,
    req.sellerTenantId,
    req.params.reservationId,
    req.body.expiresInHours
  );
  res.status(200).json(new ApiResponse(200, { reservation }, 'Reservation extended'));
});

// @desc    Get Active & Past Inventory Reservations for Seller Store
// @route   GET /api/offers/reservations/seller
// @access  Private (Approved Seller / Staff)
// Ye function offer controller ke 'get seller reservations' operation se related hai — seller ke saare held/released reservations aur buyer details list karta hai.
export const getSellerReservations = asyncHandler(async (req, res) => {
  const reservations = await offerService.listSellerReservations(req.sellerTenantId);
  res.status(200).json(new ApiResponse(200, { reservations }, 'Reservations fetched'));
});
