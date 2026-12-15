import { Offer, OFFER_STATUSES } from '../models/Offer.js';
import { Reservation, RESERVATION_STATUSES } from '../models/Reservation.js';
import { Listing, LISTING_STATUSES, INVENTORY_STATUSES } from '../models/Listing.js';
import { SellerStore } from '../models/SellerStore.js';
import { SELLER_APPROVAL_STATUSES, Seller } from '../models/Seller.js';
import { Conversation } from '../models/Conversation.js';
import { Message } from '../models/Message.js';
import { NOTIFICATION_TYPES } from '../models/Notification.js';
import { JOB_TYPES } from '../models/ScheduledJob.js';
import { ApiError } from '../utils/ApiError.js';
import { createNotification } from './notification.service.js';
import { enqueueScheduledJob, cancelEntityJobs } from './jobQueue.service.js';
import { emitToConversation, emitToUser } from '../socket/index.js';
import { upsertBuyerLead, recordLeadSellerResponse } from './lead.service.js';
import { recordAnalyticsEvent } from './analyticsRecorder.service.js';
import { releaseListingQuantity, reserveListingQuantity } from '../utils/listingInventory.js';

// @desc    Verify target seller account holds an active APPROVED seller profile before acting on offers
// @layer   Service Helper
// @access  Internal
// Ye helper ensure karta hai ki sirf approved aur active seller hi customer offers accept/counter/reject kar sake.
async function assertApprovedSellerProfile(sellerUserId) {
  const seller = await Seller.findOne({ userId: sellerUserId }).select(
    'approvalStatus suspensionStatus isActive rejectionReason suspensionReason'
  );
  if (
    !seller ||
    seller.isActive === false ||
    seller.suspensionStatus === 'SUSPENDED' ||
    seller.approvalStatus !== SELLER_APPROVAL_STATUSES.APPROVED
  ) {
    throw new ApiError(
      403,
      seller?.suspensionReason ||
        seller?.rejectionReason ||
        'Only approved and active sellers can respond to offers'
    );
  }
}

// @desc    Create or reuse buyer-seller chat thread and emit real-time offer card message via Socket.IO
// @layer   Service Helper
// @access  Internal
// Ye helper conversation dhoondhkar offer card chat message post karta hai aur real-time offer:updated sockets emit karta hai.
async function syncChatOfferCard({
  listing,
  buyerId,
  sellerId,
  senderId,
  receiverId,
  offer,
  text,
}) {
  let conv = await Conversation.findOne({
    listingId: listing._id,
    buyerId,
    sellerId,
  });

  if (!conv) {
    conv = await Conversation.create({
      listingId: listing._id,
      buyerId,
      sellerId,
      lastMessageText: text,
      lastMessageAt: new Date(),
      lastSenderId: senderId,
      unreadBySeller: senderId.toString() === buyerId.toString() ? 1 : 0,
      unreadByBuyer: senderId.toString() === sellerId.toString() ? 1 : 0,
    });
  } else {
    conv.lastMessageText = text;
    conv.lastMessageAt = new Date();
    conv.lastSenderId = senderId;
    if (senderId.toString() === buyerId.toString()) {
      conv.unreadBySeller += 1;
      conv.archivedBySeller = false;
    } else {
      conv.unreadByBuyer += 1;
      conv.archivedByBuyer = false;
    }
    await conv.save();
  }

  const msg = await Message.create({
    conversationId: conv._id,
    senderId,
    receiverId,
    type: 'offer',
    text,
    offerId: offer._id,
    deliveryStatus: 'SENT',
  });

  if (!offer.conversationId) {
    offer.conversationId = conv._id;
    await offer.save();
  }

  emitToConversation(conv._id, 'message:new', msg);
  emitToUser(receiverId, 'message:new', msg);
  emitToUser(receiverId, 'offer:updated', {
    offerId: offer._id,
    conversationId: conv._id.toString(),
    status: offer.status,
  });
  emitToUser(senderId, 'offer:updated', {
    offerId: offer._id,
    conversationId: conv._id.toString(),
    status: offer.status,
  });

  return { conv, msg };
}

