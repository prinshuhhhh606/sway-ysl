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
import { DeliveryRequest, DELIVERY_REQUEST_STATUSES } from '../models/DeliveryRequest.js';
import { DeliveryAssignment, DELIVERY_ASSIGNMENT_STATUSES } from '../models/DeliveryAssignment.js';
import { Vehicle, getCompatibleRiderVehicleTypes } from '../models/Vehicle.js';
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
import { getFastCache, setFastCache } from '../utils/fastCache.js';
import { loadVehicleDetailsMap, sanitizeDeliveryRequestForViewer } from './deliveryRequest.service.js';
import { createNotification } from './notification.service.js';
import { cancelEntityJobs } from './jobQueue.service.js';
import { recordAuditLog } from './audit.service.js';
import { recordAnalyticsEvent } from './analyticsRecorder.service.js';
import { disconnectUserSockets, emitAdminEvent, emitToDelivery, emitToUser } from '../socket/index.js';
import {
  buildDeliveryQuotations,
  getDeliveryConfiguration,
  haversineDistanceKm,
  normalizeCityName,
  resolveCoordinates,
  resolveProductPhysicalSpecs,
} from './deliveryPricing.service.js';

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

// @desc    Keep linked DeliveryRequest and active DeliveryAssignment synced cleanly on every milestone transition
// @layer   Internal Helper
// @access  Internal
// Ye helper har delivery status transition par linked DeliveryRequest aur DeliveryAssignment documents ko sync rakhta hai.
async function syncLinkedRequestAndAssignment(
  delivery,
  {
    previousStatus = '',
    requestStatus,
    assignmentStatus,
    actorId = null,
    actorRole = 'SYSTEM',
    note = '',
    assignmentSet = {},
    requestSet = {},
  }
) {
  const now = new Date();
  const tasks = [];

  if (delivery?.deliveryRequestId) {
    const reqUpdate = {
      $set: {
        ...(requestStatus ? { deliveryStatus: requestStatus } : {}),
        deliveryBookingId: delivery._id,
        ...requestSet,
      },
      ...(note || requestStatus
        ? {
            $push: {
              statusHistory: {
                previousStatus: previousStatus || '',
                status: requestStatus || delivery.status,
                changedBy: actorId,
                role: actorRole,
                note: note || `Delivery status updated to ${requestStatus || delivery.status}`,
                timestamp: now,
              },
            },
          }
        : {}),
    };
    tasks.push(DeliveryRequest.updateOne({ _id: delivery.deliveryRequestId }, reqUpdate));
  }

  if (delivery?.activeAssignmentId) {
    const assignUpdate = {
      $set: {
        ...(assignmentStatus ? { assignmentStatus } : {}),
        ...assignmentSet,
      },
      ...(note || assignmentStatus
        ? {
            $push: {
              statusHistory: {
                status: assignmentStatus || delivery.status,
                changedBy: actorId,
                role: actorRole,
                note: note || `Assignment updated to ${assignmentStatus || delivery.status}`,
                timestamp: now,
              },
            },
          }
        : {}),
    };
    tasks.push(DeliveryAssignment.updateOne({ _id: delivery.activeAssignmentId }, assignUpdate));
  }

  if (tasks.length > 0) {
    await Promise.all(tasks).catch(() => {});
  }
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
  const buyerPhoneRaw = obj.buyerId?.phone || '';
  if (obj.buyerId && typeof obj.buyerId === 'object' && obj.buyerId.phone !== undefined) {
    delete obj.buyerId.phone;
  }
  if (actorRole === 'SELLER' || actorRole === 'ADMIN') {
    obj.buyerContactMasked = obj.dropoff?.maskedPhone || maskPhone(buyerPhoneRaw);
  }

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
  const {
    orderId,
    listingId,
    pickup = {},
    dropoff = {},
    waitingMinutes = 0,
    deliverySpeed = 'STANDARD',
    productWeightKg,
    productDimensions,
    productCategory,
    preferredDeliveryTime = '',
  } = payload;

  const declaredSpecs = {
    weightKg: productWeightKg,
    lengthCm: productDimensions?.lengthCm,
    widthCm: productDimensions?.widthCm,
    heightCm: productDimensions?.heightCm,
    category: productCategory,
  };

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
  } else if (productCategory || productWeightKg || productDimensions) {
    listing = {
      title: '',
      category: productCategory || 'General',
      shippingWeightKg: Number(productWeightKg || 0),
      dimensions: productDimensions || {},
      location: pickup,
    };
  } else {
    throw new ApiError(400, 'Either orderId, listingId, or product physical specs are required to quote delivery');
  }

  if (!listing) throw new ApiError(404, 'Associated listing not found');

  const sellerProfile = listing.sellerId
    ? await Seller.findOne({ userId: listing.sellerId }).select(
        'displayName businessName businessAddress address city state pincode phone businessPhone'
      )
    : null;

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
    quantity: order?.quantity || 1,
    declaredSpecs,
    pickup: effectivePickup,
    dropoff: effectiveDropoff,
    waitingMinutes,
    deliverySpeed,
  });

  return {
    orderId: order?._id || null,
    orderNumber: order?.orderNumber || null,
    listingId: listing._id || null,
    listingTitle: listing.title || productCategory || 'Custom Delivery Load',
    preferredDeliveryTime: String(preferredDeliveryTime || '').trim(),
    ...quotationSummary,
  };
}

// @desc    Confirm customer-selected vehicle & addresses, enforce capacity/service zone checks & create Delivery booking
// @layer   Service
// @access  Private (Buyer)
// Ye function delivery service ke 'createDeliveryBooking' operation se related hai — order pe atomic lock le kar duplicate concurrent bookings ko 409 pe rokta hai.
export async function createDeliveryBooking(buyerUser, payload, requestMeta = {}) {
  const idempotencyKey = String(payload.idempotencyKey || requestMeta.idempotencyKey || '').trim();
  const { orderId } = payload;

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

  // Atomic per-order booking lock taaki simultaneous concurrent requests bina index delay ke 409 pe resolve hon
  const lockAcquired = await Order.findOneAndUpdate(
    { _id: order._id, bookingInFlight: { $ne: true } },
    { $set: { bookingInFlight: true } },
    { returnDocument: 'before' }
  );
  if (!lockAcquired) {
    throw new ApiError(409, 'A delivery booking is already in progress for this order');
  }

  try {
    return await executeCreateDeliveryBookingLocked(buyerUser, order, payload, idempotencyKey);
  } finally {
    await Order.updateOne({ _id: order._id }, { $set: { bookingInFlight: false } }).catch(() => {});
  }
}

