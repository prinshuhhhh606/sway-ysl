import crypto from 'node:crypto';
import {
  Deal,
  DEAL_COMPLETION_STATUSES,
  DEAL_METHODS,
  DEAL_STATUSES,
} from '../models/Deal.js';
import { Listing, INVENTORY_STATUSES, LISTING_STATUSES } from '../models/Listing.js';
import { Offer, OFFER_STATUSES } from '../models/Offer.js';
import { Order, ORDER_STATUSES, PAYMENT_STATUSES } from '../models/Order.js';
import { Reservation, RESERVATION_STATUSES } from '../models/Reservation.js';
import { Conversation } from '../models/Conversation.js';
import { Message } from '../models/Message.js';
import { SELLER_APPROVAL_STATUSES, Seller } from '../models/Seller.js';
import { NOTIFICATION_TYPES } from '../models/Notification.js';
import { JOB_TYPES } from '../models/ScheduledJob.js';
import { ApiError } from '../utils/ApiError.js';
import { createNotification } from './notification.service.js';
import { cancelEntityJobs } from './jobQueue.service.js';
import { recordAnalyticsEvent } from './analyticsRecorder.service.js';
import { emitToUser } from '../socket/index.js';

// @desc    Determine whether the authenticated user/tenant belongs to buyer or seller side of a deal
// @layer   Service Security Helper
// @access  Internal
// Ye helper actor ki identity ko buyerId, sellerId ya sellerTenantId se match karta hai.
function resolveActorSide(deal, actorUserId, sellerTenantId = null) {
  const isBuyer = deal.buyerId.toString() === actorUserId.toString();
  const isSeller =
    deal.sellerId.toString() === actorUserId.toString() ||
    (sellerTenantId && deal.sellerId.toString() === sellerTenantId.toString());
  return { isBuyer, isSeller };
}

// @desc    Insert an automated deal status timeline card into chat conversation and notify sockets
// @layer   Service Helper
// @access  Internal
// Ye helper deal lifecycle updates ko chat timeline mein system message ke roop mein post aur broadcast karta hai.
async function emitDealSystemMessage({ deal, actorId, text }) {
  const isBuyer = deal.buyerId.toString() === actorId.toString();
  const recipientId = isBuyer ? deal.sellerId : deal.buyerId;
  const message = await Message.create({
    conversationId: deal.conversationId,
    senderId: actorId,
    receiverId: recipientId,
    type: 'system',
    text,
    deliveryStatus: 'SENT',
  });

  await Conversation.updateOne(
    { _id: deal.conversationId },
    {
      $set: {
        lastMessageText: text,
        lastMessageAt: new Date(),
        lastSenderId: actorId,
      },
      $inc: isBuyer ? { unreadBySeller: 1 } : { unreadByBuyer: 1 },
    }
  );

  emitToUser(deal.buyerId, 'message:new', message);
  emitToUser(deal.sellerId, 'message:new', message);
}

// @desc    Emit real-time deal:updated Socket.IO payload to both buyer and seller rooms
// @layer   Service Helper
// @access  Internal
// Ye helper deal ka latest status dono participants ke screens par live sync karta hai.
function emitDealUpdate(deal) {
  const update = {
    dealId: deal._id.toString(),
    conversationId: deal.conversationId?.toString() || '',
    listingId: deal.listingId.toString(),
    status: deal.status || DEAL_STATUSES.CONFIRMED,
    completionStatus: deal.completionStatus,
    finalAgreedPrice: deal.finalAgreedPrice,
    updatedAt: deal.updatedAt,
  };
  emitToUser(deal.buyerId, 'deal:updated', update);
  emitToUser(deal.sellerId, 'deal:updated', update);
}

// @desc    Verify whether listing has at least 1 unreserved unit in stock
// @layer   Service Helper
// @access  Internal
// Ye helper available stock (inventoryQuantity minus reservedQuantity) > 0 check karta hai.
function hasAvailableInventory(listing) {
  const quantity = Number(listing.inventoryQuantity ?? 1);
  const reserved = Number(listing.reservedQuantity || 0);
  return quantity - reserved > 0;
}

// @desc    Decrement listing reservedQuantity on rollback and restore AVAILABLE inventory status
// @layer   Service Helper
// @access  Internal
// Ye helper atomic rollback par listing reservation lock aur inventoryStatus restore karta hai.
async function releaseDealReservation(listingId) {
  const listing = await Listing.findOneAndUpdate(
    { _id: listingId, reservedQuantity: { $gt: 0 } },
    { $inc: { reservedQuantity: -1 } },
    { returnDocument: 'after' }
  );
  if (!listing) return;
  await Listing.updateOne(
    { _id: listingId, status: LISTING_STATUSES.ACTIVE },
    {
      $set: {
        inventoryStatus:
          (listing.reservedQuantity || 0) >= (listing.inventoryQuantity ?? 1)
            ? INVENTORY_STATUSES.RESERVED
            : INVENTORY_STATUSES.AVAILABLE,
      },
    }
  );
}

// @desc    Detect MongoDB E11000 unique index duplicate error
// @layer   Service Helper
// @access  Internal
// Ye helper Mongo duplicate key race-condition errors pehchanne ke liye code 11000 check karta hai.
function duplicateKeyError(error) {
  return error?.code === 11000;
}