// @desc    Ensure listing is ACTIVE and has enough unreserved stock before accepting offer or reserving
// @layer   Service Helper
// @access  Internal
// Ye helper SOLD/INACTIVE ya already reserved listing par offer acceptance ya double reservation rokta hai.
function assertAvailableForOfferOrReserve(listing, qty = 1) {
  if (listing.status === LISTING_STATUSES.SOLD || listing.inventoryStatus === INVENTORY_STATUSES.SOLD) {
    throw new ApiError(409, 'This listing has already been sold');
  }
  if (listing.status === LISTING_STATUSES.RESERVED) {
    throw new ApiError(409, 'Listing inventory is already reserved or unavailable');
  }
  if (listing.status !== LISTING_STATUSES.ACTIVE) {
    throw new ApiError(400, 'This listing is not active');
  }
  const available = Math.max(0, (listing.inventoryQuantity ?? 1) - (listing.reservedQuantity ?? 0));
  if (available < qty) {
    throw new ApiError(409, 'Listing inventory is already reserved or unavailable');
  }
}

// @desc    Submit a buyer price offer, schedule auto-expiry job, sync chat offer card, and capture CRM lead
// @layer   Service
// @access  Private (Buyer)
// Ye function offer service ke 'createBuyerOffer' operation se related hai — duplicate pending offer rokkar 1st round offer aur expiration timer create karta hai.
export async function createBuyerOffer(buyerUser, payload) {
  const { listingId, offeredPrice, quantity = 1, note = '', expiresInHours = 48 } = payload;

  const listing = await Listing.findById(listingId);
  if (!listing) throw new ApiError(404, 'Listing not found');
  if (listing.sellerId.toString() === buyerUser._id.toString()) {
    throw new ApiError(400, 'You cannot submit an offer on your own listing');
  }

  assertAvailableForOfferOrReserve(listing, quantity);

  const store = await SellerStore.findOne({ userId: listing.sellerId }).select(
    'publicContactPreferences'
  );
  if (store?.publicContactPreferences?.allowOffers === false || (!listing.negotiable && listing.priceType === 'Fixed')) {
    throw new ApiError(400, 'This seller does not accept price offers on fixed-price listings');
  }

  const existingPending = await Offer.findOne({
    listingId: listing._id,
    buyerId: buyerUser._id,
    status: { $in: [OFFER_STATUSES.PENDING, OFFER_STATUSES.COUNTERED] },
  });
  if (existingPending) {
    throw new ApiError(409, 'You already have an active offer on this listing');
  }

  const expiresAt = new Date(Date.now() + Math.min(168, Math.max(1, Number(expiresInHours) || 48)) * 3600 * 1000);

  const offer = await Offer.create({
    listingId: listing._id,
    sellerId: listing.sellerId,
    buyerId: buyerUser._id,
    originalListingPrice: listing.price,
    offeredPrice: Number(offeredPrice),
    lastActionByRole: 'BUYER',
    negotiationRound: 1,
    quantity,
    note,
    status: OFFER_STATUSES.PENDING,
    expiresAt,
    history: [
      {
        action: 'OFFER_SUBMITTED',
        actorId: buyerUser._id,
        actorRole: 'BUYER',
        price: Number(offeredPrice),
        note,
      },
    ],
  });

  await enqueueScheduledJob({
    jobType: JOB_TYPES.EXPIRE_OFFER,
    entityType: 'Offer',
    entityId: offer._id,
    runAt: expiresAt,
  });

  const { conv } = await syncChatOfferCard({
    listing,
    buyerId: buyerUser._id,
    sellerId: listing.sellerId,
    senderId: buyerUser._id,
    receiverId: listing.sellerId,
    offer,
    text: `New offer: ₹${Number(offeredPrice).toLocaleString('en-IN')}${note ? ` — "${note}"` : ''}`,
  });

  await upsertBuyerLead({
    sellerId: listing.sellerId,
    buyerId: buyerUser._id,
    listingId: listing._id,
    conversationId: conv._id,
    source: 'OFFER',
    priority: 'HIGH',
    status: 'NEGOTIATING',
  });

  await recordAnalyticsEvent({
    sellerId: listing.sellerId,
    listingId: listing._id,
    increments: { offersCount: 1 },
  });

  await createNotification({
    userId: listing.sellerId,
    type: NOTIFICATION_TYPES.NEW_OFFER,
    title: 'New buyer offer received',
    body: `${buyerUser.name} offered ₹${Number(offeredPrice).toLocaleString('en-IN')} for "${listing.title}"`,
    link: '/seller/offers',
    metadata: { offerId: offer._id, listingId: listing._id },
  });

  return offer;
}