async function executeCreateDeliveryBookingLocked(buyerUser, order, payload, idempotencyKey) {
  const { vehicleType, pickup = {}, dropoff = {}, instructions = '', paymentMethod = 'RAZORPAY' } = payload;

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
    declaredSpecs: {
      weightKg: payload.productWeightKg,
      lengthCm: payload.productDimensions?.lengthCm,
      widthCm: payload.productDimensions?.widthCm,
      heightCm: payload.productDimensions?.heightCm,
      category: payload.productCategory,
    },
    pickup: mergedPickup,
    dropoff: mergedDropoff,
    waitingMinutes: payload.waitingMinutes || 0,
    deliverySpeed: payload.deliverySpeed || 'STANDARD',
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
  const isCodOrDirectRequest = paymentMethod === 'COD_DELIVERY';
  const initialStatus = isCodOrDirectRequest
    ? DELIVERY_STATUSES.DELIVERY_REQUESTED
    : DELIVERY_STATUSES.PAYMENT_PENDING;

  let delivery;
  try {
    delivery = await Delivery.create({
      bookingNumber,
      idempotencyKey,
      orderId: order._id,
      listingId: listing._id,
      offerId: order.offerId || null,
      buyerId: buyerUser._id,
      sellerId: order.sellerId,
      deliveryMethod: DELIVERY_METHODS.SWAYYSL_DELIVERY,
      vehicleType: selectedQuote.vehicleType,
      preferredVehicle: selectedQuote.vehicleType,
      approvedVehicle: selectedQuote.vehicleType,
      sellerReviewStatus: 'PENDING_REVIEW',
      deliveryRequestId: order.deliveryRequestId || null,
      packageSpecs: {
        weightKg: quoteResult.physicalSpecs?.weightKg || 0,
        lengthCm: quoteResult.physicalSpecs?.lengthCm || 0,
        widthCm: quoteResult.physicalSpecs?.widthCm || 0,
        heightCm: quoteResult.physicalSpecs?.heightCm || 0,
        category: quoteResult.physicalSpecs?.category || listing.category || '',
      },
      preferredDeliveryTime: String(payload.preferredDeliveryTime || '').trim(),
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
      instructions: String(payload.specialHandlingInstructions || instructions || '').trim(),
      paymentMethod,
      paymentStatus: DELIVERY_PAYMENT_STATUSES.PENDING,
      status: initialStatus,
      statusHistory: [
        {
          status: initialStatus,
          note: isCodOrDirectRequest
            ? `Delivery request sent to Seller with ${selectedQuote.name}; Seller will review & assign a delivery boy`
            : `Customer selected ${selectedQuote.name} (₹${selectedQuote.deliveryTotal} delivery) — awaiting payment before Seller review`,
          actorId: buyerUser._id,
          actorRole: 'BUYER',
          createdAt: new Date(),
        },
      ],
    });
  } catch (err) {
    if (err?.code === 11000) {
      throw new ApiError(409, 'An active delivery booking already exists for this order');
    }
    throw err;
  }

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

  // Do NOT auto-assign a delivery boy — create or link DeliveryRequest for explicit Seller review & manual assignment
  let reqDocId = order.deliveryRequestId || delivery.deliveryRequestId || null;
  if (!reqDocId) {
    const newReq = await DeliveryRequest.create({
      orderReference: order.orderNumber || delivery.bookingNumber,
      orderId: order._id,
      dealId: order.dealId || null,
      listingId: listing._id,
      buyerId: buyerUser._id,
      sellerId: order.sellerId,
      sellerProfileId: sellerProfile._id,
      deliveryMethod: DELIVERY_METHODS.SWAYYSL_DELIVERY,
      deliverySpeed: payload.deliverySpeed || 'STANDARD',
      vehicleCategory: delivery.vehicleType,
      preferredVehicle: delivery.preferredVehicle || delivery.vehicleType,
      approvedVehicle: delivery.approvedVehicle || delivery.vehicleType,
      deliveryInstructions: delivery.instructions,
      preferredDeliveryTime: delivery.preferredDeliveryTime,
      pickupAddress: {
        fullName: mergedPickup.contactName,
        phone: maskPhone(mergedPickup.phone),
        addressLine: mergedPickup.addressLine,
        city: mergedPickup.city,
        state: mergedPickup.state,
        postalCode: mergedPickup.pincode,
      },
      deliveryAddress: {
        fullName: mergedDropoff.fullName,
        phone: maskPhone(mergedDropoff.phone),
        addressLine: mergedDropoff.addressLine,
        city: mergedDropoff.city,
        state: mergedDropoff.state,
        postalCode: mergedDropoff.pincode,
      },
      pickupCoordinates: { lat: quoteResult.pickup.lat, lng: quoteResult.pickup.lng },
      deliveryCoordinates: { lat: quoteResult.dropoff.lat, lng: quoteResult.dropoff.lng },
      distanceKm: selectedQuote.distanceKm,
      deliveryCharge: selectedQuote.deliveryTotal,
      taxAmount: selectedQuote.taxAmount,
      handlingFee: selectedQuote.handlingCharge || 0,
      estimatedDeliveryAt: new Date(Date.now() + Number(selectedQuote.estimatedMinutes || 45) * 60000),
      deliveryStatus: isCodOrDirectRequest
        ? DELIVERY_REQUEST_STATUSES.DELIVERY_REQUESTED
        : DELIVERY_REQUEST_STATUSES.REQUESTED,
      deliveryBookingId: delivery._id,
      buyerConfirmation: {
        confirmed: true,
        confirmedBy: buyerUser._id,
        confirmedAt: new Date(),
        note: `Customer selected ${selectedQuote.name} and submitted delivery request`,
      },
      statusHistory: [
        {
          status: isCodOrDirectRequest
            ? DELIVERY_REQUEST_STATUSES.DELIVERY_REQUESTED
            : DELIVERY_REQUEST_STATUSES.REQUESTED,
          changedBy: buyerUser._id,
          role: 'BUYER',
          note: `Delivery request created for ${selectedQuote.name}`,
        },
      ],
    });
    reqDocId = newReq._id;
    delivery.deliveryRequestId = reqDocId;
    await delivery.save();
    await Order.updateOne({ _id: order._id }, { $set: { deliveryRequestId: reqDocId } });
  } else {
    await DeliveryRequest.updateOne(
      { _id: reqDocId },
      {
        $set: {
          deliveryBookingId: delivery._id,
          preferredVehicle: delivery.vehicleType,
          approvedVehicle: delivery.vehicleType,
          deliveryStatus: isCodOrDirectRequest
            ? DELIVERY_REQUEST_STATUSES.DELIVERY_REQUESTED
            : DELIVERY_REQUEST_STATUSES.REQUESTED,
        },
      }
    );
  }

  if (isCodOrDirectRequest) {
    await createNotification({
      userId: order.sellerId,
      type: NOTIFICATION_TYPES.DELIVERY_BOOKED,
      category: 'DELIVERY',
      title: `New Delivery Request (${delivery.bookingNumber})`,
      body: `${buyerUser.name} requested ${selectedQuote.name} delivery (${selectedQuote.distanceKm} km). Accept request and assign a Delivery Boy.`,
      link: '/seller/deliveries',
      metadata: { deliveryId: delivery._id, deliveryRequestId: reqDocId },
    });
  }

  const bookingEvent = {
    deliveryId: delivery._id.toString(),
    deliveryRequestId: reqDocId ? reqDocId.toString() : null,
    bookingNumber: delivery.bookingNumber,
    orderId: order._id.toString(),
    vehicleType: delivery.vehicleType,
    status: delivery.status,
  };
  emitToUser(buyerUser._id, 'delivery:booking-created', bookingEvent);
  emitToUser(order.sellerId, 'delivery:booking-created', bookingEvent);

  return {
    delivery: serializeDeliveryForActor(delivery, 'BUYER'),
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
        status: DELIVERY_STATUSES.DELIVERY_REQUESTED,
        sellerReviewStatus: 'PENDING_REVIEW',
        preferredVehicle: delivery.preferredVehicle || delivery.vehicleType,
        approvedVehicle: delivery.approvedVehicle || delivery.vehicleType,
      },
      $push: {
        statusHistory: {
          status: DELIVERY_STATUSES.DELIVERY_REQUESTED,
          note: `Razorpay payment verified (${razorpayPaymentId}); delivery request sent to Seller for Delivery Boy assignment`,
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

  await syncLinkedRequestAndAssignment(updated, {
    requestStatus: DELIVERY_REQUEST_STATUSES.DELIVERY_REQUESTED,
    actorId: buyerId,
    actorRole: 'BUYER',
    note: `Payment verified (${razorpayPaymentId}); awaiting Seller review & Delivery Boy assignment`,
  });

  await Promise.all([
    createNotification({
      userId: delivery.buyerId,
      type: NOTIFICATION_TYPES.DELIVERY_BOOKED,
      category: 'DELIVERY',
      title: `Delivery Request Submitted (${delivery.bookingNumber})`,
      body: `Payment of ₹${paidAmount.toLocaleString('en-IN')} succeeded. Request sent to Seller for Delivery Boy assignment.`,
      link: `/buyer/delivery?booking=${delivery._id}`,
      metadata: { deliveryId: delivery._id },
    }),
    createNotification({
      userId: delivery.sellerId,
      type: NOTIFICATION_TYPES.DELIVERY_BOOKED,
      category: 'DELIVERY',
      title: `New Delivery Request: ${delivery.bookingNumber}`,
      body: `Customer requested ${delivery.vehicleType}. Review request and assign an approved Delivery Boy.`,
      link: '/seller/deliveries',
      metadata: { deliveryId: delivery._id },
    }),
  ]);

  emitToUser(delivery.buyerId, 'delivery:updated', {
    deliveryId: delivery._id.toString(),
    status: updated.status,
  });
  emitToUser(delivery.sellerId, 'delivery:booking-created', {
    deliveryId: delivery._id.toString(),
    bookingNumber: delivery.bookingNumber,
    vehicleType: updated.vehicleType,
    status: updated.status,
  });

  return {
    verified: true,
    delivery: serializeDeliveryForActor(updated, 'BUYER'),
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

  if (updated) {
    await syncLinkedRequestAndAssignment(updated, {
      requestStatus: DELIVERY_REQUEST_STATUSES.CANCELLED,
      assignmentStatus: DELIVERY_ASSIGNMENT_STATUSES.CANCELLED,
      actorId: actorUser._id,
      actorRole: isAdmin ? 'ADMIN' : 'BUYER',
      note: cancelNote,
    });
  }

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
    .populate('riderId', 'fullName profileImage vehicleType vehicleModel registrationNumber ratingAverage phone')
    .lean();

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
    .populate('buyerId', 'name phone profileImage location.city')
    .populate('riderId', 'fullName profileImage vehicleType vehicleModel registrationNumber ratingAverage phone')
    .lean();

  return deliveries.map((d) => serializeDeliveryForActor(d, 'SELLER'));
}

const SELLER_DASH_TABS = new Set([
  'AWAITING_ASSIGNMENT',
  'ACTIVE',
  'REQUESTS',
  'AWAITING_CUSTOMER',
  'COMPLETED',
]);

const SELLER_TERMINAL_DELIVERY_STATUSES = [
  DELIVERY_STATUSES.DELIVERED,
  DELIVERY_STATUSES.SELLER_REJECTED,
  DELIVERY_STATUSES.DELIVERY_FAILED,
  DELIVERY_STATUSES.CANCELLED,
  DELIVERY_STATUSES.REFUNDED,
  DELIVERY_STATUSES.FAILED,
];

const SELLER_PICKUP_OTP_PENDING_STATUSES = [
  DELIVERY_STATUSES.ASSIGNMENT_ACCEPTED,
  DELIVERY_STATUSES.RIDER_ACCEPTED,
  DELIVERY_STATUSES.PICKUP_PENDING,
  DELIVERY_STATUSES.REACHED_PICKUP,
];

const SELLER_AWAITING_BOOKING_STATUSES = [
  DELIVERY_STATUSES.DELIVERY_REQUESTED,
  DELIVERY_STATUSES.SELLER_ACCEPTED,
  DELIVERY_STATUSES.PAYMENT_COMPLETED,
  DELIVERY_STATUSES.PENDING_ASSIGNMENT,
  DELIVERY_STATUSES.ASSIGNMENT_REJECTED,
  DELIVERY_STATUSES.DELIVERY_BOY_ASSIGNED,
  DELIVERY_STATUSES.RIDER_ASSIGNED,
];

const SELLER_AWAITING_REQUEST_METHODS = [
  DELIVERY_METHODS.SELLER_DELIVERY,
  DELIVERY_METHODS.SWAYYSL_DELIVERY,
];

const SELLER_AWAITING_REQUEST_STATUSES = [
  DELIVERY_REQUEST_STATUSES.REQUESTED,
  DELIVERY_REQUEST_STATUSES.PENDING_SELLER_CONFIRMATION,
  DELIVERY_REQUEST_STATUSES.PENDING_ASSIGNMENT,
  DELIVERY_REQUEST_STATUSES.DELIVERY_REQUESTED,
  DELIVERY_REQUEST_STATUSES.ACCEPTED,
  DELIVERY_REQUEST_STATUSES.SELLER_ACCEPTED,
  DELIVERY_REQUEST_STATUSES.ASSIGNMENT_REJECTED,
  DELIVERY_REQUEST_STATUSES.DELIVERY_BOY_ASSIGNED,
];

const SELLER_INACTIVE_REQUEST_STATUSES = [
  DELIVERY_REQUEST_STATUSES.REJECTED,
  DELIVERY_REQUEST_STATUSES.CANCELLED,
  DELIVERY_REQUEST_STATUSES.SELLER_REJECTED,
];

// @desc    Aggregated paginated Seller Delivery Management dashboard across all 5 workflow sections
// @layer   Service
// @access  Private (Approved Seller / Staff)
// Ye function ek hi call me 5 delivery sections ke accurate counts aur active tab ki paginated projected list return karta hai.
export async function getSellerDeliveryDashboard(sellerTenantId, query = {}) {
  const sellerIdStr = sellerTenantId.toString();
  const sellerObjectId = new mongoose.Types.ObjectId(sellerIdStr);
  const rawTab = String(query.tab || 'AWAITING_ASSIGNMENT').toUpperCase();
  const tab = SELLER_DASH_TABS.has(rawTab) ? rawTab : 'AWAITING_ASSIGNMENT';
  const page = Math.max(1, Number.parseInt(String(query.page || '1'), 10) || 1);
  const limit = Math.min(50, Math.max(1, Number.parseInt(String(query.limit || '12'), 10) || 12));
  const skip = (page - 1) * limit;

  const cacheKey = `seller:deliveryDash:${sellerIdStr}:${tab}:${page}:${limit}`;
  const cached = getFastCache(cacheKey);
  if (cached) return cached;

  const [delAggRows, drAggRows] = await Promise.all([
    Delivery.aggregate([
      { $match: { sellerId: sellerObjectId } },
      {
        $facet: {
          activeDeliveries: [
            { $match: { status: { $nin: SELLER_TERMINAL_DELIVERY_STATUSES } } },
            { $count: 'count' },
          ],
          pickupOtpPending: [
            { $match: { status: { $in: SELLER_PICKUP_OTP_PENDING_STATUSES } } },
            { $count: 'count' },
          ],
          completedDeliveries: [
            { $match: { status: { $in: SELLER_TERMINAL_DELIVERY_STATUSES } } },
            { $count: 'count' },
          ],
          completedDeliveredSuccess: [
            { $match: { status: DELIVERY_STATUSES.DELIVERED } },
            { $count: 'count' },
          ],
          awaitingStandaloneBookings: [
            { $match: { status: { $in: SELLER_AWAITING_BOOKING_STATUSES } } },
            { $sort: { createdAt: -1 } },
            { $project: { _id: 1 } },
          ],
        },
      },
    ]),
    DeliveryRequest.aggregate([
      { $match: { sellerId: sellerObjectId } },
      {
        $facet: {
          awaitingRequests: [
            {
              $match: {
                deliveryMethod: { $in: SELLER_AWAITING_REQUEST_METHODS },
                deliveryStatus: { $in: SELLER_AWAITING_REQUEST_STATUSES },
              },
            },
            { $project: { deliveryBookingId: 1 } },
          ],
          pendingRequests: [
            {
              $match: {
                deliveryMethod: { $ne: DELIVERY_METHODS.SWAYYSL_DELIVERY },
                deliveryStatus: { $nin: SELLER_INACTIVE_REQUEST_STATUSES },
              },
            },
            { $count: 'count' },
          ],
          activeOrderIds: [
            { $match: { deliveryStatus: { $nin: SELLER_INACTIVE_REQUEST_STATUSES } } },
            { $group: { _id: null, orderIds: { $addToSet: '$orderId' } } },
          ],
        },
      },
    ]),
  ]);

  const delFacet = delAggRows[0] || {};
  const drFacet = drAggRows[0] || {};

  const awaitingReqMeta = drFacet.awaitingRequests || [];
  const awaitingReqCount = awaitingReqMeta.length;
  const linkedBookingIdSet = new Set(
    awaitingReqMeta.map((r) => (r.deliveryBookingId ? r.deliveryBookingId.toString() : '')).filter(Boolean)
  );
  const unlinkedStandaloneIds = (delFacet.awaitingStandaloneBookings || [])
    .map((b) => b._id)
    .filter((id) => !linkedBookingIdSet.has(id.toString()));

  const activeOrderObjectIds = (drFacet.activeOrderIds?.[0]?.orderIds || []).filter(Boolean);
  const awaitingCustomerFilter = {
    sellerId: sellerObjectId,
    ...(activeOrderObjectIds.length > 0 ? { _id: { $nin: activeOrderObjectIds } } : {}),
    $or: [
      { status: ORDER_STATUSES.AWAITING_DELIVERY_SELECTION },
      {
        status: { $in: [ORDER_STATUSES.CONFIRMED, ORDER_STATUSES.NEW, ORDER_STATUSES.ACCEPTED] },
        deliveryId: null,
      },
    ],
  };

  const populateRequestQuery = (q) =>
    q
      .select('-statusHistory -pickupOtpHash -pickupOtpEncrypted')
      .sort({ createdAt: -1 })
      .populate('orderId', 'orderNumber status paymentStatus totalAmount itemPrice')
      .populate('listingId', 'title price images category location')
      .populate('buyerId', 'name phone location.city')
      .populate(
        'assignedDeliveryPartnerId',
        'fullName vehicleType vehicleModel registrationNumber verificationStatus isOnline isAvailable ratingAverage'
      )
      .populate('deliveryBookingId', 'bookingNumber status approvedVehicle vehicleType riderId')
      .lean();

  const populateDeliveryQuery = (q, includeOtp = false) =>
    q
      .select(`${includeOtp ? '+pickupOtpPreview ' : ''}-statusHistory`)
      .sort({ createdAt: -1 })
      .populate('listingId', 'title price images status location.city')
      .populate('orderId', 'orderNumber status paymentStatus itemPrice totalAmount deliveryCharges')
      .populate('buyerId', 'name phone profileImage location.city')
      .populate('riderId', 'fullName profileImage vehicleType vehicleModel registrationNumber ratingAverage phone')
      .lean();

  const fetchActiveTabSlice = async () => {
    if (tab === 'AWAITING_ASSIGNMENT') {
      const reqSlice =
        skip < awaitingReqCount
          ? await populateRequestQuery(
              DeliveryRequest.find({
                sellerId: sellerObjectId,
                deliveryMethod: { $in: SELLER_AWAITING_REQUEST_METHODS },
                deliveryStatus: { $in: SELLER_AWAITING_REQUEST_STATUSES },
              })
                .skip(skip)
                .limit(limit)
            )
          : [];

      const remaining = limit - reqSlice.length;
      const bookingSkip = Math.max(0, skip - awaitingReqCount);
      const bookingIdsPage =
        remaining > 0 && bookingSkip < unlinkedStandaloneIds.length
          ? unlinkedStandaloneIds.slice(bookingSkip, bookingSkip + remaining)
          : [];

      const [vehicleMap, bookingDocs] = await Promise.all([
        reqSlice.length > 0 ? loadVehicleDetailsMap(reqSlice) : Promise.resolve(new Map()),
        bookingIdsPage.length > 0
          ? populateDeliveryQuery(Delivery.find({ _id: { $in: bookingIdsPage } }), false)
          : Promise.resolve([]),
      ]);

      const bookingOrderMap = new Map(bookingIdsPage.map((id, idx) => [id.toString(), idx]));
      bookingDocs.sort(
        (a, b) =>
          (bookingOrderMap.get(a._id.toString()) ?? 0) -
          (bookingOrderMap.get(b._id.toString()) ?? 0)
      );

      return {
        awaitingRequestItems: reqSlice.map((d) =>
          sanitizeDeliveryRequestForViewer(d, sellerIdStr, 'SELLER', vehicleMap)
        ),
        awaitingBookingItems: bookingDocs.map((d) => serializeDeliveryForActor(d, 'SELLER')),
      };
    }

    if (tab === 'ACTIVE') {
      const docs = await populateDeliveryQuery(
        Delivery.find({
          sellerId: sellerObjectId,
          status: { $nin: SELLER_TERMINAL_DELIVERY_STATUSES },
        })
          .skip(skip)
          .limit(limit),
        true
      );
      return { deliveries: docs.map((d) => serializeDeliveryForActor(d, 'SELLER')) };
    }

    if (tab === 'REQUESTS') {
      const docs = await populateRequestQuery(
        DeliveryRequest.find({
          sellerId: sellerObjectId,
          deliveryMethod: { $ne: DELIVERY_METHODS.SWAYYSL_DELIVERY },
          deliveryStatus: { $nin: SELLER_INACTIVE_REQUEST_STATUSES },
        })
          .skip(skip)
          .limit(limit)
      );
      const vehicleMap = docs.length > 0 ? await loadVehicleDetailsMap(docs) : new Map();
      return {
        deliveryRequests: docs.map((d) =>
          sanitizeDeliveryRequestForViewer(d, sellerIdStr, 'SELLER', vehicleMap)
        ),
      };
    }

    if (tab === 'AWAITING_CUSTOMER') {
      const items = await Order.find(awaitingCustomerFilter)
        .select(
          'orderNumber status paymentStatus itemPrice agreedPrice totalAmount productSnapshot deliveryMethod deliveryRequestId deliveryId buyerId listingId createdAt'
        )
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .populate('buyerId', 'name location.city')
        .populate('listingId', 'title price images category')
        .lean();
      return { awaitingOrders: items };
    }

    const docs = await populateDeliveryQuery(
      Delivery.find({
        sellerId: sellerObjectId,
        status: { $in: SELLER_TERMINAL_DELIVERY_STATUSES },
      })
        .skip(skip)
        .limit(limit),
      false
    );
    return { deliveries: docs.map((d) => serializeDeliveryForActor(d, 'SELLER')) };
  };

  const [awaitingCustomerMethod, tabPayload] = await Promise.all([
    Order.countDocuments(awaitingCustomerFilter),
    fetchActiveTabSlice(),
  ]);

  const counts = {
    awaitingAssignment: awaitingReqCount + unlinkedStandaloneIds.length,
    activeDeliveries: delFacet.activeDeliveries?.[0]?.count || 0,
    pickupOtpPending: delFacet.pickupOtpPending?.[0]?.count || 0,
    pendingRequests: drFacet.pendingRequests?.[0]?.count || 0,
    awaitingCustomerMethod,
    completedDeliveries: delFacet.completedDeliveries?.[0]?.count || 0,
    completedDeliveredSuccess: delFacet.completedDeliveredSuccess?.[0]?.count || 0,
  };

  const totalByTab = {
    AWAITING_ASSIGNMENT: counts.awaitingAssignment,
    ACTIVE: counts.activeDeliveries,
    REQUESTS: counts.pendingRequests,
    AWAITING_CUSTOMER: counts.awaitingCustomerMethod,
    COMPLETED: counts.completedDeliveries,
  };
  const total = totalByTab[tab] ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / limit));

  const result = {
    tab,
    counts,
    pagination: {
      page,
      limit,
      total,
      totalPages,
      hasNext: page < totalPages,
      hasPrev: page > 1,
    },
    ...tabPayload,
  };

  setFastCache(cacheKey, result, 10000);
  return result;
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
    return { rider: null, incomingRequests: [], activeDelivery: null, history: [], rejectedAssignments: [] };
  }

  const [incomingRequests, activeDelivery, history, rejectedAssignmentDocs] = await Promise.all([
    Delivery.find({
      riderId: rider._id,
      status: { $in: [DELIVERY_STATUSES.DELIVERY_BOY_ASSIGNED, DELIVERY_STATUSES.RIDER_ASSIGNED] },
    })
      .sort({ assignmentRequestedAt: -1 })
      .populate('listingId', 'title images price')
      .populate('orderId', 'orderNumber')
      .populate('sellerId', 'name location.city')
      .populate('buyerId', 'name location.city'),
    rider.activeDeliveryId
      ? Delivery.findOne({
          _id: rider.activeDeliveryId,
          status: {
            $nin: [
              DELIVERY_STATUSES.DELIVERED,
              DELIVERY_STATUSES.DELIVERY_FAILED,
              DELIVERY_STATUSES.FAILED,
              DELIVERY_STATUSES.CANCELLED,
              DELIVERY_STATUSES.REFUNDED,
              DELIVERY_STATUSES.REFUND_PENDING,
              DELIVERY_STATUSES.DELIVERY_BOY_ASSIGNED,
              DELIVERY_STATUSES.RIDER_ASSIGNED,
            ],
          },
        })
          .populate('listingId', 'title images price')
          .populate('orderId', 'orderNumber')
          .populate('sellerId', 'name location.city')
          .populate('buyerId', 'name location.city')
      : Promise.resolve(null),
    Delivery.find({
      riderId: rider._id,
      status: {
        $in: [
          DELIVERY_STATUSES.DELIVERED,
          DELIVERY_STATUSES.DELIVERY_FAILED,
          DELIVERY_STATUSES.FAILED,
          DELIVERY_STATUSES.CANCELLED,
        ],
      },
    })
      .sort({ updatedAt: -1 })
      .limit(30)
      .populate('listingId', 'title price')
      .populate('orderId', 'orderNumber')
      .populate('sellerId', 'name location.city')
      .populate('buyerId', 'name location.city'),
    DeliveryAssignment.find({
      deliveryBoyUserId: riderUserId,
      assignmentStatus: DELIVERY_ASSIGNMENT_STATUSES.ASSIGNMENT_REJECTED,
    })
      .sort({ rejectedAt: -1, updatedAt: -1 })
      .limit(30)
      .populate('orderId', 'orderNumber itemPrice totalAmount')
      .populate('sellerId', 'name location.city')
      .populate('buyerId', 'name location.city')
      .populate({
        path: 'deliveryId',
        select: 'bookingNumber vehicleType approvedVehicle pickup dropoff quotation listingId',
        populate: { path: 'listingId', select: 'title price images' },
      }),
  ]);

  const rejectedAssignments = rejectedAssignmentDocs.map((a) => ({
    _id: a._id,
    deliveryId: a.deliveryId?._id || a.deliveryId || null,
    bookingNumber: a.deliveryId?.bookingNumber || a.orderId?.orderNumber || 'DELIVERY',
    orderNumber: a.orderId?.orderNumber || '',
    listingTitle: a.deliveryId?.listingId?.title || 'Marketplace Product',
    sellerName: a.sellerId?.name || a.deliveryId?.pickup?.contactName || 'Seller',
    buyerName: a.buyerId?.name || a.deliveryId?.dropoff?.fullName || 'Customer',
    pickupCity: a.deliveryId?.pickup?.city || a.sellerId?.location?.city || '',
    pickupAddress: a.deliveryId?.pickup?.addressLine || '',
    dropoffCity: a.deliveryId?.dropoff?.city || a.buyerId?.location?.city || '',
    dropoffAddress: a.deliveryId?.dropoff?.addressLine || '',
    vehicleType: a.assignedVehicle?.vehicleType || a.deliveryId?.approvedVehicle || rider.vehicleType,
    registrationNumber: a.assignedVehicle?.registrationNumber || rider.registrationNumber,
    rejectionReason: a.rejectionReason || '',
    assignedAt: a.assignedAt,
    rejectedAt: a.rejectedAt || a.updatedAt,
  }));

  return {
    rider,
    incomingRequests: incomingRequests.map((d) => serializeDeliveryForActor(d, 'RIDER')),
    activeDelivery: activeDelivery ? serializeDeliveryForActor(activeDelivery, 'RIDER') : null,
    history: history.map((d) => serializeDeliveryForActor(d, 'RIDER')),
    rejectedAssignments,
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
  return rider;
}

// @desc    Atomically accept an assigned delivery request and generate Seller Pickup OTP
// @layer   Service (Rider)
// @access  Private (Verified Rider)
// Ye function delivery service ke 'acceptDeliveryRequest' operation se related hai — verified rider lock karta hai aur Seller handover verification ke liye secure Pickup OTP banata hai.
export async function acceptDeliveryRequest(deliveryId, riderUser) {
  const existingDelivery = await Delivery.findById(deliveryId).select('riderId riderUserId status deliveryRequestId activeAssignmentId');
  if (!existingDelivery) {
    throw new ApiError(404, 'Delivery request not found');
  }
  if (
    ![DELIVERY_STATUSES.DELIVERY_BOY_ASSIGNED, DELIVERY_STATUSES.RIDER_ASSIGNED].includes(
      existingDelivery.status
    ) ||
    (existingDelivery.riderUserId && existingDelivery.riderUserId.toString() !== riderUser._id.toString())
  ) {
    throw new ApiError(409, 'Delivery request is no longer assigned to you or expired');
  }

  const targetDeliveryObjId = new mongoose.Types.ObjectId(deliveryId);
  const rider = await DeliveryBoy.findOneAndUpdate(
    {
      userId: riderUser._id,
      verificationStatus: RIDER_VERIFICATION_STATUSES.APPROVED,
      isOnline: true,
      $or: [
        { activeDeliveryId: targetDeliveryObjId },
        { activeDeliveryId: null, isAvailable: true },
      ],
    },
    {
      $set: { isAvailable: false, activeDeliveryId: targetDeliveryObjId },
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
      status: { $in: [DELIVERY_STATUSES.DELIVERY_BOY_ASSIGNED, DELIVERY_STATUSES.RIDER_ASSIGNED] },
    },
    {
      $set: {
        status: DELIVERY_STATUSES.ASSIGNMENT_ACCEPTED,
        assignedAt: now,
        assignedVehicle: {
          vehicleType: rider.vehicleType,
          vehicleModel: rider.vehicleModel || '',
          registrationNumber: rider.registrationNumber,
          maxWeightKg: rider.maxWeightKg,
        },
        pickupOtpHash: hashOtp(pickupOtp),
        pickupOtpPreview: pickupOtp,
        pickupOtpAttempts: 0,
        pickupOtpExpiresAt: new Date(now.getTime() + otpExpiryMs),
        assignmentExpiresAt: null,
        estimatedPickupAt: new Date(now.getTime() + 20 * 60 * 1000),
      },
      $push: {
        statusHistory: {
          previousStatus: existingDelivery.status,
          status: DELIVERY_STATUSES.ASSIGNMENT_ACCEPTED,
          note: `Delivery Boy ${rider.fullName} (${rider.registrationNumber}) accepted the assignment`,
          actorId: riderUser._id,
          actorRole: 'RIDER',
          timestamp: now,
          createdAt: now,
        },
      },
    },
    { returnDocument: 'after' }
  );

  if (!updated) {
    await DeliveryBoy.updateOne(
      { _id: rider._id, activeDeliveryId: targetDeliveryObjId },
      { $set: { activeDeliveryId: null, isAvailable: true } }
    );
    throw new ApiError(409, 'Delivery request is no longer assigned to you or expired');
  }

  await cancelEntityJobs(updated._id, [JOB_TYPES.EXPIRE_RIDER_ASSIGNMENT]);
  await syncLinkedRequestAndAssignment(updated, {
    requestStatus: DELIVERY_REQUEST_STATUSES.ASSIGNMENT_ACCEPTED,
    assignmentStatus: DELIVERY_ASSIGNMENT_STATUSES.ASSIGNMENT_ACCEPTED,
    actorId: riderUser._id,
    actorRole: 'RIDER',
    note: `Delivery Boy ${rider.fullName} accepted assignment`,
    assignmentSet: { acceptedAt: now },
  });

  await Promise.all([
    createNotification({
      userId: updated.sellerId,
      type: NOTIFICATION_TYPES.RIDER_ACCEPTED,
      category: 'DELIVERY',
      title: `Delivery Boy Accepted (${updated.bookingNumber})`,
      body: `${rider.fullName} (${rider.vehicleType}, ${rider.registrationNumber}) is heading for pickup. Open Pickup & Deliveries to view your Seller Pickup OTP.`,
      link: '/seller/deliveries',
      metadata: { deliveryId: updated._id },
    }),
    createNotification({
      userId: updated.buyerId,
      type: NOTIFICATION_TYPES.RIDER_ACCEPTED,
      category: 'DELIVERY',
      title: `Delivery Boy Accepted: ${rider.fullName}`,
      body: `${rider.fullName} (${rider.registrationNumber}) accepted your delivery and is heading to seller pickup.`,
      link: `/buyer/delivery?booking=${updated._id}`,
      metadata: { deliveryId: updated._id },
    }),
  ]);

  emitToDelivery(updated._id, 'delivery:updated', {
    deliveryId: updated._id.toString(),
    status: DELIVERY_STATUSES.ASSIGNMENT_ACCEPTED,
  });
  const riderConfirmedEvent = {
    deliveryId: updated._id.toString(),
    bookingNumber: updated.bookingNumber,
    status: DELIVERY_STATUSES.ASSIGNMENT_ACCEPTED,
    riderId: rider._id.toString(),
    riderUserId: riderUser._id.toString(),
    riderName: rider.fullName,
    assignedVehicle: updated.assignedVehicle,
    assignedAt: updated.assignedAt,
  };
  emitToDelivery(updated._id, 'delivery:rider-assigned', riderConfirmedEvent);
  emitToUser(updated.sellerId, 'delivery:rider-assigned', riderConfirmedEvent);
  emitToUser(updated.buyerId, 'delivery:rider-assigned', riderConfirmedEvent);
  emitToUser(riderUser._id, 'delivery:rider-assigned', riderConfirmedEvent);
  emitToUser(updated.sellerId, 'delivery:updated', {
    deliveryId: updated._id.toString(),
    status: DELIVERY_STATUSES.ASSIGNMENT_ACCEPTED,
  });
  emitToUser(updated.buyerId, 'delivery:updated', {
    deliveryId: updated._id.toString(),
    status: DELIVERY_STATUSES.ASSIGNMENT_ACCEPTED,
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

  const rejectReason = String(reason || '').trim();
  if (rejectReason.length < 3) {
    throw new ApiError(400, 'Please enter a valid rejection reason (at least 3 characters)');
  }

  const existingDelivery = await Delivery.findById(deliveryId).select(
    'riderId riderUserId status deliveryRequestId activeAssignmentId sellerId buyerId bookingNumber'
  );
  if (!existingDelivery) throw new ApiError(404, 'Delivery booking not found');
  if (
    existingDelivery.riderUserId &&
    existingDelivery.riderUserId.toString() !== riderUser._id.toString()
  ) {
    throw new ApiError(403, 'You can only reject delivery requests assigned to your rider account');
  }

  const now = new Date();
  const updated = await Delivery.findOneAndUpdate(
    {
      _id: deliveryId,
      riderId: rider._id,
      status: {
        $in: [
          DELIVERY_STATUSES.DELIVERY_BOY_ASSIGNED,
          DELIVERY_STATUSES.RIDER_ASSIGNED,
          DELIVERY_STATUSES.ASSIGNMENT_ACCEPTED,
          DELIVERY_STATUSES.RIDER_ACCEPTED,
        ],
      },
    },
    {
      $set: {
        status: DELIVERY_STATUSES.ASSIGNMENT_REJECTED,
        riderId: null,
        riderUserId: null,
        assignmentExpiresAt: null,
      },
      $addToSet: { rejectedRiderIds: rider._id },
      $push: {
        statusHistory: {
          status: DELIVERY_STATUSES.ASSIGNMENT_REJECTED,
          note: `Delivery Boy declined assignment: ${rejectReason}`,
          actorId: riderUser._id,
          actorRole: 'RIDER',
          createdAt: now,
        },
      },
    },
    { returnDocument: 'after' }
  );

  if (!updated) {
    throw new ApiError(409, 'Delivery request cannot be rejected in its current state');
  }

  await DeliveryBoy.updateOne(
    { _id: rider._id },
    {
      $set: {
        isAvailable: true,
        ...(rider.activeDeliveryId?.toString() === deliveryId.toString()
          ? { activeDeliveryId: null }
          : {}),
      },
      $inc: { rejectedRequestsCount: 1 },
    }
  );

  await syncLinkedRequestAndAssignment(updated, {
    requestStatus: DELIVERY_REQUEST_STATUSES.ASSIGNMENT_REJECTED,
    assignmentStatus: DELIVERY_ASSIGNMENT_STATUSES.ASSIGNMENT_REJECTED,
    actorId: riderUser._id,
    actorRole: 'RIDER',
    note: `Delivery Boy declined: ${rejectReason}`,
    assignmentSet: { rejectedAt: now, rejectionReason: rejectReason },
    requestSet: {
      assignedDeliveryPartnerId: null,
      assignedDeliveryBoyUserId: null,
      activeAssignmentId: null,
    },
  });

  if (updated.activeAssignmentId) {
    await Delivery.updateOne(
      { _id: updated._id, activeAssignmentId: updated.activeAssignmentId },
      { $set: { activeAssignmentId: null } }
    );
  }

  await Promise.all([
    createNotification({
      userId: updated.sellerId,
      type: NOTIFICATION_TYPES.DELIVERY_BOOKED,
      category: 'DELIVERY',
      title: `Delivery Boy Declined (${updated.bookingNumber})`,
      body: `${rider.fullName} declined: ${rejectReason}. Assign another verified Delivery Boy from Seller Deliveries.`,
      link: '/seller/deliveries',
      metadata: { deliveryId: updated._id },
    }),
    createNotification({
      userId: updated.buyerId,
      type: NOTIFICATION_TYPES.DELIVERY_BOOKED,
      category: 'DELIVERY',
      title: `Reassignment Pending (${updated.bookingNumber})`,
      body: 'Assigned delivery partner declined. Seller is assigning another Delivery Boy.',
      link: `/buyer/delivery?booking=${updated._id}`,
      metadata: { deliveryId: updated._id },
    }),
  ]);

  const rejectEvent = {
    deliveryId: updated._id.toString(),
    bookingNumber: updated.bookingNumber,
    rejectedByRiderId: rider._id.toString(),
    status: DELIVERY_STATUSES.ASSIGNMENT_REJECTED,
    reason: rejectReason,
  };
  emitToDelivery(updated._id, 'delivery:rider-rejected', rejectEvent);
  emitToUser(updated.buyerId, 'delivery:rider-rejected', rejectEvent);
  emitToUser(updated.sellerId, 'delivery:rider-rejected', rejectEvent);
  emitToUser(updated.sellerId, 'delivery:updated', rejectEvent);
  emitToUser(updated.buyerId, 'delivery:updated', rejectEvent);

  return serializeDeliveryForActor(updated, 'RIDER');
}

// @desc    Core shared Seller Pickup OTP validator transitioning delivery atomically to PICKED_UP
// @layer   Security Helper (Pickup Handover)
// @access  Internal
// Ye shared helper rate limit, expiry, timing-safe OTP check, atomic PICKED_UP transition aur Buyer Delivery OTP generation handle karta hai.
async function verifyPickupOtpCore(delivery, { otp, actorUser, actorRole, lat, lng }) {
  const prevStatus = delivery.status;
  if (
    ![
      DELIVERY_STATUSES.ASSIGNMENT_ACCEPTED,
      DELIVERY_STATUSES.RIDER_ACCEPTED,
      DELIVERY_STATUSES.PICKUP_PENDING,
      DELIVERY_STATUSES.REACHED_PICKUP,
    ].includes(prevStatus)
  ) {
    throw new ApiError(400, `Cannot confirm pickup when delivery is in ${prevStatus} state`);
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
      status: {
        $in: [
          DELIVERY_STATUSES.ASSIGNMENT_ACCEPTED,
          DELIVERY_STATUSES.RIDER_ACCEPTED,
          DELIVERY_STATUSES.PICKUP_PENDING,
          DELIVERY_STATUSES.REACHED_PICKUP,
        ],
      },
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
          previousStatus: prevStatus,
          status: DELIVERY_STATUSES.PICKED_UP,
          note: `Pickup verified via seller OTP (${actorRole}); product handed over to rider`,
          actorId: actorUser._id,
          actorRole,
          lat: lat !== undefined ? Number(lat) : null,
          lng: lng !== undefined ? Number(lng) : null,
          timestamp: now,
          createdAt: now,
        },
      },
    },
    { returnDocument: 'after' }
  );
  if (!updated) {
    throw new ApiError(409, 'Delivery pickup status changed concurrently');
  }

  await syncLinkedRequestAndAssignment(updated, {
    previousStatus: prevStatus,
    requestStatus: DELIVERY_REQUEST_STATUSES.PICKED_UP,
    assignmentStatus: DELIVERY_ASSIGNMENT_STATUSES.PICKED_UP,
    actorId: actorUser._id,
    actorRole,
    note: 'Pickup verified with seller OTP; product handed over to delivery boy',
    assignmentSet: { pickupAt: now },
  });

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
          actorId: actorUser._id,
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
      title: `Product picked up (${delivery.bookingNumber})`,
      body: `Rider picked up your item (${delivery.bookingNumber}). Check Delivery Tracking in Customer Panel for your private Delivery OTP.`,
      link: `/buyer/delivery?booking=${delivery._id}`,
      metadata: { deliveryId: delivery._id },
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
  const pickedEvent = {
    deliveryId: delivery._id.toString(),
    bookingNumber: delivery.bookingNumber,
    status: DELIVERY_STATUSES.PICKED_UP,
    pickedUpAt: updated.pickedUpAt,
    liveLocation: updated.liveLocation,
  };
  emitToDelivery(delivery._id, 'delivery:picked-up', pickedEvent);
  emitToUser(delivery.buyerId, 'delivery:picked-up', pickedEvent);
  emitToUser(delivery.sellerId, 'delivery:picked-up', pickedEvent);
  emitToUser(delivery.buyerId, 'delivery:updated', {
    deliveryId: delivery._id.toString(),
    status: DELIVERY_STATUSES.PICKED_UP,
  });
  emitToUser(delivery.sellerId, 'delivery:updated', {
    deliveryId: delivery._id.toString(),
    status: DELIVERY_STATUSES.PICKED_UP,
  });

  return serializeDeliveryForActor(updated, actorRole);
}