// @desc    Initiate a pending direct offline deal inside chat with idempotency key and 48h expiry
// @layer   Service
// @access  Private (Conversation Participant Buyer / Seller)
// Ye function deal service ke 'initiateDirectDeal' operation se related hai — duplicate deal rokkar buyer-seller direct meetup deal propose karta hai.
export async function initiateDirectDeal(actorUser, sellerTenantId, payload) {
  const {
    listingId,
    offerId,
    conversationId,
    finalAgreedPrice,
    dealMethod = DEAL_METHODS.MEETUP_CASH,
    meetupLocation = '',
    meetupNote = '',
  } = payload;

  const conversation = await Conversation.findById(conversationId);
  if (!conversation || conversation.listingId.toString() !== listingId) {
    throw new ApiError(404, 'Conversation for this listing was not found');
  }

  const isBuyerActor = conversation.buyerId.toString() === actorUser._id.toString();
  const isSellerActor =
    conversation.sellerId.toString() === actorUser._id.toString() ||
    (sellerTenantId && conversation.sellerId.toString() === sellerTenantId.toString());
  if (!isBuyerActor && !isSellerActor) {
    throw new ApiError(403, 'Only conversation participants can request a deal');
  }
  if (
    conversation.blockedBy?.some(
      (blockedUserId) =>
        blockedUserId.toString() === actorUser._id.toString() ||
        blockedUserId.toString() === conversation.buyerId.toString() ||
        blockedUserId.toString() === conversation.sellerId.toString()
    )
  ) {
    throw new ApiError(403, 'A blocked conversation cannot start a deal request');
  }

  const listing = await Listing.findById(listingId);
  if (!listing) throw new ApiError(404, 'Listing not found');
  if (listing.status === LISTING_STATUSES.SOLD || listing.inventoryStatus === INVENTORY_STATUSES.SOLD) {
    throw new ApiError(409, 'This listing has already been sold');
  }

  const now = new Date();
  const activeBuyerReservation = await Reservation.findOne({
    listingId: listing._id,
    buyerId: conversation.buyerId,
    status: RESERVATION_STATUSES.ACTIVE,
    $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
  });

  if (
    listing.status !== LISTING_STATUSES.ACTIVE &&
    !(listing.status === LISTING_STATUSES.RESERVED && activeBuyerReservation)
  ) {
    throw new ApiError(400, 'Deal requests can only be started on active listings');
  }
  if (listing.expiresAt && listing.expiresAt <= now) {
    throw new ApiError(409, 'This listing has expired');
  }
  if (
    listing.sellerId.toString() !== conversation.sellerId.toString() ||
    conversation.buyerId.toString() === conversation.sellerId.toString()
  ) {
    throw new ApiError(400, 'Conversation participants do not match the listing');
  }
  if (!hasAvailableInventory(listing) && !activeBuyerReservation) {
    throw new ApiError(409, 'This listing is not currently available');
  }

  const sellerProfile = await Seller.findOne({ userId: listing.sellerId }).select(
    'approvalStatus suspensionStatus isActive'
  );
  if (
    !sellerProfile ||
    sellerProfile.isActive === false ||
    sellerProfile.suspensionStatus === 'SUSPENDED' ||
    sellerProfile.approvalStatus !== SELLER_APPROVAL_STATUSES.APPROVED
  ) {
    throw new ApiError(403, 'Seller is not currently active or approved');
  }

  let offerDoc = null;
  if (offerId) {
    offerDoc = await Offer.findOne({
      _id: offerId,
      listingId: listing._id,
      $or: [
        { conversationId: conversation._id },
        { conversationId: null },
        { conversationId: { $exists: false } },
      ],
      buyerId: conversation.buyerId,
      sellerId: conversation.sellerId,
      status: OFFER_STATUSES.ACCEPTED,
    });
    if (!offerDoc) throw new ApiError(404, 'Referenced offer not found');
  }

  // Prevent starting a direct deal while a PAID or PENDING_PAYMENT online order already claims single stock
  const blockingOnlineOrder = await Order.findOne({
    listingId: listing._id,
    $or: [{ paymentStatus: PAYMENT_STATUSES.PAID }, { status: ORDER_STATUSES.PENDING_PAYMENT }],
  });
  if (blockingOnlineOrder && (listing.inventoryQuantity ?? 1) <= 1) {
    throw new ApiError(
      409,
      'An online checkout or paid order is already in progress for this item'
    );
  }

  const agreedPrice = Number(finalAgreedPrice);
  if (!Number.isFinite(agreedPrice) || agreedPrice < 1) {
    throw new ApiError(400, 'Valid agreed deal price is required');
  }
  if (offerDoc) {
    const acceptedOfferPrice = offerDoc.counterPrice || offerDoc.offeredPrice;
    if (agreedPrice !== acceptedOfferPrice) {
      throw new ApiError(400, 'Deal price must match the accepted offer');
    }
  }

  const activeDealKey = `${listing._id}:${conversation._id}`;
  let existingOpenDeal = await Deal.findOne({ activeDealKey });
  if (existingOpenDeal) {
    const isTerminalStatus = [
      DEAL_STATUSES.CANCELLED,
      DEAL_STATUSES.REJECTED,
      DEAL_STATUSES.EXPIRED,
      DEAL_STATUSES.COMPLETED,
    ].includes(existingOpenDeal.status);
    const isExpiredPending =
      [DEAL_STATUSES.NEGOTIATING, DEAL_STATUSES.PENDING_CONFIRMATION].includes(
        existingOpenDeal.status
      ) &&
      existingOpenDeal.expiresAt &&
      existingOpenDeal.expiresAt <= now;

    if (isTerminalStatus || isExpiredPending) {
      await Deal.updateOne(
        { _id: existingOpenDeal._id },
        {
          ...(isExpiredPending
            ? {
                $set: {
                  status: DEAL_STATUSES.EXPIRED,
                  completionStatus: DEAL_COMPLETION_STATUSES.CANCELLED,
                  cancellationReason: 'Deal confirmation request expired',
                  cancelledAt: now,
                },
              }
            : {}),
          $unset: { activeDealKey: 1 },
        }
      );
      existingOpenDeal = null;
    }
  }
  if (existingOpenDeal) {
    if (
      [DEAL_STATUSES.NEGOTIATING, DEAL_STATUSES.PENDING_CONFIRMATION].includes(
        existingOpenDeal.status
      ) &&
      existingOpenDeal.initiatedBy?.toString() ===
        (isBuyerActor ? conversation.buyerId : conversation.sellerId).toString() &&
      existingOpenDeal.finalAgreedPrice === agreedPrice
    ) {
      return existingOpenDeal;
    }
    throw new ApiError(409, 'An active deal request already exists for this conversation');
  }

  const dealNumber = `DEAL-${Date.now().toString().slice(-6)}-${crypto
    .randomBytes(2)
    .toString('hex')
    .toUpperCase()}`;

  const initiatedBy = isBuyerActor ? conversation.buyerId : conversation.sellerId;
  const actorRole = isBuyerActor ? 'BUYER' : 'SELLER';
  let deal;
  try {
    deal = await Deal.create({
      dealNumber,
      listingId: listing._id,
      buyerId: conversation.buyerId,
      sellerId: conversation.sellerId,
      initiatedBy,
      initiatedByRole: actorRole,
      offerId: offerDoc?._id || null,
      conversationId: conversation._id,
      finalAgreedPrice: agreedPrice,
      currency: 'INR',
      status: DEAL_STATUSES.NEGOTIATING,
      expiresAt: new Date(Date.now() + 48 * 60 * 60 * 1000),
      activeDealKey,
      dealMethod: Object.values(DEAL_METHODS).includes(dealMethod)
        ? dealMethod
        : DEAL_METHODS.MEETUP_CASH,
      completionStatus: DEAL_COMPLETION_STATUSES.NEGOTIATED,
      meetupLocation: meetupLocation.trim(),
      meetupNote: meetupNote.trim(),
      buyerConfirmedAt: isBuyerActor ? new Date() : null,
      sellerConfirmedAt: null,
      history: [
        {
          status: DEAL_STATUSES.NEGOTIATING,
          actorId: actorUser._id,
          actorRole,
          note: `Deal confirmation requested for ₹${agreedPrice.toLocaleString('en-IN')}`,
        },
      ],
    });
  } catch (error) {
    if (!duplicateKeyError(error)) throw error;
    const duplicate = await Deal.findOne({ activeDealKey });
    if (
      [DEAL_STATUSES.NEGOTIATING, DEAL_STATUSES.PENDING_CONFIRMATION].includes(
        duplicate?.status
      ) &&
      duplicate.initiatedBy?.toString() === initiatedBy.toString() &&
      duplicate.finalAgreedPrice === agreedPrice
    ) {
      return duplicate;
    }
    throw new ApiError(409, 'An active deal request already exists for this conversation');
  }

  const recipientId = isBuyerActor ? conversation.sellerId : conversation.buyerId;
  await emitDealSystemMessage({
    deal,
    actorId: initiatedBy,
    text: `Deal confirmation requested for ₹${deal.finalAgreedPrice.toLocaleString('en-IN')}. Waiting for the other participant.`,
  });

  await createNotification({
    userId: recipientId,
    type: NOTIFICATION_TYPES.DEAL_CREATED,
    category: 'ORDERS',
    title: `Deal confirmation requested: ${listing.title}`,
    body: `Review the proposed price of ₹${deal.finalAgreedPrice.toLocaleString('en-IN')} and accept or reject the request.`,
    link: isBuyerActor ? '/seller/messages' : '/buyer/messages',
    metadata: { dealId: deal._id, listingId: listing._id },
  });

  emitDealUpdate(deal);

  return deal;
}