// @desc    Paginate offers received by a seller tenant filterable by status or listingId
// @layer   Service
// @access  Private (Approved Seller / MANAGE_OFFERS Staff)
// Ye function offer service ke 'listSellerOffers' operation se related hai — seller ko aayi saari price offers aur buyer details list karta hai.
export async function listSellerOffers(sellerTenantId, query = {}) {
  const { status, listingId, page = 1, limit = 30 } = query;
  const filter = { sellerId: sellerTenantId };
  if (status && status !== 'ALL' && Object.values(OFFER_STATUSES).includes(status)) {
    filter.status = status;
  }
  if (listingId) {
    filter.listingId = listingId;
  }

  const pageNum = Math.max(1, Number(page) || 1);
  const limitNum = Math.min(100, Math.max(1, Number(limit) || 30));

  const [offers, total] = await Promise.all([
    Offer.find(filter)
      .sort({ createdAt: -1 })
      .skip((pageNum - 1) * limitNum)
      .limit(limitNum)
      .populate('listingId', 'title price images status inventoryStatus inventoryQuantity reservedQuantity')
      .populate('buyerId', 'name profileImage location.city'),
    Offer.countDocuments(filter),
  ]);

  return {
    offers,
    pagination: { page: pageNum, limit: limitNum, total, pages: Math.ceil(total / limitNum) || 1 },
  };
}

// @desc    List all submitted offers & seller counter-offers belonging to a buyer
// @layer   Service
// @access  Private (Buyer)
// Ye function offer service ke 'listBuyerOffers' operation se related hai — customer ke saare bheje offers history ke saath return karta hai.
export async function listBuyerOffers(buyerId) {
  return Offer.find({ buyerId })
    .sort({ createdAt: -1 })
    .populate('listingId', 'title price images status inventoryStatus location.city')
    .populate('sellerId', 'name profileImage');
}

// @desc    Fetch full offer negotiation history strictly for buyer or seller participant
// @layer   Service
// @access  Private (Buyer / Seller Participant)
// Ye function offer service ke 'getOfferById' operation se related hai — participant verify karke single offer ki negotiation rounds deta hai.
export async function getOfferById(offerId, actorUserId, sellerTenantId = null) {
  const offer = await Offer.findById(offerId)
    .populate('listingId', 'title price images status inventoryStatus')
    .populate('buyerId', 'name profileImage location.city')
    .populate('sellerId', 'name profileImage');

  if (!offer) throw new ApiError(404, 'Offer not found');

  const isBuyer = offer.buyerId._id.toString() === actorUserId.toString();
  const isSeller =
    offer.sellerId._id.toString() === actorUserId.toString() ||
    (sellerTenantId && offer.sellerId._id.toString() === sellerTenantId.toString());
  if (!isBuyer && !isSeller) {
    throw new ApiError(403, 'You do not have permission to view this offer');
  }
  return offer;
}

