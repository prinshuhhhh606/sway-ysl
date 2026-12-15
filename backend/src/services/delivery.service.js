import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import {
  Delivery,
  DELIVERY_METHODS,
  DELIVERY_PAYMENT_STATUSES,
  DELIVERY_STATUSES,
} from '../models/Delivery.js';
import { DeliveryBoy, RIDER_VERIFICATION_STATUSES } from '../models/DeliveryBoy.js';
import { DeliveryPricing } from '../models/DeliveryPricing.js';
import { Vehicle } from '../models/Vehicle.js';
import { Order, ORDER_STATUSES, PAYMENT_STATUSES } from '../models/Order.js';
import { Listing, INVENTORY_STATUSES, LISTING_STATUSES } from '../models/Listing.js';
import { SELLER_APPROVAL_STATUSES, Seller } from '../models/Seller.js';
import { Transaction, TRANSACTION_STATUSES, TRANSACTION_TYPES } from '../models/Transaction.js';
import { RIDER_STATUSES, User, USER_ROLES } from '../models/User.js';
import { Deal, DEAL_COMPLETION_STATUSES, DEAL_STATUSES } from '../models/Deal.js';
import { NOTIFICATION_TYPES } from '../models/Notification.js';
import { JOB_TYPES } from '../models/ScheduledJob.js';
import { env } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';
import { createNotification } from './notification.service.js';
import { cancelEntityJobs, enqueueScheduledJob } from './jobQueue.service.js';
import { recordAuditLog } from './audit.service.js';
import { recordAnalyticsEvent } from './analyticsRecorder.service.js';
import { disconnectUserSockets, emitAdminEvent, emitToDelivery, emitToUser } from '../socket/index.js';
import {
  buildDeliveryQuotations,
  getDeliveryConfiguration,
} from './deliveryPricing.service.js';
import {
  dispatchDeliveryToNextRider,
  retryPendingDeliveriesForRider,
} from './deliveryAssignment.service.js';

// @desc    Generate cryptographically random 6-digit OTP code for pickup or doorstep delivery confirmation
// @layer   Security Helper
// @access  Internal
// Ye helper pickup aur delivery OTP verify karne ke liye 6-digit random numeric code banata hai.
function generateOtpCode() {
  return String(crypto.randomInt(100000, 999999));
}

// @desc    Hash 6-digit OTP code using server secret salt before storing in MongoDB
// @layer   Security Helper
// @access  Internal
// Ye helper OTP code ko server secret ke saath SHA-256 hash karta hai taaki plaintext OTP leak na ho.
function hashOtp(code) {
  return crypto
    .createHash('sha256')
    .update(`${env.jwtSecret}:delivery-otp:${String(code).trim()}`)
    .digest('hex');
}