// @desc    List direct deals associated with a specific conversation for participant view
// @layer   Service
// @access  Private (Conversation Participant)
// Ye function deal service ke 'listConversationDeals' operation se related hai — chat conversation ke sabhi deals fetch karta hai.
export async function listConversationDeals(conversationId, actorUserId, sellerTenantId = null) {
  const conversation = await Conversation.findById(conversationId).select('buyerId sellerId');
  if (!conversation) throw new ApiError(404, 'Conversation not found');
  const isBuyer = conversation.buyerId.toString() === actorUserId.toString();
  const isSeller =
    conversation.sellerId.toString() === actorUserId.toString() ||
    (sellerTenantId && conversation.sellerId.toString() === sellerTenantId.toString());
  if (!isBuyer && !isSeller) {
    throw new ApiError(403, 'Only conversation participants can access its deals');
  }
  return Deal.find({ conversationId })
    .sort({ createdAt: -1 })
    .populate('listingId', 'title price images status condition location')
    .populate('buyerId', 'name profileImage location.city')
    .populate('sellerId', 'name profileImage location.city');
}

// @desc    Expire overdue PENDING_CONFIRMATION deal request lazily before response attempts
// @layer   Service Helper
// @access  Internal
// Ye helper 48h expiry ke baad unresponded deal request ko CANCELLED mark karke 410 Gone throw karta hai.
async function assertPendingDealNotExpired(deal) {
  if (!deal.expiresAt || deal.expiresAt > new Date()) return;

  const now = new Date();
  const expiredDeal = await Deal.findOneAndUpdate(
    { _id: deal._id, status: DEAL_STATUSES.NEGOTIATING, expiresAt: { $lte: now } },
    {
      $set: {
        status: DEAL_STATUSES.EXPIRED,
        completionStatus: DEAL_COMPLETION_STATUSES.CANCELLED,
        cancellationReason: 'Deal confirmation request expired',
        cancelledAt: now,
      },
      $unset: { activeDealKey: 1 },
      $push: {
        history: {
          status: DEAL_STATUSES.EXPIRED,
          actorId: deal.initiatedBy,
          actorRole: deal.initiatedByRole,
          note: 'Deal confirmation request expired',
        },
      },
    },
    { returnDocument: 'after' }
  );
  if (expiredDeal) {
    await emitDealSystemMessage({
      deal: expiredDeal,
      actorId: expiredDeal.initiatedBy,
      text: 'Deal confirmation request expired before the other participant responded.',
    });
    emitDealUpdate(expiredDeal);
  }
  throw new ApiError(410, 'Deal confirmation request has expired');
}