// @desc    Accept offer/counter-offer price and reserve stock (never automatically marks listing SOLD)
// @layer   Service
// @access  Private (Counterparty Buyer / Approved Seller)
// Ye function offer service ke 'acceptOffer' operation se related hai — agreed price lock karke temporary inventory reservation banata hai bina order auto-complete kiye.
export async function acceptOffer(offerId, actorUser, sellerTenantId = null, payload = {}) {
  let offer = await Offer.findById(offerId);
  if (!offer) throw new ApiError(404, 'Offer not found');

  const isSellerSide =
    offer.sellerId.toString() === actorUser._id.toString() ||
    (sellerTenantId && offer.sellerId.toString() === sellerTenantId.toString());
  const isBuyerSide = offer.buyerId.toString() === actorUser._id.toString();

  if (offer.status === OFFER_STATUSES.PENDING && !isSellerSide) {
    throw new ApiError(403, 'Only the seller can accept a pending offer');
  }
  if (offer.status === OFFER_STATUSES.COUNTERED) {
    const lastRole = offer.lastActionByRole || 'SELLER';
    if (lastRole === 'SELLER' && !isBuyerSide) {
      throw new ApiError(403, 'Only the buyer can accept a seller counter-offer');
    }
    if (lastRole === 'BUYER' && !isSellerSide) {
      throw new ApiError(403, 'Only the seller can accept a buyer counter-offer');
    }
  }
  if (isSellerSide) {
    await assertApprovedSellerProfile(offer.sellerId);
  }
  if (![OFFER_STATUSES.PENDING, OFFER_STATUSES.COUNTERED].includes(offer.status)) {
    throw new ApiError(400, `Cannot accept an offer in ${offer.status} state`);
  }
  if (offer.expiresAt < new Date()) {
    offer.status = OFFER_STATUSES.EXPIRED;
    await offer.save();
    throw new ApiError(400, 'This offer has expired');
  }

  const agreedPrice = offer.counterPrice || offer.offeredPrice;
  const previousStatus = offer.status;
  const historyCreatedAt = new Date();
  const historyEntry = {
    action: 'OFFER_ACCEPTED',
    actorId: actorUser._id,
    actorRole: isSellerSide ? 'SELLER' : 'BUYER',
    price: agreedPrice,
    note: payload.note || 'Offer accepted',
    createdAt: historyCreatedAt,
  };

  const listing = await reserveListingQuantity(offer.listingId, offer.quantity || 1);
  if (!listing) {
    throw new ApiError(409, 'Listing inventory is already reserved or unavailable');
  }

  const acceptedOffer = await Offer.findOneAndUpdate(
    {
      _id: offer._id,
      status: offer.status,
      expiresAt: { $gt: new Date() },
    },
    {
      $set: {
        status: OFFER_STATUSES.ACCEPTED,
        respondedAt: new Date(),
      },
      $push: { history: historyEntry },
    },
    { returnDocument: 'after' }
  );
  if (!acceptedOffer) {
    await releaseListingQuantity(listing._id, offer.quantity || 1);
    throw new ApiError(409, 'This offer was accepted or changed by another request');
  }

  offer = acceptedOffer;
  await cancelEntityJobs(offer._id, [JOB_TYPES.EXPIRE_OFFER]);

  // Create reservation on accepted offer so conflicting offers/orders are prevented
  let reservation = null;
  if (payload.reserveListing !== false) {
    const resExpiresAt = new Date(Date.now() + 48 * 3600 * 1000);
    try {
      reservation = await Reservation.create({
        listingId: listing._id,
        sellerId: offer.sellerId,
        buyerId: offer.buyerId,
        offerId: offer._id,
        quantity: offer.quantity || 1,
        note: `Reserved via accepted offer at ₹${agreedPrice}`,
        status: RESERVATION_STATUSES.ACTIVE,
        expiresAt: resExpiresAt,
      });
    } catch (error) {
      await Offer.updateOne(
        { _id: offer._id, status: OFFER_STATUSES.ACCEPTED },
        {
          $set: { status: previousStatus, respondedAt: null },
          $pull: { history: { createdAt: historyCreatedAt } },
        }
      );
      await releaseListingQuantity(listing._id, offer.quantity || 1);
      throw error;
    }
    await enqueueScheduledJob({
      jobType: JOB_TYPES.EXPIRE_RESERVATION,
      entityType: 'Reservation',
      entityId: reservation._id,
      runAt: resExpiresAt,
    });
  }

  const recipientId = isSellerSide ? offer.buyerId : offer.sellerId;
  await syncChatOfferCard({
    listing,
    buyerId: offer.buyerId,
    sellerId: offer.sellerId,
    senderId: actorUser._id,
    receiverId: recipientId,
    offer,
    text: `Offer accepted at ₹${agreedPrice.toLocaleString('en-IN')}! Listing reserved for completion.`,
  });

  if (isSellerSide) {
    await recordLeadSellerResponse({
      sellerId: offer.sellerId,
      buyerId: offer.buyerId,
      listingId: offer.listingId,
    });
  }

  await createNotification({
    userId: recipientId,
    type: NOTIFICATION_TYPES.OFFER_ACCEPTED,
    title: 'Offer accepted!',
    body: `Offer for "${listing.title}" accepted at ₹${agreedPrice.toLocaleString('en-IN')}.`,
    link: isSellerSide ? '/buyer' : '/seller/offers',
    metadata: { offerId: offer._id, listingId: listing._id },
  });

  return { offer, reservation };
}