// @desc    Timing-safe comparison of candidate OTP string against stored SHA-256 hash
// @layer   Security Helper
// @access  Internal
// Ye helper candidate OTP hash ko constant-time crypto.timingSafeEqual se match karta hai.
function safeCompareOtp(candidate, expectedHash) {
  if (!candidate || !expectedHash) return false;
  const candidateHash = hashOtp(candidate);
  const a = Buffer.from(candidateHash, 'hex');
  const b = Buffer.from(expectedHash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// @desc    Mask phone digits leaving only last 4 digits exposed publicly across delivery cards
// @layer   Privacy Helper
// @access  Internal
// Ye helper contact numbers ko mask karta hai privacy protection ke liye.
function maskPhone(phone = '') {
  const digits = String(phone || '').replace(/\s+/g, '');
  if (!digits) return 'Hidden';
  if (digits.length <= 4) return 'XXXX';
  return `${'X'.repeat(Math.max(4, digits.length - 4))}${digits.slice(-4)}`;
}

// @desc    Generate unique human-readable delivery booking reference number
// @layer   Helper
// @access  Internal
// Ye helper unique booking number (e.g. DEL-TIMESTAMP-RANDOM) create karta hai.
function generateBookingNumber() {
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `DEL-${Date.now().toString().slice(-6)}-${suffix}`;
}

// @desc    Verify Razorpay payment capture status against Razorpay REST API when configured
// @layer   Payment Verification Helper
// @access  Internal
// Ye helper live environment me Razorpay API se payment status (`captured`/`authorized`) verify karta hai.
async function verifyRazorpayPaymentViaApi(razorpayPaymentId) {
  const shouldFetch =
    env.nodeEnv !== 'test' &&
    Boolean(env.razorpayKeyId && env.razorpayKeySecret) &&
    env.razorpayVerifyFetch;
  if (!shouldFetch) return { checked: false, status: 'skipped_in_test' };

  const auth = Buffer.from(`${env.razorpayKeyId}:${env.razorpayKeySecret}`).toString('base64');
  const res = await fetch(`https://api.razorpay.com/v1/payments/${razorpayPaymentId}`, {
    method: 'GET',
    headers: { Authorization: `Basic ${auth}` },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) {
    throw new ApiError(502, 'Could not verify payment status with Razorpay gateway');
  }
  const data = await res.json();
  if (!['captured', 'authorized'].includes(data.status)) {
    throw new ApiError(400, `Payment is in "${data.status}" state and not completed`);
  }
  return { checked: true, status: data.status };
}

// @desc    Project a Delivery document safely for a specific actor role without leaking OTPs or unauthorized contacts
// @layer   Serializer
// @access  Internal
// Ye serializer delivery response ko role (BUYER, SELLER, RIDER, ADMIN) ke hisaab se sanitize karta hai — Pickup OTP sirf Seller/Admin aur Delivery OTP sirf Buyer ko dikhta hai.
export function serializeDeliveryForActor(doc, actorRole = 'BUYER') {
  if (!doc) return null;
  const obj = typeof doc.toObject === 'function' ? doc.toObject() : { ...doc };
  const pickupOtp = obj.pickupOtpPreview || '';
  const deliveryOtp = obj.deliveryOtpPreview || '';

  delete obj.pickupOtpHash;
  delete obj.pickupOtpPreview;
  delete obj.deliveryOtpHash;
  delete obj.deliveryOtpPreview;

  if (obj.pickup) delete obj.pickup.phone;
  if (obj.dropoff) delete obj.dropoff.phone;

  if (actorRole === 'SELLER' || actorRole === 'ADMIN') {
    if (pickupOtp) obj.pickupOtp = pickupOtp;
  }
  if (actorRole === 'BUYER') {
    if (deliveryOtp) obj.deliveryOtp = deliveryOtp;
  }

  obj.riderEarning = Number(obj.riderEarningAmount || 0);

  return obj;
}

// @desc    Verify whether actor is buyer, seller, assigned rider, or admin on a Delivery record
// @layer   Authorization Helper
// @access  Internal
// Ye helper delivery record par IDOR check karta hai ki request authorized participant ya admin dwara hi aayi hai.
function resolveDeliveryViewerRole(delivery, actorUser) {
  const uid = actorUser._id.toString();
  if (actorUser.hasAnyRole(USER_ROLES.ADMIN, USER_ROLES.SUPER_ADMIN)) return 'ADMIN';
  if (delivery.buyerId?._id?.toString?.() === uid || delivery.buyerId?.toString?.() === uid) return 'BUYER';
  if (delivery.sellerId?._id?.toString?.() === uid || delivery.sellerId?.toString?.() === uid) return 'SELLER';
  if (delivery.riderUserId?._id?.toString?.() === uid || delivery.riderUserId?.toString?.() === uid) return 'RIDER';
  return null;
}

// @desc    Build transparent customer delivery quotation across all 4 vehicle categories before booking
// @layer   Service
// @access  Private (Buyer)
// Ye function delivery service ke 'quoteDeliveryOptions' operation se related hai — order/listing se server-side capacity, serviceability aur fare comparison return karta hai.
export async function quoteDeliveryOptions(buyerUser, payload) {
  const { orderId, listingId, pickup = {}, dropoff = {}, waitingMinutes = 0, deliverySpeed = 'STANDARD' } = payload;

  let order = null;
  let listing = null;
  let productAmount = 0;

  if (orderId) {
    order = await Order.findById(orderId);
    if (!order) throw new ApiError(404, 'Order not found');
    if (order.buyerId.toString() !== buyerUser._id.toString()) {
      throw new ApiError(403, 'Not authorized to request delivery quotes for this order');
    }
    listing = await Listing.findById(order.listingId);
    productAmount = order.itemPrice;
  } else if (listingId) {
    listing = await Listing.findById(listingId);
    if (!listing) throw new ApiError(404, 'Listing not found');
    if (listing.sellerId.toString() === buyerUser._id.toString()) {
      throw new ApiError(400, 'Cannot book buyer delivery for your own listing');
    }
    productAmount = listing.price;
  } else {
    throw new ApiError(400, 'Either orderId or listingId is required to quote delivery');
  }

  if (!listing) throw new ApiError(404, 'Associated listing not found');

  const sellerProfile = await Seller.findOne({ userId: listing.sellerId }).select(
    'displayName businessName businessAddress address city state pincode phone businessPhone'
  );

  const effectivePickup = {
    contactName:
      pickup.contactName || sellerProfile?.displayName || sellerProfile?.businessName || 'Seller',
    addressLine:
      pickup.addressLine ||
      sellerProfile?.businessAddress?.line1 ||
      sellerProfile?.address ||
      listing.location?.area ||
      listing.location?.city ||
      'Pickup Location',
    area: pickup.area || listing.location?.area || '',
    city: pickup.city || listing.location?.city || sellerProfile?.city || '',
    state: pickup.state || listing.location?.state || sellerProfile?.state || '',
    pincode: pickup.pincode || listing.location?.pincode || sellerProfile?.pincode || '',
    lat: pickup.lat ?? listing.location?.lat,
    lng: pickup.lng ?? listing.location?.lng,
  };

  const effectiveDropoff = {
    fullName: dropoff.fullName || order?.shippingAddress?.fullName || buyerUser.name,
    addressLine: dropoff.addressLine || order?.shippingAddress?.line1 || '',
    city: dropoff.city || order?.shippingAddress?.city || buyerUser.location?.city || '',
    state: dropoff.state || order?.shippingAddress?.state || buyerUser.location?.state || '',
    pincode: dropoff.pincode || order?.shippingAddress?.pincode || buyerUser.location?.pincode || '',
    lat: dropoff.lat,
    lng: dropoff.lng,
  };

  const quotationSummary = await buildDeliveryQuotations({
    listing,
    productAmount,
    pickup: effectivePickup,
    dropoff: effectiveDropoff,
    waitingMinutes,
    deliverySpeed,
  });

  return {
    orderId: order?._id || null,
    orderNumber: order?.orderNumber || null,
    listingId: listing._id,
    listingTitle: listing.title,
    ...quotationSummary,
  };
}

// @desc    Confirm customer-selected vehicle & addresses, enforce capacity/service zone checks & create Delivery booking
// @layer   Service
// @access  Private (Buyer)
// Ye function delivery service ke 'createDeliveryBooking' operation se related hai — idempotent booking create karta hai aur payment confirmation tak rider auto-assign hone se rokta hai.
export async function createDeliveryBooking(buyerUser, payload, requestMeta = {}) {
  const idempotencyKey = String(payload.idempotencyKey || requestMeta.idempotencyKey || '').trim();
  const { orderId, vehicleType, pickup = {}, dropoff = {}, instructions = '', paymentMethod = 'RAZORPAY' } = payload;

  const order = await Order.findById(orderId);
  if (!order) throw new ApiError(404, 'Order not found');
  if (order.buyerId.toString() !== buyerUser._id.toString()) {
    throw new ApiError(403, 'Not authorized to book delivery for this order');
  }
  if (
    [
      ORDER_STATUSES.SHIPPED,
      ORDER_STATUSES.OUT_FOR_DELIVERY,
      ORDER_STATUSES.RETURN_REQUESTED,
      ORDER_STATUSES.CANCELLED,
      ORDER_STATUSES.REJECTED,
      ORDER_STATUSES.REFUNDED,
      ORDER_STATUSES.DELIVERED,
    ].includes(order.status)
  ) {
    throw new ApiError(400, `Cannot book delivery for an order in ${order.status} status`);
  }
  if (
    order.deliveryMethod &&
    order.deliveryMethod !== DELIVERY_METHODS.SWAYYSL_DELIVERY
  ) {
    throw new ApiError(
      400,
      `Order is already configured for ${order.deliveryMethod.replace(/_/g, ' ')}`
    );
  }

  if (idempotencyKey) {
    const dup = await Delivery.findOne({
      buyerId: buyerUser._id,
      orderId: order._id,
      idempotencyKey,
      status: { $ne: DELIVERY_STATUSES.CANCELLED },
    });
    if (dup) {
      return { delivery: serializeDeliveryForActor(dup, 'BUYER'), order, idempotent: true };
    }
  }

  const existingActive = await Delivery.findOne({
    orderId: order._id,
    status: { $nin: [DELIVERY_STATUSES.CANCELLED, DELIVERY_STATUSES.FAILED, DELIVERY_STATUSES.REFUNDED] },
  });
  if (existingActive) {
    throw new ApiError(409, 'An active delivery booking already exists for this order');
  }

  const listing = await Listing.findById(order.listingId);
  if (!listing) throw new ApiError(404, 'Associated listing not found');
  if (![LISTING_STATUSES.ACTIVE, LISTING_STATUSES.RESERVED].includes(listing.status)) {
    throw new ApiError(400, 'Listing is no longer available for delivery booking');
  }
  if (
    Array.isArray(listing.supportedDeliveryMethods) &&
    listing.supportedDeliveryMethods.length > 0 &&
    !listing.supportedDeliveryMethods.includes(DELIVERY_METHODS.SWAYYSL_DELIVERY)
  ) {
    throw new ApiError(400, 'SWAYYSL Delivery is not enabled for this listing');
  }

  const sellerProfile = await Seller.findOne({ userId: listing.sellerId }).select(
    'approvalStatus suspensionStatus isActive displayName businessName businessAddress address city state pincode phone businessPhone'
  );
  if (
    !sellerProfile ||
    sellerProfile.isActive === false ||
    sellerProfile.suspensionStatus === 'SUSPENDED' ||
    sellerProfile.approvalStatus !== SELLER_APPROVAL_STATUSES.APPROVED
  ) {
    throw new ApiError(400, 'Seller is not active or approved for delivery booking');
  }

  const { pricingConfig } = await getDeliveryConfiguration();
  if (paymentMethod === 'COD_DELIVERY' && !pricingConfig.allowCodDelivery) {
    throw new ApiError(400, 'COD delivery booking is currently disabled; complete online payment first');
  }

  const mergedPickup = {
    contactName:
      String(pickup.contactName || sellerProfile.displayName || sellerProfile.businessName || 'Seller').trim(),
    phone: String(pickup.phone || sellerProfile.businessPhone || sellerProfile.phone || '').trim(),
    addressLine: String(
      pickup.addressLine || sellerProfile.businessAddress?.line1 || sellerProfile.address || listing.location?.area || listing.location?.city || ''
    ).trim(),
    area: String(listing.location?.area || pickup.area || '').trim(),
    city: String(listing.location?.city || sellerProfile.city || pickup.city || '').trim(),
    state: String(listing.location?.state || sellerProfile.state || pickup.state || '').trim(),
    pincode: String(listing.location?.pincode || sellerProfile.pincode || pickup.pincode || '').trim(),
    lat: listing.location?.lat ?? pickup.lat,
    lng: listing.location?.lng ?? pickup.lng,
  };

  const mergedDropoff = {
    fullName: String(dropoff.fullName || order.shippingAddress?.fullName || buyerUser.name).trim(),
    phone: String(dropoff.phone || buyerUser.phone || '').trim(),
    addressLine: String(dropoff.addressLine || order.shippingAddress?.line1 || '').trim(),
    city: String(dropoff.city || order.shippingAddress?.city || '').trim(),
    state: String(dropoff.state || order.shippingAddress?.state || '').trim(),
    pincode: String(dropoff.pincode || order.shippingAddress?.pincode || '').trim(),
    lat: dropoff.lat,
    lng: dropoff.lng,
  };

  if (!mergedPickup.addressLine || mergedPickup.addressLine.length < 4 || !mergedPickup.city) {
    throw new ApiError(400, 'Complete pickup address and city are required');
  }
  if (!mergedDropoff.addressLine || mergedDropoff.addressLine.length < 4 || !mergedDropoff.city) {
    throw new ApiError(400, 'Complete drop-off address and city are required');
  }

  const quoteResult = await buildDeliveryQuotations({
    listing,
    productAmount: order.itemPrice,
    quantity: order.quantity || 1,
    pickup: mergedPickup,
    dropoff: mergedDropoff,
    waitingMinutes: payload.waitingMinutes || 0,
  });

  if (!quoteResult.serviceable) {
    throw new ApiError(400, quoteResult.serviceabilityError || 'Delivery location is outside serviceable area');
  }

  const selectedQuote = quoteResult.quotes.find((q) => q.vehicleType === vehicleType);
  if (!selectedQuote) {
    throw new ApiError(400, 'Requested vehicle category is invalid');
  }
  if (!selectedQuote.eligible) {
    throw new ApiError(400, selectedQuote.ineligibleReason || 'Selected vehicle cannot transport this listing');
  }

  const bookingNumber = generateBookingNumber();
  const initialStatus =
    paymentMethod === 'COD_DELIVERY'
      ? DELIVERY_STATUSES.PAYMENT_COMPLETED
      : DELIVERY_STATUSES.PAYMENT_PENDING;

  const delivery = await Delivery.create({
    bookingNumber,
    idempotencyKey,
    orderId: order._id,
    listingId: listing._id,
    offerId: order.offerId || null,
    buyerId: buyerUser._id,
    sellerId: order.sellerId,
    deliveryMethod: DELIVERY_METHODS.SWAYYSL_DELIVERY,
    vehicleType: selectedQuote.vehicleType,
    quotation: {
      distanceKm: selectedQuote.distanceKm,
      estimatedMinutes: selectedQuote.estimatedMinutes,
      baseFare: selectedQuote.baseFare,
      distanceCharge: selectedQuote.distanceCharge,
      handlingCharge: selectedQuote.handlingCharge,
      waitingCharge: selectedQuote.waitingCharge,
      taxAmount: selectedQuote.taxAmount,
      deliveryTotal: selectedQuote.deliveryTotal,
      productAmount: order.itemPrice,
      grandTotal:
        order.paymentStatus === PAYMENT_STATUSES.PAID
          ? selectedQuote.deliveryTotal
          : order.itemPrice + selectedQuote.deliveryTotal,
      quotedAt: new Date(),
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    },
    pickup: {
      contactName: mergedPickup.contactName,
      phone: mergedPickup.phone,
      maskedPhone: maskPhone(mergedPickup.phone),
      addressLine: mergedPickup.addressLine,
      area: mergedPickup.area,
      city: mergedPickup.city,
      state: mergedPickup.state,
      pincode: mergedPickup.pincode,
      lat: quoteResult.pickup.lat,
      lng: quoteResult.pickup.lng,
    },
    dropoff: {
      fullName: mergedDropoff.fullName,
      phone: mergedDropoff.phone,
      maskedPhone: maskPhone(mergedDropoff.phone),
      addressLine: mergedDropoff.addressLine,
      city: mergedDropoff.city,
      state: mergedDropoff.state,
      pincode: mergedDropoff.pincode,
      lat: quoteResult.dropoff.lat,
      lng: quoteResult.dropoff.lng,
    },
    instructions: String(instructions || '').trim(),
    paymentMethod,
    paymentStatus: DELIVERY_PAYMENT_STATUSES.PENDING,
    status: initialStatus,
    statusHistory: [
      {
        status: initialStatus,
        note:
          paymentMethod === 'COD_DELIVERY'
            ? `Customer confirmed ${selectedQuote.name} (COD delivery enabled)`
            : `Customer selected ${selectedQuote.name} (₹${selectedQuote.deliveryTotal} delivery) — awaiting payment`,
        actorId: buyerUser._id,
        actorRole: 'BUYER',
        createdAt: new Date(),
      },
    ],
  });

  const updatedOrder = await Order.findByIdAndUpdate(
    order._id,
    {
      $set: {
        deliveryId: delivery._id,
        deliveryMethod: DELIVERY_METHODS.SWAYYSL_DELIVERY,
        deliveryCharges: selectedQuote.deliveryTotal,
        taxAmount: selectedQuote.taxAmount,
        totalAmount: order.itemPrice + selectedQuote.deliveryTotal + (order.platformFee || 0),
        status:
          order.paymentStatus === PAYMENT_STATUSES.PAID
            ? order.status
            : ORDER_STATUSES.PENDING_PAYMENT,
        shippingAddress: {
          fullName: mergedDropoff.fullName,
          line1: mergedDropoff.addressLine,
          city: mergedDropoff.city,
          state: mergedDropoff.state,
          pincode: mergedDropoff.pincode,
          maskedPhone: maskPhone(mergedDropoff.phone),
        },
      },
      $push: {
        statusHistory: {
          status:
            order.paymentStatus === PAYMENT_STATUSES.PAID
              ? order.status
              : ORDER_STATUSES.PENDING_PAYMENT,
          note: `Delivery booked (${bookingNumber}) with ${selectedQuote.name}`,
          actorId: buyerUser._id,
          updatedAt: new Date(),
        },
      },
    },
    { returnDocument: 'after' }
  );

  const tx = await Transaction.create({
    sellerId: order.sellerId,
    orderId: order._id,
    deliveryId: delivery._id,
    type: TRANSACTION_TYPES.DELIVERY_PAYMENT,
    grossAmount: delivery.quotation.grandTotal,
    platformFee: Math.round(selectedQuote.deliveryTotal * (pricingConfig.platformDeliveryFeeRate || 0.1)),
    netAmount: selectedQuote.deliveryTotal,
    status: TRANSACTION_STATUSES.PENDING,
    provider: paymentMethod === 'RAZORPAY' ? 'RAZORPAY' : 'PLATFORM',
    reference: bookingNumber,
    metadata: {
      vehicleType: delivery.vehicleType,
      deliveryTotal: selectedQuote.deliveryTotal,
      productAmount: order.itemPrice,
    },
  });

  delivery.transactionId = tx._id;
  await delivery.save();

  let finalDelivery = delivery;
  if (paymentMethod === 'COD_DELIVERY') {
    finalDelivery = await dispatchDeliveryToNextRider(delivery._id);
  }

  return {
    delivery: serializeDeliveryForActor(finalDelivery, 'BUYER'),
    order: updatedOrder,
  };
}

// @desc    Create or reuse Razorpay gateway payment order for a confirmed Delivery booking
// @layer   Service
// @access  Private (Booking Buyer)
// Ye function delivery service ke 'initiateDeliveryPayment' operation se related hai — server-side total validate karke Razorpay order ID banata hai.
export async function initiateDeliveryPayment(deliveryId, buyerId) {
  const delivery = await Delivery.findById(deliveryId);
  if (!delivery) throw new ApiError(404, 'Delivery booking not found');
  if (delivery.buyerId.toString() !== buyerId.toString()) {
    throw new ApiError(403, 'Not authorized to pay for this delivery');
  }
  if (delivery.paymentStatus === DELIVERY_PAYMENT_STATUSES.PAID) {
    return { alreadyPaid: true, delivery: serializeDeliveryForActor(delivery, 'BUYER') };
  }
  if ([DELIVERY_STATUSES.CANCELLED, DELIVERY_STATUSES.REFUNDED, DELIVERY_STATUSES.FAILED].includes(delivery.status)) {
    throw new ApiError(400, 'Cannot initiate payment on cancelled, failed, or refunded delivery');
  }
  if (delivery.quotation?.expiresAt && delivery.quotation.expiresAt < new Date()) {
    throw new ApiError(400, 'Delivery quotation window expired; please create a fresh booking quote');
  }

  const order = await Order.findById(delivery.orderId);
  const payableAmount =
    order?.paymentStatus === PAYMENT_STATUSES.PAID
      ? delivery.quotation.deliveryTotal
      : delivery.quotation.grandTotal;

  const razorpayConfigured = Boolean(env.razorpayKeyId && env.razorpayKeySecret);
  if (!razorpayConfigured) {
    return {
      razorpayConfigured: false,
      mode: 'UNCONFIGURED',
      message: 'Razorpay credentials (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET) are not configured on backend.',
      deliveryId: delivery._id,
      bookingNumber: delivery.bookingNumber,
      amount: payableAmount,
      currency: 'INR',
    };
  }

  if (delivery.razorpayOrderId) {
    return {
      razorpayConfigured: true,
      mode: 'RAZORPAY',
      razorpayKeyId: env.razorpayKeyId,
      razorpayOrderId: delivery.razorpayOrderId,
      amount: payableAmount,
      currency: 'INR',
      deliveryId: delivery._id,
      bookingNumber: delivery.bookingNumber,
      idempotent: true,
    };
  }

  const auth = Buffer.from(`${env.razorpayKeyId}:${env.razorpayKeySecret}`).toString('base64');
  const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      amount: Math.round(payableAmount * 100),
      currency: 'INR',
      receipt: delivery.bookingNumber,
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!rzpRes.ok) {
    throw new ApiError(502, 'Failed to initialize Razorpay order for delivery');
  }
  const rzpData = await rzpRes.json();

  await Delivery.updateOne(
    { _id: delivery._id },
    {
      $set: {
        razorpayOrderId: rzpData.id,
        paymentStatus: DELIVERY_PAYMENT_STATUSES.PROCESSING,
      },
    }
  );
  await Transaction.updateOne(
    { _id: delivery.transactionId },
    { $set: { provider: 'RAZORPAY', providerOrderId: rzpData.id } }
  );

  return {
    razorpayConfigured: true,
    mode: 'RAZORPAY',
    razorpayKeyId: env.razorpayKeyId,
    razorpayOrderId: rzpData.id,
    amount: payableAmount,
    currency: 'INR',
    deliveryId: delivery._id,
    bookingNumber: delivery.bookingNumber,
  };
}

// @desc    Verify Razorpay HMAC signature on server, confirm payment, lock order & dispatch nearest rider
// @layer   Service
// @access  Private (Booking Buyer)
// Ye function delivery service ke 'verifyDeliveryPayment' operation se related hai — HMAC signature + gateway status verify karke payment PAID aur rider dispatch run karta hai.
export async function verifyDeliveryPayment(deliveryId, buyerId, payload) {
  const { razorpayOrderId, razorpayPaymentId, razorpaySignature } = payload;
  if (!env.razorpayKeyId || !env.razorpayKeySecret) {
    throw new ApiError(400, 'Razorpay credentials are not configured on backend');
  }
  if (!razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
    throw new ApiError(400, 'Razorpay verification parameters are required');
  }

  const delivery = await Delivery.findById(deliveryId);
  if (!delivery) throw new ApiError(404, 'Delivery booking not found');
  if (delivery.buyerId.toString() !== buyerId.toString()) {
    throw new ApiError(403, 'Not authorized to verify this delivery payment');
  }
  if (delivery.paymentStatus === DELIVERY_PAYMENT_STATUSES.PAID) {
    return { alreadyVerified: true, delivery: serializeDeliveryForActor(delivery, 'BUYER') };
  }
  if ([DELIVERY_STATUSES.CANCELLED, DELIVERY_STATUSES.REFUNDED].includes(delivery.status)) {
    throw new ApiError(400, 'Cannot verify payment on cancelled or refunded booking');
  }
  if (!delivery.razorpayOrderId || delivery.razorpayOrderId !== razorpayOrderId) {
    throw new ApiError(400, 'Razorpay order ID mismatch or payment not initiated');
  }
  if (delivery.quotation?.expiresAt && delivery.quotation.expiresAt < new Date()) {
    throw new ApiError(400, 'Delivery quotation has expired before payment confirmation');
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

  await verifyRazorpayPaymentViaApi(razorpayPaymentId);

  const order = await Order.findById(delivery.orderId);
  const paidAmount =
    order?.paymentStatus === PAYMENT_STATUSES.PAID
      ? delivery.quotation.deliveryTotal
      : delivery.quotation.grandTotal;

  const updated = await Delivery.findOneAndUpdate(
    {
      _id: delivery._id,
      buyerId,
      paymentStatus: { $ne: DELIVERY_PAYMENT_STATUSES.PAID },
      status: { $nin: [DELIVERY_STATUSES.CANCELLED, DELIVERY_STATUSES.REFUNDED] },
    },
    {
      $set: {
        paymentStatus: DELIVERY_PAYMENT_STATUSES.PAID,
        razorpayOrderId,
        razorpayPaymentId,
        paidAmount,
        paidAt: new Date(),
        status: DELIVERY_STATUSES.PAYMENT_COMPLETED,
      },
      $push: {
        statusHistory: {
          status: DELIVERY_STATUSES.PAYMENT_COMPLETED,
          note: `Razorpay payment verified (${razorpayPaymentId})`,
          actorId: buyerId,
          actorRole: 'BUYER',
          createdAt: new Date(),
        },
      },
    },
    { returnDocument: 'after' }
  );

  if (!updated) {
    const latest = await Delivery.findById(delivery._id);
    if (latest?.paymentStatus === DELIVERY_PAYMENT_STATUSES.PAID) {
      return { alreadyVerified: true, delivery: serializeDeliveryForActor(latest, 'BUYER') };
    }
    throw new ApiError(409, 'Delivery payment state changed concurrently');
  }

  await Transaction.updateOne(
    { _id: delivery.transactionId },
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

  await Order.updateOne(
    { _id: delivery.orderId, paymentStatus: { $ne: PAYMENT_STATUSES.PAID } },
    {
      $set: {
        paymentStatus: PAYMENT_STATUSES.PAID,
        paymentMethod: 'RAZORPAY',
        paymentReference: razorpayPaymentId,
        status: ORDER_STATUSES.CONFIRMED,
      },
      $push: {
        statusHistory: {
          status: ORDER_STATUSES.CONFIRMED,
          note: `Order & Delivery payment verified (${razorpayPaymentId})`,
          actorId: buyerId,
          updatedAt: new Date(),
        },
      },
    }
  );

  await createNotification({
    userId: delivery.buyerId,
    type: NOTIFICATION_TYPES.DELIVERY_BOOKED,
    category: 'DELIVERY',
    title: `Delivery confirmed: ${delivery.bookingNumber}`,
    body: `Payment of ₹${paidAmount.toLocaleString('en-IN')} succeeded. Dispatching nearest verified rider.`,
    link: `/buyer/delivery?booking=${delivery._id}`,
    metadata: { deliveryId: delivery._id },
  });

  const dispatched = await dispatchDeliveryToNextRider(delivery._id);
  return {
    verified: true,
    delivery: serializeDeliveryForActor(dispatched, 'BUYER'),
  };
}

// @desc    Mark delivery payment failed so buyer can retry without creating fake rider dispatch
// @layer   Service
// @access  Private (Booking Buyer)
// Ye function delivery service ke 'failDeliveryPayment' operation se related hai — failed payment record karta hai bina rider assign kiye.
export async function failDeliveryPayment(deliveryId, buyerId, reason = '') {
  const delivery = await Delivery.findById(deliveryId);
  if (!delivery) throw new ApiError(404, 'Delivery booking not found');
  if (delivery.buyerId.toString() !== buyerId.toString()) {
    throw new ApiError(403, 'Not authorized');
  }
  if (delivery.paymentStatus === DELIVERY_PAYMENT_STATUSES.PAID) {
    throw new ApiError(400, 'Paid delivery cannot be marked failed');
  }

  const note = String(reason || 'Delivery payment failed or cancelled during checkout').trim();
  const updated = await Delivery.findByIdAndUpdate(
    delivery._id,
    {
      $set: {
        paymentStatus: DELIVERY_PAYMENT_STATUSES.FAILED,
        status: DELIVERY_STATUSES.FAILED,
        failureReason: note,
      },
      $push: {
        statusHistory: {
          status: DELIVERY_STATUSES.FAILED,
          note,
          actorId: buyerId,
          actorRole: 'BUYER',
          createdAt: new Date(),
        },
      },
    },
    { returnDocument: 'after' }
  );

  await Transaction.updateOne(
    { _id: delivery.transactionId },
    { $set: { status: TRANSACTION_STATUSES.FAILED } }
  );

  return serializeDeliveryForActor(updated, 'BUYER');
}

// @desc    Cancel delivery booking before pickup, release assigned rider & initiate Razorpay refund if paid
// @layer   Service
// @access  Private (Booking Buyer / Admin)
// Ye function delivery service ke 'cancelDeliveryBooking' operation se related hai — pickup se pehle cancel hone par rider free karta hai aur paid bookings ke liye refund initiate karta hai.
export async function cancelDeliveryBooking(deliveryId, actorUser, reason = '') {
  const delivery = await Delivery.findById(deliveryId);
  if (!delivery) throw new ApiError(404, 'Delivery booking not found');

  const isAdmin = actorUser.hasAnyRole(USER_ROLES.ADMIN, USER_ROLES.SUPER_ADMIN);
  const isBuyer = delivery.buyerId.toString() === actorUser._id.toString();
  if (!isBuyer && !isAdmin) {
    throw new ApiError(403, 'Not authorized to cancel this delivery booking');
  }

  if (
    [
      DELIVERY_STATUSES.PICKED_UP,
      DELIVERY_STATUSES.IN_TRANSIT,
      DELIVERY_STATUSES.REACHED_DESTINATION,
      DELIVERY_STATUSES.DELIVERED,
    ].includes(delivery.status) ||
    (delivery.status === DELIVERY_STATUSES.FAILED && delivery.pickedUpAt)
  ) {
    throw new ApiError(400, 'Product has already been picked up; please raise a delivery dispute instead');
  }
  if ([DELIVERY_STATUSES.CANCELLED, DELIVERY_STATUSES.REFUNDED, DELIVERY_STATUSES.REFUND_PENDING].includes(delivery.status)) {
    return serializeDeliveryForActor(delivery, isAdmin ? 'ADMIN' : 'BUYER');
  }

  await cancelEntityJobs(delivery._id, [JOB_TYPES.EXPIRE_RIDER_ASSIGNMENT]);

  if (delivery.riderId) {
    await DeliveryBoy.updateOne(
      { _id: delivery.riderId, activeDeliveryId: delivery._id },
      { $set: { activeDeliveryId: null, isAvailable: true } }
    );
  }

  const cancelNote = String(reason || 'Cancelled by customer').trim();
  const isPaid = delivery.paymentStatus === DELIVERY_PAYMENT_STATUSES.PAID;
  let nextStatus = isPaid ? DELIVERY_STATUSES.REFUND_PENDING : DELIVERY_STATUSES.CANCELLED;
  let refundStatus = isPaid ? 'PENDING' : 'NONE';
  let refundReference = '';

  if (isPaid && delivery.razorpayPaymentId && env.razorpayKeyId && env.razorpayKeySecret) {
    const auth = Buffer.from(`${env.razorpayKeyId}:${env.razorpayKeySecret}`).toString('base64');
    const res = await fetch(`https://api.razorpay.com/v1/payments/${delivery.razorpayPaymentId}/refunds`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ amount: Math.round((delivery.paidAmount || delivery.quotation.deliveryTotal) * 100) }),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) {
      throw new ApiError(502, 'Could not initiate refund with payment gateway; please retry');
    }
    const data = await res.json();
    refundReference = data.id || '';
    if (data.status === 'processed') {
      nextStatus = DELIVERY_STATUSES.REFUNDED;
      refundStatus = 'COMPLETED';
    }
  }

  const updated = await Delivery.findOneAndUpdate(
    {
      _id: delivery._id,
      status: {
        $nin: [
          DELIVERY_STATUSES.PICKED_UP,
          DELIVERY_STATUSES.IN_TRANSIT,
          DELIVERY_STATUSES.REACHED_DESTINATION,
          DELIVERY_STATUSES.DELIVERED,
          DELIVERY_STATUSES.CANCELLED,
          DELIVERY_STATUSES.REFUNDED,
          DELIVERY_STATUSES.REFUND_PENDING,
        ],
      },
    },
    {
      $set: {
        status: nextStatus,
        refundStatus,
        refundReference,
        cancellationReason: cancelNote,
        cancelledBy: actorUser._id,
        riderId: null,
        riderUserId: null,
      },
      $push: {
        statusHistory: {
          status: nextStatus,
          note: cancelNote,
          actorId: actorUser._id,
          actorRole: isAdmin ? 'ADMIN' : 'BUYER',
          createdAt: new Date(),
        },
      },
    },
    { returnDocument: 'after' }
  );

  if (isPaid) {
    await Transaction.create({
      sellerId: delivery.sellerId,
      orderId: delivery.orderId,
      deliveryId: delivery._id,
      type: TRANSACTION_TYPES.DELIVERY_REFUND,
      grossAmount: delivery.paidAmount || delivery.quotation.deliveryTotal,
      platformFee: 0,
      netAmount: -(delivery.paidAmount || delivery.quotation.deliveryTotal),
      status:
        refundStatus === 'COMPLETED' ? TRANSACTION_STATUSES.COMPLETED : TRANSACTION_STATUSES.PENDING,
      provider: delivery.razorpayPaymentId ? 'RAZORPAY' : 'PLATFORM',
      providerPaymentId: delivery.razorpayPaymentId || '',
      providerRefundId: refundReference || undefined,
      reference: `DEL-REF-${delivery.bookingNumber}`,
      metadata: { reason: cancelNote },
    });
  }

  await Promise.all([
    createNotification({
      userId: delivery.buyerId,
      type: NOTIFICATION_TYPES.DELIVERY_CANCELLED,
      category: 'DELIVERY',
      title: `Delivery cancelled (${delivery.bookingNumber})`,
      body: isPaid
        ? `Your delivery was cancelled. Refund status: ${refundStatus}.`
        : 'Your delivery booking has been cancelled.',
      link: `/buyer/delivery?booking=${delivery._id}`,
      metadata: { deliveryId: delivery._id },
    }),
    delivery.riderUserId
      ? createNotification({
          userId: delivery.riderUserId,
          type: NOTIFICATION_TYPES.DELIVERY_CANCELLED,
          category: 'DELIVERY',
          title: `Booking cancelled (${delivery.bookingNumber})`,
          body: 'This delivery booking was cancelled before pickup.',
          link: '/rider',
          metadata: { deliveryId: delivery._id },
        })
      : Promise.resolve(),
  ]);

  emitToDelivery(delivery._id, 'delivery:updated', {
    deliveryId: delivery._id.toString(),
    status: nextStatus,
    refundStatus,
  });

  return serializeDeliveryForActor(updated, isAdmin ? 'ADMIN' : 'BUYER');
}

// @desc    Fetch single delivery booking strictly for buyer, seller, assigned rider, or admin
// @layer   Service
// @access  Private (Authorized Participant / Admin)
// Ye function delivery service ke 'getAuthorizedDeliveryById' operation se related hai — unauthorized IDOR users ko 403 block karta hai aur role-safe data deta hai.
export async function getAuthorizedDeliveryById(deliveryId, actorUser) {
  if (!mongoose.Types.ObjectId.isValid(deliveryId)) {
    throw new ApiError(400, 'Invalid delivery booking ID');
  }
  const delivery = await Delivery.findById(deliveryId)
    .select('+pickupOtpPreview +deliveryOtpPreview')
    .populate('listingId', 'title price images status category shippingWeightKg dimensions location')
    .populate('orderId', 'orderNumber status paymentStatus itemPrice totalAmount deliveryCharges')
    .populate('buyerId', 'name profileImage location.city')
    .populate('sellerId', 'name profileImage location.city')
    .populate('riderId', 'fullName profileImage vehicleType vehicleModel registrationNumber ratingAverage phone');

  if (!delivery) throw new ApiError(404, 'Delivery booking not found');

  const role = resolveDeliveryViewerRole(delivery, actorUser);
  if (!role) {
    throw new ApiError(403, 'You do not have permission to view this delivery booking');
  }

  return serializeDeliveryForActor(delivery, role);
}

// @desc    List buyer's delivery bookings (active and historical) with live rider & OTP summaries
// @layer   Service
// @access  Private (Buyer)
// Ye function delivery service ke 'listBuyerDeliveries' operation se related hai — customer ke saare delivery bookings aur tracking details laata hai.
export async function listBuyerDeliveries(buyerId) {
  const deliveries = await Delivery.find({ buyerId })
    .select('+deliveryOtpPreview')
    .sort({ createdAt: -1 })
    .populate('listingId', 'title price images status location.city')
    .populate('orderId', 'orderNumber status paymentStatus itemPrice totalAmount deliveryCharges')
    .populate('sellerId', 'name profileImage location.city')
    .populate('riderId', 'fullName profileImage vehicleType vehicleModel registrationNumber ratingAverage phone');

  return deliveries.map((d) => serializeDeliveryForActor(d, 'BUYER'));
}

// @desc    List seller's incoming deliveries including assigned rider info & pickup OTP for handover
// @layer   Service
// @access  Private (Approved Seller / Staff)
// Ye function delivery service ke 'listSellerDeliveries' operation se related hai — seller ko pickup OTP aur rider handover tracking deta hai.
export async function listSellerDeliveries(sellerTenantId) {
  const deliveries = await Delivery.find({ sellerId: sellerTenantId })
    .select('+pickupOtpPreview')
    .sort({ createdAt: -1 })
    .populate('listingId', 'title price images status location.city')
    .populate('orderId', 'orderNumber status paymentStatus itemPrice totalAmount deliveryCharges')
    .populate('buyerId', 'name profileImage location.city')
    .populate('riderId', 'fullName profileImage vehicleType vehicleModel registrationNumber ratingAverage phone');

  return deliveries.map((d) => serializeDeliveryForActor(d, 'SELLER'));
}

// @desc    Register or update Delivery Boy application profile and KYC document metadata
// @layer   Service (Rider)
// @access  Private (Authenticated User)
// Ye function delivery service ke 'registerOrUpdateRider' operation se related hai — user ke account mein RIDER role add karke verification application save karta hai.
export async function registerOrUpdateRider(actorUser, payload, kycMeta = null) {
  const vehicleConfig = await Vehicle.findOne({ type: payload.vehicleType });
  const now = new Date();
  const existing = await DeliveryBoy.findOne({ userId: actorUser._id });

  const docs = [...(existing?.documents || [])];
  if (payload.documentType && payload.documentNumber) {
    docs.push({
      documentType: payload.documentType,
      documentLast4: String(payload.documentNumber).slice(-4),
      storagePath: kycMeta?.storagePath || '',
      mimeType: kycMeta?.mimeType || '',
      status: 'PENDING',
      uploadedAt: now,
    });
  }

  let rider;
  if (existing) {
    if (existing.verificationStatus === RIDER_VERIFICATION_STATUSES.SUSPENDED) {
      throw new ApiError(403, 'Suspended rider profile cannot self-reactivate; contact Admin');
    }
    const nextReg = String(payload.registrationNumber || existing.registrationNumber).toUpperCase();
    const vehicleIdentityChanged =
      existing.verificationStatus === RIDER_VERIFICATION_STATUSES.APPROVED &&
      ((payload.vehicleType && payload.vehicleType !== existing.vehicleType) ||
        nextReg !== existing.registrationNumber ||
        Boolean(kycMeta?.storagePath));
    existing.fullName = payload.fullName || existing.fullName;
    existing.phone = payload.phone || existing.phone;
    existing.email = payload.email || existing.email || actorUser.email;
    existing.city = payload.city || existing.city;
    existing.state = payload.state ?? existing.state;
    existing.pincode = payload.pincode ?? existing.pincode;
    existing.serviceZones = payload.serviceZones?.length ? payload.serviceZones : [payload.city || existing.city];
    existing.vehicleType = payload.vehicleType || existing.vehicleType;
    existing.vehicleModel = payload.vehicleModel || existing.vehicleModel;
    existing.registrationNumber = nextReg;
    existing.maxWeightKg = Number(payload.maxWeightKg) || vehicleConfig?.maxWeightKg || existing.maxWeightKg;
    if (docs.length) existing.documents = docs;
    if (existing.verificationStatus === RIDER_VERIFICATION_STATUSES.REJECTED || vehicleIdentityChanged) {
      existing.verificationStatus = RIDER_VERIFICATION_STATUSES.PENDING;
      existing.rejectionReason = '';
      if (vehicleIdentityChanged) {
        existing.isOnline = false;
        existing.isAvailable = false;
      }
    }
    rider = await existing.save();
  } else {
    rider = await DeliveryBoy.create({
      userId: actorUser._id,
      fullName: payload.fullName || actorUser.name,
      phone: payload.phone || actorUser.phone || '0000000000',
      email: actorUser.email,
      city: payload.city || actorUser.location?.city || 'Indore',
      state: payload.state || actorUser.location?.state || '',
      pincode: payload.pincode || actorUser.location?.pincode || '',
      serviceZones: payload.serviceZones?.length ? payload.serviceZones : [payload.city || 'Indore'],
      vehicleType: payload.vehicleType,
      vehicleModel: payload.vehicleModel || '',
      registrationNumber: String(payload.registrationNumber).toUpperCase(),
      maxWeightKg: Number(payload.maxWeightKg) || vehicleConfig?.maxWeightKg || 15,
      dimensionsCapacity: vehicleConfig
        ? {
            lengthCm: vehicleConfig.maxDimensionsCm.length,
            widthCm: vehicleConfig.maxDimensionsCm.width,
            heightCm: vehicleConfig.maxDimensionsCm.height,
          }
        : undefined,
      verificationStatus: RIDER_VERIFICATION_STATUSES.PENDING,
      documents: docs,
      currentLocation:
        payload.lat && payload.lng
          ? { lat: Number(payload.lat), lng: Number(payload.lng), updatedAt: now }
          : undefined,
    });
  }

  const nextStatus = rider.verificationStatus || RIDER_VERIFICATION_STATUSES.PENDING;
  const userDoc = await User.findById(actorUser._id);
  if (userDoc) {
    const baseRoles = userDoc.getEffectiveRoles().filter((r) => r !== USER_ROLES.RIDER);
    userDoc.roles =
      nextStatus === RIDER_VERIFICATION_STATUSES.APPROVED
        ? [...baseRoles, USER_ROLES.BUYER, USER_ROLES.RIDER]
        : [...baseRoles, USER_ROLES.BUYER];
    userDoc.riderStatus = nextStatus;
    if (nextStatus !== RIDER_VERIFICATION_STATUSES.APPROVED && userDoc.activeRole === USER_ROLES.RIDER) {
      userDoc.activeRole = USER_ROLES.BUYER;
    }
    await userDoc.save({ validateBeforeSave: false });
  }

  emitAdminEvent('RIDER_APPLICATION_SUBMITTED', {
    riderId: rider._id.toString(),
    fullName: rider.fullName,
    vehicleType: rider.vehicleType,
    city: rider.city,
  });

  await notifyAdminsOfNewRiderApplication(rider);

  return rider;
}

// @desc    Notify all active Admin/SuperAdmin accounts via in-app notification & socket when a Delivery Partner request arrives
// @layer   Notification Helper
// @access  Internal
// Ye helper naye delivery boy request par Admin aur SuperAdmin panel ko real-time alert aur in-app notification bhejta hai.
async function notifyAdminsOfNewRiderApplication(rider) {
  try {
    const adminUsers = await User.find({
      isActive: true,
      $or: [
        { role: { $in: [USER_ROLES.ADMIN, USER_ROLES.SUPER_ADMIN] } },
        { roles: { $in: [USER_ROLES.ADMIN, USER_ROLES.SUPER_ADMIN] } },
      ],
    }).select('_id');

    await Promise.all(
      adminUsers.map((adm) =>
        createNotification({
          userId: adm._id,
          type: NOTIFICATION_TYPES.RIDER_VERIFICATION_UPDATED,
          category: 'DELIVERY',
          title: `Delivery Registration Request: ${rider.fullName}`,
          body: `${rider.fullName} requested ${rider.vehicleType} (${rider.registrationNumber}) in ${rider.city}. Review and approve before account activation.`,
          link: '/admin?section=deliveries&tab=RIDERS',
          metadata: { riderId: rider._id, status: rider.verificationStatus },
        })
      )
    );
  } catch {
    // Non-fatal
  }
}

// @desc    Submit pre-registration Delivery Boy request publicly WITHOUT creating User account until Admin approval
// @layer   Service (Public Onboarding)
// @access  Public
// Ye function naye delivery boy ki registration request Admin ko bhejta hai — User account aur RIDER role sirf Admin approval ke baad create hota hai.
export async function applyAsRiderPublic(payload, kycMeta = null) {
  const email = String(payload.email || '').trim().toLowerCase();
  if (!email) throw new ApiError(400, 'Email is required for delivery registration request');

  const existingUser = await User.findOne({ email }).select('_id');
  if (existingUser) {
    throw new ApiError(
      409,
      'An account with this email already exists. Please sign in first to submit a delivery application.'
    );
  }

  const existingApp = await DeliveryBoy.findOne({ email, userId: null });
  if (existingApp && ['PENDING', 'UNDER_REVIEW'].includes(existingApp.verificationStatus)) {
    throw new ApiError(
      409,
      'Your delivery registration request is already pending Admin approval. You can sign in once Admin approves.'
    );
  }

  const passwordHash = await bcrypt.hash(String(payload.password || ''), 12);
  const vehicleConfig = await Vehicle.findOne({ type: payload.vehicleType });
  const now = new Date();

  const docs = [...(existingApp?.documents || [])];
  if (payload.documentType && payload.documentNumber) {
    docs.push({
      documentType: payload.documentType,
      documentLast4: String(payload.documentNumber).slice(-4),
      storagePath: kycMeta?.storagePath || '',
      mimeType: kycMeta?.mimeType || '',
      status: 'PENDING',
      uploadedAt: now,
    });
  }

  let rider;
  if (existingApp) {
    existingApp.fullName = String(payload.fullName || '').trim();
    existingApp.phone = String(payload.phone || '').trim();
    existingApp.city = String(payload.city || 'Indore').trim();
    existingApp.state = String(payload.state || '').trim();
    existingApp.pincode = String(payload.pincode || '').trim();
    existingApp.serviceZones = payload.serviceZones?.length
      ? payload.serviceZones
      : [existingApp.city];
    existingApp.vehicleType = payload.vehicleType;
    existingApp.vehicleModel = String(payload.vehicleModel || '').trim();
    existingApp.registrationNumber = String(payload.registrationNumber || '').toUpperCase().trim();
    existingApp.maxWeightKg =
      Number(payload.maxWeightKg) || vehicleConfig?.maxWeightKg || existingApp.maxWeightKg;
    existingApp.pendingPasswordHash = passwordHash;
    existingApp.verificationStatus = RIDER_VERIFICATION_STATUSES.PENDING;
    existingApp.rejectionReason = '';
    if (docs.length) existingApp.documents = docs;
    if (payload.lat && payload.lng) {
      existingApp.currentLocation = {
        lat: Number(payload.lat),
        lng: Number(payload.lng),
        updatedAt: now,
      };
    }
    rider = await existingApp.save();
  } else {
    rider = await DeliveryBoy.create({
      userId: null,
      pendingPasswordHash: passwordHash,
      fullName: String(payload.fullName || '').trim(),
      phone: String(payload.phone || '').trim(),
      email,
      city: String(payload.city || 'Indore').trim(),
      state: String(payload.state || '').trim(),
      pincode: String(payload.pincode || '').trim(),
      serviceZones: payload.serviceZones?.length
        ? payload.serviceZones
        : [String(payload.city || 'Indore').trim()],
      vehicleType: payload.vehicleType,
      vehicleModel: String(payload.vehicleModel || '').trim(),
      registrationNumber: String(payload.registrationNumber || '').toUpperCase().trim(),
      maxWeightKg: Number(payload.maxWeightKg) || vehicleConfig?.maxWeightKg || 15,
      dimensionsCapacity: vehicleConfig
        ? {
            lengthCm: vehicleConfig.maxDimensionsCm.length,
            widthCm: vehicleConfig.maxDimensionsCm.width,
            heightCm: vehicleConfig.maxDimensionsCm.height,
          }
        : undefined,
      verificationStatus: RIDER_VERIFICATION_STATUSES.PENDING,
      documents: docs,
      currentLocation:
        payload.lat && payload.lng
          ? { lat: Number(payload.lat), lng: Number(payload.lng), updatedAt: now }
          : undefined,
    });
  }

  emitAdminEvent('RIDER_APPLICATION_SUBMITTED', {
    riderId: rider._id.toString(),
    fullName: rider.fullName,
    vehicleType: rider.vehicleType,
    city: rider.city,
    isPreRegistrationRequest: true,
  });

  await notifyAdminsOfNewRiderApplication(rider);

  return {
    _id: rider._id,
    fullName: rider.fullName,
    email: rider.email,
    city: rider.city,
    vehicleType: rider.vehicleType,
    registrationNumber: rider.registrationNumber,
    verificationStatus: rider.verificationStatus,
  };
}

// @desc    Safely check pre-approval delivery application status by email without leaking KYC or PII
// @layer   Service (Public Status Lookup)
// @access  Public
// Ye function delivery partner login/register screen ke liye Admin approval status (PENDING/REJECTED/APPROVED) safely check karta hai.
export async function getRiderApplicationStatusByEmail(email) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail) return { status: 'NONE' };
  const rider = await DeliveryBoy.findOne({ email: cleanEmail })
    .sort({ createdAt: -1 })
    .select('verificationStatus rejectionReason vehicleType registrationNumber city');
  if (!rider) return { status: 'NONE' };
  return {
    status: rider.verificationStatus,
    rejectionReason: rider.rejectionReason || '',
    vehicleType: rider.vehicleType,
    registrationNumber: rider.registrationNumber,
    city: rider.city,
  };
}

