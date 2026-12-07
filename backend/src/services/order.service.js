import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { Order, ORDER_STATUSES, PAYMENT_STATUSES } from '../models/Order.js';
import { Listing, LISTING_STATUSES, INVENTORY_STATUSES } from '../models/Listing.js';
import { Offer, OFFER_STATUSES } from '../models/Offer.js';
import { Reservation, RESERVATION_STATUSES } from '../models/Reservation.js';
import { SellerCoupon } from '../models/SellerCoupon.js';
import { Seller } from '../models/Seller.js';
import { PlatformConfig } from '../models/PlatformConfig.js';
import { Transaction, TRANSACTION_STATUSES, TRANSACTION_TYPES } from '../models/Transaction.js';
import { NOTIFICATION_TYPES } from '../models/Notification.js';
import { ApiError } from '../utils/ApiError.js';
import { env } from '../config/env.js';
import { createNotification } from './notification.service.js';
import { upsertBuyerLead } from './lead.service.js';
import { recordAnalyticsEvent } from './analyticsRecorder.service.js';
import { emitAdminEvent } from '../socket/index.js';

const ALLOWED_SELLER_TRANSITIONS = {
  [ORDER_STATUSES.NEW]: [ORDER_STATUSES.ACCEPTED, ORDER_STATUSES.REJECTED],
  [ORDER_STATUSES.ACCEPTED]: [ORDER_STATUSES.PROCESSING, ORDER_STATUSES.CANCELLED],
  [ORDER_STATUSES.PROCESSING]: [ORDER_STATUSES.SHIPPED, ORDER_STATUSES.CANCELLED],
  [ORDER_STATUSES.SHIPPED]: [ORDER_STATUSES.DELIVERED],
  [ORDER_STATUSES.RETURN_REQUESTED]: [ORDER_STATUSES.REFUNDED],
};

function maskPhone(phone = '') {
  const clean = phone.replace(/\s+/g, '');
  if (!clean) return 'Hidden for privacy';
  if (clean.length <= 4) return 'XXXX';
  return `${'X'.repeat(clean.length - 4)}${clean.slice(-4)}`;
}

async function getCommissionRate() {
  const config = await PlatformConfig.findOne({ key: 'GLOBAL' }).select('commissionRate');
  return config?.commissionRate ?? env.defaultCommissionRate ?? 0.02;
}