// @desc    Decline a pending or countered offer with optional reason and notify counterparty
// @layer   Service
// @access  Private (Buyer / Approved Seller)
// Ye function offer service ke 'rejectOffer' operation se related hai — offer REJECTED mark karke chat card aur counterparty notification bhejta hai.
export async function rejectOffer(offerId, actorUser, sellerTenantId = null, reason = '') {
  const offer = await Offer.findById(offerId);
  if (!offer) throw new ApiError(404, 'Offer not found');

  const isSellerSide =
    offer.sellerId.toString() === actorUser._id.toString() ||
    (sellerTenantId && offer.sellerId.toString() === sellerTenantId.toString());
  const isBuyerSide = offer.buyerId.toString() === actorUser._id.toString();

  if (!isSellerSide && !isBuyerSide) {
    throw new ApiError(403, 'Not authorized to reject this offer');
  }
  if (isSellerSide && [OFFER_STATUSES.PENDING, OFFER_STATUSES.COUNTERED].includes(offer.status)) {
    await assertApprovedSellerProfile(offer.sellerId);
  }
  if (![OFFER_STATUSES.PENDING, OFFER_STATUSES.COUNTERED].includes(offer.status)) {
    throw new ApiError(400, `Cannot reject an offer in ${offer.status} state`);
  }
  if (offer.expiresAt && offer.expiresAt < new Date()) {
    offer.status = OFFER_STATUSES.EXPIRED;
    await offer.save();
    throw new ApiError(400, 'This offer has expired');
  }

  offer.status = OFFER_STATUSES.REJECTED;
  offer.sellerNote = reason || offer.sellerNote;
  offer.respondedAt = new Date();
  offer.history.push({
    action: 'OFFER_REJECTED',
    actorId: actorUser._id,
    actorRole: isSellerSide ? 'SELLER' : 'BUYER',
    price: offer.counterPrice || offer.offeredPrice,
    note: reason,
  });
  await offer.save();
  await cancelEntityJobs(offer._id, [JOB_TYPES.EXPIRE_OFFER]);

  const listing = await Listing.findById(offer.listingId);
  const recipientId = isSellerSide ? offer.buyerId : offer.sellerId;
  if (listing) {
    await syncChatOfferCard({
      listing,
      buyerId: offer.buyerId,
      sellerId: offer.sellerId,
      senderId: actorUser._id,
      receiverId: recipientId,
      offer,
      text: `Offer declined${reason ? `: "${reason}"` : '.'}`,
    });
  }

  if (isSellerSide) {
    await recordLeadSellerResponse({
      sellerId: offer.sellerId,
      buyerId: offer.buyerId,
      listingId: offer.listingId,
    });
  }

  await createNotification({
    userId: recipientId,
    type: NOTIFICATION_TYPES.OFFER_REJECTED,
    title: 'Offer declined',
    body: `Offer for "${listing?.title || 'listing'}" was declined.`,
    link: isSellerSide ? '/buyer' : '/seller/offers',
    metadata: { offerId: offer._id },
  });

  return offer;
}

