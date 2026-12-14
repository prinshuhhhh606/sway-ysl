import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { Order, ORDER_STATUSES, PAYMENT_STATUSES } from '../models/Order.js';
import { DELIVERY_METHODS } from '../models/Delivery.js';
import { Deal, DEAL_STATUSES } from '../models/Deal.js';
import { Listing, LISTING_STATUSES, INVENTORY_STATUSES } from '../models/Listing.js';
import { Offer, OFFER_STATUSES } from '../models/Offer.js';
import { Reservation, RESERVATION_STATUSES } from '../models/Reservation.js';
import { SellerCoupon } from '../models/SellerCoupon.js';
import { SELLER_APPROVAL_STATUSES, Seller } from '../models/Seller.js';
import { User } from '../models/User.js';
import { PlatformConfig } from '../models/PlatformConfig.js';
import { Transaction, TRANSACTION_STATUSES, TRANSACTION_TYPES } from '../models/Transaction.js';
import { NOTIFICATION_TYPES } from '../models/Notification.js';
import { JOB_TYPES } from '../models/ScheduledJob.js';
import { ApiError } from '../utils/ApiError.js';
import { env } from '../config/env.js';
import { createNotification } from './notification.service.js';
import { cancelEntityJobs, enqueueScheduledJob } from './jobQueue.service.js';
import { upsertBuyerLead } from './lead.service.js';
import { recordAnalyticsEvent } from './analyticsRecorder.service.js';
import { initiateOrderRefund } from './payment.service.js';
import { emitAdminEvent, emitToUser } from '../socket/index.js';

const ALLOWED_SELLER_TRANSITIONS = {
  [ORDER_STATUSES.AWAITING_DELIVERY_SELECTION]: [ORDER_STATUSES.CANCELLED],
  [ORDER_STATUSES.PENDING_PAYMENT]: [ORDER_STATUSES.CONFIRMED, ORDER_STATUSES.CANCELLED],
  [ORDER_STATUSES.NEW]: [
    ORDER_STATUSES.CONFIRMED,
    ORDER_STATUSES.ACCEPTED,
    ORDER_STATUSES.REJECTED,
    ORDER_STATUSES.CANCELLED,
  ],
  [ORDER_STATUSES.CONFIRMED]: [
    ORDER_STATUSES.PROCESSING,
    ORDER_STATUSES.SHIPPED,
    ORDER_STATUSES.CANCELLED,
  ],
  [ORDER_STATUSES.ACCEPTED]: [
    ORDER_STATUSES.PROCESSING,
    ORDER_STATUSES.SHIPPED,
    ORDER_STATUSES.CANCELLED,
  ],
  [ORDER_STATUSES.PROCESSING]: [
    ORDER_STATUSES.SHIPPED,
    ORDER_STATUSES.OUT_FOR_DELIVERY,
    ORDER_STATUSES.CANCELLED,
  ],
  [ORDER_STATUSES.SHIPPED]: [ORDER_STATUSES.OUT_FOR_DELIVERY, ORDER_STATUSES.DELIVERED],
  [ORDER_STATUSES.OUT_FOR_DELIVERY]: [ORDER_STATUSES.DELIVERED],
  [ORDER_STATUSES.RETURN_REQUESTED]: [ORDER_STATUSES.REFUNDED],
};

// @desc    Mask recipient phone digits keeping only the last 4 visible for order privacy
// @layer   Service Helper
// @access  Internal
// Ye helper order shipping details mein buyer phone number ke starting digits `X` se mask karta hai.
function maskPhone(phone = '') {
  const clean = phone.replace(/\s+/g, '');
  if (!clean) return 'Hidden for privacy';
  if (clean.length <= 4) return 'XXXX';
  return `${'X'.repeat(clean.length - 4)}${clean.slice(-4)}`;
}

// @desc    Fetch dynamic platform commission rate from GLOBAL PlatformConfig or fallback env default
// @layer   Service Helper
// @access  Internal
// Ye helper GLOBAL settings se active commissionRate fetch karta hai online order platform fee nikalne ke liye.
async function getCommissionRate() {
  const config = await PlatformConfig.findOne({ key: 'GLOBAL' }).select('commissionRate');
  return config?.commissionRate ?? env.defaultCommissionRate ?? 0.02;
}

// @desc    Enforce strict Razorpay, UPI/Card/NetBanking preference, and 6-digit PIN delivery validation for Buy Now checkout
// @layer   Service Validation Helper
// @access  Internal
// Ye helper online Buy Now checkout par Razorpay method, payment mode aur poora shipping address + 6-digit PIN validate karta hai.
function validateOnlineCheckoutPayload(payload) {
  if (!payload.onlineCheckoutFlow) return;

  if (payload.paymentMethod !== 'RAZORPAY') {
    throw new ApiError(400, 'Online checkout requires Razorpay');
  }

  if (!['UPI', 'DEBIT_CARD', 'CREDIT_CARD', 'NET_BANKING'].includes(payload.paymentPreference)) {
    throw new ApiError(400, 'Select a supported online payment method');
  }

  const requiredFields = ['fullName', 'line1', 'city', 'state', 'pincode', 'phone'];
  if (requiredFields.some((field) => !String(payload[field] || '').trim())) {
    throw new ApiError(400, 'Complete all required delivery address fields');
  }

  if (
    String(payload.fullName).trim().length < 2 ||
    String(payload.line1).trim().length < 4 ||
    String(payload.pincode).trim().length > 12 ||
    !/^[0-9]{6}$/.test(String(payload.pincode).trim())
  ) {
    throw new ApiError(400, 'Enter a valid recipient name, address, and 6-digit PIN code');
  }

  const phoneDigits = String(payload.phone).replace(/\D/g, '');
  if (phoneDigits.length < 10 || phoneDigits.length > 15) {
    throw new ApiError(400, 'Enter a valid mobile number');
  }
}