// @desc    Seller confirms a negotiated deal and atomically reserves one listing unit
// @layer   Service
// @access  Private (Approved Seller)
export async function confirmSellerDeal(dealId, actorUser, sellerTenantId = null, payload = {}) {
  const deal = await Deal.findById(dealId);
  if (!deal) throw new ApiError(404, 'Deal not found');

  const { isSeller } = resolveActorSide(deal, actorUser._id, sellerTenantId);
  if (!isSeller) {
    throw new ApiError(403, 'Only the listing seller can confirm this deal');
  }
  if (
    ![DEAL_STATUSES.NEGOTIATING, DEAL_STATUSES.PENDING_CONFIRMATION].includes(deal.status)
  ) {
    if (
      deal.status === DEAL_STATUSES.SELLER_CONFIRMED &&
      deal.confirmedBy?.toString() === deal.sellerId.toString()
    ) {
      return deal;
    }
    throw new ApiError(409, `Cannot confirm a ${deal.status || deal.completionStatus} deal`);
  }
  if (deal.sellerConfirmedAt) {
    throw new ApiError(409, 'Seller has already confirmed this deal');
  }
  if (deal.initiatedByRole === 'SELLER' && !deal.buyerConfirmedAt) {
    throw new ApiError(409, 'The buyer must accept the seller-proposed deal first');
  }
  if (payload.agreedPrice !== undefined && Number(payload.agreedPrice) !== deal.finalAgreedPrice) {
    throw new ApiError(409, 'Seller confirmation must use the negotiated deal price');
  }

  await assertPendingDealNotExpired(deal);
  const now = new Date();
  const activeBuyerReservation = await Reservation.findOne({
    listingId: deal.listingId,
    buyerId: deal.buyerId,
    status: RESERVATION_STATUSES.ACTIVE,
    $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
  });

  const listing = await Listing.findOne({
    _id: deal.listingId,
    sellerId: deal.sellerId,
    $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
    ...(activeBuyerReservation
      ? {
          status: { $in: [LISTING_STATUSES.ACTIVE, LISTING_STATUSES.RESERVED] },
          $expr: { $gte: [{ $ifNull: ['$inventoryQuantity', 1] }, 1] },
        }
      : {
          status: LISTING_STATUSES.ACTIVE,
          $expr: {
            $gt: [
              { $subtract: [{ $ifNull: ['$inventoryQuantity', 1] }, { $ifNull: ['$reservedQuantity', 0] }] },
              0,
            ],
          },
        }),
  });
  if (!listing) {
    throw new ApiError(409, 'This listing is no longer available for seller confirmation');
  }

  const sellerProfile = await Seller.findOne({ userId: deal.sellerId }).select(
    'approvalStatus suspensionStatus isActive'
  );
  if (
    !sellerProfile ||
    sellerProfile.isActive === false ||
    sellerProfile.suspensionStatus === 'SUSPENDED' ||
    sellerProfile.approvalStatus !== SELLER_APPROVAL_STATUSES.APPROVED
  ) {
    throw new ApiError(403, 'Seller is not currently active or approved');
  }

  let reservedNewUnit = false;
  if (!activeBuyerReservation) {
    const reservedListing = await Listing.findOneAndUpdate(
      {
        _id: deal.listingId,
        sellerId: deal.sellerId,
        status: LISTING_STATUSES.ACTIVE,
        $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
        $expr: {
          $gt: [
            { $subtract: [{ $ifNull: ['$inventoryQuantity', 1] }, { $ifNull: ['$reservedQuantity', 0] }] },
            0,
          ],
        },
      },
      { $inc: { reservedQuantity: 1 } },
      { returnDocument: 'after' }
    );
    if (!reservedListing) {
      throw new ApiError(409, 'This listing is no longer available');
    }
    reservedNewUnit = true;
    if (Number(reservedListing.reservedQuantity || 0) >= Number(reservedListing.inventoryQuantity || 1)) {
      await Listing.updateOne(
        { _id: reservedListing._id },
        { $set: { inventoryStatus: INVENTORY_STATUSES.RESERVED } }
      );
    }
  }

  try {
    const updatedDeal = await Deal.findOneAndUpdate(
      {
        _id: deal._id,
        status: deal.status,
        sellerConfirmedAt: null,
      },
      {
        $set: {
          status: DEAL_STATUSES.SELLER_CONFIRMED,
          completionStatus: DEAL_COMPLETION_STATUSES.SELLER_CONFIRMED,
          agreedPrice: deal.finalAgreedPrice,
          confirmedBy: deal.sellerId,
          confirmedAt: now,
          sellerConfirmedAt: now,
          expiresAt: null,
        },
        $push: {
          history: {
            status: DEAL_STATUSES.SELLER_CONFIRMED,
            actorId: actorUser._id,
            actorRole: 'SELLER',
            note: `Seller confirmed the negotiated price of ₹${deal.finalAgreedPrice.toLocaleString('en-IN')}`,
          },
        },
      },
      { returnDocument: 'after', runValidators: true }
    );
    if (!updatedDeal) {
      throw new ApiError(409, 'Deal confirmation changed during processing');
    }

    await emitDealSystemMessage({
      deal: updatedDeal,
      actorId: deal.sellerId,
      text: `Seller confirmed the deal!\nProduct: ${listing.title}\nAgreed Price: ₹${deal.finalAgreedPrice.toLocaleString('en-IN')}\nStatus: SELLER_CONFIRMED`,
    });
    await createNotification({
      userId: deal.buyerId,
      type: NOTIFICATION_TYPES.DEAL_CONFIRMED,
      category: 'ORDERS',
      title: `Seller confirmed: ${listing.title}`,
      body: `The seller confirmed ₹${deal.finalAgreedPrice.toLocaleString('en-IN')}. You can now proceed to buy.`,
      link: '/buyer/messages',
      metadata: { dealId: deal._id, listingId: listing._id },
    });
    emitDealUpdate(updatedDeal);
    return updatedDeal;
  } catch (error) {
    if (reservedNewUnit) {
      await releaseDealReservation(deal.listingId);
    }
    throw error;
  }
}