// @desc    Fetch rider profile, incoming assignment requests, active delivery & past history
// @layer   Service (Rider)
// @access  Private (Rider)
// Ye function delivery service ke 'getRiderDashboard' operation se related hai — rider ke incoming requests, active ride aur earnings history load karta hai.
export async function getRiderDashboard(riderUserId) {
  const rider = await DeliveryBoy.findOne({ userId: riderUserId });
  if (!rider) {
    return { rider: null, incomingRequests: [], activeDelivery: null, history: [] };
  }

  const [incomingRequests, activeDelivery, history] = await Promise.all([
    Delivery.find({
      riderId: rider._id,
      status: DELIVERY_STATUSES.RIDER_ASSIGNED,
    })
      .sort({ assignmentRequestedAt: -1 })
      .populate('listingId', 'title images price')
      .populate('orderId', 'orderNumber'),
    rider.activeDeliveryId
      ? Delivery.findById(rider.activeDeliveryId)
          .populate('listingId', 'title images price')
          .populate('orderId', 'orderNumber')
      : Promise.resolve(null),
    Delivery.find({
      riderId: rider._id,
      status: { $in: [DELIVERY_STATUSES.DELIVERED, DELIVERY_STATUSES.FAILED, DELIVERY_STATUSES.CANCELLED] },
    })
      .sort({ updatedAt: -1 })
      .limit(30)
      .populate('listingId', 'title price')
      .populate('orderId', 'orderNumber'),
  ]);

  return {
    rider,
    incomingRequests: incomingRequests.map((d) => serializeDeliveryForActor(d, 'RIDER')),
    activeDelivery: activeDelivery ? serializeDeliveryForActor(activeDelivery, 'RIDER') : null,
    history: history.map((d) => serializeDeliveryForActor(d, 'RIDER')),
  };
}