// @desc    Create an online checkout Order with idempotency, coupon/inventory locking, price snapshot & compensating rollback
// @layer   Service
// @access  Private (Buyer)
// Ye function order service ke 'createOrderForListing' operation se related hai — duplicate order rokkar server-side accepted offer/listing price lock karta hai, atomic stock decrement aur compensating rollback handle karta hai.
export async function createOrderForListing(buyerUser, listingId, payload, requestMeta = {}) {
  const idempotencyKey = String(
    payload.idempotencyKey || requestMeta.idempotencyKey || ''
  ).trim();
  if (idempotencyKey) {
    const existingDuplicate = await Order.findOne({
      buyerId: buyerUser._id,
      listingId,
      idempotencyKey,
      status: { $ne: ORDER_STATUSES.CANCELLED },
    });
    if (existingDuplicate) {
      return existingDuplicate;
    }
  }

  const listing = await Listing.findById(listingId);
  if (!listing) throw new ApiError(404, 'Listing not found');
  const matchingReservation = await Reservation.findOne({
    listingId: listing._id,
    buyerId: buyerUser._id,
    status: RESERVATION_STATUSES.ACTIVE,
  });
  if (![LISTING_STATUSES.ACTIVE, LISTING_STATUSES.RESERVED].includes(listing.status)) {
    throw new ApiError(400, 'This listing is not available for purchase');
  }
  if (listing.status === LISTING_STATUSES.RESERVED && !matchingReservation) {
    throw new ApiError(409, 'This listing is reserved for another buyer');
  }
  if (listing.expiresAt && listing.expiresAt <= new Date()) {
    throw new ApiError(400, 'This listing has expired');
  }
  if (!listing.checkoutEnabled) {
    throw new ApiError(
      400,
      'Online checkout is disabled for this listing. Please send an enquiry instead.'
    );
  }
  if (listing.sellerId.toString() === buyerUser._id.toString()) {
    throw new ApiError(400, 'You cannot order your own listing');
  }
  validateOnlineCheckoutPayload(payload);

  const completedDeal = await Deal.findOne({
    listingId: listing._id,
    completionStatus: DEAL_STATUSES.COMPLETED,
  });
  if (completedDeal && (listing.inventoryQuantity ?? 1) <= 1) {
    throw new ApiError(409, 'This item has already been sold via direct deal');
  }

  const sellerProfile = await Seller.findOne({ userId: listing.sellerId }).select(
    'approvalStatus suspensionStatus isActive displayName businessName'
  );
  if (
    !sellerProfile ||
    sellerProfile.isActive === false ||
    sellerProfile.suspensionStatus === 'SUSPENDED' ||
    sellerProfile.approvalStatus !== SELLER_APPROVAL_STATUSES.APPROVED
  ) {
    throw new ApiError(400, 'This seller is not currently active or approved to receive orders');
  }

  const sellerUserDoc = await User.findById(listing.sellerId).select('name');
  const quantity = Math.max(1, Number(payload.quantity) || 1);
  // Never trust client-submitted agreedPrice; resolve accepted offer price directly from DB
  let unitPrice = listing.price;
  const acceptedOffer = payload.offerId
    ? await Offer.findOne({
        _id: payload.offerId,
        listingId: listing._id,
        buyerId: buyerUser._id,
        status: OFFER_STATUSES.ACCEPTED,
      })
    : matchingReservation?.offerId
      ? await Offer.findOne({
          _id: matchingReservation.offerId,
          listingId: listing._id,
          buyerId: buyerUser._id,
          status: OFFER_STATUSES.ACCEPTED,
        })
      : await Offer.findOne({
          listingId: listing._id,
          buyerId: buyerUser._id,
          status: OFFER_STATUSES.ACCEPTED,
        }).sort({ updatedAt: -1 });
  if (acceptedOffer) {
    unitPrice = acceptedOffer.counterPrice || acceptedOffer.offeredPrice;
  }

  let itemPrice = Math.round(unitPrice * quantity);

  // Atomically validate and increment coupon usage to prevent race conditions
  let appliedCouponId = null;
  let appliedCouponCode = '';
  let discountAmount = 0;
  if (payload.couponCode && payload.couponCode.trim()) {
    const now = new Date();
    const coupon = await SellerCoupon.findOne({
      sellerId: listing.sellerId,
      code: payload.couponCode.trim().toUpperCase(),
      isActive: true,
    });
    if (!coupon || coupon.expiresAt < now || coupon.usedCount >= coupon.maxUses) {
      throw new ApiError(400, 'Invalid or expired coupon code');
    }
    if (
      coupon.listingIds?.length &&
      !coupon.listingIds.some((id) => id.toString() === listing._id.toString())
    ) {
      throw new ApiError(400, 'Coupon is not valid for this listing');
    }
    if (itemPrice < (coupon.minOrderAmount || 0)) {
      throw new ApiError(
        400,
        `Minimum order of ₹${coupon.minOrderAmount} required for this coupon`
      );
    }

    const claimedCoupon = await SellerCoupon.findOneAndUpdate(
      {
        _id: coupon._id,
        isActive: true,
        expiresAt: { $gt: now },
        $expr: { $lt: ['$usedCount', '$maxUses'] },
      },
      { $inc: { usedCount: 1 } },
      { returnDocument: 'after' }
    );
    if (!claimedCoupon) {
      throw new ApiError(400, 'Coupon usage limit exceeded or expired');
    }

    appliedCouponId = claimedCoupon._id;
    discountAmount =
      claimedCoupon.discountType === 'PERCENT'
        ? Math.round((itemPrice * claimedCoupon.discountValue) / 100)
        : Math.round(claimedCoupon.discountValue);
    if (claimedCoupon.maxDiscountAmount) {
      discountAmount = Math.min(discountAmount, claimedCoupon.maxDiscountAmount);
    }
    discountAmount = Math.min(discountAmount, Math.max(0, itemPrice - 1));
    itemPrice = Math.max(1, itemPrice - discountAmount);
    appliedCouponCode = claimedCoupon.code;
  }

  // Atomically claim reservation (if present) and decrement inventory safely against concurrent buyers
  let claimedReservation = null;
  let updatedListing = null;
  try {
    if (matchingReservation) {
      if (matchingReservation.quantity < quantity) {
        throw new ApiError(409, 'Requested quantity exceeds your reserved quantity');
      }
      claimedReservation = await Reservation.findOneAndUpdate(
        { _id: matchingReservation._id, status: RESERVATION_STATUSES.ACTIVE },
        { $set: { status: RESERVATION_STATUSES.CONVERTED_TO_ORDER } },
        { returnDocument: 'after' }
      );
      if (!claimedReservation) {
        throw new ApiError(409, 'Reservation is no longer active');
      }
      updatedListing = await Listing.findOneAndUpdate(
        {
          _id: listing._id,
          status: { $in: [LISTING_STATUSES.ACTIVE, LISTING_STATUSES.RESERVED] },
          inventoryQuantity: { $gte: quantity },
        },
        {
          $inc: {
            inventoryQuantity: -quantity,
            reservedQuantity: -claimedReservation.quantity,
          },
        },
        { returnDocument: 'after' }
      );
      if (updatedListing && updatedListing.reservedQuantity < 0) {
        updatedListing.reservedQuantity = 0;
        await updatedListing.save();
      }
    } else {
      updatedListing = await Listing.findOneAndUpdate(
        {
          _id: listing._id,
          status: LISTING_STATUSES.ACTIVE,
          $expr: {
            $gte: [
              { $subtract: [{ $ifNull: ['$inventoryQuantity', 1] }, { $ifNull: ['$reservedQuantity', 0] }] },
              quantity,
            ],
          },
        },
        { $inc: { inventoryQuantity: -quantity } },
        { returnDocument: 'after' }
      );
    }

    if (!updatedListing) {
      throw new ApiError(409, 'Requested quantity exceeds available listing inventory');
    }

    if (updatedListing.inventoryQuantity <= 0) {
      updatedListing.inventoryStatus = INVENTORY_STATUSES.OUT_OF_STOCK;
      await updatedListing.save();
    } else if (updatedListing.reservedQuantity < updatedListing.inventoryQuantity) {
      updatedListing.inventoryStatus = INVENTORY_STATUSES.AVAILABLE;
      await updatedListing.save();
    }

    const deliveryMode = ['STANDARD_COURIER', 'EXPRESS', 'LOCAL_PICKUP'].includes(payload.deliveryMode)
      ? payload.deliveryMode
      : 'LOCAL_PICKUP';
    const deliveryCharges =
      deliveryMode === 'EXPRESS'
        ? 149
        : deliveryMode === 'STANDARD_COURIER'
          ? itemPrice >= 2000
            ? 0
            : 99
          : 0;
    const taxAmount = payload.includePlatformFeeBreakdown ? Math.round(itemPrice * 0.01) : 0;

    const commissionRate = await getCommissionRate();
    const platformFee = Math.round(itemPrice * commissionRate);
    const totalAmount = itemPrice + deliveryCharges + taxAmount;
    const netSellerAmount = Math.max(0, itemPrice - platformFee);

    const orderNumber = `ORD-${Date.now().toString().slice(-6)}-${crypto
      .randomBytes(2)
      .toString('hex')
      .toUpperCase()}`;

    const isPendingOnlineFlow = Boolean(
      payload.onlineCheckoutFlow && payload.paymentMethod === 'RAZORPAY'
    );
    const initialStatus = isPendingOnlineFlow ? ORDER_STATUSES.PENDING_PAYMENT : ORDER_STATUSES.NEW;
    const paymentExpiresAt = isPendingOnlineFlow ? new Date(Date.now() + 30 * 60 * 1000) : null;
    const coverImg =
      listing.images?.find((im) => im.isCover)?.url || listing.images?.[0]?.url || '';

    // All new orders start with PENDING payment until verified payment or confirmed handover
    const order = await Order.create({
      orderNumber,
      listingId: listing._id,
      sellerId: listing.sellerId,
      buyerId: buyerUser._id,
      offerId: acceptedOffer?._id || null,
      productSnapshot: {
        title: listing.title,
        price: unitPrice,
        originalPrice: listing.originalPrice || listing.price,
        image: coverImg,
        condition: listing.condition || 'Good',
        category: listing.category || '',
        sellerName: sellerProfile.businessName || sellerProfile.displayName || sellerUserDoc?.name || 'SWAYYSL Seller',
        locationCity: listing.location?.city || '',
      },
      quantity,
      itemPrice,
      discountAmount,
      deliveryCharges,
      taxAmount,
      platformFee,
      totalAmount,
      deliveryMode,
      status: initialStatus,
      paymentStatus: PAYMENT_STATUSES.PENDING,
      paymentMethod: payload.paymentMethod || 'COD',
      paymentPreference: payload.paymentPreference || '',
      idempotencyKey,
      paymentExpiresAt,
      shippingAddress: {
        fullName: payload.fullName || buyerUser.name,
        line1: payload.line1 || 'Local Pickup / Address Confirmed',
        city: payload.city || buyerUser.location?.city || listing.location?.city || '',
        state: payload.state || buyerUser.location?.state || listing.location?.state || '',
        pincode: payload.pincode || buyerUser.location?.pincode || listing.location?.pincode || '',
        maskedPhone: maskPhone(payload.phone || buyerUser.phone || ''),
      },
      statusHistory: [
        {
          status: initialStatus,
          note: appliedCouponCode
            ? `Order placed with coupon ${appliedCouponCode} (-₹${discountAmount})`
            : isPendingOnlineFlow
              ? 'Pending online Razorpay checkout confirmation'
              : 'Order placed by buyer (awaiting payment / confirmation)',
          actorId: buyerUser._id,
          updatedAt: new Date(),
        },
      ],
    });

    if (paymentExpiresAt) {
      await enqueueScheduledJob({
        jobType: JOB_TYPES.EXPIRE_UNPAID_ORDER,
        entityType: 'Order',
        entityId: order._id,
        runAt: paymentExpiresAt,
      });
    }

    await Transaction.create({
      sellerId: listing.sellerId,
      orderId: order._id,
      type: TRANSACTION_TYPES.ORDER_PAYMENT,
      grossAmount: totalAmount,
      platformFee,
      netAmount: netSellerAmount,
      status: TRANSACTION_STATUSES.PENDING,
      provider: payload.paymentMethod === 'RAZORPAY' ? 'RAZORPAY' : 'PLATFORM',
      reference: orderNumber,
      metadata: {
        listingTitle: listing.title,
        couponId: appliedCouponId ? appliedCouponId.toString() : '',
        couponCode: appliedCouponCode,
        discountAmount,
        deliveryCharges,
        taxAmount,
        paymentMethod: payload.paymentMethod || 'COD',
        paymentPreference: payload.paymentPreference || '',
      },
    });

    await upsertBuyerLead({
      sellerId: listing.sellerId,
      buyerId: buyerUser._id,
      listingId: listing._id,
      source: 'ORDER',
      status: 'CONVERTED',
      priority: 'HIGH',
    });

    await recordAnalyticsEvent({
      sellerId: listing.sellerId,
      listingId: listing._id,
      increments: { ordersCount: 1 },
    });

    await createNotification({
      userId: listing.sellerId,
      type: NOTIFICATION_TYPES.NEW_ORDER,
      title: `New order ${orderNumber}`,
      body: `${buyerUser.name} placed an order for "${listing.title}" (₹${totalAmount.toLocaleString('en-IN')}).`,
      link: '/seller/orders',
      metadata: { orderId: order._id, listingId: listing._id },
    });
    emitAdminEvent('NEW_ORDER', { orderId: order._id, orderNumber, totalAmount });

    return order;
  } catch (err) {
    // Compensating rollback for coupon and inventory if order persistence fails
    if (appliedCouponId) {
      await SellerCoupon.updateOne({ _id: appliedCouponId }, { $inc: { usedCount: -1 } }).catch(() => {});
    }
    if (claimedReservation) {
      await Reservation.updateOne(
        { _id: claimedReservation._id },
        { $set: { status: RESERVATION_STATUSES.ACTIVE } }
      ).catch(() => {});
      if (updatedListing) {
        await Listing.updateOne(
          { _id: listing._id },
          {
            $inc: { inventoryQuantity: quantity, reservedQuantity: claimedReservation.quantity },
            $set: { inventoryStatus: INVENTORY_STATUSES.RESERVED },
          }
        ).catch(() => {});
      }
    } else if (updatedListing) {
      await Listing.updateOne(
        { _id: listing._id },
        { $inc: { inventoryQuantity: quantity }, $set: { inventoryStatus: INVENTORY_STATUSES.AVAILABLE } }
      ).catch(() => {});
    }
    throw err;
  }
}