export async function createOrderForListing(buyerUser, listingId, payload) {
  const listing = await Listing.findById(listingId);
  if (!listing) throw new ApiError(404, 'Listing not found');
  if (listing.status !== LISTING_STATUSES.ACTIVE) {
    throw new ApiError(400, 'This listing is not available for purchase');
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

  const quantity = Math.max(1, Number(payload.quantity) || 1);
  const matchingReservation = await Reservation.findOne({
    listingId: listing._id,
    buyerId: buyerUser._id,
    status: RESERVATION_STATUSES.ACTIVE,
  });

  // Never trust client-submitted agreedPrice; resolve accepted offer price directly from DB
  let unitPrice = listing.price;
  const acceptedOffer = matchingReservation?.offerId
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
      { new: true }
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
        { new: true }
      );
      if (!claimedReservation) {
        throw new ApiError(409, 'Reservation is no longer active');
      }
      updatedListing = await Listing.findOneAndUpdate(
        {
          _id: listing._id,
          status: LISTING_STATUSES.ACTIVE,
          inventoryQuantity: { $gte: quantity },
        },
        {
          $inc: {
            inventoryQuantity: -quantity,
            reservedQuantity: -claimedReservation.quantity,
          },
        },
        { new: true }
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
        { new: true }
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

    const commissionRate = await getCommissionRate();
    const platformFee = Math.round(itemPrice * commissionRate);
    const totalAmount = itemPrice;
    const netSellerAmount = Math.max(0, itemPrice - platformFee);

    const orderNumber = `ORD-${Date.now().toString().slice(-6)}-${crypto
      .randomBytes(2)
      .toString('hex')
      .toUpperCase()}`;

    // All new orders start with PENDING payment until verified payment or confirmed COD handover
    const order = await Order.create({
      orderNumber,
      listingId: listing._id,
      sellerId: listing.sellerId,
      buyerId: buyerUser._id,
      quantity,
      itemPrice,
      platformFee,
      totalAmount,
      status: ORDER_STATUSES.NEW,
      paymentStatus: PAYMENT_STATUSES.PENDING,
      paymentMethod: payload.paymentMethod || 'COD',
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
          status: ORDER_STATUSES.NEW,
          note: appliedCouponCode
            ? `Order placed with coupon ${appliedCouponCode} (-₹${discountAmount})`
            : 'Order placed by buyer (awaiting payment / confirmation)',
          actorId: buyerUser._id,
          updatedAt: new Date(),
        },
      ],
    });

    await Transaction.create({
      sellerId: listing.sellerId,
      orderId: order._id,
      type: TRANSACTION_TYPES.ORDER_PAYMENT,
      grossAmount: itemPrice,
      platformFee,
      netAmount: netSellerAmount,
      status: TRANSACTION_STATUSES.PENDING,
      provider: payload.paymentMethod === 'RAZORPAY' ? 'RAZORPAY' : 'PLATFORM',
      reference: orderNumber,
      metadata: {
        listingTitle: listing.title,
        couponCode: appliedCouponCode,
        discountAmount,
        paymentMethod: payload.paymentMethod || 'COD',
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

  const razorpayConfigured = Boolean(env.razorpayKeyId && env.razorpayKeySecret);
  if (!razorpayConfigured) {
    return {
      razorpayConfigured: false,
      mode: 'UNCONFIGURED',
      message: 'Razorpay credentials (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET) are not configured on backend.',
      orderId: order._id,
      amount: order.totalAmount,
      currency: 'INR',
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
  };
}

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

  order.paymentStatus = PAYMENT_STATUSES.PAID;
  order.paymentMethod = 'RAZORPAY';
  order.statusHistory.push({
    status: order.status,
    note: `Online payment verified (${razorpayPaymentId})`,
    actorId: buyerId,
    updatedAt: new Date(),
  });
  await order.save();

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

  await createNotification({
    userId: order.sellerId,
    type: NOTIFICATION_TYPES.PAYMENT_RECEIVED,
    title: `Payment verified for ${order.orderNumber}`,
    body: `Buyer completed verified Razorpay payment of ₹${order.totalAmount.toLocaleString('en-IN')}.`,
    link: '/seller/orders',
    metadata: { orderId: order._id },
  });

  return { verified: true, order };
}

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

export async function listBuyerOrders(buyerId) {
  return Order.find({ buyerId })
    .sort({ createdAt: -1 })
    .populate('listingId', 'title price images category')
    .populate('sellerId', 'name location.city');
}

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

export async function cancelOrderByBuyer(orderId, buyerId, reason) {
  const order = await Order.findById(orderId);
  if (!order) throw new ApiError(404, 'Order not found');
  if (order.buyerId.toString() !== buyerId.toString()) {
    throw new ApiError(403, 'Not authorized');
  }
  if (![ORDER_STATUSES.NEW, ORDER_STATUSES.ACCEPTED, ORDER_STATUSES.PROCESSING].includes(order.status)) {
    throw new ApiError(400, 'Order can no longer be cancelled after shipment');
  }

  const wasPaid = order.paymentStatus === PAYMENT_STATUSES.PAID;
  order.status = ORDER_STATUSES.CANCELLED;
  order.cancellationReason = reason || 'Cancelled by buyer';
  if (wasPaid) {
    order.paymentStatus = PAYMENT_STATUSES.REFUNDED;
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

  if (wasPaid) {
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
        metadata: { reason: order.cancellationReason },
      });
    }
  } else {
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

  return order;
}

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