// @desc    Toggle verified rider online availability and update GPS coordinates safely
// @layer   Service (Rider)
// @access  Private (Verified Rider)
// Ye function delivery service ke 'updateRiderAvailability' operation se related hai — verified rider ka online status aur 2dsphere GPS location update karta hai.
export async function updateRiderAvailability(riderUserId, { isOnline, lat, lng, serviceZones }) {
  const rider = await DeliveryBoy.findOne({ userId: riderUserId });
  if (!rider) throw new ApiError(404, 'Rider profile not found. Register as a delivery partner first.');

  if (rider.verificationStatus !== RIDER_VERIFICATION_STATUSES.APPROVED && isOnline) {
    throw new ApiError(403, `Rider verification status is ${rider.verificationStatus}; cannot go online until admin approval`);
  }

  if (typeof isOnline === 'boolean') {
    rider.isOnline = isOnline;
    if (!rider.activeDeliveryId) {
      rider.isAvailable = isOnline;
    }
  }
  if (lat !== undefined && lng !== undefined) {
    rider.currentLocation = {
      lat: Number(lat),
      lng: Number(lng),
      updatedAt: new Date(),
    };
  }
  if (Array.isArray(serviceZones)) {
    rider.serviceZones = serviceZones;
  }

  await rider.save();
  if (rider.isOnline && rider.isAvailable && !rider.activeDeliveryId) {
    await retryPendingDeliveriesForRider(rider).catch(() => {});
  }
  return rider;
}