// @desc    Conduct alternating buyer-seller counter-offer turn with round tracking & renewed expiry
// @layer   Service
// @access  Private (Counterparty Buyer / Approved Seller)
// Ye function offer service ke 'counterOffer' operation se related hai — alternating lastActionByRole check karke previousOfferId link, round increment aur counter-offer price save karta hai.
export async function counterOffer(offerId, actorUser, sellerTenantId, payload) {
  const offer = await Offer.findById(offerId);
  if (!offer) throw new ApiError(404, 'Offer not found');

  const isSellerSide =
    offer.sellerId.toString() === actorUser._id.toString() ||
    (sellerTenantId && offer.sellerId.toString() === sellerTenantId.toString());
  const isBuyerSide = offer.buyerId.toString() === actorUser._id.toString();

  if (!isSellerSide && !isBuyerSide) {
    throw new ApiError(403, 'Only negotiation participants can submit a counter-offer');
  }
  if (offer.status === OFFER_STATUSES.PENDING && !isSellerSide) {
    throw new ApiError(403, 'Only the seller can counter a pending buyer offer');
  }
  if (offer.status === OFFER_STATUSES.COUNTERED) {
    const lastRole = offer.lastActionByRole || 'SELLER';
    if (lastRole === 'SELLER' && !isBuyerSide) {
      throw new ApiError(403, 'Waiting for buyer response to your counter-offer');
    }
    if (lastRole === 'BUYER' && !isSellerSide) {
      throw new ApiError(403, 'Waiting for seller response to your counter-offer');
    }
  }
  if (isSellerSide) {
    await assertApprovedSellerProfile(offer.sellerId);
  }
  if (![OFFER_STATUSES.PENDING, OFFER_STATUSES.COUNTERED].includes(offer.status)) {
    throw new ApiError(400, `Cannot counter an offer in ${offer.status} state`);
  }
  if (offer.expiresAt && offer.expiresAt < new Date()) {
    offer.status = OFFER_STATUSES.EXPIRED;
    await offer.save();
    throw new ApiError(400, 'This offer has expired');
  }

  const listing = await Listing.findById(offer.listingId);
  if (!listing) throw new ApiError(404, 'Listing not found');
  assertAvailableForOfferOrReserve(listing, offer.quantity || 1);

  const nextExpiry = new Date(
    Date.now() + Math.min(168, Math.max(1, Number(payload.expiresInHours) || 48)) * 3600 * 1000
  );

  const actorRole = isSellerSide ? 'SELLER' : 'BUYER';
  const counterAmt = Number(payload.counterPrice);
  const recipientId = isSellerSide ? offer.buyerId : offer.sellerId;

  offer.counterPrice = counterAmt;
  offer.lastActionByRole = actorRole;
  offer.negotiationRound = (offer.negotiationRound || 1) + 1;
  if (isSellerSide) {
    offer.sellerNote = payload.note || '';
  } else if (payload.note) {
    offer.note = payload.note;
  }
  offer.status = OFFER_STATUSES.COUNTERED;
  offer.respondedAt = new Date();
  offer.expiresAt = nextExpiry;
  offer.history.push({
    action: 'COUNTER_OFFERED',
    actorId: actorUser._id,
    actorRole,
    price: counterAmt,
    note: payload.note || '',
  });
  await offer.save();

  await enqueueScheduledJob({
    jobType: JOB_TYPES.EXPIRE_OFFER,
    entityType: 'Offer',
    entityId: offer._id,
    runAt: nextExpiry,
  });

  await syncChatOfferCard({
    listing,
    buyerId: offer.buyerId,
    sellerId: offer.sellerId,
    senderId: actorUser._id,
    receiverId: recipientId,
    offer,
    text: `${isSellerSide ? 'Seller' : 'Buyer'} counter-offer: ₹${counterAmt.toLocaleString('en-IN')}${payload.note ? ` — "${payload.note}"` : ''}`,
  });

  if (isSellerSide) {
    await recordLeadSellerResponse({
      sellerId: offer.sellerId,
      buyerId: offer.buyerId,
      listingId: offer.listingId,
    });
  }

  await createNotification({
    userId: recipientId,
    type: NOTIFICATION_TYPES.OFFER_COUNTERED,
    category: 'OFFERS',
    title: isSellerSide ? 'Seller sent a counter-offer' : 'Buyer sent a counter-offer',
    body: `${isSellerSide ? 'Seller' : 'Buyer'} countered "${listing.title}" at ₹${counterAmt.toLocaleString('en-IN')}.`,
    link: isSellerSide ? '/buyer/offers' : '/seller/offers',
    metadata: { offerId: offer._id, listingId: listing._id },
  });

  return offer;
}