// @desc    Counterparty ACCEPT/REJECT response on pending deal — locks listing inventory reservation atomically on ACCEPT
// @layer   Service
// @access  Private (Counterparty Buyer / Approved Seller)
// Ye function deal service ke 'respondToDealRequest' operation se related hai — doosri party ke accept karne par atomic stock reserve karke deal CONFIRMED karta hai.
export async function respondToDealRequest(dealId, actorUser, sellerTenantId, decision, payload = {}) {
  const deal = await Deal.findById(dealId);
  if (!deal) throw new ApiError(404, 'Deal not found');
  const { isBuyer, isSeller } = resolveActorSide(deal, actorUser._id, sellerTenantId);
  if (!isBuyer && !isSeller) {
    throw new ApiError(403, 'Only deal participants can respond');
  }

  const actorPrincipalId = isBuyer ? deal.buyerId : deal.sellerId;
  const isInitiator = deal.initiatedBy?.toString() === actorPrincipalId.toString();
  if (isInitiator) {
    if (!(isBuyer && decision === 'ACCEPT')) {
      throw new ApiError(403, 'Only the other participant can accept or reject this request');
    }
  }
  if (deal.status === DEAL_STATUSES.SELLER_CONFIRMED && decision === 'ACCEPT') return deal;
  if (
    ![DEAL_STATUSES.NEGOTIATING, DEAL_STATUSES.PENDING_CONFIRMATION].includes(deal.status)
  ) {
    throw new ApiError(409, `Cannot respond to a ${deal.status || deal.completionStatus} deal`);
  }

  await assertPendingDealNotExpired(deal);
  if (payload.agreedPrice !== undefined && Number(payload.agreedPrice) !== deal.finalAgreedPrice) {
    throw new ApiError(409, 'Both participants must confirm the same agreed price');
  }

  const now = new Date();
  const activeBuyerReservation = await Reservation.findOne({
    listingId: deal.listingId,
    buyerId: deal.buyerId,
    status: RESERVATION_STATUSES.ACTIVE,
    $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
  });
  const listing = await Listing.findOne({
    _id: deal.listingId,
    $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
    ...(activeBuyerReservation
      ? {
          status: { $in: [LISTING_STATUSES.ACTIVE, LISTING_STATUSES.RESERVED] },
          $expr: { $gte: [{ $ifNull: ['$inventoryQuantity', 1] }, 1] },
        }
      : {
          status: LISTING_STATUSES.ACTIVE,
          $expr: {
            $gt: [
              { $subtract: [{ $ifNull: ['$inventoryQuantity', 1] }, { $ifNull: ['$reservedQuantity', 0] }] },
              0,
            ],
          },
        }),
  });
  if (!listing) throw new ApiError(409, 'This listing is no longer available');
  if (listing.expiresAt && listing.expiresAt <= now) {
    throw new ApiError(409, 'This listing has expired');
  }

  const sellerProfile = await Seller.findOne({ userId: deal.sellerId }).select(
    'approvalStatus suspensionStatus isActive'
  );
  if (
    !sellerProfile ||
    sellerProfile.isActive === false ||
    sellerProfile.suspensionStatus === 'SUSPENDED' ||
    sellerProfile.approvalStatus !== SELLER_APPROVAL_STATUSES.APPROVED
  ) {
    throw new ApiError(403, 'Seller is not currently active or approved');
  }

  if (decision === 'ACCEPT') {
    if (isSeller) {
      return confirmSellerDeal(dealId, actorUser, sellerTenantId, payload);
    }
    if (!isBuyer || deal.initiatedByRole !== 'SELLER' || deal.buyerConfirmedAt) {
      throw new ApiError(403, 'Only a buyer can accept a seller-proposed deal');
    }

    const updatedDeal = await Deal.findOneAndUpdate(
      {
        _id: deal._id,
        status: deal.status,
        buyerConfirmedAt: null,
      },
      {
        $set: { buyerConfirmedAt: now },
        $push: {
          history: {
            status: DEAL_STATUSES.NEGOTIATING,
            actorId: actorUser._id,
            actorRole: 'BUYER',
            note: `Buyer accepted the seller-proposed price of ₹${deal.finalAgreedPrice.toLocaleString('en-IN')}`,
          },
        },
      },
      { returnDocument: 'after', runValidators: true }
    );
    if (!updatedDeal) {
      throw new ApiError(409, 'Deal request changed before buyer acceptance');
    }
    await emitDealSystemMessage({
      deal: updatedDeal,
      actorId: deal.buyerId,
      text: `Buyer accepted the proposed price. Waiting for seller confirmation.`,
    });
    await createNotification({
      userId: deal.sellerId,
      type: NOTIFICATION_TYPES.DEAL_CONFIRMED,
      category: 'ORDERS',
      title: `Buyer accepted: ${listing.title}`,
      body: `Confirm ₹${deal.finalAgreedPrice.toLocaleString('en-IN')} to make the deal available for purchase.`,
      link: '/seller/messages',
      metadata: { dealId: deal._id, listingId: listing._id },
    });
    emitDealUpdate(updatedDeal);
    return updatedDeal;
  }

  if (decision !== 'REJECT') throw new ApiError(400, 'Unsupported deal response');
  const rejectedDeal = await Deal.findOneAndUpdate(
    {
      _id: deal._id,
      status: { $in: [DEAL_STATUSES.NEGOTIATING, DEAL_STATUSES.PENDING_CONFIRMATION] },
    },
    {
      $set: {
        status: DEAL_STATUSES.REJECTED,
        completionStatus: DEAL_COMPLETION_STATUSES.CANCELLED,
        rejectionReason: (payload.reason || '').trim(),
      },
      $unset: { activeDealKey: 1 },
      $push: {
        history: {
          status: DEAL_STATUSES.REJECTED,
          actorId: actorUser._id,
          actorRole: isBuyer ? 'BUYER' : 'SELLER',
          note: (payload.reason || 'Deal confirmation rejected').trim(),
        },
      },
    },
    { returnDocument: 'after' }
  );
  if (!rejectedDeal) throw new ApiError(409, 'Deal request is no longer pending');

  await emitDealSystemMessage({
    deal: rejectedDeal,
    actorId: actorPrincipalId,
    text: `Deal confirmation request for ₹${deal.finalAgreedPrice.toLocaleString('en-IN')} was rejected.`,
  });
  emitDealUpdate(rejectedDeal);
  return rejectedDeal;
}