// @desc    Create or idempotently reuse Razorpay payment order for a pending online Order
// @layer   Service
// @access  Private (Order Buyer)
// Ye function order service ke 'initializeOrderPayment' operation se related hai — Razorpay Orders API se gateway order ID banata hai aur pending payment ko idempotently reuse karta hai.
export async function initializeOrderPayment(orderId, buyerId) {
  const order = await Order.findById(orderId);
  if (!order) throw new ApiError(404, 'Order not found');
  if (order.buyerId.toString() !== buyerId.toString()) {
    throw new ApiError(403, 'Not authorized to pay for this order');
  }
  if (order.paymentStatus === PAYMENT_STATUSES.PAID) {
    return { alreadyPaid: true, order };
  }
  if ([ORDER_STATUSES.CANCELLED, ORDER_STATUSES.REJECTED, ORDER_STATUSES.REFUNDED].includes(order.status)) {
    throw new ApiError(400, 'Cannot initiate payment for closed or cancelled order');
  }

  const existingPaymentTx = await Transaction.findOne({
    orderId: order._id,
    type: TRANSACTION_TYPES.ORDER_PAYMENT,
  });

  const razorpayConfigured = Boolean(env.razorpayKeyId && env.razorpayKeySecret);
  if (!razorpayConfigured) {
    return {
      razorpayConfigured: false,
      mode: 'UNCONFIGURED',
      message: 'Razorpay credentials (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET) are not configured on backend.',
      orderId: order._id,
      orderNumber: order.orderNumber,
      amount: order.totalAmount,
      currency: 'INR',
    };
  }

  if (existingPaymentTx?.providerOrderId) {
    return {
      razorpayConfigured: true,
      mode: 'RAZORPAY',
      razorpayKeyId: env.razorpayKeyId,
      providerOrderId: existingPaymentTx.providerOrderId,
      amount: order.totalAmount,
      currency: 'INR',
      orderId: order._id,
      orderNumber: order.orderNumber,
      idempotent: true,
    };
  }

  const authToken = Buffer.from(`${env.razorpayKeyId}:${env.razorpayKeySecret}`).toString('base64');
  const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${authToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      amount: Math.round(order.totalAmount * 100),
      currency: 'INR',
      receipt: order.orderNumber,
    }),
  });
  if (!rzpRes.ok) {
    throw new ApiError(502, 'Failed to initialize Razorpay order');
  }
  const rzpData = await rzpRes.json();

  await Transaction.updateOne(
    { orderId: order._id, type: TRANSACTION_TYPES.ORDER_PAYMENT },
    { $set: { provider: 'RAZORPAY', providerOrderId: rzpData.id } }
  );

  return {
    razorpayConfigured: true,
    mode: 'RAZORPAY',
    razorpayKeyId: env.razorpayKeyId,
    providerOrderId: rzpData.id,
    amount: order.totalAmount,
    currency: 'INR',
    orderId: order._id,
    orderNumber: order.orderNumber,
  };
}