// @desc    Atomically accept an assigned delivery request and generate Seller Pickup OTP
// @layer   Service (Rider)
// @access  Private (Verified Rider)
// Ye function delivery service ke 'acceptDeliveryRequest' operation se related hai — verified rider lock karta hai aur Seller handover verification ke liye secure Pickup OTP banata hai.
export async function acceptDeliveryRequest(deliveryId, riderUser) {
  const rider = await DeliveryBoy.findOneAndUpdate(
    {
      userId: riderUser._id,
      verificationStatus: RIDER_VERIFICATION_STATUSES.APPROVED,
      isOnline: true,
      isAvailable: true,
      activeDeliveryId: null,
    },
    {
      $set: { isAvailable: false, activeDeliveryId: new mongoose.Types.ObjectId(deliveryId) },
    },
    { returnDocument: 'after' }
  );

  if (!rider) {
    throw new ApiError(409, 'You must be verified, online, and free of other active deliveries to accept');
  }

  const pricingCfg = await DeliveryPricing.findOne({ key: 'GLOBAL' });
  const otpExpiryMs = Number(pricingCfg?.otpExpiryMinutes || 180) * 60 * 1000;
  const pickupOtp = generateOtpCode();
  const now = new Date();

  const updated = await Delivery.findOneAndUpdate(
    {
      _id: deliveryId,
      riderId: rider._id,
      status: DELIVERY_STATUSES.RIDER_ASSIGNED,
    },
    {
      $set: {
        status: DELIVERY_STATUSES.RIDER_ACCEPTED,
        pickupOtpHash: hashOtp(pickupOtp),
        pickupOtpPreview: pickupOtp,
        pickupOtpAttempts: 0,
        pickupOtpExpiresAt: new Date(now.getTime() + otpExpiryMs),
        assignmentExpiresAt: null,
        estimatedPickupAt: new Date(now.getTime() + 20 * 60 * 1000),
      },
      $push: {
        statusHistory: {
          status: DELIVERY_STATUSES.RIDER_ACCEPTED,
          note: `Rider ${rider.fullName} (${rider.registrationNumber}) accepted the delivery`,
          actorId: riderUser._id,
          actorRole: 'RIDER',
          createdAt: now,
        },
      },
    },
    { returnDocument: 'after' }
  );

  if (!updated) {
    await DeliveryBoy.updateOne(
      { _id: rider._id },
      { $set: { activeDeliveryId: null, isAvailable: true } }
    );
    throw new ApiError(409, 'Delivery request is no longer assigned to you or expired');
  }

  await cancelEntityJobs(updated._id, [JOB_TYPES.EXPIRE_RIDER_ASSIGNMENT]);

  await Promise.all([
    createNotification({
      userId: updated.sellerId,
      type: NOTIFICATION_TYPES.RIDER_ACCEPTED,
      category: 'DELIVERY',
      title: `Rider assigned for pickup (${updated.bookingNumber})`,
      body: `${rider.fullName} (${rider.vehicleType}, ${rider.registrationNumber}) is on the way. Pickup OTP: ${pickupOtp}`,
      link: '/seller/deliveries',
      metadata: { deliveryId: updated._id, pickupOtp },
    }),
    createNotification({
      userId: updated.buyerId,
      type: NOTIFICATION_TYPES.RIDER_ACCEPTED,
      category: 'DELIVERY',
      title: `Rider confirmed: ${rider.fullName}`,
      body: `${rider.fullName} (${rider.registrationNumber}) accepted your ${updated.vehicleType} delivery and is heading to seller pickup.`,
      link: `/buyer/delivery?booking=${updated._id}`,
      metadata: { deliveryId: updated._id },
    }),
  ]);

  emitToDelivery(updated._id, 'delivery:updated', {
    deliveryId: updated._id.toString(),
    status: DELIVERY_STATUSES.RIDER_ACCEPTED,
  });
  emitToUser(updated.sellerId, 'delivery:updated', {
    deliveryId: updated._id.toString(),
    status: DELIVERY_STATUSES.RIDER_ACCEPTED,
    pickupOtp,
  });
  emitToUser(updated.buyerId, 'delivery:updated', {
    deliveryId: updated._id.toString(),
    status: DELIVERY_STATUSES.RIDER_ACCEPTED,
  });

  return serializeDeliveryForActor(updated, 'RIDER');
}