// @desc    List direct deals where current user is buyer, filterable by deal status
// @layer   Service
// @access  Private (Buyer)
// Ye function deal service ke 'listBuyerDeals' operation se related hai — customer ke sabhi offline direct deals return karta hai.
export async function listBuyerDeals(buyerId, query = {}) {
  const filter = { buyerId };
  if (query.status && query.status !== 'ALL' && Object.values(DEAL_STATUSES).includes(query.status)) {
    filter.status = query.status;
  }
  return Deal.find(filter)
    .sort({ createdAt: -1 })
    .populate('listingId', 'title price images status condition location')
    .populate('sellerId', 'name profileImage location.city')
    .populate('offerId', 'offeredPrice counterPrice status');
}

// @desc    List direct deals where current seller is participant, filterable by status
// @layer   Service
// @access  Private (Approved Seller)
// Ye function deal service ke 'listSellerDeals' operation se related hai — seller ke saare offline direct deals list karta hai.
export async function listSellerDeals(sellerId, query = {}) {
  const filter = { sellerId };
  if (query.status && query.status !== 'ALL' && Object.values(DEAL_STATUSES).includes(query.status)) {
    filter.status = query.status;
  }
  return Deal.find(filter)
    .sort({ createdAt: -1 })
    .populate('listingId', 'title price images status condition location')
    .populate('buyerId', 'name profileImage location.city')
    .populate('offerId', 'offeredPrice counterPrice status');
}

// @desc    Retrieve detailed deal timeline and offer reference strictly for participating buyer/seller
// @layer   Service
// @access  Private (Deal Participant)
// Ye function deal service ke 'getDealById' operation se related hai — single direct deal ke participants aur confirmation status load karta hai.
export async function getDealById(dealId, actorUserId, actorRole, sellerTenantId = null) {
  const deal = await Deal.findById(dealId)
    .populate('listingId', 'title price images status condition category location')
    .populate('buyerId', 'name profileImage location.city')
    .populate('sellerId', 'name profileImage location.city')
    .populate('offerId');
  if (!deal) throw new ApiError(404, 'Direct deal not found');

  const isAdmin = ['ADMIN', 'SUPER_ADMIN'].includes(actorRole);
  const { isBuyer, isSeller } = resolveActorSide(deal, actorUserId, sellerTenantId);
  if (!isBuyer && !isSeller && !isAdmin) {
    throw new ApiError(403, 'You do not have permission to access this deal');
  }
  return deal;
}