// @desc    Verify Razorpay HMAC payment signature on server, confirm Order atomically & mark 0-stock listing SOLD
// @layer   Service
// @access  Private (Order Buyer)
// Ye function order service ke 'verifyOrderPaymentSignature' operation se related hai — HMAC signature verify karke payment PAID, order CONFIRMED aur listing SOLD mark karta hai.
export async function verifyOrderPaymentSignature(orderId, buyerId, payload) {
  const { razorpayOrderId, razorpayPaymentId, razorpaySignature } = payload;
  if (!env.razorpayKeyId || !env.razorpayKeySecret) {
    throw new ApiError(400, 'Razorpay credentials are not configured on backend');
  }
  if (!razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
    throw new ApiError(400, 'Razorpay payment verification parameters are required');
  }

  const order = await Order.findById(orderId);
  if (!order) throw new ApiError(404, 'Order not found');
  if (order.buyerId.toString() !== buyerId.toString()) {
    throw new ApiError(403, 'Not authorized to verify this order payment');
  }
  if (order.paymentStatus === PAYMENT_STATUSES.PAID) {
    return { alreadyVerified: true, order };
  }
  if ([ORDER_STATUSES.CANCELLED, ORDER_STATUSES.REJECTED, ORDER_STATUSES.REFUNDED].includes(order.status)) {
    throw new ApiError(400, 'Cannot verify payment for closed or cancelled order');
  }

  const tx = await Transaction.findOne({ orderId: order._id, type: TRANSACTION_TYPES.ORDER_PAYMENT });
  if (tx?.providerOrderId && tx.providerOrderId !== razorpayOrderId) {
    throw new ApiError(400, 'Razorpay order ID mismatch');
  }

  const expected = crypto
    .createHmac('sha256', env.razorpayKeySecret)
    .update(`${razorpayOrderId}|${razorpayPaymentId}`)
    .digest('hex');
  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(razorpaySignature, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    throw new ApiError(400, 'Payment signature verification failed');
  }

  const nextStatus =
    order.status === ORDER_STATUSES.PENDING_PAYMENT ? ORDER_STATUSES.CONFIRMED : order.status;

  const updatedOrder = await Order.findOneAndUpdate(
    {
      _id: order._id,
      buyerId,
      paymentStatus: { $ne: PAYMENT_STATUSES.PAID },
      status: { $nin: [ORDER_STATUSES.CANCELLED, ORDER_STATUSES.REJECTED, ORDER_STATUSES.REFUNDED] },
    },
    {
      $set: {
        paymentStatus: PAYMENT_STATUSES.PAID,
        paymentMethod: 'RAZORPAY',
        paymentReference: razorpayPaymentId,
        status: nextStatus,
        paymentExpiresAt: null,
      },
      $push: {
        statusHistory: {
          status: nextStatus,
          note: `Online payment verified (${razorpayPaymentId})`,
          actorId: buyerId,
          updatedAt: new Date(),
        },
      },
    },
    { returnDocument: 'after' }
  );

  if (!updatedOrder) {
    const latest = await Order.findById(order._id);
    if (latest?.paymentStatus === PAYMENT_STATUSES.PAID) {
      return { alreadyVerified: true, order: latest };
    }
    throw new ApiError(409, 'Order state changed before payment confirmation could finish');
  }

  await cancelEntityJobs(order._id, [JOB_TYPES.EXPIRE_UNPAID_ORDER]);

  await Transaction.updateOne(
    { orderId: order._id, type: TRANSACTION_TYPES.ORDER_PAYMENT },
    {
      $set: {
        provider: 'RAZORPAY',
        providerOrderId: razorpayOrderId,
        providerPaymentId: razorpayPaymentId,
        verifiedSignature: true,
        status: TRANSACTION_STATUSES.COMPLETED,
      },
    }
  );

  // If listing remaining stock hits 0, finalize SOLD cleanly on single-item purchase
  const soldListing = await Listing.findOneAndUpdate(
    {
      _id: order.listingId,
      inventoryQuantity: { $lte: 0 },
      status: { $in: [LISTING_STATUSES.ACTIVE, LISTING_STATUSES.RESERVED] },
    },
    {
      $set: { status: LISTING_STATUSES.SOLD, inventoryStatus: INVENTORY_STATUSES.SOLD, soldAt: new Date() },
      $push: {
        statusHistory: {
          status: LISTING_STATUSES.SOLD,
          actorRole: 'SYSTEM',
          reason: 'Final inventory unit was purchased',
        },
      },
    },
    { returnDocument: 'after' }
  );
  if (soldListing) {
    await cancelEntityJobs(soldListing._id, [JOB_TYPES.EXPIRE_LISTING, JOB_TYPES.EXPIRY_REMINDER]);
  }

  await Promise.all([
    createNotification({
      userId: order.sellerId,
      type: NOTIFICATION_TYPES.PAYMENT_RECEIVED,
      category: 'PAYMENTS',
      title: `Payment verified for ${order.orderNumber}`,
      body: `Buyer completed verified Razorpay payment of ₹${order.totalAmount.toLocaleString('en-IN')}.`,
      link: '/seller/orders',
      metadata: { orderId: order._id },
    }),
    createNotification({
      userId: order.buyerId,
      type: NOTIFICATION_TYPES.ORDER_CONFIRMED,
      category: 'ORDERS',
      title: `Order confirmed: ${order.orderNumber}`,
      body: `Your online payment of ₹${order.totalAmount.toLocaleString('en-IN')} succeeded.`,
      link: '/buyer/orders',
      metadata: { orderId: order._id },
    }),
  ]);

  emitToUser(order.sellerId, 'order:updated', { orderId: order._id, status: updatedOrder.status });
  emitToUser(order.buyerId, 'order:updated', { orderId: order._id, status: updatedOrder.status });

  return { verified: true, order: updatedOrder };
}

