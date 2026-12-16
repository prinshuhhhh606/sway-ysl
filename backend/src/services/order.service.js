import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { Order, ORDER_STATUSES, PAYMENT_STATUSES } from '../models/Order.js';
import { DeliveryRequest, DELIVERY_REQUEST_STATUSES, CHARGE_APPROVAL_STATUSES } from '../models/DeliveryRequest.js';
import { Payment, PAYMENT_RECORD_STATUSES } from '../models/Payment.js';
import { decryptOtpForHolder } from '../utils/otpCrypto.js';
import { DELIVERY_METHODS, Delivery } from '../models/Delivery.js';
import { Deal, DEAL_COMPLETION_STATUSES, DEAL_STATUSES } from '../models/Deal.js';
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
    ORDER_STATUSES.READY_FOR_PICKUP,
    ORDER_STATUSES.SHIPPED,
    ORDER_STATUSES.CANCELLED,
  ],
  [ORDER_STATUSES.ACCEPTED]: [
    ORDER_STATUSES.PROCESSING,
    ORDER_STATUSES.READY_FOR_PICKUP,
    ORDER_STATUSES.SHIPPED,
    ORDER_STATUSES.CANCELLED,
  ],
  [ORDER_STATUSES.PROCESSING]: [
    ORDER_STATUSES.READY_FOR_PICKUP,
    ORDER_STATUSES.SHIPPED,
    ORDER_STATUSES.OUT_FOR_DELIVERY,
    ORDER_STATUSES.CANCELLED,
  ],
  [ORDER_STATUSES.READY_FOR_PICKUP]: [
    ORDER_STATUSES.SHIPPED,
    ORDER_STATUSES.OUT_FOR_DELIVERY,
    ORDER_STATUSES.DELIVERED,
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

const CLOSED_ORDER_STATUSES = [
  ORDER_STATUSES.CANCELLED,
  ORDER_STATUSES.REJECTED,
  ORDER_STATUSES.REFUNDED,
];

async function findExistingDealOrder(deal, buyerId, attempts = 10, idempotencyKey = '') {
  const key = idempotencyKey || `deal:${deal._id.toString()}`;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const order = await Order.findOne({
      $or: [
        ...(deal.orderId ? [{ _id: deal.orderId }] : []),
        { dealId: deal._id },
        ...(deal.offerId ? [{ offerId: deal.offerId, listingId: deal.listingId }] : []),
        ...(key ? [{ idempotencyKey: key, listingId: deal.listingId }] : []),
      ],
      buyerId,
      status: { $nin: CLOSED_ORDER_STATUSES },
    });
    if (order) return order;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return null;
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
  if (order.dealId) {
    await Deal.updateOne(
      {
        _id: order.dealId,
        status: { $in: [DEAL_STATUSES.ORDER_CREATED, DEAL_STATUSES.CUSTOMER_PROCEEDING] },
      },
      { $set: { status: DEAL_STATUSES.PAYMENT_PENDING } }
    );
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
  if (!tx?.providerOrderId || tx.providerOrderId !== razorpayOrderId) {
    throw new ApiError(400, 'Razorpay order ID mismatch or payment not initiated');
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

  const nextStatus = [
    ORDER_STATUSES.AWAITING_DELIVERY_SELECTION,
    ORDER_STATUSES.PENDING_PAYMENT,
  ].includes(order.status)
    ? ORDER_STATUSES.CONFIRMED
    : order.status;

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

    if (order.dealId) {
      await Deal.updateOne(
        { _id: order.dealId, status: DEAL_STATUSES.PAYMENT_PENDING },
        { $set: { status: DEAL_STATUSES.PAYMENT_CONFIRMED } }
      );
    }
    throw new ApiError(409, 'Order state changed before payment confirmation could finish');
  }

  if (order.dealId) {
    await Deal.updateOne(
      { _id: order.dealId, status: { $in: [DEAL_STATUSES.ORDER_CREATED, DEAL_STATUSES.PAYMENT_PENDING] } },
      { $set: { status: DEAL_STATUSES.PAYMENT_CONFIRMED } }
    );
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

  if (order.dealId) {
    await Deal.updateOne(
      {
        _id: order.dealId,
        status: {
          $in: [
            DEAL_STATUSES.ORDER_CREATED,
            DEAL_STATUSES.PAYMENT_PENDING,
            DEAL_STATUSES.CUSTOMER_PROCEEDING,
          ],
        },
      },
      {
        $set: { status: DEAL_STATUSES.SELLER_CONFIRMED, customerProceededAt: null },
        $unset: { orderId: 1, orderCreatedAt: 1 },
      }
    ).catch(() => {});
  }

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
      .populate('buyerId', 'name location.city')
      .lean(),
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
    .populate('sellerId', 'name location.city')
    .lean();
}

// @desc    Load full order details strictly for buyer, seller tenant, or Admin/SuperAdmin
// @layer   Service
// @access  Private (Buyer / Seller / Admin / Super Admin)
// Ye function order service ke 'getOrderById' operation se related hai — participant ownership ya Admin role verify karke order detail deta hai.
export async function getOrderById(
  orderId,
  userId,
  userRole,
  sellerTenantId = null,
  isStaffMember = false,
  sellerPermissions = []
) {
  const order = await Order.findById(orderId)
    .populate('listingId', 'title brand model sku price images category location')
    .populate('buyerId', 'name location.city')
    .populate('sellerId', 'name location.city');

  if (!order) throw new ApiError(404, 'Order not found');
  const isBuyerOwner = order.buyerId._id.toString() === userId.toString();
  const isSellerDirectOwner = order.sellerId._id.toString() === userId.toString();
  const isPermittedStaff =
    Boolean(isStaffMember && sellerTenantId) &&
    order.sellerId._id.toString() === sellerTenantId.toString() &&
    sellerPermissions.includes('MANAGE_ORDERS');
  const isOwner = isBuyerOwner || isSellerDirectOwner || isPermittedStaff;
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
    if (order.deliveryMethod === DELIVERY_METHODS.SWAYYSL_DELIVERY && order.deliveryId) {
      throw new ApiError(
        400,
        'SWAYYSL Delivery orders complete automatically when the rider verifies the customer Delivery OTP'
      );
    }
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

  if (nextStatus === ORDER_STATUSES.DELIVERED && order.dealId) {
    await Deal.updateOne(
      { _id: order.dealId },
      {
        $set: {
          status: DEAL_STATUSES.COMPLETED,
          completionStatus: 'COMPLETED',
          completedAt: new Date(),
        },
        $unset: { activeDealKey: 1 },
      }
    );
  }

  await createNotification({
    userId: order.buyerId,
    type: NOTIFICATION_TYPES.NEW_ORDER,
    title: `Order ${order.orderNumber}: ${nextStatus}`,
    body: `Your order for "${order.listingId?.title || 'item'}" is now ${nextStatus.replace(/_/g, ' ')}.`,
    link: '/buyer/orders',
    metadata: { orderId: order._id },
  });

  emitToUser(order.buyerId, 'order:updated', { orderId: order._id, status: nextStatus });
  emitToUser(order.sellerId, 'order:updated', { orderId: order._id, status: nextStatus });
  emitAdminEvent('order:updated', { orderId: order._id, status: nextStatus });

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
    ORDER_STATUSES.READY_FOR_PICKUP,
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

  if (order.dealId) {
    await Deal.updateOne(
      {
        _id: order.dealId,
        status: {
          $in: [
            DEAL_STATUSES.CONFIRMED,
            DEAL_STATUSES.SELLER_CONFIRMED,
            DEAL_STATUSES.CUSTOMER_PROCEEDING,
            DEAL_STATUSES.ORDER_CREATED,
            DEAL_STATUSES.PAYMENT_PENDING,
          ],
        },
      },
      {
        $set: {
          status: DEAL_STATUSES.CANCELLED,
          completionStatus: DEAL_COMPLETION_STATUSES.CANCELLED,
          cancellationReason: order.cancellationReason,
          cancelledAt: new Date(),
        },
        $unset: { activeDealKey: 1, orderId: 1 },
      }
    ).catch(() => {});
  }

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
export async function generateOrderInvoice(
  orderId,
  userId,
  userRole,
  sellerTenantId = null,
  isStaffMember = false,
  sellerPermissions = []
) {
  const order = await getOrderById(
    orderId,
    userId,
    userRole,
    sellerTenantId,
    isStaffMember,
    sellerPermissions
  );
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

// @desc    Shared helper converting an accepted Offer or confirmed Deal into a price-locked AWAITING_DELIVERY_SELECTION order
// @layer   Service Helper
// @access  Private (Buyer)
// Ye helper accepted offer ya confirmed deal se atomically stock claim karke price-locked AWAITING_DELIVERY_SELECTION order create karta hai.
async function createLockedNegotiationOrder({
  buyerUser,
  listing,
  unitPrice,
  quantity = 1,
  offerId = null,
  deal = null,
  idempotencyKey,
  source = 'OFFER',
  payload = {},
}) {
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

  const itemPrice = unitPrice * quantity;
  const excludeClauses = [];
  if (offerId) excludeClauses.push({ offerId: { $ne: offerId } });
  if (deal?._id) excludeClauses.push({ dealId: { $ne: deal._id } });

  const conflictingOrder = await Order.findOne({
    listingId: listing._id,
    ...(excludeClauses.length ? { $and: excludeClauses } : {}),
    status: {
      $in: [
        ORDER_STATUSES.AWAITING_DELIVERY_SELECTION,
        ORDER_STATUSES.PENDING_PAYMENT,
        ORDER_STATUSES.CONFIRMED,
        ORDER_STATUSES.ACCEPTED,
        ORDER_STATUSES.PROCESSING,
        ORDER_STATUSES.READY_FOR_PICKUP,
        ORDER_STATUSES.SHIPPED,
        ORDER_STATUSES.OUT_FOR_DELIVERY,
        ORDER_STATUSES.DELIVERED,
      ],
    },
  });
  if (conflictingOrder && Number(listing.inventoryQuantity || 1) <= 1) {
    throw new ApiError(409, 'Another order is already active for this single-item listing');
  }

  let claimedReservation = null;
  if (offerId) {
    claimedReservation = await Reservation.findOneAndUpdate(
      {
        offerId,
        buyerId: buyerUser._id,
        status: RESERVATION_STATUSES.ACTIVE,
      },
      { $set: { status: RESERVATION_STATUSES.CONVERTED_TO_ORDER } },
      { returnDocument: 'after' }
    );
  }
  if (!claimedReservation) {
    claimedReservation = await Reservation.findOneAndUpdate(
      {
        listingId: listing._id,
        buyerId: buyerUser._id,
        status: RESERVATION_STATUSES.ACTIVE,
        expiresAt: { $gt: new Date() },
      },
      { $set: { status: RESERVATION_STATUSES.CONVERTED_TO_ORDER } },
      { returnDocument: 'after' }
    );
  }

  const dealHeldReserve = Boolean(
    deal && !claimedReservation && Number(listing.reservedQuantity || 0) > 0
  );
  const reservedDecrement = claimedReservation
    ? Number(claimedReservation.quantity || quantity)
    : dealHeldReserve
      ? 1
      : 0;

  let updatedListing = null;
  let createdOrder = null;
  try {
    if (listing.inventoryQuantity === undefined || listing.inventoryQuantity === null) {
      await Listing.updateOne(
        { _id: listing._id, inventoryQuantity: null },
        { $set: { inventoryQuantity: Math.max(1, quantity) } }
      );
    }

    const listingFilter = {
      _id: listing._id,
      status: { $in: [LISTING_STATUSES.ACTIVE, LISTING_STATUSES.RESERVED] },
      inventoryQuantity: { $gte: quantity },
    };
    if (reservedDecrement > 0) {
      listingFilter.reservedQuantity = { $gte: reservedDecrement };
    }

    updatedListing = await Listing.findOneAndUpdate(
      listingFilter,
      {
        $inc: {
          inventoryQuantity: -quantity,
          ...(reservedDecrement > 0 ? { reservedQuantity: -reservedDecrement } : {}),
        },
      },
      { returnDocument: 'after' }
    );

    if (!updatedListing && reservedDecrement > 0) {
      updatedListing = await Listing.findOneAndUpdate(
        {
          _id: listing._id,
          status: { $in: [LISTING_STATUSES.ACTIVE, LISTING_STATUSES.RESERVED] },
          inventoryQuantity: { $gte: quantity },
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
      throw new ApiError(409, 'Listing inventory is no longer available for this negotiated purchase');
    }

    if (updatedListing.inventoryQuantity <= 0) {
      updatedListing.inventoryStatus = INVENTORY_STATUSES.OUT_OF_STOCK;
      await updatedListing.save();
    } else if ((updatedListing.reservedQuantity || 0) < updatedListing.inventoryQuantity) {
      updatedListing.inventoryStatus = INVENTORY_STATUSES.AVAILABLE;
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
      offerId: offerId || null,
      dealId: deal?._id || null,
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
      checkoutSummary: {
        productPrice: itemPrice,
        deliveryCharges: 0,
        taxAmount: 0,
        discountAmount: Math.max(0, Number(listing.price || unitPrice) * quantity - itemPrice),
        platformFee,
        totalPayable: itemPrice,
        chargesApprovedByBuyer: false,
        deliveryRequestStatus: '',
        confirmedAt: null,
      },
      deliveryMode: 'LOCAL_PICKUP',
      deliveryMethod: '',
      status: ORDER_STATUSES.AWAITING_DELIVERY_SELECTION,
      paymentStatus: PAYMENT_STATUSES.PENDING,
      paymentMethod: 'RAZORPAY',
      idempotencyKey,
      shippingAddress: {
        fullName: payload.fullName || buyerUser.name,
        line1:
          payload.line1 ||
          buyerUser.location?.area ||
          buyerUser.location?.city ||
          'Awaiting Delivery Confirmation',
        city: payload.city || buyerUser.location?.city || listing.location?.city || '',
        state: payload.state || buyerUser.location?.state || listing.location?.state || '',
        pincode: payload.pincode || buyerUser.location?.pincode || listing.location?.pincode || '',
        maskedPhone: maskPhone(payload.phone || buyerUser.phone || ''),
      },
      statusHistory: [
        {
          status: ORDER_STATUSES.AWAITING_DELIVERY_SELECTION,
          note: `Order created from ${deal ? 'confirmed deal' : 'accepted offer'} at locked price ₹${itemPrice.toLocaleString('en-IN')}. Awaiting customer delivery method selection.`,
          actorId: buyerUser._id,
          updatedAt: new Date(),
        },
      ],
    });
    createdOrder = order;

    if (deal?._id) {
      const dealOrderUpdate = await Deal.findOneAndUpdate(
        {
          _id: deal._id,
          status: {
            $in: [
              DEAL_STATUSES.CUSTOMER_PROCEEDING,
              DEAL_STATUSES.SELLER_CONFIRMED,
              DEAL_STATUSES.CONFIRMED,
              DEAL_STATUSES.ORDER_CREATED,
            ],
          },
        },
        {
          $set: {
            status: DEAL_STATUSES.ORDER_CREATED,
            orderId: order._id,
            orderCreatedAt: new Date(),
          },
          $push: {
            history: {
              status: DEAL_STATUSES.ORDER_CREATED,
              actorId: buyerUser._id,
              actorRole: 'BUYER',
              note: `Order ${order.orderNumber} created at the seller-confirmed price`,
            },
          },
        },
        { returnDocument: 'after' }
      );
      if (!dealOrderUpdate) {
        throw new ApiError(409, 'Deal state changed before order creation could finish');
      }
    }

    await upsertBuyerLead({
      sellerId: listing.sellerId,
      buyerId: buyerUser._id,
      listingId: listing._id,
      source: source === 'DEAL' ? 'ENQUIRY' : 'OFFER',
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
      metadata: { orderId: order._id, offerId: offerId || undefined, dealId: deal?._id || undefined },
    });

    await createNotification({
      userId: buyerUser._id,
      type: NOTIFICATION_TYPES.NEW_ORDER,
      category: 'ORDERS',
      title: `Order ready for checkout (${orderNumber})`,
      body: `Your confirmed deal for "${listing.title}" is ready. Select a delivery method to continue.`,
      link: `/buyer/delivery?orderId=${order._id}`,
      metadata: { orderId: order._id, dealId: deal?._id || undefined },
    });

    const orderUpdate = {
      orderId: order._id.toString(),
      offerId: offerId ? offerId.toString() : undefined,
      dealId: deal?._id ? deal._id.toString() : undefined,
      conversationId: deal?.conversationId ? deal.conversationId.toString() : undefined,
      status: DEAL_STATUSES.ORDER_CREATED,
      orderStatus: ORDER_STATUSES.AWAITING_DELIVERY_SELECTION,
    };
    emitToUser(listing.sellerId, 'deal:updated', orderUpdate);
    emitToUser(buyerUser._id, 'deal:updated', orderUpdate);

    return { order, listing: updatedListing };
  } catch (err) {
    if (createdOrder) {
      await Order.deleteOne({ _id: createdOrder._id }).catch(() => {});
    }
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
            ...(reservedDecrement > 0 ? { reservedQuantity: reservedDecrement } : {}),
          },
          $set: {
            inventoryStatus:
              reservedDecrement > 0 ? INVENTORY_STATUSES.RESERVED : INVENTORY_STATUSES.AVAILABLE,
          },
        }
      ).catch(() => {});
    }
    if (deal?._id) {
      await Deal.updateOne(
        {
          _id: deal._id,
          status: {
            $in: [DEAL_STATUSES.CUSTOMER_PROCEEDING, DEAL_STATUSES.ORDER_CREATED],
          },
        },
        {
          $set: { status: DEAL_STATUSES.SELLER_CONFIRMED },
          $unset: { orderId: 1, orderCreatedAt: 1 },
        }
      ).catch(() => {});
    }
    throw err;
  }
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

  const quantity = Math.max(1, Number(offer.quantity || 1));
  const unitPrice = Math.max(1, Number(offer.counterPrice || offer.offeredPrice));
  const { order, listing: updatedListing } = await createLockedNegotiationOrder({
    buyerUser,
    listing,
    unitPrice,
    quantity,
    offerId: offer._id,
    idempotencyKey: payload.idempotencyKey || `offer:${offer._id.toString()}`,
    source: 'OFFER',
    payload,
  });

  return { order, listing: updatedListing, offer, idempotent: false };
}

// @desc    Create a price-locked order in AWAITING_DELIVERY_SELECTION directly from a CONFIRMED deal
// @layer   Service
// @access  Private (Deal Buyer)
// Ye function deal confirmation ke baad buyer ke Proceed to Buy click par confirmed price lock karke AWAITING_DELIVERY_SELECTION order banata hai.
export async function createOrderFromConfirmedDeal(buyerUser, dealId, payload = {}) {
  if (!mongoose.Types.ObjectId.isValid(dealId)) {
    throw new ApiError(400, 'Invalid confirmed deal ID');
  }

  const deal = await Deal.findById(dealId);
  if (!deal) throw new ApiError(404, 'Confirmed deal not found');
  if (deal.buyerId.toString() !== buyerUser._id.toString()) {
    throw new ApiError(403, 'Not authorized to proceed to buy on this deal');
  }

  const idempotencyKey = payload.idempotencyKey || `deal:${deal._id.toString()}`;
  const findActiveExistingOrder = () =>
    Order.findOne({
      $or: [
        ...(deal.orderId ? [{ _id: deal.orderId }] : []),
        { dealId: deal._id },
        ...(deal.offerId ? [{ offerId: deal.offerId, listingId: deal.listingId }] : []),
        { idempotencyKey, listingId: deal.listingId },
      ],
      buyerId: buyerUser._id,
      status: { $nin: CLOSED_ORDER_STATUSES },
    });

  const existingOrder = await findActiveExistingOrder();
  if (existingOrder) {
    if (
      existingOrder.sellerId.toString() !== deal.sellerId.toString() ||
      existingOrder.listingId.toString() !== deal.listingId.toString()
    ) {
      throw new ApiError(409, 'The existing order does not match this deal');
    }
    const dealUpdates = {};
    if (!deal.orderId || deal.orderId.toString() !== existingOrder._id.toString()) {
      dealUpdates.orderId = existingOrder._id;
    }
    if (
      [
        DEAL_STATUSES.SELLER_CONFIRMED,
        DEAL_STATUSES.CUSTOMER_PROCEEDING,
        DEAL_STATUSES.CONFIRMED,
      ].includes(deal.status)
    ) {
      dealUpdates.status = DEAL_STATUSES.ORDER_CREATED;
      dealUpdates.orderCreatedAt = deal.orderCreatedAt || new Date();
    }
    if (Object.keys(dealUpdates).length) {
      await Deal.updateOne({ _id: deal._id }, { $set: dealUpdates });
    }
    return { order: existingOrder, listing: await Listing.findById(deal.listingId), deal, idempotent: true };
  }

  const isSellerConfirmed =
    deal.status === DEAL_STATUSES.SELLER_CONFIRMED ||
    deal.status === DEAL_STATUSES.CUSTOMER_PROCEEDING ||
    deal.status === DEAL_STATUSES.ORDER_CREATED ||
    (deal.status === DEAL_STATUSES.CONFIRMED && Boolean(deal.sellerConfirmedAt || deal.confirmedAt));
  const hasSellerConfirmStamp = Boolean(deal.sellerConfirmedAt || deal.confirmedAt);
  if (!isSellerConfirmed || !hasSellerConfirmStamp) {
    throw new ApiError(
      400,
      `Only seller-confirmed deals can proceed to buy (current status: ${deal.status || deal.completionStatus})`
    );
  }

  const listing = await Listing.findById(deal.listingId);
  if (!listing) throw new ApiError(404, 'Listing associated with deal not found');
  if (listing.sellerId.toString() !== deal.sellerId.toString()) {
    throw new ApiError(409, 'The listing seller no longer matches this deal');
  }
  const agreedPrice = Number(deal.finalAgreedPrice);
  if (!Number.isFinite(agreedPrice) || agreedPrice < 1) {
    throw new ApiError(409, 'This deal has no valid accepted price');
  }
  if (deal.offerId) {
    const acceptedOffer = await Offer.findOne({
      _id: deal.offerId,
      listingId: deal.listingId,
      buyerId: deal.buyerId,
      sellerId: deal.sellerId,
      status: OFFER_STATUSES.ACCEPTED,
    });
    const acceptedOfferPrice = Number(acceptedOffer?.counterPrice || acceptedOffer?.offeredPrice);
    if (!acceptedOffer || acceptedOfferPrice !== agreedPrice) {
      throw new ApiError(409, 'The deal price no longer matches its accepted offer');
    }
  }

  // On single-unit or exhausted-stock listings, if this same buyer already started an unpaid order
  // (e.g., via an accepted Offer or Buy Now before confirming the deal), adopt/supersede it seamlessly.
  const singleUnitOrNoFreeStock =
    Number(listing.inventoryQuantity ?? 1) <= 1 ||
    Number(listing.inventoryQuantity ?? 1) - Number(listing.reservedQuantity || 0) <= 0;
  const sameBuyerOpenOrder = singleUnitOrNoFreeStock
    ? await Order.findOne({
        buyerId: buyerUser._id,
        listingId: listing._id,
        sellerId: deal.sellerId,
        deliveryId: null,
        paymentStatus: PAYMENT_STATUSES.PENDING,
        status: { $in: [ORDER_STATUSES.AWAITING_DELIVERY_SELECTION, ORDER_STATUSES.PENDING_PAYMENT] },
      }).sort({ createdAt: -1 })
    : null;
  if (
    sameBuyerOpenOrder &&
    (!sameBuyerOpenOrder.dealId || sameBuyerOpenOrder.dealId.toString() === deal._id.toString())
  ) {
    const existingTx = await Transaction.findOne({
      orderId: sameBuyerOpenOrder._id,
      type: TRANSACTION_TYPES.ORDER_PAYMENT,
    }).select('providerOrderId status');
    const canAdoptPrice =
      sameBuyerOpenOrder.status === ORDER_STATUSES.AWAITING_DELIVERY_SELECTION &&
      !existingTx?.providerOrderId;
    if (canAdoptPrice || sameBuyerOpenOrder.itemPrice === agreedPrice) {
      const commissionRate = canAdoptPrice ? await getCommissionRate() : 0;
      const adoptedOrder = await Order.findOneAndUpdate(
        {
          _id: sameBuyerOpenOrder._id,
          buyerId: buyerUser._id,
          status: sameBuyerOpenOrder.status,
          paymentStatus: PAYMENT_STATUSES.PENDING,
          deliveryId: null,
        },
        {
          $set: {
            dealId: deal._id,
            negotiatedPriceLocked: true,
            ...(canAdoptPrice
              ? {
                  'productSnapshot.price': agreedPrice,
                  itemPrice: agreedPrice,
                  discountAmount: Math.max(0, Number(listing.price || agreedPrice) - agreedPrice),
                  platformFee: Math.round(agreedPrice * commissionRate),
                  totalAmount: agreedPrice,
                }
              : {}),
          },
        },
        { returnDocument: 'after' }
      );
      if (adoptedOrder) {
        if (Number(listing.reservedQuantity || 0) > 0 && Number(listing.inventoryQuantity || 0) <= 0) {
          await Listing.updateOne(
            { _id: listing._id, reservedQuantity: { $gt: 0 } },
            { $inc: { reservedQuantity: -1 } }
          );
        }
        const syncedDeal = await Deal.findOneAndUpdate(
          { _id: deal._id },
          {
            $set: {
              status: DEAL_STATUSES.ORDER_CREATED,
              orderId: adoptedOrder._id,
              orderCreatedAt: deal.orderCreatedAt || new Date(),
            },
          },
          { returnDocument: 'after' }
        );
        return {
          order: adoptedOrder,
          listing: await Listing.findById(deal.listingId),
          deal: syncedDeal || deal,
          idempotent: true,
        };
      }
    } else if (
      sameBuyerOpenOrder.status === ORDER_STATUSES.PENDING_PAYMENT &&
      existingTx?.status !== TRANSACTION_STATUSES.COMPLETED
    ) {
      const superseded = await Order.findOneAndUpdate(
        {
          _id: sameBuyerOpenOrder._id,
          buyerId: buyerUser._id,
          status: ORDER_STATUSES.PENDING_PAYMENT,
          paymentStatus: PAYMENT_STATUSES.PENDING,
          deliveryId: null,
        },
        {
          $set: {
            status: ORDER_STATUSES.CANCELLED,
            paymentStatus: PAYMENT_STATUSES.FAILED,
            cancellationReason: 'Superseded by confirmed negotiated deal',
            paymentExpiresAt: null,
          },
          $unset: { dealId: 1, idempotencyKey: 1 },
        },
        { returnDocument: 'after' }
      );
      if (superseded) {
        await cancelEntityJobs(superseded._id, [JOB_TYPES.EXPIRE_UNPAID_ORDER]).catch(() => {});
        await Transaction.updateOne(
          { orderId: superseded._id, type: TRANSACTION_TYPES.ORDER_PAYMENT, status: TRANSACTION_STATUSES.PENDING },
          { $set: { status: TRANSACTION_STATUSES.FAILED } }
        ).catch(() => {});
        const restored = await Listing.findOneAndUpdate(
          { _id: listing._id },
          {
            $inc: { inventoryQuantity: superseded.quantity || 1 },
            $set: { status: LISTING_STATUSES.ACTIVE },
          },
          { returnDocument: 'after' }
        );
        if (restored) {
          listing.inventoryQuantity = restored.inventoryQuantity;
          listing.status = restored.status;
        }
      }
    }
  }

  let activeDeal = deal;
  const proceedingLeaseMs = 15_000;
  let isStaleProceeding =
    activeDeal.status === DEAL_STATUSES.CUSTOMER_PROCEEDING &&
    (!activeDeal.customerProceededAt ||
      Date.now() - new Date(activeDeal.customerProceededAt).getTime() > proceedingLeaseMs);
  if (activeDeal.status === DEAL_STATUSES.CUSTOMER_PROCEEDING && !isStaleProceeding) {
    const inFlightOrder = await findExistingDealOrder(activeDeal, buyerUser._id, 30, idempotencyKey);
    if (inFlightOrder) {
      await Deal.updateOne(
        { _id: activeDeal._id },
        { $set: { orderId: inFlightOrder._id, status: DEAL_STATUSES.ORDER_CREATED } }
      );
      return {
        order: inFlightOrder,
        listing: await Listing.findById(activeDeal.listingId),
        deal: activeDeal,
        idempotent: true,
      };
    }
    const latestDeal = await Deal.findById(activeDeal._id);
    const rolledBackOrStale =
      latestDeal &&
      (latestDeal.status !== DEAL_STATUSES.CUSTOMER_PROCEEDING ||
        !latestDeal.customerProceededAt ||
        Date.now() - new Date(latestDeal.customerProceededAt).getTime() > proceedingLeaseMs);
    if (!rolledBackOrStale) {
      throw new ApiError(409, 'Order creation is still in progress for this deal. Please retry shortly.');
    }
    activeDeal = latestDeal;
    isStaleProceeding =
      activeDeal.status === DEAL_STATUSES.CUSTOMER_PROCEEDING &&
      (!activeDeal.customerProceededAt ||
        Date.now() - new Date(activeDeal.customerProceededAt).getTime() > proceedingLeaseMs);
  }

  const rollbackStatus =
    activeDeal.status === DEAL_STATUSES.CONFIRMED
      ? DEAL_STATUSES.CONFIRMED
      : DEAL_STATUSES.SELLER_CONFIRMED;
  const claimFilter = {
    _id: activeDeal._id,
    buyerId: buyerUser._id,
    ...(activeDeal.sellerConfirmedAt
      ? { sellerConfirmedAt: { $ne: null } }
      : { confirmedAt: { $ne: null } }),
    ...(isStaleProceeding
      ? {
          status: DEAL_STATUSES.CUSTOMER_PROCEEDING,
          ...(activeDeal.customerProceededAt
            ? { customerProceededAt: activeDeal.customerProceededAt }
            : { $or: [{ customerProceededAt: null }, { customerProceededAt: { $exists: false } }] }),
        }
      : {
          status: {
            $in: [
              DEAL_STATUSES.SELLER_CONFIRMED,
              DEAL_STATUSES.CONFIRMED,
              DEAL_STATUSES.ORDER_CREATED,
            ],
          },
        }),
  };
  const proceedingDeal = await Deal.findOneAndUpdate(
    claimFilter,
    {
      $set: {
        status: DEAL_STATUSES.CUSTOMER_PROCEEDING,
        customerProceededAt: new Date(),
      },
      $push: {
        history: {
          status: DEAL_STATUSES.CUSTOMER_PROCEEDING,
          actorId: buyerUser._id,
          actorRole: 'BUYER',
          note: isStaleProceeding
            ? 'Buyer resumed checkout for the seller-confirmed deal'
            : 'Buyer started checkout for the seller-confirmed deal',
        },
      },
    },
    { returnDocument: 'after' }
  );
  if (!proceedingDeal) {
    const racedOrder = await findExistingDealOrder(activeDeal, buyerUser._id, 40, idempotencyKey);
    if (racedOrder) {
      if (!activeDeal.orderId) {
        await Deal.updateOne(
          { _id: activeDeal._id },
          { $set: { orderId: racedOrder._id, status: DEAL_STATUSES.ORDER_CREATED } }
        );
      }
      return {
        order: racedOrder,
        listing: await Listing.findById(activeDeal.listingId),
        deal: activeDeal,
        idempotent: true,
      };
    }

    const latestDeal = await Deal.findById(activeDeal._id);
    if (!latestDeal) {
      throw new ApiError(404, 'Confirmed deal no longer exists');
    }
    if (
      [
        DEAL_STATUSES.REJECTED,
        DEAL_STATUSES.CANCELLED,
        DEAL_STATUSES.EXPIRED,
        DEAL_STATUSES.COMPLETED,
      ].includes(latestDeal.status)
    ) {
      throw new ApiError(
        409,
        `This deal is ${latestDeal.status.toLowerCase()} and cannot proceed to checkout`
      );
    }

    if (
      [DEAL_STATUSES.SELLER_CONFIRMED, DEAL_STATUSES.CONFIRMED].includes(latestDeal.status) &&
      (latestDeal.sellerConfirmedAt || latestDeal.confirmedAt)
    ) {
      const retryClaim = await Deal.findOneAndUpdate(
        {
          _id: latestDeal._id,
          buyerId: buyerUser._id,
          status: latestDeal.status,
          ...(latestDeal.sellerConfirmedAt
            ? { sellerConfirmedAt: { $ne: null } }
            : { confirmedAt: { $ne: null } }),
        },
        {
          $set: {
            status: DEAL_STATUSES.CUSTOMER_PROCEEDING,
            customerProceededAt: new Date(),
          },
          $push: {
            history: {
              status: DEAL_STATUSES.CUSTOMER_PROCEEDING,
              actorId: buyerUser._id,
              actorRole: 'BUYER',
              note: 'Buyer started checkout after deal claim retry',
            },
          },
        },
        { returnDocument: 'after' }
      );
      if (retryClaim) {
        const retriedOrder = await createLockedNegotiationOrder({
          buyerUser,
          listing,
          unitPrice: agreedPrice,
          quantity: 1,
          offerId: latestDeal.offerId || null,
          deal: latestDeal,
          idempotencyKey,
          source: 'DEAL',
          payload,
        });
        return { ...retriedOrder, deal: latestDeal, idempotent: false };
      }
    }

    const postRetryOrder = await findExistingDealOrder(latestDeal, buyerUser._id, 10, idempotencyKey);
    if (postRetryOrder) {
      return {
        order: postRetryOrder,
        listing: await Listing.findById(latestDeal.listingId),
        deal: latestDeal,
        idempotent: true,
      };
    }

    throw new ApiError(
      409,
      latestDeal.status === DEAL_STATUSES.CUSTOMER_PROCEEDING
        ? 'Order creation is already in progress for this deal. Please retry in a moment.'
        : `Deal confirmation changed (current state: ${latestDeal.status}) before checkout could start`
    );
  }

  // Clear stale unique keys from prior cancelled/rejected orders on this deal so retries never collide on E11000
  await Order.updateMany(
    {
      buyerId: buyerUser._id,
      listingId: listing._id,
      status: { $in: CLOSED_ORDER_STATUSES },
      $or: [{ dealId: activeDeal._id }, { idempotencyKey }],
    },
    { $unset: { dealId: 1, idempotencyKey: 1 } }
  );

  let orderResult;
  try {
    orderResult = await createLockedNegotiationOrder({
      buyerUser,
      listing,
      unitPrice: agreedPrice,
      quantity: 1,
      offerId: activeDeal.offerId || null,
      deal: activeDeal,
      idempotencyKey,
      source: 'DEAL',
      payload,
    });
  } catch (error) {
    if (error?.code === 11000 || error?.statusCode === 409) {
      const waitAttempts = error?.code === 11000 ? 30 : 3;
      const racedOrder = await findExistingDealOrder(
        activeDeal,
        buyerUser._id,
        waitAttempts,
        idempotencyKey
      );
      if (racedOrder) {
        await Deal.updateOne(
          { _id: activeDeal._id },
          { $set: { orderId: racedOrder._id, status: DEAL_STATUSES.ORDER_CREATED } }
        );
        return {
          order: racedOrder,
          listing: await Listing.findById(activeDeal.listingId),
          deal: activeDeal,
          idempotent: true,
        };
      }
    }
    await Deal.updateOne(
      {
        _id: activeDeal._id,
        status: DEAL_STATUSES.CUSTOMER_PROCEEDING,
        customerProceededAt: proceedingDeal.customerProceededAt,
      },
      {
        $set: {
          status: rollbackStatus,
          customerProceededAt: null,
        },
      }
    );
    throw error;
  }

  return { ...orderResult, deal: activeDeal, idempotent: false };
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

  if (method === DELIVERY_METHODS.SWAYYSL_DELIVERY) {
    const address = payload.shippingAddress || {};
    const required = ['fullName', 'line1', 'city', 'state', 'pincode', 'phone'];
    if (required.some((field) => !String(address[field] || '').trim())) {
      throw new ApiError(400, 'Complete the delivery address before choosing SWAYYSL Delivery');
    }
    if (!/^[0-9]{6}$/.test(String(address.pincode).trim())) {
      throw new ApiError(400, 'Enter a valid 6-digit delivery PIN code');
    }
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
  } else if (String(payload.deliverySpeed || '').toUpperCase() === 'EXPRESS') {
    order.deliveryMode = 'EXPRESS';
  } else {
    order.deliveryMode = 'STANDARD_COURIER';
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


// @desc    Unified Process-to-Buy entry point handling Deal, Offer, or online-eligible Buy Now listing
// @layer   Service
// @access  Private (Buyer)
// Ye function Process-to-Buy click par dealId, offerId ya direct Buy Now listing ke liye atomic order checkout session start karta hai.
export async function processToBuyOrder(buyerUser, payload = {}) {
  const { dealId, offerId, listingId, idempotencyKey } = payload;

  if (dealId) {
    return createOrderFromConfirmedDeal(buyerUser, dealId, payload);
  }
  if (offerId) {
    return createOrderFromAcceptedOffer(buyerUser, offerId, payload);
  }
  if (!listingId || !mongoose.Types.ObjectId.isValid(listingId)) {
    throw new ApiError(400, 'A valid dealId, offerId, or listingId is required to proceed to buy');
  }

  // Prefer an active seller-confirmed deal for this buyer on the same listing so negotiated price is never bypassed
  const buyerDeal = await Deal.findOne({
    listingId,
    buyerId: buyerUser._id,
    status: {
      $in: [
        DEAL_STATUSES.SELLER_CONFIRMED,
        DEAL_STATUSES.CONFIRMED,
        DEAL_STATUSES.CUSTOMER_PROCEEDING,
        DEAL_STATUSES.ORDER_CREATED,
        DEAL_STATUSES.PAYMENT_PENDING,
      ],
    },
  }).sort({ updatedAt: -1 });
  if (buyerDeal) {
    return createOrderFromConfirmedDeal(buyerUser, buyerDeal._id.toString(), payload);
  }

  const pendingDeal = await Deal.findOne({
    listingId,
    buyerId: buyerUser._id,
    status: DEAL_STATUSES.PENDING_CONFIRMATION,
  }).sort({ updatedAt: -1 });
  if (pendingDeal) {
    throw new ApiError(
      409,
      'Seller confirmation is still pending on your deal for this product. Please wait for the seller to confirm first.'
    );
  }

  const listing = await Listing.findById(listingId);
  if (!listing) throw new ApiError(404, 'Listing not found');
  if (listing.isOnlineCheckoutEnabled === false) {
    throw new ApiError(
      400,
      'This product requires chat negotiation & deal confirmation before online checkout'
    );
  }

  const key = idempotencyKey || `buy-now:${listing._id.toString()}:${buyerUser._id.toString()}`;
  const existingOrder = await Order.findOne({
    buyerId: buyerUser._id,
    listingId: listing._id,
    status: { $nin: CLOSED_ORDER_STATUSES },
  }).sort({ createdAt: -1 });
  if (existingOrder) {
    return { order: existingOrder, listing, idempotent: true };
  }

  const { order, listing: updatedListing } = await createLockedNegotiationOrder({
    buyerUser,
    listing,
    unitPrice: Number(listing.price),
    quantity: Math.max(1, Number(payload.quantity || 1)),
    idempotencyKey: key,
    source: 'BUY_NOW',
    payload,
  });

  return { order, listing: updatedListing, idempotent: false };
}

// @desc    Verify confirmed delivery arrangement, calculate server-authoritative totals & lock final checkout before Razorpay payment
// @layer   Service
// @access  Private (Order Buyer)
// Ye function final checkout summary calculate karke check karta hai ki selected delivery method fully confirmed hai aur buyer ne latest charges approve kiye hain.
export async function prepareFinalCheckout(buyerUser, payload = {}) {
  const orderId = payload.orderId;
  if (!orderId || !mongoose.Types.ObjectId.isValid(orderId)) {
    throw new ApiError(400, 'A valid orderId is required for final checkout');
  }

  const order = await Order.findById(orderId);
  if (!order) throw new ApiError(404, 'Order not found');
  if (order.buyerId.toString() !== buyerUser._id.toString()) {
    throw new ApiError(403, 'Not authorized to checkout this order');
  }
  if (
    [ORDER_STATUSES.CANCELLED, ORDER_STATUSES.REJECTED, ORDER_STATUSES.REFUNDED, ORDER_STATUSES.DELIVERED].includes(
      order.status
    )
  ) {
    throw new ApiError(400, `Cannot checkout an order in ${order.status} status`);
  }
  if (order.paymentStatus === PAYMENT_STATUSES.PAID) {
    return {
      order,
      summary: order.checkoutSummary || {
        productPrice: order.itemPrice,
        deliveryCharges: order.deliveryCharges || 0,
        taxAmount: order.taxAmount || 0,
        discountAmount: order.discountAmount || 0,
        totalPayable: order.totalAmount,
        chargesApprovedByBuyer: true,
        confirmedAt: order.checkoutConfirmedAt,
      },
      alreadyPaid: true,
    };
  }

  if (order.dealId) {
    const deal = await Deal.findById(order.dealId);
    if (!deal) throw new ApiError(404, 'Linked deal not found');
    if (
      [DEAL_STATUSES.CANCELLED, DEAL_STATUSES.REJECTED, DEAL_STATUSES.EXPIRED].includes(deal.status)
    ) {
      throw new ApiError(409, `Linked deal is ${deal.status.toLowerCase()} and cannot proceed to payment`);
    }
  }

  const listing = await Listing.findById(order.listingId);
  if (!listing) throw new ApiError(404, 'Listing associated with order not found');

  const deliveryRequest = order.deliveryRequestId
    ? await DeliveryRequest.findById(order.deliveryRequestId)
    : await DeliveryRequest.findOne({ orderId: order._id }).sort({ createdAt: -1 });
  const deliveryBooking = order.deliveryId
    ? await Delivery.findById(order.deliveryId)
    : deliveryRequest?.deliveryBookingId
      ? await Delivery.findById(deliveryRequest.deliveryBookingId)
      : null;

  if (!deliveryRequest && !deliveryBooking) {
    throw new ApiError(400, 'Select and confirm a delivery method before proceeding to final checkout');
  }

  const activeMethod = deliveryRequest?.deliveryMethod || order.deliveryMethod || DELIVERY_METHODS.SWAYYSL_DELIVERY;

  if (deliveryRequest) {
    if (
      [DELIVERY_REQUEST_STATUSES.REJECTED, DELIVERY_REQUEST_STATUSES.CANCELLED].includes(
        deliveryRequest.deliveryStatus
      )
    ) {
      throw new ApiError(
        409,
        `Your delivery request was ${deliveryRequest.deliveryStatus.toLowerCase()}. Please submit a new delivery option.`
      );
    }

    if (activeMethod === DELIVERY_METHODS.SELLER_DELIVERY) {
      if (!deliveryRequest.sellerConfirmation?.confirmed) {
        throw new ApiError(409, 'Waiting for the seller to accept your delivery request before checkout');
      }
      if (
        deliveryRequest.chargeApprovalStatus === CHARGE_APPROVAL_STATUSES.PENDING_BUYER_APPROVAL &&
        payload.confirmUpdatedCharges !== true
      ) {
        throw new ApiError(
          409,
          'Seller updated the delivery charges. Please review and approve the delivery fee before checkout.'
        );
      }
      if (deliveryRequest.deliveryStatus !== DELIVERY_REQUEST_STATUSES.ACCEPTED && !payload.confirmUpdatedCharges) {
        throw new ApiError(409, 'Delivery arrangement requires confirmation from both parties before checkout');
      }
    } else if (activeMethod === DELIVERY_METHODS.SELF_PICKUP) {
      if (
        !deliveryRequest.sellerConfirmation?.confirmed ||
        deliveryRequest.deliveryStatus !== DELIVERY_REQUEST_STATUSES.ACCEPTED
      ) {
        throw new ApiError(409, 'Waiting for the seller to confirm your pickup appointment before checkout');
      }
    } else if (activeMethod === DELIVERY_METHODS.MUTUAL_ARRANGEMENT) {
      if (
        !deliveryRequest.sellerConfirmation?.confirmed ||
        !deliveryRequest.buyerConfirmation?.confirmed ||
        deliveryRequest.deliveryStatus !== DELIVERY_REQUEST_STATUSES.ACCEPTED
      ) {
        throw new ApiError(409, 'Both buyer and seller must confirm the mutual meetup arrangement before checkout');
      }
    } else if (activeMethod === DELIVERY_METHODS.SWAYYSL_DELIVERY) {
      if (!deliveryRequest.serviceable) {
        throw new ApiError(400, 'Selected delivery address is outside SWAYYSL serviceable delivery zones');
      }
      if (!deliveryRequest.vehicleCategory && !deliveryBooking?.vehicleType) {
        throw new ApiError(400, 'Please select a SWAYYSL delivery vehicle before checkout');
      }
    }

    if (
      activeMethod === DELIVERY_METHODS.SELLER_DELIVERY &&
      deliveryRequest.chargeApprovalStatus === CHARGE_APPROVAL_STATUSES.PENDING_BUYER_APPROVAL &&
      payload.confirmUpdatedCharges === true
    ) {
      deliveryRequest.chargeApprovalStatus = CHARGE_APPROVAL_STATUSES.APPROVED;
      deliveryRequest.buyerConfirmation = {
        confirmed: true,
        confirmedBy: buyerUser._id,
        confirmedAt: new Date(),
        note: 'Approved updated delivery charges at final checkout',
      };
      deliveryRequest.deliveryStatus = DELIVERY_REQUEST_STATUSES.ACCEPTED;
      deliveryRequest.statusHistory.push({
        status: DELIVERY_REQUEST_STATUSES.ACCEPTED,
        changedBy: buyerUser._id,
        role: 'BUYER',
        note: 'Buyer approved updated seller delivery fee at final checkout',
      });
      await deliveryRequest.save();
    }
  }

  const productPrice = Math.round(Number(order.itemPrice || 0));
  const deliveryCharges = Math.round(
    Number(
      deliveryBooking?.quotation
        ? (deliveryBooking.quotation.baseFare || 0) +
            (deliveryBooking.quotation.distanceCharge || 0) +
            (deliveryBooking.quotation.handlingCharge || 0) +
            (deliveryBooking.quotation.waitingCharge || 0)
        : deliveryRequest?.deliveryCharge || 0
    )
  );
  const taxAmount = Math.round(
    Number(
      deliveryBooking?.quotation?.taxAmount ??
        deliveryRequest?.taxAmount ??
        0
    )
  );

  let extraCouponDiscount = 0;
  let couponId = null;
  if (payload.couponCode) {
    const code = String(payload.couponCode).trim().toUpperCase();
    const coupon = await SellerCoupon.findOne({
      code,
      sellerId: order.sellerId,
      isActive: true,
    });
    if (!coupon) throw new ApiError(400, 'Coupon code not found or inactive');
    if (coupon.expiresAt && new Date(coupon.expiresAt) < new Date()) {
      throw new ApiError(400, 'Coupon has expired');
    }
    if (coupon.usageLimit > 0 && coupon.usedCount >= coupon.usageLimit) {
      throw new ApiError(400, 'Coupon usage limit reached');
    }
    if (productPrice < Number(coupon.minOrderValue || 0)) {
      throw new ApiError(400, `Minimum order ₹${coupon.minOrderValue} required for coupon ${code}`);
    }
    extraCouponDiscount =
      coupon.discountType === 'PERCENTAGE'
        ? Math.min(productPrice, Math.round((productPrice * Number(coupon.discountValue || 0)) / 100))
        : Math.min(productPrice, Math.round(Number(coupon.discountValue || 0)));
    couponId = coupon._id;
  }

  const totalPayable = Math.max(1, productPrice - extraCouponDiscount + deliveryCharges + taxAmount);

  order.deliveryMethod = activeMethod;
  if (deliveryRequest) order.deliveryRequestId = deliveryRequest._id;
  order.deliveryCharges = deliveryCharges;
  order.taxAmount = taxAmount;
  order.discountAmount = Number(order.discountAmount || 0) + extraCouponDiscount;
  order.totalAmount = totalPayable;
  order.paymentMethod = 'RAZORPAY';
  if (payload.paymentPreference) {
    order.paymentPreference = String(payload.paymentPreference).toUpperCase();
  }
  order.checkoutConfirmedAt = new Date();
  order.checkoutSummary = {
    productPrice,
    deliveryCharges,
    taxAmount,
    discountAmount: order.discountAmount,
    platformFee: order.platformFee || 0,
    totalPayable,
    chargesApprovedByBuyer: true,
    deliveryRequestStatus: deliveryRequest?.deliveryStatus || 'CONFIRMED',
    confirmedAt: new Date(),
  };

  if (order.status === ORDER_STATUSES.AWAITING_DELIVERY_SELECTION) {
    order.status = ORDER_STATUSES.PENDING_PAYMENT;
    order.paymentExpiresAt = new Date(Date.now() + 15 * 60 * 1000);
    order.statusHistory.push({
      status: ORDER_STATUSES.PENDING_PAYMENT,
      note: `Final checkout confirmed. Total payable: ₹${totalPayable.toLocaleString('en-IN')}`,
      actorId: buyerUser._id,
      updatedAt: new Date(),
    });
  }
  await order.save();

  const existingTx = await Transaction.findOne({
    orderId: order._id,
    type: TRANSACTION_TYPES.ORDER_PAYMENT,
  });
  if (existingTx) {
    existingTx.grossAmount = totalPayable;
    existingTx.netAmount = Math.max(0, totalPayable - Number(order.platformFee || 0));
    if (couponId) {
      existingTx.metadata = { ...(existingTx.metadata || {}), couponId };
    }
    await existingTx.save();
  } else {
    await Transaction.create({
      sellerId: order.sellerId,
      orderId: order._id,
      type: TRANSACTION_TYPES.ORDER_PAYMENT,
      grossAmount: totalPayable,
      platformFee: order.platformFee || 0,
      netAmount: Math.max(0, totalPayable - Number(order.platformFee || 0)),
      status: TRANSACTION_STATUSES.PENDING,
      provider: 'RAZORPAY',
      reference: `TXN-${order.orderNumber}`,
      metadata: couponId ? { couponId } : {},
    });
  }

  const sellerProfile = await Seller.findOne({ userId: order.sellerId }).select(
    'displayName businessName city state verified'
  );

  return {
    order,
    deliveryRequest,
    deliveryBooking,
    listing,
    seller: sellerProfile,
    summary: order.checkoutSummary,
  };
}

// @desc    Build method-specific live tracking timeline for SWAYYSL, Seller Delivery, Self Pickup & Mutual Arrangement
// @layer   Service
// @access  Private (Order Buyer / Seller / Admin)
// Ye function order ke selected delivery method ke hisaab se exact live tracking steps, timestamps aur authorized pickup OTP return karta hai.
export async function getOrderTrackingTimeline(
  orderId,
  userId,
  userRole,
  sellerTenantId = null,
  isStaffMember = false,
  sellerPermissions = []
) {
  const order = await getOrderById(
    orderId,
    userId,
    userRole,
    sellerTenantId,
    isStaffMember,
    sellerPermissions
  );

  const [deliveryRequest, deliveryBooking, payments] = await Promise.all([
    order.deliveryRequestId
      ? DeliveryRequest.findById(order.deliveryRequestId)
          .select('+pickupOtpEncrypted')
          .populate('assignedDeliveryPartnerId', 'name phone vehicleType vehicleNumber rating')
      : DeliveryRequest.findOne({ orderId: order._id })
          .sort({ createdAt: -1 })
          .select('+pickupOtpEncrypted')
          .populate('assignedDeliveryPartnerId', 'name phone vehicleType vehicleNumber rating'),
    order.deliveryId
      ? Delivery.findById(order.deliveryId)
          .select('+pickupOtpPreview +deliveryOtpPreview')
          .populate('riderId', 'name phone vehicleType vehicleNumber rating currentLocation')
      : Promise.resolve(null),
    Payment.find({ orderId: order._id })
      .sort({ attemptNumber: -1, createdAt: -1 })
      .select('paymentNumber attemptNumber amount status method razorpayOrderId razorpayPaymentId paidAt failedAt failureReason createdAt'),
  ]);

  const method = deliveryRequest?.deliveryMethod || order.deliveryMethod || DELIVERY_METHODS.SWAYYSL_DELIVERY;
  const isPaid = [PAYMENT_STATUSES.PAID, PAYMENT_STATUSES.CAPTURED].includes(order.paymentStatus);
  const viewerIsBuyer = order.buyerId._id.toString() === userId.toString();
  const viewerIsSellerOrAdmin =
    order.sellerId._id.toString() === userId.toString() || ['ADMIN', 'SUPER_ADMIN'].includes(userRole);

  let stages = [];
  if (method === DELIVERY_METHODS.SELF_PICKUP) {
    const scheduled = Boolean(deliveryRequest?.pickupSchedule?.preferredDate || deliveryRequest);
    const sellerReady =
      Boolean(deliveryRequest?.sellerConfirmation?.confirmed) ||
      [
        ORDER_STATUSES.READY_FOR_PICKUP,
        ORDER_STATUSES.PROCESSING,
        ORDER_STATUSES.CONFIRMED,
        ORDER_STATUSES.DELIVERED,
      ].includes(order.status);
    const otpVerified = Boolean(deliveryRequest?.pickupOtpVerifiedAt) || order.status === ORDER_STATUSES.DELIVERED;
    const customerArrived =
      order.status === ORDER_STATUSES.READY_FOR_PICKUP ||
      Boolean(deliveryRequest?.pickupOtpVerifiedAt) ||
      order.status === ORDER_STATUSES.DELIVERED;
    const collected = order.status === ORDER_STATUSES.DELIVERED;

    stages = [
      { key: 'PICKUP_SCHEDULED', label: 'Pickup Scheduled', completed: scheduled },
      { key: 'SELLER_READY', label: 'Seller Ready', completed: sellerReady && isPaid },
      { key: 'CUSTOMER_ARRIVED', label: 'Customer Arrived', completed: customerArrived && isPaid },
      { key: 'OTP_VERIFIED', label: 'OTP Verified', completed: otpVerified },
      { key: 'COLLECTED', label: 'Collected', completed: collected },
    ];
  } else if (method === DELIVERY_METHODS.MUTUAL_ARRANGEMENT) {
    const arrangementConfirmed = Boolean(
      deliveryRequest?.buyerConfirmation?.confirmed && deliveryRequest?.sellerConfirmation?.confirmed
    );
    const meetingScheduled =
      arrangementConfirmed &&
      Boolean(deliveryRequest?.mutualArrangement?.meetingLocation || deliveryRequest?.mutualArrangement?.proposedDate);
    const handoverInitiated =
      isPaid &&
      [
        ORDER_STATUSES.PROCESSING,
        ORDER_STATUSES.READY_FOR_PICKUP,
        ORDER_STATUSES.OUT_FOR_DELIVERY,
        ORDER_STATUSES.DELIVERED,
      ].includes(order.status);
    const otpVerified = Boolean(deliveryRequest?.pickupOtpVerifiedAt) || order.status === ORDER_STATUSES.DELIVERED;
    const completed = order.status === ORDER_STATUSES.DELIVERED;

    stages = [
      { key: 'ARRANGEMENT_CONFIRMED', label: 'Arrangement Confirmed', completed: arrangementConfirmed },
      { key: 'MEETING_SCHEDULED', label: 'Meeting Scheduled', completed: meetingScheduled && isPaid },
      { key: 'HANDOVER_INITIATED', label: 'Handover Initiated', completed: handoverInitiated },
      { key: 'OTP_VERIFIED', label: 'OTP Verified', completed: otpVerified },
      { key: 'COMPLETED', label: 'Completed', completed: completed },
    ];
  } else if (method === DELIVERY_METHODS.SELLER_DELIVERY) {
    const sellerAccepted =
      Boolean(deliveryRequest?.sellerConfirmation?.confirmed) ||
      [
        ORDER_STATUSES.ACCEPTED,
        ORDER_STATUSES.PROCESSING,
        ORDER_STATUSES.READY_FOR_PICKUP,
        ORDER_STATUSES.SHIPPED,
        ORDER_STATUSES.OUT_FOR_DELIVERY,
        ORDER_STATUSES.DELIVERED,
      ].includes(order.status);
    const preparing =
      isPaid &&
      [
        ORDER_STATUSES.PROCESSING,
        ORDER_STATUSES.READY_FOR_PICKUP,
        ORDER_STATUSES.SHIPPED,
        ORDER_STATUSES.OUT_FOR_DELIVERY,
        ORDER_STATUSES.DELIVERED,
      ].includes(order.status);
    const dispatched = [
      ORDER_STATUSES.SHIPPED,
      ORDER_STATUSES.OUT_FOR_DELIVERY,
      ORDER_STATUSES.DELIVERED,
    ].includes(order.status);
    const inTransit = [ORDER_STATUSES.OUT_FOR_DELIVERY, ORDER_STATUSES.DELIVERED].includes(order.status);
    const delivered = order.status === ORDER_STATUSES.DELIVERED;

    stages = [
      { key: 'SELLER_ACCEPTED', label: 'Seller Accepted', completed: sellerAccepted && isPaid },
      { key: 'PREPARING_PACKAGE', label: 'Preparing Package', completed: preparing },
      { key: 'DISPATCHED', label: 'Dispatched', completed: dispatched },
      { key: 'IN_TRANSIT', label: 'In Transit', completed: inTransit },
      { key: 'DELIVERED', label: 'Delivered', completed: delivered },
    ];
  } else {
    const dStatus = deliveryBooking?.status || '';
    const riderAssigned =
      Boolean(deliveryBooking?.riderId || deliveryRequest?.assignedDeliveryPartnerId) ||
      ['RIDER_ASSIGNED', 'RIDER_ACCEPTED', 'REACHED_PICKUP', 'PICKED_UP', 'IN_TRANSIT', 'REACHED_DESTINATION', 'DELIVERED'].includes(dStatus);
    const pickedUp =
      ['PICKED_UP', 'IN_TRANSIT', 'REACHED_DESTINATION', 'DELIVERED'].includes(dStatus) ||
      [ORDER_STATUSES.SHIPPED, ORDER_STATUSES.OUT_FOR_DELIVERY, ORDER_STATUSES.DELIVERED].includes(order.status);
    const inTransit =
      ['IN_TRANSIT', 'REACHED_DESTINATION', 'DELIVERED'].includes(dStatus) ||
      [ORDER_STATUSES.OUT_FOR_DELIVERY, ORDER_STATUSES.DELIVERED].includes(order.status);
    const outForDelivery =
      ['REACHED_DESTINATION', 'DELIVERED'].includes(dStatus) ||
      [ORDER_STATUSES.OUT_FOR_DELIVERY, ORDER_STATUSES.DELIVERED].includes(order.status);
    const delivered = dStatus === 'DELIVERED' || order.status === ORDER_STATUSES.DELIVERED;
    const sellerProcessing =
      isPaid &&
      (riderAssigned ||
        pickedUp ||
        [
          ORDER_STATUSES.CONFIRMED,
          ORDER_STATUSES.ACCEPTED,
          ORDER_STATUSES.PROCESSING,
          ORDER_STATUSES.READY_FOR_PICKUP,
        ].includes(order.status));

    stages = [
      { key: 'ORDER_PLACED', label: 'Order Placed', completed: true },
      { key: 'PAYMENT_SUCCESSFUL', label: 'Payment Successful', completed: isPaid },
      { key: 'SELLER_PROCESSING', label: 'Seller Processing', completed: sellerProcessing },
      { key: 'DELIVERY_ASSIGNED', label: 'Delivery Assigned', completed: riderAssigned },
      { key: 'PICKED_UP', label: 'Product Picked Up', completed: pickedUp },
      { key: 'IN_TRANSIT', label: 'In Transit', completed: inTransit },
      { key: 'OUT_FOR_DELIVERY', label: 'Out for Delivery', completed: outForDelivery },
      { key: 'DELIVERED', label: 'Delivered', completed: delivered },
    ];
  }

  let firstPendingFound = false;
  const timeline = stages.map((stage) => {
    if (stage.completed) {
      return { ...stage, state: 'completed' };
    }
    if (!firstPendingFound) {
      firstPendingFound = true;
      return { ...stage, state: 'active' };
    }
    return { ...stage, state: 'pending' };
  });

  const pickupOtpForBuyer =
    viewerIsBuyer &&
    [DELIVERY_METHODS.SELF_PICKUP, DELIVERY_METHODS.MUTUAL_ARRANGEMENT].includes(method) &&
    deliveryRequest?.pickupOtpEncrypted
      ? decryptOtpForHolder(deliveryRequest.pickupOtpEncrypted)
      : '';

  const riderDeliveryOtpForBuyer =
    viewerIsBuyer && method === DELIVERY_METHODS.SWAYYSL_DELIVERY && deliveryBooking?.deliveryOtpPreview
      ? deliveryBooking.deliveryOtpPreview
      : '';

  const courierPickupOtpForSeller =
    viewerIsSellerOrAdmin && method === DELIVERY_METHODS.SWAYYSL_DELIVERY && deliveryBooking?.pickupOtpPreview
      ? deliveryBooking.pickupOtpPreview
      : '';

  const sanitizedDeliveryRequest = deliveryRequest ? deliveryRequest.toObject() : null;
  if (sanitizedDeliveryRequest) {
    delete sanitizedDeliveryRequest.pickupOtpHash;
    delete sanitizedDeliveryRequest.pickupOtpEncrypted;
  }
  const sanitizedDeliveryBooking = deliveryBooking ? deliveryBooking.toObject() : null;
  if (sanitizedDeliveryBooking) {
    delete sanitizedDeliveryBooking.pickupOtpPreview;
    delete sanitizedDeliveryBooking.deliveryOtpPreview;
  }

  return {
    order,
    deliveryMethod: method,
    deliveryRequest: sanitizedDeliveryRequest,
    deliveryBooking: sanitizedDeliveryBooking,
    payments,
    latestPayment: payments[0] || null,
    pickupOtpForBuyer,
    riderDeliveryOtpForBuyer,
    courierPickupOtpForSeller,
    timeline,
  };
}