// @desc    Enforce dual-confirmation completion: marks listing SOLD & cancels competing offers only when BOTH buyer & seller confirm
// @layer   Service
// @access  Private (Deal Participant Buyer / Seller)
// Ye function deal service ke 'confirmDealCompletion' operation se related hai — single party confirmation par listing SOLD nahi karta, sirf dono confirm hone par atomically deal COMPLETED aur listing SOLD mark karta hai.
export async function confirmDealCompletion(dealId, actorUser, sellerTenantId = null, payload = {}) {
  const deal = await Deal.findById(dealId);
  if (!deal) throw new ApiError(404, 'Direct deal not found');

  const { isBuyer, isSeller } = resolveActorSide(deal, actorUser._id, sellerTenantId);
  if (!isBuyer && !isSeller) {
    throw new ApiError(403, 'Only deal participants can confirm completion');
  }
  if (
    [DEAL_STATUSES.CANCELLED, DEAL_STATUSES.REJECTED].includes(deal.status) ||
    deal.completionStatus === DEAL_COMPLETION_STATUSES.CANCELLED
  ) {
    throw new ApiError(400, 'Cancelled deal cannot be confirmed');
  }
  if (deal.status === DEAL_STATUSES.COMPLETED || deal.completionStatus === DEAL_COMPLETION_STATUSES.COMPLETED) {
    return deal;
  }
  if (
    [DEAL_STATUSES.NEGOTIATING, DEAL_STATUSES.PENDING_CONFIRMATION].includes(deal.status)
  ) {
    throw new ApiError(409, 'Both participants must confirm the deal before completion');
  }
  if (
    deal.status &&
    ![
      DEAL_STATUSES.CONFIRMED,
      DEAL_STATUSES.SELLER_CONFIRMED,
      DEAL_STATUSES.CUSTOMER_PROCEEDING,
      DEAL_STATUSES.ORDER_CREATED,
      DEAL_STATUSES.PAYMENT_PENDING,
      DEAL_STATUSES.PAYMENT_CONFIRMED,
    ].includes(deal.status)
  ) {
    throw new ApiError(409, 'Only confirmed deals can be completed');
  }
  if (deal.orderId) {
    const linkedOrder = await Order.findById(deal.orderId).select('status orderNumber');
    if (
      linkedOrder &&
      ![ORDER_STATUSES.CANCELLED, ORDER_STATUSES.REJECTED, ORDER_STATUSES.REFUNDED].includes(
        linkedOrder.status
      )
    ) {
      throw new ApiError(
        409,
        `Order ${linkedOrder.orderNumber} is already active for this deal — complete fulfillment via Order/Delivery.`
      );
    }
  }

  const listing = await Listing.findById(deal.listingId);
  if (!listing) throw new ApiError(404, 'Listing not found');

  const note = (payload.note || '').trim();
  const now = new Date();
  const completionField = isBuyer ? 'buyerCompletedAt' : 'sellerCompletedAt';
  const completionStatus = isBuyer
    ? DEAL_COMPLETION_STATUSES.BUYER_CONFIRMED
    : DEAL_COMPLETION_STATUSES.SELLER_CONFIRMED;
  const statusFilter = deal.status
    ? {
        status: {
          $in: [
            DEAL_STATUSES.CONFIRMED,
            DEAL_STATUSES.SELLER_CONFIRMED,
            DEAL_STATUSES.CUSTOMER_PROCEEDING,
            DEAL_STATUSES.ORDER_CREATED,
            DEAL_STATUSES.PAYMENT_PENDING,
            DEAL_STATUSES.PAYMENT_CONFIRMED,
          ],
        },
      }
    : { status: { $exists: false } };

  const updatedDeal = await Deal.findOneAndUpdate(
    { _id: deal._id, ...statusFilter, [completionField]: null },
    {
      $set: {
        [completionField]: now,
        completionStatus,
        ...(note ? { [isBuyer ? 'buyerNote' : 'sellerNote']: note } : {}),
      },
      $push: {
        history: {
          status: completionStatus,
          actorId: actorUser._id,
          actorRole: isBuyer ? 'BUYER' : 'SELLER',
          note: note || `${isBuyer ? 'Buyer' : 'Seller'} confirmed deal completion`,
        },
      },
    },
    { returnDocument: 'after' }
  );
  const currentDeal = updatedDeal || (await Deal.findById(deal._id));
  if (!currentDeal) throw new ApiError(404, 'Direct deal not found');
  if (currentDeal.status === DEAL_STATUSES.COMPLETED) return currentDeal;

  const bothCompleted = Boolean(currentDeal.buyerCompletedAt && currentDeal.sellerCompletedAt);
  if (!bothCompleted) {
    if (updatedDeal) {
      const recipientId = isBuyer ? deal.sellerId : deal.buyerId;
      await createNotification({
        userId: recipientId,
        type: NOTIFICATION_TYPES.DEAL_CONFIRMED,
        category: 'ORDERS',
        title: `Confirm deal completion (${deal.dealNumber})`,
        body: `${isBuyer ? 'Buyer' : 'Seller'} confirmed the completed exchange. Please confirm on your side to finalize.`,
        link: isBuyer ? '/seller/deals' : '/buyer/deals',
        metadata: { dealId: deal._id, listingId: listing._id },
      });
      await emitDealSystemMessage({
        deal: currentDeal,
        actorId: isBuyer ? deal.buyerId : deal.sellerId,
        text: `${isBuyer ? 'Buyer' : 'Seller'} confirmed the completed exchange for deal ${deal.dealNumber}. Waiting for the other participant.`,
      });
      emitDealUpdate(currentDeal);
    }
    return currentDeal;
  }

  const claimThreshold = new Date(Date.now() - 5 * 60 * 1000);
  const completionClaim = await Deal.findOneAndUpdate(
    {
      _id: currentDeal._id,
      ...statusFilter,
      buyerCompletedAt: { $ne: null },
      sellerCompletedAt: { $ne: null },
      $or: [
        { completionClaimedAt: null },
        { completionClaimedAt: { $lt: claimThreshold } },
      ],
    },
    { $set: { completionClaimedAt: now } },
    { returnDocument: 'after' }
  );
  if (!completionClaim) {
    const latest = await Deal.findById(currentDeal._id);
    if (latest?.status === DEAL_STATUSES.COMPLETED) return latest;
    throw new ApiError(409, 'Deal completion is already being finalized');
  }

  const isNewDeal = Boolean(completionClaim.status);
  const inventoryExpression = { $gte: [{ $ifNull: ['$inventoryQuantity', 1] }, 1] };
  const reservedExpression = { $gte: [{ $ifNull: ['$reservedQuantity', 0] }, 1] };
  const updatedListing = await Listing.findOneAndUpdate(
    {
      _id: listing._id,
      status: LISTING_STATUSES.ACTIVE,
      $expr: isNewDeal ? { $and: [inventoryExpression, reservedExpression] } : inventoryExpression,
    },
    {
      $inc: isNewDeal
        ? { inventoryQuantity: -1, reservedQuantity: -1 }
        : { inventoryQuantity: -1 },
    },
    { returnDocument: 'after' }
  );

  if (!updatedListing) {
    await Deal.updateOne(
      { _id: completionClaim._id, completionClaimedAt: now },
      { $set: { completionClaimedAt: null } }
    );
    throw new ApiError(409, 'This listing is no longer available to complete the deal');
  }

  if (updatedListing.inventoryQuantity <= 0) {
    await Listing.updateOne(
      { _id: listing._id, status: LISTING_STATUSES.ACTIVE, inventoryQuantity: { $lte: 0 } },
      {
        $set: {
          inventoryQuantity: 0,
          status: LISTING_STATUSES.SOLD,
          inventoryStatus: INVENTORY_STATUSES.SOLD,
          soldAt: now,
          reservedQuantity: 0,
          activePromotion: {
            planKey: '',
            planTitle: '',
            promotionId: null,
            boostScore: 0,
            expiresAt: null,
          },
        },
        $push: {
          statusHistory: {
            status: LISTING_STATUSES.SOLD,
            actorId: actorUser._id,
            actorRole: 'SELLER',
            reason: 'Direct deal completed by both parties',
          },
        },
      }
    );
    await cancelEntityJobs(listing._id, [JOB_TYPES.EXPIRE_LISTING, JOB_TYPES.EXPIRY_REMINDER]);
    await Reservation.updateMany(
      { listingId: listing._id, status: RESERVATION_STATUSES.ACTIVE },
      { $set: { status: RESERVATION_STATUSES.RELEASED, releasedAt: now } }
    );
    await Offer.updateMany(
      {
        listingId: listing._id,
        status: { $in: [OFFER_STATUSES.PENDING, OFFER_STATUSES.COUNTERED] },
      },
      { $set: { status: OFFER_STATUSES.CANCELLED, respondedAt: now } }
    );
  } else {
    await Listing.updateOne(
      { _id: listing._id, status: LISTING_STATUSES.ACTIVE },
      {
        $set: {
          inventoryStatus:
            updatedListing.reservedQuantity >= updatedListing.inventoryQuantity
              ? INVENTORY_STATUSES.RESERVED
              : INVENTORY_STATUSES.AVAILABLE,
        },
      }
    );
  }

  const completedDeal = await Deal.findOneAndUpdate(
    { _id: completionClaim._id, completionClaimedAt: now, ...statusFilter },
    {
      $set: {
        status: DEAL_STATUSES.COMPLETED,
        completionStatus: DEAL_COMPLETION_STATUSES.COMPLETED,
        completedAt: now,
      },
      $unset: { activeDealKey: 1, completionClaimedAt: 1 },
      $push: {
        history: {
          status: DEAL_STATUSES.COMPLETED,
          actorId: actorUser._id,
          actorRole: isBuyer ? 'BUYER' : 'SELLER',
          note: note || 'Both buyer and seller confirmed deal completion',
        },
      },
    },
    { returnDocument: 'after' }
  );
  if (!completedDeal) throw new ApiError(409, 'Deal state changed during completion');

  await recordAnalyticsEvent({
    sellerId: deal.sellerId,
    listingId: listing._id,
    increments: { soldCount: 1 },
  });

  await Promise.all([
    createNotification({
      userId: deal.buyerId,
      type: NOTIFICATION_TYPES.DEAL_COMPLETED,
      category: 'ORDERS',
      title: `Deal completed: ${listing.title}`,
      body: `Direct deal ${deal.dealNumber} at ₹${deal.finalAgreedPrice.toLocaleString('en-IN')} is now finalized.`,
      link: '/buyer/deals',
      metadata: { dealId: deal._id, listingId: listing._id },
    }),
    createNotification({
      userId: deal.sellerId,
      type: NOTIFICATION_TYPES.DEAL_COMPLETED,
      category: 'ORDERS',
      title: `Deal completed: ${listing.title}`,
      body: `Direct deal ${deal.dealNumber} is completed by both parties and listing updated.`,
      link: '/seller/deals',
      metadata: { dealId: deal._id, listingId: listing._id },
    }),
  ]);

  await emitDealSystemMessage({
    deal: completedDeal,
    actorId: isBuyer ? deal.buyerId : deal.sellerId,
    text: `Direct deal ${deal.dealNumber} confirmed by both buyer & seller at ₹${deal.finalAgreedPrice.toLocaleString('en-IN')}. Deal completed!`,
  });
  emitDealUpdate(completedDeal);
  return completedDeal;
}