// @desc    Allow buyer to withdraw a pending/countered offer before acceptance
// @layer   Service
// @access  Private (Offer Owner Buyer)
// Ye function offer service ke 'withdrawOffer' operation se related hai — buyer ka open offer WITHDRAWN mark karke expiry timer cancel karta hai.
export async function withdrawOffer(offerId, buyerUserId) {
  const offer = await Offer.findById(offerId);
  if (!offer) throw new ApiError(404, 'Offer not found');
  if (offer.buyerId.toString() !== buyerUserId.toString()) {
    throw new ApiError(403, 'Only the buyer can withdraw this offer');
  }
  if (![OFFER_STATUSES.PENDING, OFFER_STATUSES.COUNTERED].includes(offer.status)) {
    throw new ApiError(400, `Offer cannot be withdrawn in ${offer.status} state`);
  }

  offer.status = OFFER_STATUSES.WITHDRAWN;
  offer.history.push({
    action: 'WITHDRAWN',
    actorId: buyerUserId,
    actorRole: 'BUYER',
    price: offer.offeredPrice,
    note: 'Withdrawn by buyer',
  });
  await offer.save();
  await cancelEntityJobs(offer._id, [JOB_TYPES.EXPIRE_OFFER]);
  return offer;
}

// @desc    Manually create a timed seller inventory hold on a listing and schedule auto-release job
// @layer   Service
// @access  Private (Approved Seller)
// Ye function offer service ke 'reserveListingManually' operation se related hai — product stock kuch ghanto ke liye buyer ke naam reserve karta hai.
export async function reserveListingManually(sellerTenantId, listingId, payload = {}) {
  const listing = await Listing.findOne({ _id: listingId, sellerId: sellerTenantId });
  if (!listing) throw new ApiError(404, 'Listing not found');
  const qty = Math.max(1, Number(payload.quantity) || 1);
  assertAvailableForOfferOrReserve(listing, qty);

  const expiresAt = new Date(
    Date.now() + Math.min(720, Math.max(1, Number(payload.expiresInHours) || 48)) * 3600 * 1000
  );

  const reservedListing = await reserveListingQuantity(listing._id, qty);
  if (!reservedListing) {
    throw new ApiError(409, 'Listing inventory is already reserved or unavailable');
  }

  let reservation;
  try {
    reservation = await Reservation.create({
      listingId: listing._id,
      sellerId: sellerTenantId,
      buyerId: payload.buyerId || null,
      quantity: qty,
      note: payload.note || 'Reserved by seller',
      status: RESERVATION_STATUSES.ACTIVE,
      expiresAt,
    });
  } catch (error) {
    await releaseListingQuantity(listing._id, qty);
    throw error;
  }

  await enqueueScheduledJob({
    jobType: JOB_TYPES.EXPIRE_RESERVATION,
    entityType: 'Reservation',
    entityId: reservation._id,
    runAt: expiresAt,
  });

  return { reservation, listing: reservedListing };
}