// @desc    Handle failed or cancelled online checkout payment and atomically release reserved inventory/coupon
// @layer   Service
// @access  Private (Order Buyer)
// Ye function order service ke 'failOrderPayment' operation se related hai — payment failed mark karke locked stock aur coupon count buyer fail hone par turant restore karta hai.
export async function failOrderPayment(orderId, buyerId, payload = {}) {
  const order = await Order.findById(orderId);
  if (!order) throw new ApiError(404, 'Order not found');
  if (order.buyerId.toString() !== buyerId.toString()) {
    throw new ApiError(403, 'Not authorized to update this order payment');
  }
  if (order.paymentStatus === PAYMENT_STATUSES.PAID) {
    throw new ApiError(400, 'Paid order cannot be marked failed');
  }
  if (order.status === ORDER_STATUSES.CANCELLED && order.paymentStatus === PAYMENT_STATUSES.FAILED) {
    return { alreadyFailed: true, order };
  }

  const reason = (payload.reason || 'Payment failed or cancelled by buyer during checkout').trim();
  const updatedOrder = await Order.findOneAndUpdate(
    {
      _id: order._id,
      buyerId,
      paymentStatus: { $in: [PAYMENT_STATUSES.PENDING, PAYMENT_STATUSES.FAILED] },
      status: { $ne: ORDER_STATUSES.CANCELLED },
    },
    {
      $set: {
        paymentStatus: PAYMENT_STATUSES.FAILED,
        status: ORDER_STATUSES.CANCELLED,
        cancellationReason: reason,
        paymentExpiresAt: null,
      },
      $push: {
        statusHistory: {
          status: ORDER_STATUSES.CANCELLED,
          note: reason,
          actorId: buyerId,
          updatedAt: new Date(),
        },
      },
    },
    { returnDocument: 'after' }
  );

  if (!updatedOrder) {
    return { alreadyFailed: true, order: await Order.findById(order._id) };
  }

  await cancelEntityJobs(order._id, [JOB_TYPES.EXPIRE_UNPAID_ORDER]);

  const tx = await Transaction.findOneAndUpdate(
    { orderId: order._id, type: TRANSACTION_TYPES.ORDER_PAYMENT },
    {
      $set: {
        status: TRANSACTION_STATUSES.FAILED,
        providerPaymentId: payload.razorpayPaymentId || '',
      },
    },
    { returnDocument: 'after' }
  );

  if (tx?.metadata?.couponId && mongoose.Types.ObjectId.isValid(tx.metadata.couponId)) {
    await SellerCoupon.updateOne(
      { _id: tx.metadata.couponId, usedCount: { $gt: 0 } },
      { $inc: { usedCount: -1 } }
    );
  }

  await Listing.findByIdAndUpdate(order.listingId, {
    $inc: { inventoryQuantity: order.quantity || 1 },
    $set: { status: LISTING_STATUSES.ACTIVE, inventoryStatus: INVENTORY_STATUSES.AVAILABLE },
  });

  await createNotification({
    userId: order.buyerId,
    type: NOTIFICATION_TYPES.PAYMENT_FAILED,
    category: 'PAYMENTS',
    title: `Payment unsuccessful for ${order.orderNumber}`,
    body: `${reason}. Item availability has been released so you can retry anytime.`,
    link: '/buyer/orders',
    metadata: { orderId: order._id },
  });

  return { failed: true, order: updatedOrder };
}

// @desc    List orders received by seller tenant with per-status breakdown counts
// @layer   Service
// @access  Private (Approved Seller / MANAGE_ORDERS Staff)
// Ye function order service ke 'listSellerOrders' operation se related hai — seller ko aaye orders aur har status ka count aggregate karke deta hai.
export async function listSellerOrders(sellerId, query = {}) {
  const { status = 'ALL' } = query;
  const filter = { sellerId };
  if (status !== 'ALL' && Object.values(ORDER_STATUSES).includes(status)) {
    filter.status = status;
  }

  const [items, grouped] = await Promise.all([
    Order.find(filter)
      .sort({ createdAt: -1 })
      .populate('listingId', 'title price images category sku branchName location.city')
      .populate('buyerId', 'name location.city'),
    Order.aggregate([
      { $match: { sellerId: new mongoose.Types.ObjectId(sellerId) } },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]),
  ]);

  const counts = { ALL: 0 };
  for (const st of Object.values(ORDER_STATUSES)) counts[st] = 0;
  for (const row of grouped) {
    counts[row._id] = row.count;
    counts.ALL += row.count;
  }

  return { items, counts };
}

// @desc    Fetch chronological purchase history belonging to a buyer
// @layer   Service
// @access  Private (Buyer)
// Ye function order service ke 'listBuyerOrders' operation se related hai — customer ke saare placed online orders listing aur seller details ke saath laata hai.
export async function listBuyerOrders(buyerId) {
  return Order.find({ buyerId })
    .sort({ createdAt: -1 })
    .populate('listingId', 'title price images category')
    .populate('sellerId', 'name location.city');
}

// @desc    Load full order details strictly for buyer, seller tenant, or Admin/SuperAdmin
// @layer   Service
// @access  Private (Buyer / Seller / Admin / Super Admin)
// Ye function order service ke 'getOrderById' operation se related hai — participant ownership ya Admin role verify karke order detail deta hai.
export async function getOrderById(orderId, userId, userRole, sellerTenantId = null) {
  const order = await Order.findById(orderId)
    .populate('listingId', 'title brand model sku price images category location')
    .populate('buyerId', 'name location.city')
    .populate('sellerId', 'name location.city');

  if (!order) throw new ApiError(404, 'Order not found');
  const isOwner =
    order.sellerId._id.toString() === userId.toString() ||
    order.buyerId._id.toString() === userId.toString() ||
    (sellerTenantId && order.sellerId._id.toString() === sellerTenantId.toString());
  const isAdmin = ['ADMIN', 'SUPER_ADMIN'].includes(userRole);

  if (!isOwner && !isAdmin) {
    throw new ApiError(403, 'You do not have permission to view this order');
  }
  return order;
}