// @desc    Allow initiator to cancel a PENDING_CONFIRMATION deal request cleanly before acceptance
// @layer   Service
// @access  Private (Deal Initiator)
// Ye function deal service ke 'cancelDirectDeal' operation se related hai — initiator ko pending direct deal cancel karne deta hai aur dono ko notify karta hai.
export async function cancelDirectDeal(dealId, actorUser, sellerTenantId = null, reason = '') {
  const deal = await Deal.findById(dealId);
  if (!deal) throw new ApiError(404, 'Direct deal not found');

  const { isBuyer, isSeller } = resolveActorSide(deal, actorUser._id, sellerTenantId);
  if (!isBuyer && !isSeller) {
    throw new ApiError(403, 'Not authorized to cancel this direct deal');
  }
  const actorPrincipalId = isBuyer ? deal.buyerId : deal.sellerId;
  if (deal.initiatedBy?.toString() !== actorPrincipalId.toString()) {
    throw new ApiError(403, 'Only the initiator can cancel a pending deal request');
  }
  if (deal.status === DEAL_STATUSES.CANCELLED) return deal;
  if (
    ![DEAL_STATUSES.NEGOTIATING, DEAL_STATUSES.PENDING_CONFIRMATION].includes(deal.status)
  ) {
    throw new ApiError(409, 'Only pending deal requests can be cancelled');
  }
  await assertPendingDealNotExpired(deal);

  const cancellationReason = (reason || '').trim() || `Cancelled by ${isBuyer ? 'buyer' : 'seller'}`;
  const cancelledDeal = await Deal.findOneAndUpdate(
    {
      _id: deal._id,
      status: { $in: [DEAL_STATUSES.NEGOTIATING, DEAL_STATUSES.PENDING_CONFIRMATION] },
      initiatedBy: actorPrincipalId,
    },
    {
      $set: {
        status: DEAL_STATUSES.CANCELLED,
        completionStatus: DEAL_COMPLETION_STATUSES.CANCELLED,
        cancellationReason,
        cancelledAt: new Date(),
        expiresAt: null,
      },
      $unset: { activeDealKey: 1 },
      $push: {
        history: {
          status: DEAL_STATUSES.CANCELLED,
          actorId: actorUser._id,
          actorRole: isBuyer ? 'BUYER' : 'SELLER',
          note: cancellationReason,
        },
      },
    },
    { returnDocument: 'after' }
  );
  if (!cancelledDeal) throw new ApiError(409, 'Deal request is no longer pending');

  const recipientId = isBuyer ? deal.sellerId : deal.buyerId;
  await createNotification({
    userId: recipientId,
    type: NOTIFICATION_TYPES.DEAL_CANCELLED,
    category: 'ORDERS',
    title: `Deal request cancelled (${deal.dealNumber})`,
    body: cancellationReason,
    link: isBuyer ? '/seller/messages' : '/buyer/messages',
    metadata: { dealId: deal._id },
  });

  await emitDealSystemMessage({
    deal: cancelledDeal,
    actorId: actorPrincipalId,
    text: `Deal confirmation request for ₹${deal.finalAgreedPrice.toLocaleString('en-IN')} was cancelled.`,
  });
  emitDealUpdate(cancelledDeal);
  return cancelledDeal;
}
