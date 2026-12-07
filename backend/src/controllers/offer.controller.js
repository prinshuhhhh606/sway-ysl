import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import * as offerService from '../services/offer.service.js';

export const createOffer = asyncHandler(async (req, res) => {
  const offer = await offerService.createBuyerOffer(req.user, req.body);
  res.status(201).json(new ApiResponse(201, { offer }, 'Offer submitted'));
});

export const getSellerOffers = asyncHandler(async (req, res) => {
  const data = await offerService.listSellerOffers(req.sellerTenantId, req.query);
  res.status(200).json(new ApiResponse(200, data, 'Seller offers fetched'));
});

export const getBuyerOffers = asyncHandler(async (req, res) => {
  const offers = await offerService.listBuyerOffers(req.user._id);
  res.status(200).json(new ApiResponse(200, { offers }, 'Buyer offers fetched'));
});

export const getOfferById = asyncHandler(async (req, res) => {
  const offer = await offerService.getOfferById(
    req.params.id,
    req.user._id,
    req.sellerTenantId
  );
  res.status(200).json(new ApiResponse(200, { offer }, 'Offer fetched'));
});

export const acceptOffer = asyncHandler(async (req, res) => {
  const data = await offerService.acceptOffer(
    req.params.id,
    req.user,
    req.sellerTenantId,
    req.body
  );
  res.status(200).json(new ApiResponse(200, data, 'Offer accepted'));
});

export const rejectOffer = asyncHandler(async (req, res) => {
  const offer = await offerService.rejectOffer(
    req.params.id,
    req.user,
    req.sellerTenantId,
    req.body?.reason
  );
  res.status(200).json(new ApiResponse(200, { offer }, 'Offer rejected'));
});

export const counterOffer = asyncHandler(async (req, res) => {
  const offer = await offerService.counterOffer(
    req.params.id,
    req.user,
    req.sellerTenantId,
    req.body
  );
  res.status(200).json(new ApiResponse(200, { offer }, 'Counter-offer sent'));
});

export const withdrawOffer = asyncHandler(async (req, res) => {
  const offer = await offerService.withdrawOffer(req.params.id, req.user._id);
  res.status(200).json(new ApiResponse(200, { offer }, 'Offer withdrawn'));
});

export const reserveListing = asyncHandler(async (req, res) => {
  const data = await offerService.reserveListingManually(
    req.sellerTenantId,
    req.params.listingId,
    req.body
  );
  res.status(201).json(new ApiResponse(201, data, 'Listing reserved'));
});

export const releaseReservation = asyncHandler(async (req, res) => {
  const data = await offerService.releaseReservation(
    req.sellerTenantId,
    req.params.reservationId
  );
  res.status(200).json(new ApiResponse(200, data, 'Reservation released'));
});

export const getSellerReservations = asyncHandler(async (req, res) => {
  const reservations = await offerService.listSellerReservations(req.sellerTenantId);
  res.status(200).json(new ApiResponse(200, { reservations }, 'Reservations fetched'));
});