// @desc    Verify seller pickup OTP submitted by the assigned Delivery Boy at pickup handover
// @layer   Service (Rider)
// @access  Private (Assigned Rider)
// Ye function rider ke dwara Pickup OTP verify karke product PICKED_UP aur Buyer Delivery OTP generate karta hai.
export async function confirmPickupWithOtp(deliveryId, riderUser, { otp, lat, lng }) {
  const delivery = await Delivery.findById(deliveryId).select('+pickupOtpHash +pickupOtpPreview');
  if (!delivery) throw new ApiError(404, 'Delivery booking not found');
  if (delivery.riderUserId?.toString() !== riderUser._id.toString()) {
    throw new ApiError(403, 'Only the assigned rider can verify pickup');
  }
  return verifyPickupOtpCore(delivery, { otp, actorUser: riderUser, actorRole: 'RIDER', lat, lng });
}

// @desc    Allow owning Seller (or Staff/Admin) to verify Pickup OTP directly on rider arrival
// @layer   Service (Seller / Admin)
// @access  Private (Approved Order Seller / Admin)
// Ye function Seller ko rider pahunchne par seedha Pickup OTP confirm karke handover complete karne deta hai.
export async function sellerConfirmPickupOtp(deliveryId, sellerTenantId, actorUser, { otp }) {
  const delivery = await Delivery.findById(deliveryId).select('+pickupOtpHash +pickupOtpPreview');
  if (!delivery) throw new ApiError(404, 'Delivery booking not found');
  const isAdmin = actorUser.hasAnyRole(USER_ROLES.ADMIN, USER_ROLES.SUPER_ADMIN);
  if (!isAdmin && delivery.sellerId.toString() !== sellerTenantId.toString()) {
    throw new ApiError(403, 'Not authorized to verify pickup OTP for another seller’s order');
  }
  return verifyPickupOtpCore(delivery, {
    otp,
    actorUser,
    actorRole: isAdmin ? 'ADMIN' : 'SELLER',
  });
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
    [DELIVERY_STATUSES.ASSIGNMENT_ACCEPTED]: [
      DELIVERY_STATUSES.PICKUP_PENDING,
      DELIVERY_STATUSES.REACHED_PICKUP,
    ],
    [DELIVERY_STATUSES.RIDER_ACCEPTED]: [
      DELIVERY_STATUSES.PICKUP_PENDING,
      DELIVERY_STATUSES.REACHED_PICKUP,
    ],
    [DELIVERY_STATUSES.PICKED_UP]: [
      DELIVERY_STATUSES.OUT_FOR_DELIVERY,
      DELIVERY_STATUSES.IN_TRANSIT,
      DELIVERY_STATUSES.REACHED_CUSTOMER_LOCATION,
      DELIVERY_STATUSES.REACHED_DESTINATION,
    ],
    [DELIVERY_STATUSES.OUT_FOR_DELIVERY]: [
      DELIVERY_STATUSES.REACHED_CUSTOMER_LOCATION,
      DELIVERY_STATUSES.REACHED_DESTINATION,
    ],
    [DELIVERY_STATUSES.IN_TRANSIT]: [
      DELIVERY_STATUSES.REACHED_CUSTOMER_LOCATION,
      DELIVERY_STATUSES.REACHED_DESTINATION,
    ],
  };

  const now = new Date();
  const isTerminal = [
    DELIVERY_STATUSES.DELIVERED,
    DELIVERY_STATUSES.DELIVERY_FAILED,
    DELIVERY_STATUSES.FAILED,
    DELIVERY_STATUSES.CANCELLED,
  ].includes(delivery.status);
  if (isTerminal) {
    throw new ApiError(400, `Cannot update tracking after delivery reached terminal ${delivery.status} state`);
  }

  let normalizedNextStatus = payload.status;
  if (normalizedNextStatus === DELIVERY_STATUSES.IN_TRANSIT) {
    normalizedNextStatus = DELIVERY_STATUSES.OUT_FOR_DELIVERY;
  } else if (normalizedNextStatus === DELIVERY_STATUSES.REACHED_DESTINATION) {
    normalizedNextStatus = DELIVERY_STATUSES.REACHED_CUSTOMER_LOCATION;
  }

  const prevStatus = delivery.status;
  if (payload.status && payload.status !== delivery.status) {
    const allowed = ALLOWED_RIDER_PROGRESS[delivery.status] || [];
    if (!allowed.includes(payload.status) && !allowed.includes(normalizedNextStatus)) {
      throw new ApiError(400, `Cannot move delivery directly from ${delivery.status} to ${payload.status}`);
    }
    delivery.status = normalizedNextStatus;
    delivery.statusHistory.push({
      previousStatus: prevStatus,
      status: normalizedNextStatus,
      note: payload.note || `Delivery Boy updated status to ${normalizedNextStatus}`,
      actorId: riderUser._id,
      actorRole: 'RIDER',
      lat: payload.lat !== undefined ? Number(payload.lat) : null,
      lng: payload.lng !== undefined ? Number(payload.lng) : null,
      timestamp: now,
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

  if (normalizedNextStatus && payload.status) {
    const assignmentSet = {};
    if ([DELIVERY_STATUSES.PICKUP_PENDING, DELIVERY_STATUSES.REACHED_PICKUP].includes(normalizedNextStatus)) {
      assignmentSet.reachedPickupAt = now;
    } else if (normalizedNextStatus === DELIVERY_STATUSES.OUT_FOR_DELIVERY) {
      assignmentSet.outForDeliveryAt = now;
    } else if (normalizedNextStatus === DELIVERY_STATUSES.REACHED_CUSTOMER_LOCATION) {
      assignmentSet.reachedCustomerAt = now;
    }

    await syncLinkedRequestAndAssignment(delivery, {
      previousStatus: prevStatus,
      requestStatus: normalizedNextStatus,
      assignmentStatus: normalizedNextStatus,
      actorId: riderUser._id,
      actorRole: 'RIDER',
      note: payload.note || `Delivery milestone: ${normalizedNextStatus}`,
      assignmentSet,
    });

    if ([DELIVERY_STATUSES.PICKUP_PENDING, DELIVERY_STATUSES.REACHED_PICKUP].includes(normalizedNextStatus)) {
      await createNotification({
        userId: delivery.sellerId,
        type: NOTIFICATION_TYPES.DELIVERY_BOOKED,
        category: 'DELIVERY',
        title: `Delivery Boy Arrived for Pickup (${delivery.bookingNumber})`,
        body: 'Assigned Delivery Boy reached pickup and requested Pickup OTP verification. Open Pickup & Deliveries to confirm handover.',
        link: '/seller/deliveries',
        metadata: { deliveryId: delivery._id },
      }).catch(() => {});
    }
  }

  const trackingPayload = {
    deliveryId: delivery._id.toString(),
    status: delivery.status,
    liveLocation: delivery.liveLocation,
    estimatedArrivalAt: delivery.estimatedArrivalAt,
  };
  emitToDelivery(delivery._id, 'delivery:location', trackingPayload);
  emitToUser(delivery.buyerId, 'delivery:location', trackingPayload);
  emitToDelivery(delivery._id, 'delivery:location-updated', trackingPayload);
  emitToUser(delivery.buyerId, 'delivery:location-updated', trackingPayload);
  emitToUser(delivery.sellerId, 'delivery:updated', trackingPayload);

  if (
    [DELIVERY_STATUSES.OUT_FOR_DELIVERY, DELIVERY_STATUSES.IN_TRANSIT].includes(
      normalizedNextStatus
    )
  ) {
    emitToDelivery(delivery._id, 'delivery:in-transit', trackingPayload);
    emitToUser(delivery.buyerId, 'delivery:in-transit', trackingPayload);
    emitToUser(delivery.sellerId, 'delivery:in-transit', trackingPayload);
    await Order.updateOne(
      { _id: delivery.orderId },
      { $set: { status: ORDER_STATUSES.OUT_FOR_DELIVERY } }
    );
    await createNotification({
      userId: delivery.buyerId,
      type: NOTIFICATION_TYPES.DELIVERY_BOOKED,
      category: 'DELIVERY',
      title: `Out for Delivery (${delivery.bookingNumber})`,
      body: 'Your order is out for delivery. Keep your 6-digit Delivery OTP ready.',
      link: `/buyer/delivery?booking=${delivery._id}`,
      metadata: { deliveryId: delivery._id },
    }).catch(() => {});
  } else if (normalizedNextStatus === DELIVERY_STATUSES.REACHED_CUSTOMER_LOCATION) {
    await createNotification({
      userId: delivery.buyerId,
      type: NOTIFICATION_TYPES.DELIVERY_BOOKED,
      category: 'DELIVERY',
      title: `Rider Reached Your Location (${delivery.bookingNumber})`,
      body: 'Delivery partner has arrived at drop-off. Verify item & share your Delivery OTP.',
      link: `/buyer/delivery?booking=${delivery._id}`,
      metadata: { deliveryId: delivery._id },
    }).catch(() => {});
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
      DELIVERY_STATUSES.OUT_FOR_DELIVERY,
      DELIVERY_STATUSES.IN_TRANSIT,
      DELIVERY_STATUSES.REACHED_CUSTOMER_LOCATION,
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
          DELIVERY_STATUSES.OUT_FOR_DELIVERY,
          DELIVERY_STATUSES.IN_TRANSIT,
          DELIVERY_STATUSES.REACHED_CUSTOMER_LOCATION,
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
        liveLocation: { lat: null, lng: null, heading: 0, speedKmH: 0, updatedAt: now },
      },
      $push: {
        statusHistory: {
          previousStatus: delivery.status,
          status: DELIVERY_STATUSES.DELIVERED,
          note: 'Delivery OTP verified with customer; parcel handed over successfully',
          actorId: riderUser._id,
          actorRole: 'RIDER',
          lat: lat !== undefined ? Number(lat) : null,
          lng: lng !== undefined ? Number(lng) : null,
          timestamp: now,
          createdAt: now,
        },
      },
    },
    { returnDocument: 'after' }
  );
  if (!completedDelivery) {
    throw new ApiError(409, 'Delivery was already completed or updated concurrently');
  }

  await syncLinkedRequestAndAssignment(completedDelivery, {
    requestStatus: DELIVERY_REQUEST_STATUSES.DELIVERED,
    assignmentStatus: DELIVERY_ASSIGNMENT_STATUSES.DELIVERED,
    actorId: riderUser._id,
    actorRole: 'RIDER',
    note: 'Delivered cleanly after verifying Customer OTP',
    assignmentSet: {
      deliveredAt: now,
      proofOfDelivery: {
        otpVerified: true,
        verifiedAt: now,
        note: String(proofNote || 'Verified via customer delivery OTP').trim(),
        lat: lat !== undefined ? Number(lat) : null,
        lng: lng !== undefined ? Number(lng) : null,
      },
    },
  });

  await DeliveryBoy.findOneAndUpdate(
    { _id: delivery.riderId },
    {
      $set: { activeDeliveryId: null, isAvailable: true },
      $inc: { totalDeliveries: 1, completedDeliveries: 1, totalEarnings: riderEarning },
      $push: {
        deliveryHistory: {
          $each: [
            {
              deliveryId: delivery._id,
              orderId: delivery.orderId,
              bookingNumber: delivery.bookingNumber,
              status: DELIVERY_STATUSES.DELIVERED,
              vehicleType: delivery.vehicleType,
              earningAmount: riderEarning,
              completedAt: now,
            },
          ],
          $slice: -100,
        },
      },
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

  const deliveredEvent = {
    deliveryId: delivery._id.toString(),
    bookingNumber: delivery.bookingNumber,
    status: DELIVERY_STATUSES.DELIVERED,
    deliveredAt: now,
  };
  emitToDelivery(delivery._id, 'delivery:updated', deliveredEvent);
  emitToDelivery(delivery._id, 'delivery:delivered', deliveredEvent);
  emitToUser(delivery.buyerId, 'delivery:delivered', deliveredEvent);
  emitToUser(delivery.sellerId, 'delivery:delivered', deliveredEvent);
  emitToUser(riderUser._id, 'delivery:delivered', deliveredEvent);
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

  const now = new Date();
  const failureReason = String(reason || '').trim();
  if (failureReason.length < 3) {
    throw new ApiError(400, 'Provide a valid reason (at least 3 characters) when reporting delivery failure');
  }

  const updated = await Delivery.findByIdAndUpdate(
    delivery._id,
    {
      $set: {
        status: DELIVERY_STATUSES.DELIVERY_FAILED,
        failureReason,
        pickupOtpHash: null,
        pickupOtpPreview: '',
        deliveryOtpHash: null,
        deliveryOtpPreview: '',
        liveLocation: { lat: null, lng: null, heading: 0, speedKmH: 0, updatedAt: now },
      },
      $push: {
        statusHistory: {
          status: DELIVERY_STATUSES.DELIVERY_FAILED,
          note: failureReason,
          actorId: actorUser._id,
          actorRole: isAdmin ? 'ADMIN' : 'RIDER',
          createdAt: now,
        },
      },
    },
    { returnDocument: 'after' }
  );

  await syncLinkedRequestAndAssignment(updated, {
    requestStatus: DELIVERY_REQUEST_STATUSES.DELIVERY_FAILED,
    assignmentStatus: DELIVERY_ASSIGNMENT_STATUSES.DELIVERY_FAILED,
    actorId: actorUser._id,
    actorRole: isAdmin ? 'ADMIN' : 'RIDER',
    note: failureReason,
    assignmentSet: { failedAt: now, failureReason },
  });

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

export async function markSellerReadyForPickup(deliveryId, sellerTenantId, actorUser, note = '') {
  const delivery = await Delivery.findById(deliveryId).select('+pickupOtpPreview');
  if (!delivery) throw new ApiError(404, 'Delivery booking not found');

  const isAdmin = actorUser.hasAnyRole(USER_ROLES.ADMIN, USER_ROLES.SUPER_ADMIN);
  if (!isAdmin && delivery.sellerId.toString() !== sellerTenantId.toString()) {
    throw new ApiError(403, 'Not authorized to mark pickup readiness for this delivery');
  }
  if (
    ![
      DELIVERY_STATUSES.DELIVERY_REQUESTED,
      DELIVERY_STATUSES.SELLER_ACCEPTED,
      DELIVERY_STATUSES.DELIVERY_BOY_ASSIGNED,
      DELIVERY_STATUSES.ASSIGNMENT_ACCEPTED,
      DELIVERY_STATUSES.PICKUP_PENDING,
      DELIVERY_STATUSES.PAYMENT_COMPLETED,
      DELIVERY_STATUSES.PAYMENT_VERIFIED,
      DELIVERY_STATUSES.PENDING_ASSIGNMENT,
      DELIVERY_STATUSES.RIDER_ASSIGNED,
      DELIVERY_STATUSES.RIDER_ACCEPTED,
      DELIVERY_STATUSES.PICKUP_IN_PROGRESS,
      DELIVERY_STATUSES.REACHED_PICKUP,
    ].includes(delivery.status)
  ) {
    throw new ApiError(
      400,
      `Product cannot be marked READY_FOR_PICKUP while delivery is in ${delivery.status} state`
    );
  }

  const now = new Date();
  const readyNote = String(note || 'Seller packed item and marked product READY_FOR_PICKUP').trim();
  const updated = await Delivery.findByIdAndUpdate(
    delivery._id,
    {
      $set: {
        sellerReadyAt: delivery.sellerReadyAt || now,
        sellerReadyNote: readyNote,
      },
      $push: {
        statusHistory: {
          status: 'READY_FOR_PICKUP',
          note: readyNote,
          actorId: actorUser._id,
          actorRole: isAdmin ? 'ADMIN' : 'SELLER',
          createdAt: now,
        },
      },
    },
    { returnDocument: 'after' }
  ).select('+pickupOtpPreview');

  await Order.updateOne(
    {
      _id: delivery.orderId,
      status: {
        $in: [
          ORDER_STATUSES.PENDING_PAYMENT,
          ORDER_STATUSES.NEW,
          ORDER_STATUSES.CONFIRMED,
          ORDER_STATUSES.ACCEPTED,
          ORDER_STATUSES.PROCESSING,
        ],
      },
    },
    {
      $set: { status: ORDER_STATUSES.READY_FOR_PICKUP },
      $push: {
        statusHistory: {
          status: ORDER_STATUSES.READY_FOR_PICKUP,
          note: readyNote,
          actorId: actorUser._id,
          updatedAt: now,
        },
      },
    }
  );

  const readyPayload = {
    deliveryId: delivery._id.toString(),
    bookingNumber: delivery.bookingNumber,
    status: updated.status,
    sellerReadyAt: updated.sellerReadyAt,
    readyForPickup: true,
  };
  emitToDelivery(delivery._id, 'delivery:pickup-ready', readyPayload);
  emitToUser(delivery.buyerId, 'delivery:pickup-ready', readyPayload);
  if (delivery.riderUserId) {
    emitToUser(delivery.riderUserId, 'delivery:pickup-ready', readyPayload);
  }

  await Promise.all([
    createNotification({
      userId: delivery.buyerId,
      type: NOTIFICATION_TYPES.DELIVERY_BOOKED,
      category: 'DELIVERY',
      title: `Package ready for pickup (${delivery.bookingNumber})`,
      body: 'Seller has prepared your product for rider pickup.',
      link: `/buyer/delivery?booking=${delivery._id}`,
      metadata: { deliveryId: delivery._id },
    }),
    delivery.riderUserId
      ? createNotification({
          userId: delivery.riderUserId,
          type: NOTIFICATION_TYPES.RIDER_ASSIGNED,
          category: 'DELIVERY',
          title: `Pickup ready (${delivery.bookingNumber})`,
          body: 'Seller has packed the item and is ready for OTP handover.',
          link: '/rider',
          metadata: { deliveryId: delivery._id },
        })
      : Promise.resolve(),
  ]);

  return serializeDeliveryForActor(updated, isAdmin ? 'ADMIN' : 'SELLER');
}

// @desc    Validate eligible verified DeliveryBoy accounts matching vehicle, capacity & zone for Seller assignment
// @layer   Service Helper (Seller / Admin)
// @access  Private (Order Seller / Admin)
// Ye helper delivery ke approved vehicle, weight/dimensions, active status aur service zone ke hisaab se eligible delivery boys evaluate karta hai.
async function evaluateEligibleRidersForDeliveryRecord(delivery) {
  const targetVehicleType = delivery.approvedVehicle || delivery.vehicleType;
  const compatibleTypes = getCompatibleRiderVehicleTypes(targetVehicleType);

  const [listing, pricingCfg, vehicles] = await Promise.all([
    Listing.findById(delivery.listingId).select('category title shippingWeightKg dimensions'),
    DeliveryPricing.findOne({ key: 'GLOBAL' }),
    Vehicle.find({ isActive: true }).sort({ sortOrder: 1 }),
  ]);

  const physicalSpecs = resolveProductPhysicalSpecs(listing || {}, 1, delivery.packageSpecs || {});
  const maxRadiusKm = Number(pricingCfg?.riderSearchRadiusKm || 35);
  const pickupLat = delivery.pickup?.lat;
  const pickupLng = delivery.pickup?.lng;
  const pickupCityNorm = normalizeCityName(delivery.pickup?.city || '');

  const busyAssignedRiderIds = await Delivery.distinct('riderId', {
    _id: { $ne: delivery._id },
    status: {
      $in: [
        DELIVERY_STATUSES.DELIVERY_BOY_ASSIGNED,
        DELIVERY_STATUSES.RIDER_ASSIGNED,
        DELIVERY_STATUSES.ASSIGNMENT_ACCEPTED,
        DELIVERY_STATUSES.RIDER_ACCEPTED,
        DELIVERY_STATUSES.PICKUP_PENDING,
        DELIVERY_STATUSES.PICKUP_IN_PROGRESS,
        DELIVERY_STATUSES.REACHED_PICKUP,
        DELIVERY_STATUSES.PICKED_UP,
        DELIVERY_STATUSES.OUT_FOR_DELIVERY,
        DELIVERY_STATUSES.IN_TRANSIT,
        DELIVERY_STATUSES.REACHED_CUSTOMER_LOCATION,
        DELIVERY_STATUSES.REACHED_DESTINATION,
      ],
    },
    riderId: { $ne: null },
  });

  const allApprovedRiders = await DeliveryBoy.find({
    verificationStatus: RIDER_VERIFICATION_STATUSES.APPROVED,
    userId: { $ne: null },
    isOnline: true,
    isAvailable: true,
    activeDeliveryId: null,
    _id: { $nin: busyAssignedRiderIds },
  });

  const userIds = allApprovedRiders.map((r) => r.userId).filter(Boolean);
  const activeUserIds = userIds.length
    ? await User.find({
        _id: { $in: userIds },
        isActive: true,
        riderStatus: { $nin: [RIDER_STATUSES.PENDING, RIDER_STATUSES.REJECTED, RIDER_STATUSES.SUSPENDED] },
        $or: [{ roles: USER_ROLES.RIDER }, { role: USER_ROLES.RIDER }],
      }).distinct('_id')
    : [];
  const activeUserSet = new Set(activeUserIds.map((id) => id.toString()));

  const passesSpecsAndZone = (rider) => {
    if (!rider.userId || !activeUserSet.has(rider.userId.toString())) return null;
    if (Number(rider.maxWeightKg || 0) < physicalSpecs.weightKg) return null;

    if (rider.dimensionsCapacity) {
      const sortedItem = [physicalSpecs.lengthCm, physicalSpecs.widthCm, physicalSpecs.heightCm].sort((a, b) => b - a);
      const sortedRider = [
        Number(rider.dimensionsCapacity.lengthCm || 0),
        Number(rider.dimensionsCapacity.widthCm || 0),
        Number(rider.dimensionsCapacity.heightCm || 0),
      ].sort((a, b) => b - a);
      if (
        sortedRider[0] > 0 &&
        (sortedItem[0] > sortedRider[0] || sortedItem[1] > sortedRider[1] || sortedItem[2] > sortedRider[2])
      ) {
        return null;
      }
    }

    const rLat = rider.currentLocation?.lat;
    const rLng = rider.currentLocation?.lng;
    let distKm = 8;
    if (Number.isFinite(rLat) && Number.isFinite(rLng) && Number.isFinite(pickupLat) && Number.isFinite(pickupLng)) {
      distKm = haversineDistanceKm(rLat, rLng, pickupLat, pickupLng);
      if (distKm > maxRadiusKm) return null;
    } else if (pickupCityNorm) {
      const riderCityNorm = normalizeCityName(rider.city);
      const zoneMatches = (rider.serviceZones || []).some((z) => normalizeCityName(z) === pickupCityNorm);
      if (riderCityNorm !== pickupCityNorm && !zoneMatches) return null;
    }

    return distKm;
  };

  const eligibleRiders = [];
  const alternativeAvailableByType = new Map();

  for (const rider of allApprovedRiders) {
    const distKm = passesSpecsAndZone(rider);
    if (distKm === null) continue;

    if (compatibleTypes.includes(rider.vehicleType)) {
      eligibleRiders.push({
        _id: rider._id,
        userId: rider.userId,
        fullName: rider.fullName,
        profileImage: rider.profileImage || '',
        maskedPhone: maskPhone(rider.phone || ''),
        vehicleType: rider.vehicleType,
        vehicleModel: rider.vehicleModel || '',
        registrationNumber: rider.registrationNumber,
        maxWeightKg: rider.maxWeightKg,
        isVerified: true,
        verificationStatus: rider.verificationStatus,
        isOnline: rider.isOnline,
        isAvailable: rider.isAvailable,
        completedDeliveries: rider.completedDeliveries || 0,
        ratingAverage: rider.ratingAverage || 5,
        city: rider.city,
        distanceKm: Number(distKm.toFixed(2)),
      });
    } else {
      const prev = alternativeAvailableByType.get(rider.vehicleType) || 0;
      alternativeAvailableByType.set(rider.vehicleType, prev + 1);
    }
  }

  eligibleRiders.sort((a, b) => a.distanceKm - b.distanceKm || b.ratingAverage - a.ratingAverage);

  const compatibleAlternativeVehicles = [];
  if (eligibleRiders.length === 0) {
    for (const v of vehicles) {
      if (compatibleTypes.includes(v.type)) continue;
      if (v.maxWeightKg < physicalSpecs.weightKg) continue;
      const count = alternativeAvailableByType.get(v.type) || 0;
      if (count > 0) {
        compatibleAlternativeVehicles.push({
          vehicleType: v.type,
          name: v.name,
          tagline: v.tagline,
          maxWeightKg: v.maxWeightKg,
          availableRidersCount: count,
        });
      }
    }
  }

  return {
    targetVehicleType,
    physicalSpecs,
    eligibleRiders,
    compatibleAlternativeVehicles,
  };
}

// @desc    Allow Seller to review a customer's Delivery Request (Accept or Reject with mandatory reason)
// @layer   Service (Seller)
// @access  Private (Order Seller / Admin)
// Ye function Seller ko incoming delivery request accept (rider assign karne ke liye) ya mandatory reason ke saath reject karne deta hai.
export async function sellerReviewDeliveryRequest(
  deliveryId,
  sellerTenantId,
  actorUser,
  { decision, reason = '' }
) {
  const delivery = await Delivery.findById(deliveryId);
  if (!delivery) throw new ApiError(404, 'Delivery request not found');

  const isAdmin = actorUser.hasAnyRole(USER_ROLES.ADMIN, USER_ROLES.SUPER_ADMIN);
  if (!isAdmin && delivery.sellerId.toString() !== sellerTenantId.toString()) {
    throw new ApiError(403, 'Not authorized to review another seller’s delivery request');
  }

  if (
    ![
      DELIVERY_STATUSES.DELIVERY_REQUESTED,
      DELIVERY_STATUSES.PAYMENT_COMPLETED,
      DELIVERY_STATUSES.PAYMENT_VERIFIED,
      DELIVERY_STATUSES.QUOTATION_CONFIRMED,
      DELIVERY_STATUSES.PENDING_ASSIGNMENT,
    ].includes(delivery.status)
  ) {
    throw new ApiError(409, `Delivery request cannot be reviewed in ${delivery.status} status`);
  }

  const now = new Date();
  const actorRole = isAdmin ? 'ADMIN' : 'SELLER';

  if (decision === 'ACCEPT') {
    const updated = await Delivery.findByIdAndUpdate(
      delivery._id,
      {
        $set: {
          status: DELIVERY_STATUSES.SELLER_ACCEPTED,
          sellerReviewStatus: 'ACCEPTED',
          sellerAcceptedAt: now,
          sellerRejectedReason: '',
        },
        $push: {
          statusHistory: {
            status: DELIVERY_STATUSES.SELLER_ACCEPTED,
            note: 'Seller accepted customer delivery request; ready for Delivery Boy assignment',
            actorId: actorUser._id,
            actorRole,
            createdAt: now,
          },
        },
      },
      { returnDocument: 'after' }
    );

    await syncLinkedRequestAndAssignment(updated, {
      requestStatus: DELIVERY_REQUEST_STATUSES.SELLER_ACCEPTED,
      actorId: actorUser._id,
      actorRole,
      note: 'Seller accepted customer delivery request',
      requestSet: {
        sellerConfirmation: {
          confirmed: true,
          confirmedBy: actorUser._id,
          confirmedAt: now,
          note: 'Accepted by Seller for Delivery Boy assignment',
        },
      },
    });

    await createNotification({
      userId: delivery.buyerId,
      type: NOTIFICATION_TYPES.DELIVERY_BOOKED,
      category: 'DELIVERY',
      title: `Seller Accepted Delivery Request (${delivery.bookingNumber})`,
      body: 'Seller accepted your delivery request and is selecting a verified Delivery Boy.',
      link: `/buyer/delivery?booking=${delivery._id}`,
      metadata: { deliveryId: delivery._id },
    });

    emitToUser(delivery.buyerId, 'delivery:updated', {
      deliveryId: delivery._id.toString(),
      status: DELIVERY_STATUSES.SELLER_ACCEPTED,
    });
    emitToUser(delivery.sellerId, 'delivery:updated', {
      deliveryId: delivery._id.toString(),
      status: DELIVERY_STATUSES.SELLER_ACCEPTED,
    });

    return serializeDeliveryForActor(updated, actorRole);
  }

  const rejectReason = String(reason || '').trim();
  if (rejectReason.length < 3) {
    throw new ApiError(400, 'Please enter a rejection reason (at least 3 characters)');
  }

  const updated = await Delivery.findByIdAndUpdate(
    delivery._id,
    {
      $set: {
        status: DELIVERY_STATUSES.SELLER_REJECTED,
        sellerReviewStatus: 'REJECTED',
        sellerRejectedReason: rejectReason,
      },
      $push: {
        statusHistory: {
          status: DELIVERY_STATUSES.SELLER_REJECTED,
          note: `Seller declined delivery request: ${rejectReason}`,
          actorId: actorUser._id,
          actorRole,
          createdAt: now,
        },
      },
    },
    { returnDocument: 'after' }
  );

  await syncLinkedRequestAndAssignment(updated, {
    requestStatus: DELIVERY_REQUEST_STATUSES.SELLER_REJECTED,
    actorId: actorUser._id,
    actorRole,
    note: `Seller declined delivery request: ${rejectReason}`,
    requestSet: { rejectionReason: rejectReason },
  });

  await createNotification({
    userId: delivery.buyerId,
    type: NOTIFICATION_TYPES.DELIVERY_CANCELLED,
    category: 'DELIVERY',
    title: `Delivery Request Declined (${delivery.bookingNumber})`,
    body: rejectReason,
    link: `/buyer/delivery?booking=${delivery._id}`,
    metadata: { deliveryId: delivery._id },
  });

  emitToUser(delivery.buyerId, 'delivery:updated', {
    deliveryId: delivery._id.toString(),
    status: DELIVERY_STATUSES.SELLER_REJECTED,
    reason: rejectReason,
  });

  return serializeDeliveryForActor(updated, actorRole);
}

// @desc    Fetch verified, online, available Delivery Boys matching Seller's accepted Delivery Request
// @layer   Service (Seller / Admin)
// @access  Private (Order Seller / Admin)
// Ye function Seller ko sirf approved aur compatible Delivery Boys ki list dikhata hai aur mismatch hone par alternative vehicles suggest karta hai.
export async function getEligibleRidersForSellerDelivery(deliveryId, actorUser, sellerTenantId) {
  const delivery = await Delivery.findById(deliveryId);
  if (!delivery) throw new ApiError(404, 'Delivery request not found');

  const isAdmin = actorUser.hasAnyRole(USER_ROLES.ADMIN, USER_ROLES.SUPER_ADMIN);
  if (!isAdmin && delivery.sellerId.toString() !== sellerTenantId.toString()) {
    throw new ApiError(403, 'Not authorized to inspect riders for another seller’s order');
  }

  return evaluateEligibleRidersForDeliveryRecord(delivery);
}

// @desc    Allow Seller to propose a compatible alternative vehicle when requested vehicle has no available riders
// @layer   Service (Seller)
// @access  Private (Order Seller / Admin)
// Ye function bina customer ka vehicle silently badle AWAITING_CUSTOMER_APPROVAL proposal bhejta hai.
export async function sellerProposeAlternativeVehicle(
  deliveryId,
  sellerTenantId,
  actorUser,
  { alternativeVehicleType, note = '' }
) {
  const delivery = await Delivery.findById(deliveryId);
  if (!delivery) throw new ApiError(404, 'Delivery request not found');

  const isAdmin = actorUser.hasAnyRole(USER_ROLES.ADMIN, USER_ROLES.SUPER_ADMIN);
  if (!isAdmin && delivery.sellerId.toString() !== sellerTenantId.toString()) {
    throw new ApiError(403, 'Not authorized to modify this delivery request');
  }
  if (
    [
      DELIVERY_STATUSES.PICKED_UP,
      DELIVERY_STATUSES.OUT_FOR_DELIVERY,
      DELIVERY_STATUSES.IN_TRANSIT,
      DELIVERY_STATUSES.DELIVERED,
      DELIVERY_STATUSES.CANCELLED,
    ].includes(delivery.status)
  ) {
    throw new ApiError(400, 'Cannot propose an alternative vehicle at this delivery stage');
  }

  const listing = await Listing.findById(delivery.listingId);
  const quoteRes = await buildDeliveryQuotations({
    listing: listing || { category: delivery.packageSpecs?.category || '' },
    productAmount: delivery.quotation?.productAmount || 0,
    quantity: 1,
    declaredSpecs: delivery.packageSpecs || {},
    pickup: delivery.pickup,
    dropoff: delivery.dropoff,
  });
  const altQuote = quoteRes.quotes.find((q) => q.vehicleType === alternativeVehicleType);
  if (!altQuote || !altQuote.eligible) {
    throw new ApiError(
      400,
      altQuote?.ineligibleReason || 'Proposed alternative vehicle is incompatible with this product'
    );
  }

  const now = new Date();
  const cleanNote = String(note || `Requested ${delivery.vehicleType} unavailable nearby; Seller proposes ${altQuote.name}`).trim();

  const updated = await Delivery.findByIdAndUpdate(
    delivery._id,
    {
      $set: {
        proposedAlternativeVehicle: alternativeVehicleType,
        vehicleProposalNote: cleanNote,
        vehicleApprovalStatus: 'PENDING_CUSTOMER_APPROVAL',
        status: DELIVERY_STATUSES.AWAITING_CUSTOMER_APPROVAL,
        sellerReviewStatus: 'AWAITING_CUSTOMER_APPROVAL',
      },
      $push: {
        statusHistory: {
          status: DELIVERY_STATUSES.AWAITING_CUSTOMER_APPROVAL,
          note: cleanNote,
          actorId: actorUser._id,
          actorRole: isAdmin ? 'ADMIN' : 'SELLER',
          createdAt: now,
        },
      },
    },
    { returnDocument: 'after' }
  );

  await syncLinkedRequestAndAssignment(updated, {
    requestStatus: DELIVERY_REQUEST_STATUSES.AWAITING_CUSTOMER_APPROVAL,
    actorId: actorUser._id,
    actorRole: isAdmin ? 'ADMIN' : 'SELLER',
    note: cleanNote,
    requestSet: {
      proposedAlternativeVehicle: alternativeVehicleType,
      vehicleProposalNote: cleanNote,
      vehicleApprovalStatus: 'PENDING_CUSTOMER_APPROVAL',
    },
  });

  await createNotification({
    userId: delivery.buyerId,
    type: NOTIFICATION_TYPES.DELIVERY_BOOKED,
    category: 'DELIVERY',
    title: `Approve Alternative Delivery Vehicle (${delivery.bookingNumber})`,
    body: `Seller proposed ${altQuote.name} because requested ${delivery.vehicleType} is unavailable. Confirm in Delivery Tracking.`,
    link: `/buyer/delivery?booking=${delivery._id}`,
    metadata: { deliveryId: delivery._id, alternativeVehicleType },
  });

  emitToUser(delivery.buyerId, 'delivery:updated', {
    deliveryId: delivery._id.toString(),
    status: DELIVERY_STATUSES.AWAITING_CUSTOMER_APPROVAL,
    proposedAlternativeVehicle: alternativeVehicleType,
  });

  return serializeDeliveryForActor(updated, isAdmin ? 'ADMIN' : 'SELLER');
}

// @desc    Allow Buyer to explicitly Approve or Decline Seller's proposed alternative delivery vehicle
// @layer   Service (Buyer)
// @access  Private (Order Buyer)
// Ye function customer ke explicit approval ke bina alternative vehicle change nahi hone deta.
export async function customerRespondVehicleProposal(
  deliveryId,
  buyerUser,
  { approved, reason = '' }
) {
  const delivery = await Delivery.findById(deliveryId);
  if (!delivery) throw new ApiError(404, 'Delivery request not found');
  if (delivery.buyerId.toString() !== buyerUser._id.toString()) {
    throw new ApiError(403, 'Not authorized to respond to this vehicle proposal');
  }
  if (delivery.vehicleApprovalStatus !== 'PENDING_CUSTOMER_APPROVAL' || !delivery.proposedAlternativeVehicle) {
    throw new ApiError(409, 'No pending alternative vehicle proposal exists for this delivery');
  }

  const now = new Date();
  const isApproved = Boolean(approved);

  const nextSet = isApproved
    ? {
        approvedVehicle: delivery.proposedAlternativeVehicle,
        vehicleType: delivery.proposedAlternativeVehicle,
        vehicleApprovalStatus: 'APPROVED',
        status: DELIVERY_STATUSES.SELLER_ACCEPTED,
        sellerReviewStatus: 'ACCEPTED',
      }
    : {
        proposedAlternativeVehicle: null,
        vehicleApprovalStatus: 'REJECTED',
        status: DELIVERY_STATUSES.SELLER_ACCEPTED,
        sellerReviewStatus: 'ACCEPTED',
      };

  const note = isApproved
    ? `Customer approved alternative vehicle: ${delivery.proposedAlternativeVehicle}`
    : `Customer declined alternative vehicle${reason ? `: ${reason}` : ''}`;

  const updated = await Delivery.findByIdAndUpdate(
    delivery._id,
    {
      $set: nextSet,
      $push: {
        statusHistory: {
          status: DELIVERY_STATUSES.SELLER_ACCEPTED,
          note,
          actorId: buyerUser._id,
          actorRole: 'BUYER',
          createdAt: now,
        },
      },
    },
    { returnDocument: 'after' }
  );

  await syncLinkedRequestAndAssignment(updated, {
    requestStatus: DELIVERY_REQUEST_STATUSES.SELLER_ACCEPTED,
    actorId: buyerUser._id,
    actorRole: 'BUYER',
    note,
    requestSet: {
      approvedVehicle: nextSet.approvedVehicle || delivery.approvedVehicle,
      vehicleApprovalStatus: nextSet.vehicleApprovalStatus,
    },
  });

  await createNotification({
    userId: delivery.sellerId,
    type: NOTIFICATION_TYPES.DELIVERY_BOOKED,
    category: 'DELIVERY',
    title: isApproved
      ? `Customer Approved ${nextSet.approvedVehicle} (${delivery.bookingNumber})`
      : `Customer Declined Alternative Vehicle (${delivery.bookingNumber})`,
    body: note,
    link: '/seller/deliveries',
    metadata: { deliveryId: delivery._id },
  });

  emitToUser(delivery.sellerId, 'delivery:updated', {
    deliveryId: delivery._id.toString(),
    status: updated.status,
    approvedVehicle: updated.approvedVehicle,
  });

  return serializeDeliveryForActor(updated, 'BUYER');
}

// @desc    Core validated atomic rider assignment helper shared between Seller manual assignment and Admin override
// @layer   Assignment Core Helper
// @access  Internal
// Ye shared atomic helper rider verification, capacity, city zone, atomic DeliveryBoy lock aur DeliveryAssignment record banata hai.
async function assignVerifiedRiderInternal({ delivery, rider, actorUser, actorRole, reason = '' }) {
  if (rider.verificationStatus !== RIDER_VERIFICATION_STATUSES.APPROVED) {
    throw new ApiError(400, 'Only Admin-verified approved delivery boys can be assigned');
  }

  const linkedRiderUser = rider.userId
    ? await User.findById(rider.userId).select('isActive riderStatus roles role')
    : null;
  if (
    !linkedRiderUser ||
    !linkedRiderUser.isActive ||
    [RIDER_STATUSES.PENDING, RIDER_STATUSES.REJECTED, RIDER_STATUSES.SUSPENDED].includes(
      linkedRiderUser.riderStatus
    ) ||
    !linkedRiderUser.hasRole(USER_ROLES.RIDER)
  ) {
    throw new ApiError(400, 'Delivery boy account must hold active APPROVED RIDER role');
  }

  if (!rider.isOnline || !rider.isAvailable) {
    throw new ApiError(409, 'Selected delivery boy is currently offline or unavailable');
  }

  const targetVehicleType = delivery.approvedVehicle || delivery.vehicleType;
  const compatibleTypes = getCompatibleRiderVehicleTypes(targetVehicleType);
  if (!compatibleTypes.includes(rider.vehicleType)) {
    throw new ApiError(
      400,
      `Vehicle mismatch: customer delivery requires ${targetVehicleType} but rider operates ${rider.vehicleType}`
    );
  }

  const listing = await Listing.findById(delivery.listingId).select('category title shippingWeightKg dimensions');
  const physicalSpecs = resolveProductPhysicalSpecs(listing || {}, 1, delivery.packageSpecs || {});
  if (rider.maxWeightKg < physicalSpecs.weightKg) {
    throw new ApiError(
      400,
      `Delivery boy vehicle capacity (${rider.maxWeightKg} kg) cannot carry product weight (${physicalSpecs.weightKg} kg)`
    );
  }
  if (rider.dimensionsCapacity) {
    const itemDims = [physicalSpecs.lengthCm, physicalSpecs.widthCm, physicalSpecs.heightCm].sort((a, b) => b - a);
    const riderDims = [
      Number(rider.dimensionsCapacity.lengthCm || 0),
      Number(rider.dimensionsCapacity.widthCm || 0),
      Number(rider.dimensionsCapacity.heightCm || 0),
    ].sort((a, b) => b - a);
    if (riderDims[0] > 0 && (itemDims[0] > riderDims[0] || itemDims[1] > riderDims[1] || itemDims[2] > riderDims[2])) {
      throw new ApiError(400, 'Delivery boy vehicle cargo dimensions cannot safely fit this product');
    }
  }

  const pricingCfg = await DeliveryPricing.findOne({ key: 'GLOBAL' });
  const maxRadiusKm = Number(pricingCfg?.riderSearchRadiusKm || 35);
  const pickupLat = delivery.pickup?.lat;
  const pickupLng = delivery.pickup?.lng;
  if (
    Number.isFinite(rider.currentLocation?.lat) &&
    Number.isFinite(rider.currentLocation?.lng) &&
    Number.isFinite(pickupLat) &&
    Number.isFinite(pickupLng)
  ) {
    const dist = haversineDistanceKm(rider.currentLocation.lat, rider.currentLocation.lng, pickupLat, pickupLng);
    if (dist > maxRadiusKm) {
      throw new ApiError(400, `Selected delivery boy is outside the ${maxRadiusKm} km pickup service area`);
    }
  } else if (delivery.pickup?.city) {
    const pCity = normalizeCityName(delivery.pickup.city);
    const rCity = normalizeCityName(rider.city);
    const matchesZone = (rider.serviceZones || []).some((z) => normalizeCityName(z) === pCity);
    if (pCity && rCity !== pCity && !matchesZone) {
      throw new ApiError(400, `Delivery boy operates in ${rider.city}, outside pickup city ${delivery.pickup.city}`);
    }
  }

  // Atomically lock chosen DeliveryBoy BEFORE cancelling any previous rider so failed swaps never orphan state
  const lockedRider = await DeliveryBoy.findOneAndUpdate(
    {
      _id: rider._id,
      verificationStatus: RIDER_VERIFICATION_STATUSES.APPROVED,
      isOnline: true,
      isAvailable: true,
      $or: [{ activeDeliveryId: null }, { activeDeliveryId: delivery._id }],
    },
    { $set: { activeDeliveryId: delivery._id, isAvailable: false } },
    { returnDocument: 'after' }
  );
  if (!lockedRider) {
    throw new ApiError(409, 'Selected delivery boy is already engaged on another active delivery');
  }

  const now = new Date();
  const previousRiderId = delivery.riderId;
  const previousAssignmentId = delivery.activeAssignmentId;

  const updated = await Delivery.findOneAndUpdate(
    {
      _id: delivery._id,
      status: {
        $in: [
          DELIVERY_STATUSES.DELIVERY_REQUESTED,
          DELIVERY_STATUSES.SELLER_ACCEPTED,
          DELIVERY_STATUSES.PAYMENT_COMPLETED,
          DELIVERY_STATUSES.PENDING_ASSIGNMENT,
          DELIVERY_STATUSES.ASSIGNMENT_REJECTED,
          DELIVERY_STATUSES.DELIVERY_BOY_ASSIGNED,
          DELIVERY_STATUSES.RIDER_ASSIGNED,
        ],
      },
    },
    {
      $set: {
        riderId: rider._id,
        riderUserId: rider.userId,
        status: DELIVERY_STATUSES.DELIVERY_BOY_ASSIGNED,
        sellerReviewStatus: 'ACCEPTED',
        sellerAcceptedAt: delivery.sellerAcceptedAt || now,
        assignedAt: now,
        assignedBySellerId: actorRole === 'SELLER' ? actorUser._id : delivery.assignedBySellerId,
        assignedByAdminId: actorRole === 'ADMIN' ? actorUser._id : delivery.assignedByAdminId,
        manualAssignmentReason: String(reason || `Assigned by ${actorRole}`).trim(),
        assignedVehicle: {
          vehicleType: rider.vehicleType,
          vehicleModel: rider.vehicleModel || '',
          registrationNumber: rider.registrationNumber,
          maxWeightKg: rider.maxWeightKg,
        },
        assignmentRequestedAt: now,
        assignmentExpiresAt: null,
      },
      $inc: { assignmentAttempts: 1 },
      $push: {
        statusHistory: {
          status: DELIVERY_STATUSES.DELIVERY_BOY_ASSIGNED,
          note: `${actorRole === 'ADMIN' ? 'Admin' : 'Seller'} assigned Delivery Boy ${rider.fullName} (${rider.vehicleType}, ${rider.registrationNumber})${reason ? ` — ${reason}` : ''}`,
          actorId: actorUser._id,
          actorRole,
          createdAt: now,
        },
      },
    },
    { returnDocument: 'after' }
  );

  if (!updated) {
    await DeliveryBoy.updateOne(
      { _id: rider._id, activeDeliveryId: delivery._id },
      { $set: { activeDeliveryId: null, isAvailable: true } }
    );
    throw new ApiError(409, 'Delivery state changed concurrently; reload and retry');
  }

  // If reassigning away from an earlier unaccepted rider, cleanly free old rider & close previous DeliveryAssignment
  if (previousRiderId && previousRiderId.toString() !== rider._id.toString()) {
    await DeliveryBoy.updateOne(
      { _id: previousRiderId, activeDeliveryId: delivery._id },
      { $set: { activeDeliveryId: null, isAvailable: true } }
    );
  }
  if (previousAssignmentId) {
    await DeliveryAssignment.updateOne(
      {
        _id: previousAssignmentId,
        assignmentStatus: {
          $in: [
            DELIVERY_ASSIGNMENT_STATUSES.DELIVERY_BOY_ASSIGNED,
            DELIVERY_ASSIGNMENT_STATUSES.ASSIGNMENT_ACCEPTED,
            DELIVERY_ASSIGNMENT_STATUSES.PICKUP_PENDING,
          ],
        },
      },
      { $set: { assignmentStatus: DELIVERY_ASSIGNMENT_STATUSES.CANCELLED } }
    );
  }

  const assignmentDoc = await DeliveryAssignment.create({
    deliveryRequestId: updated.deliveryRequestId || null,
    deliveryId: updated._id,
    orderId: updated.orderId,
    deliveryBoyId: rider._id,
    deliveryBoyUserId: rider.userId,
    sellerId: updated.sellerId,
    buyerId: updated.buyerId,
    assignedById: actorUser._id,
    assignedVehicle: {
      vehicleType: rider.vehicleType,
      vehicleModel: rider.vehicleModel || '',
      registrationNumber: rider.registrationNumber,
      maxWeightKg: rider.maxWeightKg,
    },
    assignedAt: now,
    assignmentStatus: DELIVERY_ASSIGNMENT_STATUSES.DELIVERY_BOY_ASSIGNED,
    statusHistory: [
      {
        status: DELIVERY_ASSIGNMENT_STATUSES.DELIVERY_BOY_ASSIGNED,
        changedBy: actorUser._id,
        role: actorRole,
        note: `Assigned by ${actorRole} to ${rider.fullName}`,
        timestamp: now,
      },
    ],
  });

  await Delivery.updateOne({ _id: updated._id }, { $set: { activeAssignmentId: assignmentDoc._id } });
  updated.activeAssignmentId = assignmentDoc._id;

  await syncLinkedRequestAndAssignment(updated, {
    requestStatus: DELIVERY_REQUEST_STATUSES.DELIVERY_BOY_ASSIGNED,
    actorId: actorUser._id,
    actorRole,
    note: `Assigned Delivery Boy ${rider.fullName}`,
    requestSet: {
      assignedDeliveryPartnerId: rider._id,
      assignedDeliveryBoyUserId: rider.userId,
      activeAssignmentId: assignmentDoc._id,
    },
  });

  await Promise.all([
    createNotification({
      userId: rider.userId,
      type: NOTIFICATION_TYPES.RIDER_ASSIGNED,
      category: 'DELIVERY',
      title: `New Delivery Assignment (${delivery.bookingNumber})`,
      body: `Pickup in ${delivery.pickup?.city} -> ${delivery.dropoff?.city}. Review and accept in Delivery Boy Panel.`,
      link: '/rider',
      metadata: { deliveryId: delivery._id, assignmentId: assignmentDoc._id },
    }),
    createNotification({
      userId: delivery.buyerId,
      type: NOTIFICATION_TYPES.RIDER_ASSIGNED,
      category: 'DELIVERY',
      title: `Delivery Boy Assigned (${delivery.bookingNumber})`,
      body: `${rider.fullName} (${rider.vehicleType} • ${rider.registrationNumber}) has been assigned by the seller.`,
      link: `/buyer/delivery?booking=${delivery._id}`,
      metadata: { deliveryId: delivery._id },
    }),
  ]);

  const eventPayload = {
    deliveryId: updated._id.toString(),
    bookingNumber: updated.bookingNumber,
    status: DELIVERY_STATUSES.DELIVERY_BOY_ASSIGNED,
    riderId: rider._id.toString(),
    riderUserId: rider.userId.toString(),
    riderName: rider.fullName,
    assignedVehicle: updated.assignedVehicle,
    assignedAt: now,
  };
  emitToUser(rider.userId, 'delivery:request', eventPayload);
  emitToUser(rider.userId, 'delivery:rider-assigned', eventPayload);
  emitToUser(updated.buyerId, 'delivery:rider-assigned', eventPayload);
  emitToUser(updated.sellerId, 'delivery:rider-assigned', eventPayload);
  emitToDelivery(updated._id, 'delivery:rider-assigned', eventPayload);

  return serializeDeliveryForActor(updated, actorRole);
}

// @desc    Allow owning Seller to manually assign or reassign an eligible verified Delivery Boy
// @layer   Service (Seller)
// @access  Private (Approved Order Seller)
// Ye function Seller ko accepted delivery request ke liye apni pasand ka verified online Delivery Boy assign/reassign karne deta hai.
export async function sellerAssignRider(deliveryId, sellerTenantId, actorUser, { riderId, reason = '' }) {
  const [delivery, rider] = await Promise.all([
    Delivery.findById(deliveryId),
    DeliveryBoy.findById(riderId),
  ]);
  if (!delivery) throw new ApiError(404, 'Delivery request not found');
  if (!rider) throw new ApiError(404, 'Selected delivery boy not found');

  if (delivery.sellerId.toString() !== sellerTenantId.toString()) {
    throw new ApiError(403, 'Not authorized to assign delivery boys for another seller’s order');
  }
  if (delivery.vehicleApprovalStatus === 'PENDING_CUSTOMER_APPROVAL') {
    throw new ApiError(409, 'Customer must approve the proposed alternative vehicle before rider assignment');
  }
  if (
    delivery.status === DELIVERY_STATUSES.DELIVERY_REQUESTED &&
    delivery.sellerReviewStatus !== 'ACCEPTED'
  ) {
    throw new ApiError(409, 'Accept the delivery request before assigning a delivery boy');
  }
  if (
    ![
      DELIVERY_STATUSES.SELLER_ACCEPTED,
      DELIVERY_STATUSES.PAYMENT_COMPLETED,
      DELIVERY_STATUSES.PENDING_ASSIGNMENT,
      DELIVERY_STATUSES.ASSIGNMENT_REJECTED,
      DELIVERY_STATUSES.DELIVERY_BOY_ASSIGNED,
      DELIVERY_STATUSES.RIDER_ASSIGNED,
    ].includes(delivery.status)
  ) {
    throw new ApiError(409, `Cannot assign delivery boy while delivery is in ${delivery.status} status`);
  }

  return assignVerifiedRiderInternal({ delivery, rider, actorUser, actorRole: 'SELLER', reason });
}

// @desc    Prepare linked Delivery booking attributes from a SELLER_DELIVERY DeliveryRequest
// @layer   Helper (DeliveryRequest <-> Delivery Bridge)
// @access  Internal
// Ye shared helper DeliveryRequest se valid vehicle, pickup/dropoff coordinates aur package specs nikalta hai bina duplicate logic banaye.
async function buildBridgeContextFromDeliveryRequest(reqDoc) {
  if (![DELIVERY_METHODS.SELLER_DELIVERY, DELIVERY_METHODS.SWAYYSL_DELIVERY].includes(reqDoc.deliveryMethod)) {
    throw new ApiError(400, `Delivery boy assignment is not applicable for ${reqDoc.deliveryMethod}`);
  }
  const targetVehicle = reqDoc.approvedVehicle || reqDoc.vehicleCategory || reqDoc.preferredVehicle;
  if (!targetVehicle) {
    throw new ApiError(400, 'Customer must select a delivery vehicle before a delivery boy can be assigned');
  }

  const [order, listing, sellerProfile] = await Promise.all([
    Order.findById(reqDoc.orderId),
    Listing.findById(reqDoc.listingId),
    Seller.findOne({ userId: reqDoc.sellerId }).select(
      'displayName businessName businessAddress address city state pincode phone businessPhone'
    ),
  ]);
  if (!order) throw new ApiError(404, 'Associated order not found');
  if (!listing) throw new ApiError(404, 'Associated listing not found');

  const pickupBase = {
    contactName:
      reqDoc.pickupAddress?.fullName || sellerProfile?.displayName || sellerProfile?.businessName || 'Seller',
    phone: reqDoc.pickupAddress?.phone || sellerProfile?.businessPhone || sellerProfile?.phone || '',
    addressLine:
      reqDoc.pickupAddress?.addressLine ||
      sellerProfile?.businessAddress?.line1 ||
      sellerProfile?.address ||
      listing.location?.area ||
      listing.location?.city ||
      'Seller Pickup Point',
    area: listing.location?.area || '',
    city: reqDoc.pickupAddress?.city || listing.location?.city || sellerProfile?.city || 'Indore',
    state: reqDoc.pickupAddress?.state || listing.location?.state || sellerProfile?.state || '',
    pincode: reqDoc.pickupAddress?.postalCode || listing.location?.pincode || sellerProfile?.pincode || '',
    lat: reqDoc.pickupCoordinates?.lat ?? listing.location?.lat,
    lng: reqDoc.pickupCoordinates?.lng ?? listing.location?.lng,
  };
  const dropoffBase = {
    fullName: reqDoc.deliveryAddress?.fullName || order.shippingAddress?.fullName || 'Customer',
    phone: reqDoc.deliveryAddress?.phone || '',
    addressLine: reqDoc.deliveryAddress?.addressLine || order.shippingAddress?.line1 || 'Customer Address',
    city: reqDoc.deliveryAddress?.city || order.shippingAddress?.city || pickupBase.city,
    state: reqDoc.deliveryAddress?.state || order.shippingAddress?.state || pickupBase.state,
    pincode: reqDoc.deliveryAddress?.postalCode || order.shippingAddress?.pincode || '',
    lat: reqDoc.deliveryCoordinates?.lat,
    lng: reqDoc.deliveryCoordinates?.lng,
  };

  const pickupCoords = resolveCoordinates(pickupBase, 'Pickup');
  const dropoffCoords = resolveCoordinates(dropoffBase, 'Delivery');
  const physicalSpecs = resolveProductPhysicalSpecs(listing, order.quantity || 1, {});

  return {
    order,
    listing,
    targetVehicle,
    physicalSpecs,
    pickup: { ...pickupBase, maskedPhone: maskPhone(pickupBase.phone), lat: pickupCoords.lat, lng: pickupCoords.lng },
    dropoff: { ...dropoffBase, maskedPhone: maskPhone(dropoffBase.phone), lat: dropoffCoords.lat, lng: dropoffCoords.lng },
  };
}

// @desc    Lazily link or create a Delivery booking record for a DeliveryRequest when Seller assigns a rider
// @layer   Service Helper (Seller)
// @access  Internal
// Ye helper SELLER_DELIVERY request ko lazy Delivery doc se link karta hai jab Seller manually Delivery Boy assign karta hai.
export async function ensureLinkedDeliveryBookingForRequest(reqDoc, actorUser) {
  if (reqDoc.deliveryBookingId) {
    const existing = await Delivery.findById(reqDoc.deliveryBookingId);
    if (existing) return existing;
  }

  const existingByOrder = await Delivery.findOne({ orderId: reqDoc.orderId });
  if (existingByOrder) {
    if (!existingByOrder.deliveryRequestId) {
      await Delivery.updateOne({ _id: existingByOrder._id }, { $set: { deliveryRequestId: reqDoc._id } });
    }
    if (!reqDoc.deliveryBookingId) {
      reqDoc.deliveryBookingId = existingByOrder._id;
      await reqDoc.save();
    }
    return existingByOrder;
  }

  const ctx = await buildBridgeContextFromDeliveryRequest(reqDoc);
  const now = new Date();
  const distanceKm =
    Number(reqDoc.distanceKm || 0) ||
    haversineDistanceKm(ctx.pickup.lat, ctx.pickup.lng, ctx.dropoff.lat, ctx.dropoff.lng);
  const deliveryTotal = Number(reqDoc.deliveryCharge || 0);
  const productAmount = Number(ctx.order.itemPrice || ctx.listing.price || 0);
  const estimatedMinutes = Math.max(25, Math.round(distanceKm * 4 + 20));

  const created = await Delivery.create({
    bookingNumber: generateBookingNumber(),
    idempotencyKey: `dr-${reqDoc._id.toString()}`,
    orderId: reqDoc.orderId,
    listingId: reqDoc.listingId,
    offerId: ctx.order.offerId || null,
    buyerId: reqDoc.buyerId,
    sellerId: reqDoc.sellerId,
    deliveryRequestId: reqDoc._id,
    deliveryMethod: reqDoc.deliveryMethod,
    vehicleType: ctx.targetVehicle,
    preferredVehicle: reqDoc.preferredVehicle || ctx.targetVehicle,
    approvedVehicle: ctx.targetVehicle,
    sellerReviewStatus: 'ACCEPTED',
    sellerAcceptedAt: reqDoc.sellerConfirmation?.confirmedAt || now,
    packageSpecs: {
      weightKg: ctx.physicalSpecs.weightKg || 0,
      lengthCm: ctx.physicalSpecs.lengthCm || 0,
      widthCm: ctx.physicalSpecs.widthCm || 0,
      heightCm: ctx.physicalSpecs.heightCm || 0,
      category: ctx.physicalSpecs.category || ctx.listing.category || '',
    },
    preferredDeliveryTime: reqDoc.preferredDeliveryTime || '',
    quotation: {
      distanceKm,
      estimatedMinutes,
      baseFare: deliveryTotal,
      distanceCharge: 0,
      handlingCharge: Number(reqDoc.handlingFee || 0),
      waitingCharge: 0,
      taxAmount: Number(reqDoc.taxAmount || 0),
      deliveryTotal,
      productAmount,
      grandTotal: productAmount + deliveryTotal + Number(reqDoc.taxAmount || 0),
      quotedAt: now,
    },
    pickup: ctx.pickup,
    dropoff: ctx.dropoff,
    instructions: reqDoc.deliveryInstructions || '',
    paymentMethod: 'COD_DELIVERY',
    paymentStatus: DELIVERY_PAYMENT_STATUSES.PENDING,
    status: DELIVERY_STATUSES.SELLER_ACCEPTED,
    statusHistory: [
      {
        status: DELIVERY_STATUSES.SELLER_ACCEPTED,
        note: `Seller initiated ${ctx.targetVehicle} delivery assignment from request ${reqDoc.orderReference}`,
        actorId: actorUser?._id || reqDoc.sellerId,
        actorRole: 'SELLER',
        createdAt: now,
      },
    ],
  });

  reqDoc.deliveryBookingId = created._id;
  await Promise.all([
    reqDoc.save(),
    Order.updateOne({ _id: ctx.order._id, deliveryId: null }, { $set: { deliveryId: created._id } }),
  ]);

  return created;
}

// @desc    Fetch eligible verified online Delivery Boys for a DeliveryRequest without mutating DB state
// @layer   Service (Seller / Admin)
// @access  Private (Order Seller / Admin)
// Ye function DeliveryRequest ke chosen vehicle ke hisaab se eligible verified riders bina extra DB booking create kiye return karta hai.
export async function getEligibleRidersForDeliveryRequest(requestId, actorUser, sellerTenantId = null) {
  if (!mongoose.Types.ObjectId.isValid(requestId)) {
    throw new ApiError(400, 'Invalid delivery request ID');
  }
  const reqDoc = await DeliveryRequest.findById(requestId);
  if (!reqDoc) throw new ApiError(404, 'Delivery request not found');

  const isAdmin = actorUser.hasAnyRole(USER_ROLES.ADMIN, USER_ROLES.SUPER_ADMIN);
  const effectiveSellerId = sellerTenantId ? sellerTenantId.toString() : actorUser._id.toString();
  if (!isAdmin && reqDoc.sellerId.toString() !== effectiveSellerId) {
    throw new ApiError(403, 'Not authorized to inspect riders for another seller’s delivery request');
  }

  if (reqDoc.deliveryBookingId) {
    const existing = await Delivery.findById(reqDoc.deliveryBookingId);
    if (existing) {
      return evaluateEligibleRidersForDeliveryRecord(existing);
    }
  }

  const ctx = await buildBridgeContextFromDeliveryRequest(reqDoc);
  return evaluateEligibleRidersForDeliveryRecord({
    _id: new mongoose.Types.ObjectId(),
    listingId: reqDoc.listingId,
    vehicleType: ctx.targetVehicle,
    approvedVehicle: ctx.targetVehicle,
    packageSpecs: ctx.physicalSpecs,
    pickup: ctx.pickup,
  });
}

// @desc    Manually assign a verified online Delivery Boy from a Seller's DeliveryRequest card
// @layer   Service (Seller)
// @access  Private (Approved Order Seller)
// Ye function Seller ko DeliveryRequest se sidha eligible Delivery Boy assign karne deta hai aur linked Delivery + Assignment create karta hai.
export async function sellerAssignRiderForDeliveryRequest(
  requestId,
  sellerTenantId,
  actorUser,
  { riderId, reason = '' }
) {
  if (!mongoose.Types.ObjectId.isValid(requestId)) {
    throw new ApiError(400, 'Invalid delivery request ID');
  }
  const reqDoc = await DeliveryRequest.findById(requestId);
  if (!reqDoc) throw new ApiError(404, 'Delivery request not found');

  if (reqDoc.sellerId.toString() !== sellerTenantId.toString()) {
    throw new ApiError(403, 'Only the seller of this product can assign a delivery boy');
  }
  if (
    [
      DELIVERY_REQUEST_STATUSES.SELLER_REJECTED,
      DELIVERY_REQUEST_STATUSES.REJECTED,
      DELIVERY_REQUEST_STATUSES.CANCELLED,
      DELIVERY_REQUEST_STATUSES.DELIVERED,
    ].includes(reqDoc.deliveryStatus)
  ) {
    throw new ApiError(409, `Cannot assign delivery boy while delivery request is ${reqDoc.deliveryStatus}`);
  }

  if (!reqDoc.sellerConfirmation?.confirmed) {
    reqDoc.sellerConfirmation = {
      confirmed: true,
      confirmedBy: actorUser._id,
      confirmedAt: new Date(),
      note: 'Seller accepted request for delivery boy assignment',
    };
    await reqDoc.save();
  }

  const delivery = await ensureLinkedDeliveryBookingForRequest(reqDoc, actorUser);
  const assignedDelivery = await sellerAssignRider(delivery._id, sellerTenantId, actorUser, { riderId, reason });
  const updatedRequest = await DeliveryRequest.findById(reqDoc._id)
    .populate('orderId', 'orderNumber status paymentStatus totalAmount itemPrice')
    .populate('listingId', 'title price images category location')
    .populate('buyerId', 'name location.city')
    .populate(
      'assignedDeliveryPartnerId',
      'fullName vehicleType vehicleModel registrationNumber verificationStatus isOnline isAvailable ratingAverage'
    )
    .populate('deliveryBookingId', 'bookingNumber status approvedVehicle vehicleType riderId statusHistory');

  return { delivery: assignedDelivery, deliveryRequest: updatedRequest };
}

// @desc    Admin manual rider assignment or reassignment override with audit logging
// @layer   Service (Admin)
// @access  Private (Admin: MANAGE_DELIVERIES / MANAGE_ORDERS_REFUNDS)
// Ye function Admin ko audit log ke saath eligible verified Delivery Boy assign/reassign karne deta hai.
export async function adminManualAssignRider(deliveryId, adminUser, { riderId, reason = '' }) {
  const [delivery, rider] = await Promise.all([
    Delivery.findById(deliveryId),
    DeliveryBoy.findById(riderId),
  ]);
  if (!delivery) throw new ApiError(404, 'Delivery booking not found');
  if (!rider) throw new ApiError(404, 'Delivery partner not found');

  if (
    ![
      DELIVERY_STATUSES.DELIVERY_REQUESTED,
      DELIVERY_STATUSES.SELLER_ACCEPTED,
      DELIVERY_STATUSES.PAYMENT_COMPLETED,
      DELIVERY_STATUSES.PENDING_ASSIGNMENT,
      DELIVERY_STATUSES.ASSIGNMENT_REJECTED,
      DELIVERY_STATUSES.DELIVERY_BOY_ASSIGNED,
      DELIVERY_STATUSES.RIDER_ASSIGNED,
    ].includes(delivery.status)
  ) {
    throw new ApiError(400, `Cannot assign or reassign rider when delivery is ${delivery.status}`);
  }

  const result = await assignVerifiedRiderInternal({
    delivery,
    rider,
    actorUser: adminUser,
    actorRole: 'ADMIN',
    reason: reason || 'Manually assigned by marketplace admin',
  });

  await recordAuditLog({
    actorId: adminUser._id,
    actorRole: adminUser.role,
    action: 'ADMIN_ASSIGN_RIDER',
    entityType: 'Delivery',
    entityId: delivery._id,
    metadata: { riderId: rider._id, reason },
  });

  return result;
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
        status: { $in: [DELIVERY_STATUSES.RIDER_ASSIGNED, DELIVERY_STATUSES.DELIVERY_BOY_ASSIGNED] },
      }).select('_id sellerId bookingNumber');
      for (const d of staleRequests) {
        await Delivery.updateOne(
          {
            _id: d._id,
            status: { $in: [DELIVERY_STATUSES.RIDER_ASSIGNED, DELIVERY_STATUSES.DELIVERY_BOY_ASSIGNED] },
            riderId: rider._id,
          },
          {
            $set: {
              status: DELIVERY_STATUSES.ASSIGNMENT_REJECTED,
              riderId: null,
              riderUserId: null,
              assignmentExpiresAt: null,
            },
            $addToSet: { rejectedRiderIds: rider._id },
          }
        );
        await createNotification({
          userId: d.sellerId,
          type: NOTIFICATION_TYPES.DELIVERY_BOOKED,
          category: 'DELIVERY',
          title: `Reassign Delivery Boy (${d.bookingNumber})`,
          body: `Previous delivery boy became ${upper}. Select and assign another verified Delivery Boy.`,
          link: '/seller/deliveries',
          metadata: { deliveryId: d._id },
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