// @desc    Reject assigned delivery request and immediately dispatch next nearest eligible rider
// @layer   Service (Rider)
// @access  Private (Assigned Rider)
// Ye function delivery service ke 'rejectDeliveryRequest' operation se related hai — rider reject karne par agla nearest eligible rider automatic search karta hai.
export async function rejectDeliveryRequest(deliveryId, riderUser, reason = '') {
  const rider = await DeliveryBoy.findOne({ userId: riderUser._id });
  if (!rider) throw new ApiError(404, 'Rider profile not found');

  const updated = await Delivery.findOneAndUpdate(
    {
      _id: deliveryId,
      riderId: rider._id,
      status: DELIVERY_STATUSES.RIDER_ASSIGNED,
    },
    {
      $set: {
        status: DELIVERY_STATUSES.PENDING_ASSIGNMENT,
        riderId: null,
        riderUserId: null,
        assignmentExpiresAt: null,
      },
      $addToSet: { rejectedRiderIds: rider._id },
      $push: {
        statusHistory: {
          status: DELIVERY_STATUSES.PENDING_ASSIGNMENT,
          note: reason ? `Rider declined: ${reason}` : 'Rider declined assignment; searching next rider',
          actorId: riderUser._id,
          actorRole: 'RIDER',
          createdAt: new Date(),
        },
      },
    },
    { returnDocument: 'after' }
  );

  if (!updated) {
    throw new ApiError(409, 'Delivery request cannot be rejected in its current state');
  }

  await DeliveryBoy.updateOne({ _id: rider._id }, { $inc: { rejectedRequestsCount: 1 } });
  const nextDispatch = await dispatchDeliveryToNextRider(updated._id, {
    note: 'Re-dispatched after previous rider declined',
    excludeRiderId: rider._id,
  });

  return serializeDeliveryForActor(nextDispatch, 'RIDER');
}

// @desc    Verify seller pickup OTP at handover, mark PICKED_UP, generate Buyer Delivery OTP & mark Order SHIPPED
// @layer   Service (Rider)
// @access  Private (Assigned Rider)
// Ye function delivery service ke 'confirmPickupWithOtp' operation se related hai — seller OTP validate karke PICKED_UP status aur Buyer ke liye Delivery OTP generate karta hai.
export async function confirmPickupWithOtp(deliveryId, riderUser, { otp, lat, lng }) {
  const delivery = await Delivery.findById(deliveryId).select('+pickupOtpHash +pickupOtpPreview');
  if (!delivery) throw new ApiError(404, 'Delivery booking not found');
  if (delivery.riderUserId?.toString() !== riderUser._id.toString()) {
    throw new ApiError(403, 'Only the assigned rider can verify pickup');
  }
  if (![DELIVERY_STATUSES.RIDER_ACCEPTED, DELIVERY_STATUSES.REACHED_PICKUP].includes(delivery.status)) {
    throw new ApiError(400, `Cannot confirm pickup when delivery is in ${delivery.status} state`);
  }

  const pricingCfg = await DeliveryPricing.findOne({ key: 'GLOBAL' });
  const maxAttempts = Number(pricingCfg?.otpMaxAttempts || 5);
  if ((delivery.pickupOtpAttempts || 0) >= maxAttempts) {
    throw new ApiError(429, 'Maximum pickup OTP verification attempts exceeded; contact Admin');
  }
  if (delivery.pickupOtpExpiresAt && delivery.pickupOtpExpiresAt < new Date()) {
    throw new ApiError(400, 'Pickup OTP has expired; request Admin assistance');
  }

  if (!safeCompareOtp(otp, delivery.pickupOtpHash)) {
    await Delivery.updateOne({ _id: delivery._id }, { $inc: { pickupOtpAttempts: 1 } });
    throw new ApiError(400, 'Invalid pickup OTP entered');
  }

  const now = new Date();
  const deliveryOtp = generateOtpCode();
  const otpExpiryMs = Number(pricingCfg?.otpExpiryMinutes || 180) * 60 * 1000;

  const updated = await Delivery.findOneAndUpdate(
    {
      _id: delivery._id,
      riderUserId: riderUser._id,
      status: { $in: [DELIVERY_STATUSES.RIDER_ACCEPTED, DELIVERY_STATUSES.REACHED_PICKUP] },
    },
    {
      $set: {
        status: DELIVERY_STATUSES.PICKED_UP,
        pickedUpAt: now,
        pickupOtpHash: null,
        pickupOtpPreview: '',
        deliveryOtpHash: hashOtp(deliveryOtp),
        deliveryOtpPreview: deliveryOtp,
        deliveryOtpAttempts: 0,
        deliveryOtpExpiresAt: new Date(now.getTime() + otpExpiryMs),
        estimatedArrivalAt: new Date(
          now.getTime() + Math.max(15, delivery.quotation?.estimatedMinutes || 30) * 60 * 1000
        ),
        ...(lat !== undefined && lng !== undefined
          ? { liveLocation: { lat: Number(lat), lng: Number(lng), updatedAt: now } }
          : {}),
      },
      $push: {
        statusHistory: {
          status: DELIVERY_STATUSES.PICKED_UP,
          note: 'Pickup verified with seller OTP; product handed over to rider',
          actorId: riderUser._id,
          actorRole: 'RIDER',
          lat: lat !== undefined ? Number(lat) : null,
          lng: lng !== undefined ? Number(lng) : null,
          createdAt: now,
        },
      },
    },
    { returnDocument: 'after' }
  );
  if (!updated) {
    throw new ApiError(409, 'Delivery pickup status changed concurrently');
  }

  await Order.updateOne(
    { _id: delivery.orderId },
    {
      $set: {
        status: ORDER_STATUSES.SHIPPED,
        'tracking.shippedAt': now,
        'tracking.trackingNumber': delivery.bookingNumber,
        'tracking.carrier': `SWAYYSL ${delivery.vehicleType}`,
      },
      $push: {
        statusHistory: {
          status: ORDER_STATUSES.SHIPPED,
          note: `Picked up by SWAYYSL rider (${delivery.bookingNumber})`,
          actorId: riderUser._id,
          updatedAt: now,
        },
      },
    }
  );

  await Promise.all([
    createNotification({
      userId: delivery.buyerId,
      type: NOTIFICATION_TYPES.DELIVERY_OTP,
      category: 'DELIVERY',
      title: `Product picked up! Delivery OTP: ${deliveryOtp}`,
      body: `Rider has picked up your item (${delivery.bookingNumber}). Share OTP ${deliveryOtp} only after receiving the product.`,
      link: `/buyer/delivery?booking=${delivery._id}`,
      metadata: { deliveryId: delivery._id, deliveryOtp },
    }),
    createNotification({
      userId: delivery.sellerId,
      type: NOTIFICATION_TYPES.DELIVERY_PICKED_UP,
      category: 'DELIVERY',
      title: `Handover complete (${delivery.bookingNumber})`,
      body: 'Pickup OTP verified. Your product is now in transit with the SWAYYSL rider.',
      link: '/seller/deliveries',
      metadata: { deliveryId: delivery._id },
    }),
  ]);

  emitToDelivery(delivery._id, 'delivery:updated', {
    deliveryId: delivery._id.toString(),
    status: DELIVERY_STATUSES.PICKED_UP,
    liveLocation: updated.liveLocation,
  });
  emitToUser(delivery.buyerId, 'delivery:updated', {
    deliveryId: delivery._id.toString(),
    status: DELIVERY_STATUSES.PICKED_UP,
    deliveryOtp,
  });
  emitToUser(delivery.sellerId, 'delivery:updated', {
    deliveryId: delivery._id.toString(),
    status: DELIVERY_STATUSES.PICKED_UP,
  });

  return serializeDeliveryForActor(updated, 'RIDER');
}

// @desc    Update rider GPS coordinates and transition transit milestones with live Socket.IO tracking broadcast
// @layer   Service (Rider)
// @access  Private (Assigned Rider)
// Ye function delivery service ke 'updateDeliveryProgressAndLocation' operation se related hai — GPS location aur REACHED_PICKUP/IN_TRANSIT/REACHED_DESTINATION updates push karta hai.
export async function updateDeliveryProgressAndLocation(deliveryId, riderUser, payload) {
  const delivery = await Delivery.findById(deliveryId);
  if (!delivery) throw new ApiError(404, 'Delivery booking not found');
  if (delivery.riderUserId?.toString() !== riderUser._id.toString()) {
    throw new ApiError(403, 'Only the assigned rider can update this delivery');
  }

  const ALLOWED_RIDER_PROGRESS = {
    [DELIVERY_STATUSES.RIDER_ACCEPTED]: [DELIVERY_STATUSES.REACHED_PICKUP],
    [DELIVERY_STATUSES.PICKED_UP]: [DELIVERY_STATUSES.IN_TRANSIT, DELIVERY_STATUSES.REACHED_DESTINATION],
    [DELIVERY_STATUSES.IN_TRANSIT]: [DELIVERY_STATUSES.REACHED_DESTINATION],
  };

  const now = new Date();
  if (payload.status && payload.status !== delivery.status) {
    const allowed = ALLOWED_RIDER_PROGRESS[delivery.status] || [];
    if (!allowed.includes(payload.status)) {
      throw new ApiError(400, `Cannot move delivery directly from ${delivery.status} to ${payload.status}`);
    }
    delivery.status = payload.status;
    delivery.statusHistory.push({
      status: payload.status,
      note: payload.note || `Rider updated delivery milestone to ${payload.status}`,
      actorId: riderUser._id,
      actorRole: 'RIDER',
      lat: payload.lat !== undefined ? Number(payload.lat) : null,
      lng: payload.lng !== undefined ? Number(payload.lng) : null,
      createdAt: now,
    });
  }

  if (payload.lat !== undefined && payload.lng !== undefined) {
    delivery.liveLocation = {
      lat: Number(payload.lat),
      lng: Number(payload.lng),
      heading: Number(payload.heading || 0),
      speedKmH: Number(payload.speedKmH || 0),
      updatedAt: now,
    };

    const riderDoc = await DeliveryBoy.findOne({ userId: riderUser._id });
    if (riderDoc) {
      riderDoc.currentLocation = { lat: Number(payload.lat), lng: Number(payload.lng), updatedAt: now };
      await riderDoc.save();
    }
  }

  await delivery.save();

  const trackingPayload = {
    deliveryId: delivery._id.toString(),
    status: delivery.status,
    liveLocation: delivery.liveLocation,
    estimatedArrivalAt: delivery.estimatedArrivalAt,
  };
  emitToDelivery(delivery._id, 'delivery:location', trackingPayload);
  emitToUser(delivery.buyerId, 'delivery:location', trackingPayload);
  emitToUser(delivery.sellerId, 'delivery:updated', trackingPayload);

  if (payload.status === DELIVERY_STATUSES.IN_TRANSIT) {
    await Order.updateOne({ _id: delivery.orderId }, { $set: { status: ORDER_STATUSES.OUT_FOR_DELIVERY } });
  }

  return serializeDeliveryForActor(delivery, 'RIDER');
}