// @desc    Transition seller order status via strict state machine, attach courier tracking & settle earnings on delivery
// @layer   Service
// @access  Private (Approved Seller / MANAGE_ORDERS Staff)
// Ye function order service ke 'updateOrderStatusBySeller' operation se related hai — state transitions enforce karke tracking details add karta hai aur DELIVERED par seller earnings settle karta hai.
export async function updateOrderStatusBySeller(orderId, sellerId, payload, actorId = null) {
  const order = await Order.findById(orderId).populate('listingId', 'title');
  if (!order) throw new ApiError(404, 'Order not found');
  if (order.sellerId.toString() !== sellerId.toString()) {
    throw new ApiError(403, 'You do not have permission to update this order');
  }

  const nextStatus = payload.status;
  const allowedNext = ALLOWED_SELLER_TRANSITIONS[order.status] || [];
  if (!allowedNext.includes(nextStatus)) {
    throw new ApiError(400, `Cannot transition order from ${order.status} to ${nextStatus}`);
  }

  if (nextStatus === ORDER_STATUSES.REJECTED && !payload.reason?.trim()) {
    throw new ApiError(400, 'Please provide a rejection reason');
  }

  order.status = nextStatus;
  if (nextStatus === ORDER_STATUSES.REJECTED) {
    order.rejectionReason = payload.reason.trim();
  }
  if (nextStatus === ORDER_STATUSES.CANCELLED) {
    order.cancellationReason = payload.reason?.trim() || 'Cancelled by seller';
  }
  if (nextStatus === ORDER_STATUSES.SHIPPED) {
    order.tracking = {
      carrier: payload.carrier || order.tracking?.carrier || 'SWAYYSL Partner Courier',
      trackingNumber:
        payload.trackingNumber ||
        order.tracking?.trackingNumber ||
        `TRK${Date.now().toString().slice(-7)}`,
      trackingUrl: payload.trackingUrl || order.tracking?.trackingUrl || '',
      shippedAt: new Date(),
      deliveredAt: null,
    };
  }
  if (nextStatus === ORDER_STATUSES.DELIVERED) {
    order.paymentStatus = PAYMENT_STATUSES.PAID;
    order.tracking = {
      ...(order.tracking?.toObject?.() || order.tracking || {}),
      deliveredAt: new Date(),
    };
    await Transaction.updateOne(
      { orderId: order._id, type: TRANSACTION_TYPES.ORDER_PAYMENT },
      { $set: { status: TRANSACTION_STATUSES.COMPLETED } }
    );
    await recordAnalyticsEvent({
      sellerId: order.sellerId,
      listingId: order.listingId?._id,
      increments: { revenue: Math.max(0, order.itemPrice - order.platformFee) },
    });
    await createNotification({
      userId: order.sellerId,
      type: NOTIFICATION_TYPES.PAYMENT_RECEIVED,
      title: `Payment settled for ${order.orderNumber}`,
      body: `₹${(order.itemPrice - order.platformFee).toLocaleString('en-IN')} added to your completed earnings.`,
      link: '/seller/payments',
      metadata: { orderId: order._id },
    });
  }

  if (
    nextStatus === ORDER_STATUSES.REFUNDED ||
    nextStatus === ORDER_STATUSES.REJECTED ||
    nextStatus === ORDER_STATUSES.CANCELLED
  ) {
    if (order.paymentStatus === PAYMENT_STATUSES.PAID) {
      order.paymentStatus = PAYMENT_STATUSES.REFUNDED;
      await Transaction.updateOne(
        { orderId: order._id, type: TRANSACTION_TYPES.ORDER_PAYMENT },
        { $set: { status: TRANSACTION_STATUSES.REFUNDED } }
      );
      const existingRef = await Transaction.findOne({ orderId: order._id, type: TRANSACTION_TYPES.REFUND });
      if (!existingRef) {
        await Transaction.create({
          sellerId: order.sellerId,
          orderId: order._id,
          type: TRANSACTION_TYPES.REFUND,
          grossAmount: order.totalAmount,
          platformFee: 0,
          netAmount: -order.totalAmount,
          status: TRANSACTION_STATUSES.COMPLETED,
          provider: 'PLATFORM',
          reference: `REF-${order.orderNumber}`,
          metadata: { reason: payload.reason || nextStatus },
        });
      }
    } else {
      await Transaction.updateOne(
        { orderId: order._id, type: TRANSACTION_TYPES.ORDER_PAYMENT },
        { $set: { status: TRANSACTION_STATUSES.FAILED } }
      );
    }

    if ([ORDER_STATUSES.REJECTED, ORDER_STATUSES.CANCELLED].includes(nextStatus)) {
      await Listing.findByIdAndUpdate(order.listingId?._id || order.listingId, {
        $inc: { inventoryQuantity: order.quantity || 1 },
        $set: { inventoryStatus: INVENTORY_STATUSES.AVAILABLE },
      });
    }
  }

  order.statusHistory.push({
    status: nextStatus,
    note: payload.reason || `Updated to ${nextStatus}`,
    actorId: actorId || sellerId,
    updatedAt: new Date(),
  });
  await order.save();

  await createNotification({
    userId: order.buyerId,
    type: NOTIFICATION_TYPES.NEW_ORDER,
    title: `Order ${order.orderNumber}: ${nextStatus}`,
    body: `Your order for "${order.listingId?.title || 'item'}" is now ${nextStatus}.`,
    link: '/buyer',
    metadata: { orderId: order._id },
  });

  return order;
}

// @desc    Submit buyer return request on delivered order and log status history entry
// @layer   Service
// @access  Private (Order Buyer)
// Ye function order service ke 'requestOrderReturn' operation se related hai — DELIVERED order par return reason ke saath RETURN_REQUESTED state lagata hai.
export async function requestOrderReturn(orderId, buyerId, reason) {
  const order = await Order.findById(orderId);
  if (!order) throw new ApiError(404, 'Order not found');
  if (order.buyerId.toString() !== buyerId.toString()) {
    throw new ApiError(403, 'Not authorized');
  }
  if (order.status !== ORDER_STATUSES.DELIVERED) {
    throw new ApiError(400, 'Return can only be requested for delivered orders');
  }
  order.status = ORDER_STATUSES.RETURN_REQUESTED;
  order.returnReason = reason || 'Buyer requested return';
  order.statusHistory.push({
    status: ORDER_STATUSES.RETURN_REQUESTED,
    note: order.returnReason,
    actorId: buyerId,
    updatedAt: new Date(),
  });
  await order.save();
  return order;
}

// @desc    Cancel unshipped buyer order, record refund/failed ledger adjustment & restore listing stock
// @layer   Service
// @access  Private (Order Buyer)
// Ye function order service ke 'cancelOrderByBuyer' operation se related hai — shipping se pehle order cancel karke inventory restore aur refund entry banata hai.
export async function cancelOrderByBuyer(orderId, buyerId, reason) {
  const order = await Order.findById(orderId);
  if (!order) throw new ApiError(404, 'Order not found');
  if (order.buyerId.toString() !== buyerId.toString()) {
    throw new ApiError(403, 'Not authorized');
  }
  if (![
    ORDER_STATUSES.AWAITING_DELIVERY_SELECTION,
    ORDER_STATUSES.PENDING_PAYMENT,
    ORDER_STATUSES.NEW,
    ORDER_STATUSES.CONFIRMED,
    ORDER_STATUSES.ACCEPTED,
    ORDER_STATUSES.PROCESSING,
  ].includes(order.status)) {
    throw new ApiError(400, 'Order can no longer be cancelled after shipment');
  }

  const wasPaid = [
    PAYMENT_STATUSES.PAID,
    PAYMENT_STATUSES.CAPTURED,
    PAYMENT_STATUSES.PARTIALLY_REFUNDED,
  ].includes(order.paymentStatus);
  let refundResult = null;
  if (wasPaid) {
    refundResult = await initiateOrderRefund(order._id, {
      reason: reason || 'Cancelled by buyer',
    });
  }

  order.status = ORDER_STATUSES.CANCELLED;
  order.cancellationReason = reason || 'Cancelled by buyer';
  if (wasPaid) {
    order.paymentStatus = PAYMENT_STATUSES.REFUND_PENDING;
  } else {
    order.paymentStatus = PAYMENT_STATUSES.FAILED;
  }
  order.statusHistory.push({
    status: ORDER_STATUSES.CANCELLED,
    note: order.cancellationReason,
    actorId: buyerId,
    updatedAt: new Date(),
  });
  await order.save();

  if (!wasPaid) {
    await Transaction.updateOne(
      { orderId: order._id, type: TRANSACTION_TYPES.ORDER_PAYMENT },
      { $set: { status: TRANSACTION_STATUSES.FAILED } }
    );
  }

  await Listing.findByIdAndUpdate(order.listingId, {
    $inc: { inventoryQuantity: order.quantity || 1 },
    $set: { inventoryStatus: INVENTORY_STATUSES.AVAILABLE },
  });

  await createNotification({
    userId: order.sellerId,
    type: NOTIFICATION_TYPES.NEW_ORDER,
    title: `Order ${order.orderNumber} cancelled`,
    body: `Buyer cancelled order ${order.orderNumber}: ${order.cancellationReason}`,
    link: '/seller/orders',
    metadata: { orderId: order._id },
  });

  return { ...order.toObject(), refund: refundResult?.refund || null };
}