// @desc    Release an active manual or offer reservation early and restore listing availability
// @layer   Service
// @access  Private (Approved Seller Owner)
// Ye function offer service ke 'releaseReservation' operation se related hai — reservation release karke listing inventoryStatus phir se AVAILABLE karta hai.
export async function releaseReservation(sellerTenantId, reservationId) {
  const reservation = await Reservation.findOne({
    _id: reservationId,
    sellerId: sellerTenantId,
  });
  if (!reservation) throw new ApiError(404, 'Reservation not found');
  if (reservation.status !== RESERVATION_STATUSES.ACTIVE) {
    throw new ApiError(400, 'Reservation is not active');
  }

  reservation.status = RESERVATION_STATUSES.RELEASED;
  reservation.releasedAt = new Date();
  await reservation.save();
  await cancelEntityJobs(reservation._id, [JOB_TYPES.EXPIRE_RESERVATION]);

  const listing = await releaseListingQuantity(reservation.listingId, reservation.quantity);

  return { reservation, listing };
}

// @desc    Extend an active reservation within the allowed window for its authorized seller or buyer
// @layer   Service
// @access  Private (Reservation Seller / Buyer)
export async function extendReservation(actorUserId, sellerTenantId, reservationId, hours = 24) {
  const reservation = await Reservation.findById(reservationId);
  if (!reservation) throw new ApiError(404, 'Reservation not found');

  const actorId = actorUserId.toString();
  const isSeller =
    reservation.sellerId.toString() === actorId ||
    (sellerTenantId && reservation.sellerId.toString() === sellerTenantId.toString());
  const isBuyer = reservation.buyerId && reservation.buyerId.toString() === actorId;
  if (!isSeller && !isBuyer) {
    throw new ApiError(403, 'You are not authorized to extend this reservation');
  }
  if (reservation.status !== RESERVATION_STATUSES.ACTIVE) {
    throw new ApiError(400, 'Reservation is not active');
  }

  const currentExpiry = new Date(reservation.expiresAt);
  if (currentExpiry <= new Date()) {
    throw new ApiError(400, 'Expired reservations cannot be extended');
  }

  const extensionHours = Math.min(168, Math.max(1, Number(hours) || 24));
  const nextExpiry = new Date(
    Math.min(
      currentExpiry.getTime() + extensionHours * 3600 * 1000,
      Date.now() + 30 * 24 * 3600 * 1000
    )
  );
  reservation.expiresAt = nextExpiry;
  await reservation.save();
  await cancelEntityJobs(reservation._id, [JOB_TYPES.EXPIRE_RESERVATION]);
  await enqueueScheduledJob({
    jobType: JOB_TYPES.EXPIRE_RESERVATION,
    entityType: 'Reservation',
    entityId: reservation._id,
    runAt: nextExpiry,
  });
  return reservation;
}

// @desc    List inventory reservations held under the seller tenant
// @layer   Service
// @access  Private (Approved Seller)
// Ye function offer service ke 'listSellerReservations' operation se related hai — seller ke active aur past inventory holds laata hai.
export async function listSellerReservations(sellerTenantId) {
  return Reservation.find({ sellerId: sellerTenantId })
    .sort({ createdAt: -1 })
    .populate('listingId', 'title price images status inventoryStatus')
    .populate('buyerId', 'name profileImage');
}