// @desc    Validate customer delivery OTP at doorstep, finalize DELIVERED, release rider & credit earnings
// @layer   Service (Rider)
// @access  Private (Assigned Rider)
// Ye function delivery service ke 'verifyDeliveryOtpAndComplete' operation se related hai — customer OTP validate karne ke baad hi DELIVERED, Order DELIVERED aur Listing SOLD mark karta hai.
export async function verifyDeliveryOtpAndComplete(deliveryId, riderUser, { otp, proofNote = '', lat, lng }) {
  const delivery = await Delivery.findById(deliveryId).select('+deliveryOtpHash +deliveryOtpPreview');
  if (!delivery) throw new ApiError(404, 'Delivery booking not found');
  if (delivery.riderUserId?.toString() !== riderUser._id.toString()) {
    throw new ApiError(403, 'Only the assigned rider can complete this delivery');
  }
  if (
    ![
      DELIVERY_STATUSES.PICKED_UP,
      DELIVERY_STATUSES.IN_TRANSIT,
      DELIVERY_STATUSES.REACHED_DESTINATION,
    ].includes(delivery.status)
  ) {
    throw new ApiError(400, `Cannot verify delivery OTP while delivery is in ${delivery.status} state`);
  }

  const pricingCfg = await DeliveryPricing.findOne({ key: 'GLOBAL' });
  const maxAttempts = Number(pricingCfg?.otpMaxAttempts || 5);
  if ((delivery.deliveryOtpAttempts || 0) >= maxAttempts) {
    throw new ApiError(429, 'Maximum delivery OTP attempts exceeded; contact Admin support');
  }
  if (delivery.deliveryOtpExpiresAt && delivery.deliveryOtpExpiresAt < new Date()) {
    throw new ApiError(400, 'Delivery OTP has expired; contact support to reissue');
  }

  if (!safeCompareOtp(otp, delivery.deliveryOtpHash)) {
    await Delivery.updateOne({ _id: delivery._id }, { $inc: { deliveryOtpAttempts: 1 } });
    throw new ApiError(400, 'Invalid delivery OTP');
  }

  const now = new Date();
  const feeRate = Number(pricingCfg?.platformDeliveryFeeRate ?? 0.1);
  const riderEarning = Math.max(0, Math.round((delivery.quotation?.deliveryTotal || 0) * (1 - feeRate)));

  const completedDelivery = await Delivery.findOneAndUpdate(
    {
      _id: delivery._id,
      riderUserId: riderUser._id,
      status: {
        $in: [
          DELIVERY_STATUSES.PICKED_UP,
          DELIVERY_STATUSES.IN_TRANSIT,
          DELIVERY_STATUSES.REACHED_DESTINATION,
        ],
      },
    },
    {
      $set: {
        status: DELIVERY_STATUSES.DELIVERED,
        ...(delivery.paymentMethod === 'COD_DELIVERY'
          ? { paymentStatus: DELIVERY_PAYMENT_STATUSES.PAID, paidAt: delivery.paidAt || now }
          : {}),
        deliveredAt: now,
        proofOfDeliveryNote: String(proofNote || 'Verified via buyer delivery OTP').trim(),
        deliveryOtpHash: null,
        deliveryOtpPreview: '',
        riderEarningAmount: riderEarning,
        ...(lat !== undefined && lng !== undefined
          ? { liveLocation: { lat: Number(lat), lng: Number(lng), updatedAt: now } }
          : {}),
      },
      $push: {
        statusHistory: {
          status: DELIVERY_STATUSES.DELIVERED,
          note: 'Delivery OTP verified with customer; parcel handed over successfully',
          actorId: riderUser._id,
          actorRole: 'RIDER',
          lat: lat !== undefined ? Number(lat) : null,
          lng: lng !== undefined ? Number(lng) : null,
          createdAt: now,
        },
      },
    },
    { returnDocument: 'after' }
  );
  if (!completedDelivery) {
    throw new ApiError(409, 'Delivery was already completed or updated concurrently');
  }

  const freedRider = await DeliveryBoy.findOneAndUpdate(
    { _id: delivery.riderId },
    {
      $set: { activeDeliveryId: null, isAvailable: true },
      $inc: { totalDeliveries: 1, completedDeliveries: 1, totalEarnings: riderEarning },
    },
    { returnDocument: 'after' }
  );

  await Transaction.create({
    sellerId: delivery.riderUserId || riderUser._id,
    orderId: delivery.orderId,
    deliveryId: delivery._id,
    type: TRANSACTION_TYPES.RIDER_EARNING,
    grossAmount: delivery.quotation?.deliveryTotal || 0,
    platformFee: Math.max(0, (delivery.quotation?.deliveryTotal || 0) - riderEarning),
    netAmount: riderEarning,
    status: TRANSACTION_STATUSES.COMPLETED,
    provider: 'PLATFORM',
    reference: `EARN-${delivery.bookingNumber}`,
    metadata: { ledger: 'RIDER' },
  });

  const orderDoc = await Order.findOneAndUpdate(
    { _id: delivery.orderId },
    {
      $set: {
        status: ORDER_STATUSES.DELIVERED,
        paymentStatus: PAYMENT_STATUSES.PAID,
        'tracking.deliveredAt': now,
      },
      $push: {
        statusHistory: {
          status: ORDER_STATUSES.DELIVERED,
          note: `Delivered cleanly via SWAYYSL rider (${delivery.bookingNumber})`,
          actorId: riderUser._id,
          updatedAt: now,
        },
      },
    },
    { returnDocument: 'after' }
  );

  if (orderDoc) {
    const sellerNet = Math.max(0, Number(orderDoc.itemPrice || 0) - Number(orderDoc.platformFee || 0));
    const existingSellerTx = await Transaction.findOne({
      orderId: orderDoc._id,
      type: TRANSACTION_TYPES.ORDER_PAYMENT,
    });
    if (existingSellerTx) {
      if (existingSellerTx.status !== TRANSACTION_STATUSES.COMPLETED) {
        existingSellerTx.status = TRANSACTION_STATUSES.COMPLETED;
        await existingSellerTx.save();
      }
    } else {
      await Transaction.create({
        sellerId: orderDoc.sellerId,
        orderId: orderDoc._id,
        deliveryId: delivery._id,
        type: TRANSACTION_TYPES.ORDER_PAYMENT,
        grossAmount: orderDoc.itemPrice || 0,
        platformFee: orderDoc.platformFee || 0,
        netAmount: sellerNet,
        status: TRANSACTION_STATUSES.COMPLETED,
        provider: delivery.paymentMethod === 'RAZORPAY' ? 'RAZORPAY' : 'PLATFORM',
        providerOrderId: delivery.razorpayOrderId || '',
        providerPaymentId: delivery.razorpayPaymentId || '',
        verifiedSignature: Boolean(delivery.razorpayPaymentId),
        reference: orderDoc.orderNumber,
      });
    }

    await recordAnalyticsEvent({
      sellerId: orderDoc.sellerId,
      listingId: orderDoc.listingId,
      increments: { revenue: sellerNet, soldCount: 1 },
    }).catch(() => {});

    await createNotification({
      userId: orderDoc.sellerId,
      type: NOTIFICATION_TYPES.PAYMENT_RECEIVED,
      category: 'PAYMENTS',
      title: `Earnings settled for ${orderDoc.orderNumber}`,
      body: `₹${sellerNet.toLocaleString('en-IN')} credited after verified doorstep delivery.`,
      link: '/seller/payments',
      metadata: { orderId: orderDoc._id, deliveryId: delivery._id },
    }).catch(() => {});

    if (orderDoc.dealId) {
      await Deal.updateOne(
        { _id: orderDoc.dealId, status: DEAL_STATUSES.CONFIRMED },
        {
          $set: {
            status: DEAL_STATUSES.COMPLETED,
            completionStatus: DEAL_COMPLETION_STATUSES.COMPLETED,
            completedAt: now,
          },
          $unset: { activeDealKey: 1 },
        }
      ).catch(() => {});
    }
  }

  const soldListing = await Listing.findOneAndUpdate(
    {
      _id: delivery.listingId,
      inventoryQuantity: { $lte: 0 },
      status: { $in: [LISTING_STATUSES.ACTIVE, LISTING_STATUSES.RESERVED] },
    },
    {
      $set: {
        status: LISTING_STATUSES.SOLD,
        inventoryStatus: INVENTORY_STATUSES.SOLD,
        soldAt: now,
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
          actorRole: 'SYSTEM',
          reason: `Delivered to buyer via booking ${delivery.bookingNumber}`,
        },
      },
    },
    { returnDocument: 'after' }
  );
  if (soldListing) {
    await cancelEntityJobs(soldListing._id, [JOB_TYPES.EXPIRE_LISTING, JOB_TYPES.EXPIRY_REMINDER]).catch(() => {});
  }

  await Promise.all([
    createNotification({
      userId: delivery.buyerId,
      type: NOTIFICATION_TYPES.DELIVERY_COMPLETED,
      category: 'DELIVERY',
      title: `Package delivered (${delivery.bookingNumber})`,
      body: 'Thank you for verifying the delivery OTP. Enjoy your purchase!',
      link: `/buyer/delivery?booking=${delivery._id}`,
      metadata: { deliveryId: delivery._id },
    }),
    createNotification({
      userId: delivery.sellerId,
      type: NOTIFICATION_TYPES.DELIVERY_COMPLETED,
      category: 'DELIVERY',
      title: `Delivery completed (${delivery.bookingNumber})`,
      body: 'Customer verified OTP and received the product.',
      link: '/seller/deliveries',
      metadata: { deliveryId: delivery._id },
    }),
  ]);

  emitToDelivery(delivery._id, 'delivery:updated', {
    deliveryId: delivery._id.toString(),
    status: DELIVERY_STATUSES.DELIVERED,
    deliveredAt: now,
  });
  emitToUser(delivery.buyerId, 'delivery:updated', {
    deliveryId: delivery._id.toString(),
    status: DELIVERY_STATUSES.DELIVERED,
  });
  emitToUser(delivery.sellerId, 'delivery:updated', {
    deliveryId: delivery._id.toString(),
    status: DELIVERY_STATUSES.DELIVERED,
  });
  emitToUser(delivery.buyerId, 'order:updated', {
    orderId: delivery.orderId?.toString(),
    status: ORDER_STATUSES.DELIVERED,
  });
  emitToUser(delivery.sellerId, 'order:updated', {
    orderId: delivery.orderId?.toString(),
    status: ORDER_STATUSES.DELIVERED,
  });

  if (freedRider?.isOnline && freedRider?.isAvailable) {
    await retryPendingDeliveriesForRider(freedRider).catch(() => {});
  }

  return serializeDeliveryForActor(completedDelivery, 'RIDER');
}