// @desc    Assemble GST-aware structured invoice object for an authorized order viewer
// @layer   Service
// @access  Private (Order Buyer / Seller / Admin)
// Ye function order service ke 'generateOrderInvoice' operation se related hai — seller GSTIN, item price breakdown aur delivery details se invoice payload taiyar karta hai.
export async function generateOrderInvoice(orderId, userId, userRole, sellerTenantId = null) {
  const order = await getOrderById(orderId, userId, userRole, sellerTenantId);
  const sellerProfile = await Seller.findOne({ userId: order.sellerId._id }).select(
    'displayName businessName gstNumber address city state pincode'
  );
  return {
    invoiceNumber: `INV-${order.orderNumber}`,
    issuedAt: order.createdAt,
    orderNumber: order.orderNumber,
    sellerName: sellerProfile?.businessName || sellerProfile?.displayName || order.sellerId?.name || 'SWAYYSL Seller',
    sellerGstNumber: sellerProfile?.gstNumber || '',
    sellerAddress: [sellerProfile?.address, sellerProfile?.city, sellerProfile?.state, sellerProfile?.pincode]
      .filter(Boolean)
      .join(', '),
    buyerName: order.shippingAddress?.fullName || order.buyerId?.name || 'Buyer',
    buyerCity: order.shippingAddress?.city || '',
    buyerState: order.shippingAddress?.state || '',
    buyerPincode: order.shippingAddress?.pincode || '',
    itemTitle: order.listingId?.title || 'Marketplace Product',
    sku: order.listingId?.sku || '',
    quantity: order.quantity,
    itemPrice: order.itemPrice,
    platformFee: order.platformFee,
    netSellerAmount: Math.max(0, order.itemPrice - order.platformFee),
    totalPaidByBuyer: order.totalAmount,
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    orderStatus: order.status,
  };
}

// @desc    Create a price-locked order in AWAITING_DELIVERY_SELECTION from an ACCEPTED negotiation offer
// @layer   Service
// @access  Private (Offer Buyer)
// Ye function order service ke 'createOrderFromAcceptedOffer' operation se related hai — buyer ke Proceed to Buy click par negotiated price lock karke AWAITING_DELIVERY_SELECTION order banata hai.
export async function createOrderFromAcceptedOffer(buyerUser, offerId, payload = {}) {
  if (!mongoose.Types.ObjectId.isValid(offerId)) {
    throw new ApiError(400, 'Invalid accepted offer ID');
  }

  const offer = await Offer.findById(offerId);
  if (!offer) throw new ApiError(404, 'Accepted offer not found');
  if (offer.buyerId.toString() !== buyerUser._id.toString()) {
    throw new ApiError(403, 'Not authorized to create an order for this offer');
  }
  if (offer.status !== OFFER_STATUSES.ACCEPTED) {
    throw new ApiError(400, `Only ACCEPTED offers can proceed to order (current status: ${offer.status})`);
  }

  const listing = await Listing.findById(offer.listingId);
  if (!listing) throw new ApiError(404, 'Listing associated with offer not found');

  const existingOrder = await Order.findOne({
    offerId: offer._id,
    buyerId: buyerUser._id,
    status: { $nin: [ORDER_STATUSES.CANCELLED, ORDER_STATUSES.REJECTED, ORDER_STATUSES.REFUNDED] },
  });
  if (existingOrder) {
    return { order: existingOrder, listing, offer, idempotent: true };
  }

  if (listing.sellerId.toString() === buyerUser._id.toString()) {
    throw new ApiError(400, 'Sellers cannot purchase their own listing');
  }
  if (![LISTING_STATUSES.ACTIVE, LISTING_STATUSES.RESERVED].includes(listing.status)) {
    throw new ApiError(400, `Listing is currently ${listing.status} and unavailable for purchase`);
  }

  const sellerProfile = await Seller.findOne({ userId: listing.sellerId }).select(
    'displayName businessName approvalStatus suspensionStatus isActive city state'
  );
  if (
    !sellerProfile ||
    sellerProfile.isActive === false ||
    sellerProfile.suspensionStatus === 'SUSPENDED' ||
    sellerProfile.approvalStatus !== SELLER_APPROVAL_STATUSES.APPROVED
  ) {
    throw new ApiError(400, 'Seller account is not approved or currently suspended');
  }

  const quantity = Math.max(1, Number(offer.quantity || 1));
  const unitPrice = Math.max(1, Number(offer.counterPrice || offer.offeredPrice));
  const itemPrice = unitPrice * quantity;

  const conflictingOrder = await Order.findOne({
    listingId: listing._id,
    offerId: { $ne: offer._id },
    status: {
      $in: [
        ORDER_STATUSES.AWAITING_DELIVERY_SELECTION,
        ORDER_STATUSES.PENDING_PAYMENT,
        ORDER_STATUSES.CONFIRMED,
        ORDER_STATUSES.ACCEPTED,
        ORDER_STATUSES.PROCESSING,
        ORDER_STATUSES.SHIPPED,
        ORDER_STATUSES.OUT_FOR_DELIVERY,
        ORDER_STATUSES.DELIVERED,
      ],
    },
  });
  if (conflictingOrder && Number(listing.inventoryQuantity || 1) <= 1) {
    throw new ApiError(409, 'Another order is already active for this single-item listing');
  }

  let claimedReservation = await Reservation.findOneAndUpdate(
    {
      offerId: offer._id,
      buyerId: buyerUser._id,
      status: RESERVATION_STATUSES.ACTIVE,
    },
    { $set: { status: RESERVATION_STATUSES.CONVERTED } },
    { returnDocument: 'after' }
  );
  if (!claimedReservation) {
    claimedReservation = await Reservation.findOneAndUpdate(
      {
        listingId: listing._id,
        buyerId: buyerUser._id,
        status: RESERVATION_STATUSES.ACTIVE,
        expiresAt: { $gt: new Date() },
      },
      { $set: { status: RESERVATION_STATUSES.CONVERTED } },
      { returnDocument: 'after' }
    );
  }

  let updatedListing = null;
  try {
    if (claimedReservation) {
      updatedListing = await Listing.findOneAndUpdate(
        {
          _id: listing._id,
          status: { $in: [LISTING_STATUSES.ACTIVE, LISTING_STATUSES.RESERVED] },
          inventoryQuantity: { $gte: quantity },
        },
        {
          $inc: {
            inventoryQuantity: -quantity,
            reservedQuantity: -(claimedReservation.quantity || quantity),
          },
        },
        { returnDocument: 'after' }
      );
      if (updatedListing && updatedListing.reservedQuantity < 0) {
        updatedListing.reservedQuantity = 0;
        await updatedListing.save();
      }
    } else {
      updatedListing = await Listing.findOneAndUpdate(
        {
          _id: listing._id,
          status: { $in: [LISTING_STATUSES.ACTIVE, LISTING_STATUSES.RESERVED] },
          inventoryQuantity: { $gte: quantity },
        },
        { $inc: { inventoryQuantity: -quantity } },
        { returnDocument: 'after' }
      );
    }

    if (!updatedListing) {
      throw new ApiError(409, 'Listing inventory is no longer available for this accepted offer');
    }

    if (updatedListing.inventoryQuantity <= 0) {
      updatedListing.inventoryStatus = INVENTORY_STATUSES.OUT_OF_STOCK;
      await updatedListing.save();
    }

    const commissionRate = await getCommissionRate();
    const platformFee = Math.round(itemPrice * commissionRate);
    const sellerUserDoc = await User.findById(listing.sellerId).select('name');
    const coverImg =
      listing.images?.find((im) => im.isCover)?.url || listing.images?.[0]?.url || '';
    const orderNumber = `ORD-${Date.now().toString().slice(-6)}-${crypto
      .randomBytes(2)
      .toString('hex')
      .toUpperCase()}`;

    const order = await Order.create({
      orderNumber,
      listingId: listing._id,
      sellerId: listing.sellerId,
      buyerId: buyerUser._id,
      offerId: offer._id,
      negotiatedPriceLocked: true,
      productSnapshot: {
        title: listing.title,
        price: unitPrice,
        originalPrice: listing.price,
        image: coverImg,
        condition: listing.condition || 'Good',
        category: listing.category || '',
        sellerName:
          sellerProfile.businessName ||
          sellerProfile.displayName ||
          sellerUserDoc?.name ||
          'SWAYYSL Seller',
        locationCity: listing.location?.city || '',
      },
      quantity,
      itemPrice,
      discountAmount: Math.max(0, Number(listing.price || unitPrice) * quantity - itemPrice),
      deliveryCharges: 0,
      taxAmount: 0,
      platformFee,
      totalAmount: itemPrice,
      deliveryMode: 'LOCAL_PICKUP',
      deliveryMethod: '',
      status: ORDER_STATUSES.AWAITING_DELIVERY_SELECTION,
      paymentStatus: PAYMENT_STATUSES.PENDING,
      paymentMethod: 'COD',
      idempotencyKey: payload.idempotencyKey || `offer:${offer._id.toString()}`,
      shippingAddress: {
        fullName: payload.fullName || buyerUser.name,
        line1: payload.line1 || buyerUser.location?.area || buyerUser.location?.city || 'Awaiting Delivery Confirmation',
        city: payload.city || buyerUser.location?.city || listing.location?.city || '',
        state: payload.state || buyerUser.location?.state || listing.location?.state || '',
        pincode: payload.pincode || buyerUser.location?.pincode || listing.location?.pincode || '',
        maskedPhone: maskPhone(payload.phone || buyerUser.phone || ''),
      },
      statusHistory: [
        {
          status: ORDER_STATUSES.AWAITING_DELIVERY_SELECTION,
          note: `Order created from accepted offer at locked price ₹${itemPrice.toLocaleString('en-IN')}. Awaiting customer delivery method selection.`,
          actorId: buyerUser._id,
          updatedAt: new Date(),
        },
      ],
    });

    await upsertBuyerLead({
      sellerId: listing.sellerId,
      buyerId: buyerUser._id,
      listingId: listing._id,
      source: 'OFFER',
      status: 'CONVERTED',
      priority: 'HIGH',
    });

    await createNotification({
      userId: listing.sellerId,
      type: NOTIFICATION_TYPES.NEW_ORDER,
      category: 'ORDERS',
      title: `Negotiated order created (${orderNumber})`,
      body: `${buyerUser.name} locked ₹${itemPrice.toLocaleString('en-IN')} for "${listing.title}" and is selecting delivery.`,
      link: '/seller/deliveries',
      metadata: { orderId: order._id, offerId: offer._id },
    });

    emitToUser(listing.sellerId, 'deal:updated', {
      orderId: order._id.toString(),
      offerId: offer._id.toString(),
      status: ORDER_STATUSES.AWAITING_DELIVERY_SELECTION,
    });

    return { order, listing: updatedListing, offer, idempotent: false };
  } catch (err) {
    if (claimedReservation) {
      await Reservation.updateOne(
        { _id: claimedReservation._id },
        { $set: { status: RESERVATION_STATUSES.ACTIVE } }
      ).catch(() => {});
    }
    if (updatedListing) {
      await Listing.updateOne(
        { _id: listing._id },
        {
          $inc: {
            inventoryQuantity: quantity,
            ...(claimedReservation ? { reservedQuantity: claimedReservation.quantity || quantity } : {}),
          },
          $set: {
            inventoryStatus: claimedReservation ? INVENTORY_STATUSES.RESERVED : INVENTORY_STATUSES.AVAILABLE,
          },
        }
      ).catch(() => {});
    }
    throw err;
  }
}