// @desc    Report failed delivery attempt cleanly, release rider capacity, and alert buyer/seller/admin
// @layer   Service (Rider / Admin)
// @access  Private (Assigned Rider / Admin)
// Ye function delivery service ke 'markDeliveryFailed' operation se related hai — delivery failure reason record karke rider free karta hai aur alerts bhejta hai.
export async function markDeliveryFailed(deliveryId, actorUser, reason = '') {
  const delivery = await Delivery.findById(deliveryId);
  if (!delivery) throw new ApiError(404, 'Delivery booking not found');

  const isAdmin = actorUser.hasAnyRole(USER_ROLES.ADMIN, USER_ROLES.SUPER_ADMIN);
  const isAssignedRider = delivery.riderUserId?.toString() === actorUser._id.toString();
  if (!isAdmin && !isAssignedRider) {
    throw new ApiError(403, 'Not authorized to fail this delivery');
  }
  if (
    [
      DELIVERY_STATUSES.DELIVERED,
      DELIVERY_STATUSES.CANCELLED,
      DELIVERY_STATUSES.REFUNDED,
      DELIVERY_STATUSES.REFUND_PENDING,
      DELIVERY_STATUSES.FAILED,
    ].includes(delivery.status)
  ) {
    throw new ApiError(400, `Cannot mark ${delivery.status} delivery as failed`);
  }

  await cancelEntityJobs(delivery._id, [JOB_TYPES.EXPIRE_RIDER_ASSIGNMENT]);

  const failureReason = String(reason || 'Recipient unavailable or delivery issue reported').trim();
  const updated = await Delivery.findByIdAndUpdate(
    delivery._id,
    {
      $set: {
        status: DELIVERY_STATUSES.FAILED,
        failureReason,
        pickupOtpHash: null,
        pickupOtpPreview: '',
        deliveryOtpHash: null,
        deliveryOtpPreview: '',
      },
      $push: {
        statusHistory: {
          status: DELIVERY_STATUSES.FAILED,
          note: failureReason,
          actorId: actorUser._id,
          actorRole: isAdmin ? 'ADMIN' : 'RIDER',
          createdAt: new Date(),
        },
      },
    },
    { returnDocument: 'after' }
  );

  if (delivery.riderId) {
    await DeliveryBoy.updateOne(
      { _id: delivery.riderId },
      { $set: { activeDeliveryId: null, isAvailable: true } }
    );
  }

  await Promise.all([
    createNotification({
      userId: delivery.buyerId,
      type: NOTIFICATION_TYPES.DELIVERY_FAILED,
      category: 'DELIVERY',
      title: `Delivery failed (${delivery.bookingNumber})`,
      body: failureReason,
      link: `/buyer/delivery?booking=${delivery._id}`,
      metadata: { deliveryId: delivery._id },
    }),
    createNotification({
      userId: delivery.sellerId,
      type: NOTIFICATION_TYPES.DELIVERY_FAILED,
      category: 'DELIVERY',
      title: `Delivery failed (${delivery.bookingNumber})`,
      body: failureReason,
      link: '/seller/deliveries',
      metadata: { deliveryId: delivery._id },
    }),
  ]);
  emitAdminEvent('DELIVERY_FAILED', {
    deliveryId: delivery._id.toString(),
    bookingNumber: delivery.bookingNumber,
    reason: failureReason,
  });

  return serializeDeliveryForActor(updated, isAdmin ? 'ADMIN' : 'RIDER');
}

// @desc    Admin manual rider assignment or reassignment for queued/timed-out delivery bookings
// @layer   Service (Admin)
// @access  Private (Admin: MANAGE_DELIVERIES / MANAGE_ORDERS_REFUNDS)
// Ye function delivery service ke 'adminManualAssignRider' operation se related hai — admin ko verified online rider manually assign karne deta hai audit log ke saath.
export async function adminManualAssignRider(deliveryId, adminUser, { riderId, reason = '' }) {
  const [delivery, rider] = await Promise.all([
    Delivery.findById(deliveryId),
    DeliveryBoy.findById(riderId),
  ]);
  if (!delivery) throw new ApiError(404, 'Delivery booking not found');
  if (!rider) throw new ApiError(404, 'Delivery partner not found');

  if (rider.verificationStatus !== RIDER_VERIFICATION_STATUSES.APPROVED) {
    throw new ApiError(400, 'Only verified approved riders can be assigned to bookings');
  }
  if (rider.activeDeliveryId && rider.activeDeliveryId.toString() !== delivery._id.toString()) {
    throw new ApiError(409, 'Selected rider is currently engaged on another active delivery');
  }
  if (
    ![
      DELIVERY_STATUSES.PAYMENT_COMPLETED,
      DELIVERY_STATUSES.PENDING_ASSIGNMENT,
      DELIVERY_STATUSES.RIDER_ASSIGNED,
    ].includes(delivery.status)
  ) {
    throw new ApiError(400, `Cannot assign or reassign rider when delivery is ${delivery.status}`);
  }
  if (delivery.paymentStatus !== DELIVERY_PAYMENT_STATUSES.PAID && delivery.paymentMethod !== 'COD_DELIVERY') {
    throw new ApiError(400, 'Cannot assign a rider before delivery payment is confirmed');
  }

  await cancelEntityJobs(delivery._id, [JOB_TYPES.EXPIRE_RIDER_ASSIGNMENT]);

  if (delivery.riderId && delivery.riderId.toString() !== rider._id.toString()) {
    await DeliveryBoy.updateOne(
      { _id: delivery.riderId, activeDeliveryId: delivery._id },
      { $set: { activeDeliveryId: null, isAvailable: true } }
    );
  }

  const now = new Date();
  const expiresAt = new Date(now.getTime() + 5 * 60 * 1000);
  const updated = await Delivery.findOneAndUpdate(
    {
      _id: delivery._id,
      status: {
        $in: [
          DELIVERY_STATUSES.PAYMENT_COMPLETED,
          DELIVERY_STATUSES.PENDING_ASSIGNMENT,
          DELIVERY_STATUSES.RIDER_ASSIGNED,
        ],
      },
    },
    {
      $set: {
        riderId: rider._id,
        riderUserId: rider.userId,
        status: DELIVERY_STATUSES.RIDER_ASSIGNED,
        assignedByAdminId: adminUser._id,
        manualAssignmentReason: String(reason || 'Manually assigned by marketplace admin').trim(),
        assignmentRequestedAt: now,
        assignmentExpiresAt: expiresAt,
      },
      $inc: { assignmentAttempts: 1 },
      $push: {
        statusHistory: {
          status: DELIVERY_STATUSES.RIDER_ASSIGNED,
          note: `Admin manually assigned rider ${rider.fullName}${reason ? ` (${reason})` : ''}`,
          actorId: adminUser._id,
          actorRole: 'ADMIN',
          createdAt: now,
        },
      },
    },
    { returnDocument: 'after' }
  );
  if (!updated) {
    throw new ApiError(409, 'Delivery state changed concurrently; reload and retry');
  }

  await enqueueScheduledJob({
    jobType: JOB_TYPES.EXPIRE_RIDER_ASSIGNMENT,
    entityType: 'Delivery',
    entityId: delivery._id,
    runAt: expiresAt,
    payload: { riderId: rider._id.toString(), attempt: updated.assignmentAttempts },
  });

  await recordAuditLog({
    actorId: adminUser._id,
    actorRole: adminUser.role,
    action: 'ADMIN_ASSIGN_RIDER',
    entityType: 'Delivery',
    entityId: delivery._id,
    metadata: { riderId: rider._id, reason },
  });

  await createNotification({
    userId: rider.userId,
    type: NOTIFICATION_TYPES.RIDER_ASSIGNED,
    category: 'DELIVERY',
    title: `Admin assigned delivery (${delivery.bookingNumber})`,
    body: `Pickup in ${delivery.pickup?.city} -> ${delivery.dropoff?.city}. Open Rider Panel to accept.`,
    link: '/rider',
    metadata: { deliveryId: delivery._id },
  });

  emitToUser(rider.userId, 'delivery:request', {
    deliveryId: delivery._id.toString(),
    bookingNumber: delivery.bookingNumber,
    manual: true,
  });

  return serializeDeliveryForActor(updated, 'ADMIN');
}

// @desc    Admin approve, reject, or suspend a DeliveryBoy application cleanly
// @layer   Service (Admin)
// @access  Private (Admin: MANAGE_DELIVERIES / VERIFY_SELLERS / MANAGE_USERS)
// Ye function delivery service ke 'adminVerifyRider' operation se related hai — rider KYC review karke APPROVED/REJECTED/SUSPENDED update aur audit log record karta hai.
export async function adminVerifyRider(riderId, adminUser, { decision, reason = '' }) {
  const rider = await DeliveryBoy.findById(riderId).select('+pendingPasswordHash');
  if (!rider) throw new ApiError(404, 'Delivery partner not found');

  const upper = String(decision || '').toUpperCase();
  if (!['APPROVED', 'REJECTED', 'SUSPENDED'].includes(upper)) {
    throw new ApiError(400, 'Invalid rider verification decision');
  }

  const now = new Date();
  rider.verificationStatus = upper;
  rider.rejectionReason = upper === 'APPROVED' ? '' : String(reason || '').trim();
  rider.reviewedBy = adminUser._id;
  rider.reviewedAt = now;
  if (upper !== 'APPROVED') {
    rider.isOnline = false;
    rider.isAvailable = false;
  }

  // If this was a pre-registration Delivery Boy request (no User account created yet),
  // create the actual User account ONLY now upon Admin approval.
  if (upper === 'APPROVED' && !rider.userId) {
    let targetUser = await User.findOne({ email: rider.email });
    if (!targetUser) {
      if (!rider.pendingPasswordHash) {
        throw new ApiError(400, 'Applicant password hash missing; applicant must resubmit registration');
      }
      targetUser = new User({
        name: rider.fullName,
        email: rider.email,
        phone: rider.phone,
        password: rider.pendingPasswordHash,
        roles: [USER_ROLES.BUYER, USER_ROLES.RIDER],
        activeRole: USER_ROLES.BUYER,
        riderStatus: RIDER_STATUSES.APPROVED,
        isVerified: true,
        location: {
          city: rider.city,
          state: rider.state || '',
          pincode: rider.pincode || '',
        },
      });
      targetUser._passwordPreHashed = true;
      await targetUser.save();
    } else {
      const baseRoles = targetUser.getEffectiveRoles();
      targetUser.roles = [...baseRoles, USER_ROLES.BUYER, USER_ROLES.RIDER];
      targetUser.riderStatus = RIDER_STATUSES.APPROVED;
      await targetUser.save({ validateBeforeSave: false });
    }
    rider.userId = targetUser._id;
    rider.pendingPasswordHash = '';
  }

  await rider.save();

  if (rider.userId) {
    if (upper === 'APPROVED') {
      await User.updateOne(
        { _id: rider.userId },
        {
          $addToSet: { roles: { $each: [USER_ROLES.BUYER, USER_ROLES.RIDER] } },
          $set: { riderStatus: RIDER_STATUSES.APPROVED },
        }
      );
    } else {
      const targetUser = await User.findById(rider.userId);
      if (targetUser) {
        targetUser.roles = targetUser.getEffectiveRoles().filter((r) => r !== USER_ROLES.RIDER);
        targetUser.riderStatus = upper;
        if (targetUser.activeRole === USER_ROLES.RIDER) {
          targetUser.activeRole = USER_ROLES.BUYER;
        }
        targetUser.refreshTokenHash = null;
        await targetUser.save({ validateBeforeSave: false });
      }
      disconnectUserSockets(rider.userId, `RIDER_${upper}`);
      const staleRequests = await Delivery.find({
        riderId: rider._id,
        status: DELIVERY_STATUSES.RIDER_ASSIGNED,
      }).select('_id');
      for (const d of staleRequests) {
        await Delivery.updateOne(
          { _id: d._id, status: DELIVERY_STATUSES.RIDER_ASSIGNED, riderId: rider._id },
          {
            $set: {
              status: DELIVERY_STATUSES.PENDING_ASSIGNMENT,
              riderId: null,
              riderUserId: null,
              assignmentExpiresAt: null,
            },
            $addToSet: { rejectedRiderIds: rider._id },
          }
        );
        await dispatchDeliveryToNextRider(d._id, {
          note: `Re-dispatched because assigned rider became ${upper}`,
          excludeRiderId: rider._id,
        }).catch(() => {});
      }
    }

    await createNotification({
      userId: rider.userId,
      type: NOTIFICATION_TYPES.RIDER_VERIFICATION_UPDATED,
      category: 'DELIVERY',
      title: `Rider profile ${upper.toLowerCase()}`,
      body:
        upper === 'APPROVED'
          ? 'Your SWAYYSL delivery partner profile is approved! Sign in to go online and accept deliveries.'
          : rider.rejectionReason || `Your rider status was updated to ${upper}.`,
      link: '/rider',
      metadata: { riderId: rider._id, status: upper },
    });
  }

  await recordAuditLog({
    actorId: adminUser._id,
    actorRole: adminUser.role,
    action: `ADMIN_RIDER_${upper}`,
    entityType: 'DeliveryBoy',
    entityId: rider._id,
    metadata: { reason: rider.rejectionReason, userId: rider.userId },
  });

  const cleanObj = rider.toObject();
  delete cleanObj.pendingPasswordHash;
  return cleanObj;
}