// @desc    Save customer delivery method selection (SWAYYSL Delivery / Seller Delivery / Self Pickup / Mutual Arrangement)
// @layer   Service
// @access  Private (Order Buyer)
// Ye function buyer ko eligible delivery method choose karne deta hai aur SWAYYSL_DELIVERY chhodkar baaki modes par order confirm karta hai.
export async function selectOrderDeliveryMethod(orderId, buyerUser, payload = {}) {
  const order = await Order.findById(orderId);
  if (!order) throw new ApiError(404, 'Order not found');
  if (order.buyerId.toString() !== buyerUser._id.toString()) {
    throw new ApiError(403, 'Not authorized to update delivery method on this order');
  }
  if (
    [ORDER_STATUSES.CANCELLED, ORDER_STATUSES.REJECTED, ORDER_STATUSES.REFUNDED, ORDER_STATUSES.DELIVERED].includes(
      order.status
    )
  ) {
    throw new ApiError(400, `Cannot change delivery method when order is ${order.status}`);
  }

  const method = String(payload.deliveryMethod || '').toUpperCase();
  if (!Object.values(DELIVERY_METHODS).includes(method)) {
    throw new ApiError(400, 'Invalid delivery method selected');
  }

  const listing = await Listing.findById(order.listingId);
  if (
    listing &&
    Array.isArray(listing.supportedDeliveryMethods) &&
    listing.supportedDeliveryMethods.length > 0 &&
    !listing.supportedDeliveryMethods.includes(method)
  ) {
    throw new ApiError(400, `${method} is not supported for this listing`);
  }

  order.deliveryMethod = method;
  if (method === DELIVERY_METHODS.SELF_PICKUP) {
    order.deliveryMode = 'LOCAL_PICKUP';
  }
  if (payload.shippingAddress) {
    order.shippingAddress = {
      ...order.shippingAddress,
      fullName: payload.shippingAddress.fullName || order.shippingAddress?.fullName || buyerUser.name,
      line1: payload.shippingAddress.line1 || order.shippingAddress?.line1 || '',
      city: payload.shippingAddress.city || order.shippingAddress?.city || '',
      state: payload.shippingAddress.state || order.shippingAddress?.state || '',
      pincode: payload.shippingAddress.pincode || order.shippingAddress?.pincode || '',
      maskedPhone: payload.shippingAddress.phone
        ? maskPhone(payload.shippingAddress.phone)
        : order.shippingAddress?.maskedPhone || '',
    };
  }

  if (method !== DELIVERY_METHODS.SWAYYSL_DELIVERY && order.status === ORDER_STATUSES.AWAITING_DELIVERY_SELECTION) {
    order.status = ORDER_STATUSES.CONFIRMED;
  }

  order.statusHistory.push({
    status: order.status,
    note: `Customer selected delivery method: ${method}`,
    actorId: buyerUser._id,
    updatedAt: new Date(),
  });
  await order.save();

  await createNotification({
    userId: order.sellerId,
    type: NOTIFICATION_TYPES.NEW_ORDER,
    category: 'DELIVERY',
    title: `Delivery method chosen for ${order.orderNumber}`,
    body: `${buyerUser.name} selected ${method.replace(/_/g, ' ')}.`,
    link: '/seller/deliveries',
    metadata: { orderId: order._id, deliveryMethod: method },
  });

  return {
    order,
    availableMethods: listing?.supportedDeliveryMethods || Object.values(DELIVERY_METHODS),
  };
}
