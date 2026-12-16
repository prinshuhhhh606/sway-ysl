import mongoose from 'mongoose';
import {
  ACTIVE_DELIVERY_REQUEST_STATUSES,
  DeliveryRequest,
  DELIVERY_REQUEST_STATUSES,
  DELIVERY_SPEEDS,
  CHARGE_APPROVAL_STATUSES,
} from '../models/DeliveryRequest.js';
import { DELIVERY_METHODS, DELIVERY_STATUSES, Delivery } from '../models/Delivery.js';
import { VEHICLE_TYPES, Vehicle } from '../models/Vehicle.js';
import { Order, ORDER_STATUSES, PAYMENT_STATUSES } from '../models/Order.js';
import { Listing, INVENTORY_STATUSES, LISTING_STATUSES } from '../models/Listing.js';
import { Seller } from '../models/Seller.js';
import { Deal, DEAL_COMPLETION_STATUSES, DEAL_STATUSES } from '../models/Deal.js';
import { Transaction, TRANSACTION_STATUSES, TRANSACTION_TYPES } from '../models/Transaction.js';
import { NOTIFICATION_TYPES } from '../models/Notification.js';
import { ApiError } from '../utils/ApiError.js';
import { ensureDefaultCatalog } from '../config/seedDefaults.js';
import { getFastCache, setFastCache } from '../utils/fastCache.js';
import { createNotification } from './notification.service.js';
import { emitAdminEvent, emitToUser } from '../socket/index.js';
import {
  buildDeliveryQuotations,
  evaluateVehicleEligibility,
  resolveCoordinates,
  resolveProductPhysicalSpecs,
} from './deliveryPricing.service.js';
import { recordAnalyticsEvent } from './analyticsRecorder.service.js';
import {
  generateNumericOtp,
  hashOtp,
  verifyOtpHash,
  encryptOtpForHolder,
  decryptOtpForHolder,
} from '../utils/otpCrypto.js';

function maskPhone(phone = '') {
  const clean = String(phone || '').replace(/\s+/g, '');
  if (!clean) return 'Hidden for privacy';
  if (clean.length <= 4) return 'XXXX';
  return `${'X'.repeat(clean.length - 4)}${clean.slice(-4)}`;
}

function resolveActorSellerId(actorUser, sellerTenantId = null) {
  return sellerTenantId ? sellerTenantId.toString() : actorUser._id.toString();
}

export function sanitizeDeliveryRequestForViewer(doc, viewerUserId, viewerRole = '', vehicleMap = null) {
  if (!doc) return null;
  const obj = typeof doc.toObject === 'function' ? doc.toObject() : { ...doc };
  const isBuyer =
    obj.buyerId &&
    (obj.buyerId._id ? obj.buyerId._id.toString() : obj.buyerId.toString()) ===
      viewerUserId.toString();
  const isAdmin = ['ADMIN', 'SUPER_ADMIN'].includes(viewerRole);
  let pickupOtp = '';
  if (
    (isBuyer || isAdmin) &&
    [DELIVERY_METHODS.SELF_PICKUP, DELIVERY_METHODS.MUTUAL_ARRANGEMENT].includes(obj.deliveryMethod) &&
    obj.pickupOtpEncrypted
  ) {
    pickupOtp = decryptOtpForHolder(obj.pickupOtpEncrypted);
  }
  delete obj.pickupOtpHash;
  delete obj.pickupOtpEncrypted;
  const resolvedVehicleType = obj.approvedVehicle || obj.preferredVehicle || obj.vehicleCategory || null;
  const vehicleDetails =
    resolvedVehicleType && vehicleMap instanceof Map ? vehicleMap.get(resolvedVehicleType) || null : null;
  const buyerPhoneRaw = obj.buyerId?.phone || obj.deliveryAddress?.phone || '';
  if (obj.buyerId && typeof obj.buyerId === 'object' && obj.buyerId.phone !== undefined) {
    delete obj.buyerId.phone;
  }
  return {
    ...obj,
    vehicleType: resolvedVehicleType,
    buyerContactMasked: maskPhone(buyerPhoneRaw),
    ...(vehicleDetails ? { vehicleDetails } : {}),
    ...(pickupOtp ? { pickupOtp } : {}),
  };
}

// @desc    Batch load vehicle catalog specs so delivery request cards display full vehicle details
// @layer   Service Helper
// @access  Internal
// Ye helper delivery requests ke vehicle keys ke liye ek single query me Vehicle specs load karta hai.
export async function loadVehicleDetailsMap(docs = []) {
  const types = Array.from(
    new Set(
      docs
        .map((d) => d?.approvedVehicle || d?.preferredVehicle || d?.vehicleCategory)
        .filter(Boolean)
    )
  );
  if (types.length === 0) return new Map();

  let fullMap = getFastCache('deliveryVehicles:catalogMap');
  if (!fullMap) {
    const vehicles = await Vehicle.find({})
      .select('type name tagline description imageUrl maxWeightKg maxDimensionsCm')
      .lean();
    fullMap = new Map(vehicles.map((v) => [v.type, v]));
    if (fullMap.size > 0) {
      setFastCache('deliveryVehicles:catalogMap', fullMap, 60000);
    }
  }
  const missingTypes = types.filter((t) => !fullMap.has(t));
  if (missingTypes.length === 0) return fullMap;

  const extra = await Vehicle.find({ type: { $in: missingTypes } })
    .select('type name tagline description imageUrl maxWeightKg maxDimensionsCm')
    .lean();
  for (const v of extra) fullMap.set(v.type, v);
  return fullMap;
}

// @desc    Normalize and extract customer-selected vehicle type from vehicleCategory/vehicleType/preferredVehicle
// @layer   Service Helper
// @access  Internal
// Ye helper request payload se delivery vehicle key extract karta hai aur conflicting values rokta hai.
function extractRequestedVehicleKey(payload = {}) {
  const candidates = [payload.vehicleCategory, payload.vehicleType, payload.preferredVehicle];
  const provided = [];
  for (const candidate of candidates) {
    if (candidate === undefined || candidate === null) continue;
    if (typeof candidate !== 'string') {
      throw new ApiError(
        400,
        'Please select a valid delivery vehicle before submitting your delivery request.'
      );
    }
    const cleaned = candidate.trim().toUpperCase();
    if (cleaned) provided.push(cleaned);
  }
  if (provided.length === 0) return '';
  const unique = Array.from(new Set(provided));
  if (unique.length > 1) {
    throw new ApiError(400, 'Conflicting delivery vehicle values provided in request payload.');
  }
  return unique[0];
}

// @desc    Parse object or plain-string address input consistently
// @layer   Service Helper
// @access  Internal
// Ye helper string ya object address input ko structured fields me normalize karta hai.
function normalizeAddressInput(rawInput) {
  if (typeof rawInput === 'string') {
    const trimmed = rawInput.trim();
    const pinMatch = trimmed.match(/\b([0-9]{6})\b/);
    return {
      addressLine: trimmed,
      postalCode: pinMatch ? pinMatch[1] : '',
    };
  }
  return rawInput && typeof rawInput === 'object' ? rawInput : {};
}

// @desc    Create or update a DeliveryRequest for an Order across SWAYYSL, Seller Delivery, Self Pickup, or Mutual Arrangement
// @layer   Service
// @access  Private (Order Buyer)
// Ye function customer dwara select kiye gaye delivery method ke mutabik validated DeliveryRequest record MongoDB me banata hai.
export async function createDeliveryRequest(buyerUser, payload = {}) {
  const { orderId, deliveryMethod } = payload;
  const idempotencyKey = String(payload.idempotencyKey || '').trim();
  if (!orderId || !mongoose.Types.ObjectId.isValid(orderId)) {
    throw new ApiError(400, 'A valid orderId is required to create a delivery request');
  }

  const order = await Order.findById(orderId);
  if (!order) throw new ApiError(404, 'Order not found');
  if (order.buyerId.toString() !== buyerUser._id.toString()) {
    throw new ApiError(403, 'Not authorized to create delivery request for this order');
  }
  if (order.status === ORDER_STATUSES.DELIVERED) {
    throw new ApiError(400, 'Cannot create delivery request because this order is already delivered');
  }
  if (
    [ORDER_STATUSES.CANCELLED, ORDER_STATUSES.REJECTED, ORDER_STATUSES.REFUNDED].includes(
      order.status
    )
  ) {
    throw new ApiError(400, `Cannot create delivery request when order is ${order.status}`);
  }
  if (order.paymentStatus === PAYMENT_STATUSES.PAID) {
    throw new ApiError(409, 'Delivery method cannot be changed after order payment is completed');
  }

  // Idempotent safe return when an active request matches caller idempotencyKey
  if (idempotencyKey) {
    const idemHit = await DeliveryRequest.findOne({
      orderId: order._id,
      idempotencyKey,
      deliveryStatus: { $in: ACTIVE_DELIVERY_REQUEST_STATUSES },
    });
    if (idemHit) {
      const vehicleMap = await loadVehicleDetailsMap([idemHit]);
      return sanitizeDeliveryRequestForViewer(idemHit, buyerUser._id, buyerUser.role, vehicleMap);
    }
  }

  const method = String(deliveryMethod || '').toUpperCase();
  if (!Object.values(DELIVERY_METHODS).includes(method)) {
    throw new ApiError(400, 'Invalid delivery method selected');
  }

  const listing = await Listing.findById(order.listingId);
  if (!listing) throw new ApiError(404, 'Listing associated with order not found');

  if (
    Array.isArray(listing.supportedDeliveryMethods) &&
    listing.supportedDeliveryMethods.length > 0 &&
    !listing.supportedDeliveryMethods.includes(method)
  ) {
    throw new ApiError(400, `${method.replace(/_/g, ' ')} is not supported for this product`);
  }

  const sellerProfile = await Seller.findOne({ userId: order.sellerId }).select(
    'displayName businessName businessAddress address city state pincode phone businessPhone'
  );

  const rawDeliveryAddress = normalizeAddressInput(payload.deliveryAddress);
  const rawPickupAddress = normalizeAddressInput(payload.pickupAddress);

  const pickupCoords = resolveCoordinates(
    {
      lat: payload.pickupCoordinates?.lat ?? listing.location?.lat,
      lng: payload.pickupCoordinates?.lng ?? listing.location?.lng,
      city: rawPickupAddress.city || listing.location?.city || sellerProfile?.city,
    },
    'Pickup location'
  );

  const pickupAddress = {
    fullName:
      rawPickupAddress.fullName ||
      rawPickupAddress.contactName ||
      sellerProfile?.businessName ||
      sellerProfile?.displayName ||
      'SWAYYSL Seller',
    phone: maskPhone(sellerProfile?.businessPhone || sellerProfile?.phone || ''),
    addressLine:
      rawPickupAddress.addressLine ||
      sellerProfile?.businessAddress?.line1 ||
      sellerProfile?.address ||
      listing.location?.area ||
      listing.location?.city ||
      'Verified Seller Location',
    city: rawPickupAddress.city || listing.location?.city || sellerProfile?.city || '',
    state: rawPickupAddress.state || listing.location?.state || sellerProfile?.state || '',
    postalCode:
      rawPickupAddress.postalCode ||
      rawPickupAddress.pincode ||
      listing.location?.pincode ||
      sellerProfile?.pincode ||
      '',
  };

  let deliveryAddress = {
    fullName:
      rawDeliveryAddress.fullName ||
      order.shippingAddress?.fullName ||
      buyerUser.name ||
      '',
    phone:
      rawDeliveryAddress.phone ||
      order.shippingAddress?.maskedPhone ||
      maskPhone(buyerUser.phone || ''),
    addressLine:
      rawDeliveryAddress.addressLine ||
      rawDeliveryAddress.line1 ||
      order.shippingAddress?.line1 ||
      '',
    city: rawDeliveryAddress.city || order.shippingAddress?.city || buyerUser.location?.city || '',
    state: rawDeliveryAddress.state || order.shippingAddress?.state || buyerUser.location?.state || '',
    postalCode:
      rawDeliveryAddress.postalCode ||
      rawDeliveryAddress.pincode ||
      order.shippingAddress?.pincode ||
      buyerUser.location?.pincode ||
      '',
    landmark: rawDeliveryAddress.landmark || '',
  };

  let deliveryCoords = { lat: null, lng: null };
  let deliverySpeed =
    String(payload.deliverySpeed || DELIVERY_SPEEDS.STANDARD).toUpperCase() === DELIVERY_SPEEDS.EXPRESS
      ? DELIVERY_SPEEDS.EXPRESS
      : DELIVERY_SPEEDS.STANDARD;
  let vehicleCategory = extractRequestedVehicleKey(payload) || null;
  let selectedVehicleDoc = null;
  let distanceKm = 0;
  let serviceable = true;
  let deliveryCharge = 0;
  let taxAmount = 0;
  let handlingFee = 0;
  let estimatedDeliveryAt = null;
  let deliveryStatus = DELIVERY_REQUEST_STATUSES.PENDING_SELLER_CONFIRMATION;
  let chargeApprovalStatus = CHARGE_APPROVAL_STATUSES.NOT_REQUIRED;
  let sellerConfirmation = { confirmed: false };
  let buyerConfirmation = {
    confirmed: true,
    confirmedBy: buyerUser._id,
    confirmedAt: new Date(),
    note: `Buyer selected ${method.replace(/_/g, ' ')}`,
  };
  let pickupSchedule = {};
  let mutualArrangement = {};

  if (method === DELIVERY_METHODS.SWAYYSL_DELIVERY) {
    const rawLine = deliveryAddress.addressLine;
    const rawCity = deliveryAddress.city;
    const rawPin = deliveryAddress.postalCode;
    const rawPhone = rawDeliveryAddress.phone || buyerUser.phone || '';
    if (!deliveryAddress.fullName || !rawLine || !rawCity || !rawPin || !rawPhone) {
      throw new ApiError(
        400,
        'Full name, address line, city, 6-digit PIN code, and receiver phone are required for SWAYYSL Delivery'
      );
    }
    if (!/^[0-9]{6}$/.test(String(rawPin).trim())) {
      throw new ApiError(400, 'Enter a valid 6-digit delivery PIN code');
    }
    if (!vehicleCategory) {
      throw new ApiError(400, 'Please select a delivery vehicle before submitting your delivery request.');
    }
    if (!Object.values(VEHICLE_TYPES).includes(vehicleCategory)) {
      throw new ApiError(
        400,
        `Selected delivery vehicle "${vehicleCategory}" is not supported or currently unavailable.`
      );
    }
    await ensureDefaultCatalog();
    selectedVehicleDoc = await Vehicle.findOne({ type: vehicleCategory, isActive: true }).lean();
    if (!selectedVehicleDoc) {
      throw new ApiError(
        400,
        `Selected delivery vehicle "${vehicleCategory}" is not supported or currently unavailable.`
      );
    }

    deliveryCoords = resolveCoordinates(
      {
        lat: payload.deliveryCoordinates?.lat ?? rawDeliveryAddress.lat,
        lng: payload.deliveryCoordinates?.lng ?? rawDeliveryAddress.lng,
        city: rawCity,
      },
      'Drop-off location'
    );

    const quoteSummary = await buildDeliveryQuotations({
      listing,
      productAmount: order.itemPrice,
      quantity: order.quantity || 1,
      pickup: {
        city: pickupAddress.city,
        pincode: pickupAddress.postalCode,
        lat: pickupCoords.lat,
        lng: pickupCoords.lng,
      },
      dropoff: {
        city: rawCity,
        pincode: rawPin,
        lat: deliveryCoords.lat,
        lng: deliveryCoords.lng,
      },
      deliverySpeed,
    });

    if (!quoteSummary.serviceable) {
      throw new ApiError(400, quoteSummary.serviceabilityError || 'Location is outside serviceable zone');
    }
    const chosenVehicle = quoteSummary.quotes.find((q) => q.vehicleType === vehicleCategory);
    if (!chosenVehicle) {
      throw new ApiError(400, 'Selected delivery vehicle category is unavailable');
    }
    if (!chosenVehicle.eligible) {
      throw new ApiError(400, chosenVehicle.ineligibleReason || 'Selected vehicle cannot transport this product');
    }

    distanceKm = quoteSummary.distanceKm;
    serviceable = true;
    deliveryCharge =
      (chosenVehicle.baseFare || 0) +
      (chosenVehicle.distanceCharge || 0) +
      (chosenVehicle.handlingCharge || 0) +
      (chosenVehicle.waitingCharge || 0);
    taxAmount = chosenVehicle.taxAmount || 0;
    handlingFee = chosenVehicle.handlingCharge || 0;
    estimatedDeliveryAt = new Date(Date.now() + Number(chosenVehicle.estimatedMinutes || 60) * 60000);
    deliveryStatus = DELIVERY_REQUEST_STATUSES.PENDING_ASSIGNMENT;
    sellerConfirmation = {
      confirmed: true,
      confirmedBy: order.sellerId,
      confirmedAt: new Date(),
      note: 'Platform SWAYYSL Delivery auto-confirmed for eligible listing',
    };
  } else if (method === DELIVERY_METHODS.SELLER_DELIVERY) {
    if (!vehicleCategory) {
      throw new ApiError(400, 'Please select a delivery vehicle before submitting your delivery request.');
    }
    if (!Object.values(VEHICLE_TYPES).includes(vehicleCategory)) {
      throw new ApiError(
        400,
        `Selected delivery vehicle "${vehicleCategory}" is not supported or currently unavailable.`
      );
    }
    await ensureDefaultCatalog();
    selectedVehicleDoc = await Vehicle.findOne({ type: vehicleCategory, isActive: true }).lean();
    if (!selectedVehicleDoc) {
      throw new ApiError(
        400,
        `Selected delivery vehicle "${vehicleCategory}" is not supported or currently unavailable.`
      );
    }
    const physicalSpecs = resolveProductPhysicalSpecs(listing, order.quantity || 1);
    const fitCheck = evaluateVehicleEligibility(
      selectedVehicleDoc,
      listing,
      physicalSpecs,
      0,
      pickupAddress.city,
      deliveryAddress.city || pickupAddress.city
    );
    if (!fitCheck.eligible) {
      throw new ApiError(
        400,
        fitCheck.reason || `Selected vehicle ${selectedVehicleDoc.name} cannot safely carry this item`
      );
    }

    if (!deliveryAddress.addressLine || !deliveryAddress.city) {
      throw new ApiError(400, 'Delivery address and city are required for delivery request');
    }
    deliverySpeed = DELIVERY_SPEEDS.STANDARD;
    deliveryStatus = DELIVERY_REQUEST_STATUSES.PENDING_SELLER_CONFIRMATION;
    deliveryCharge = 0;
    taxAmount = 0;
  } else if (method === DELIVERY_METHODS.SELF_PICKUP) {
    const preferredDate = String(payload.pickupSchedule?.preferredDate || '').trim();
    const timeSlot = String(payload.pickupSchedule?.timeSlot || '').trim();
    if (!preferredDate || !timeSlot) {
      throw new ApiError(400, 'Select a pickup date and time slot for Self Pickup');
    }
    vehicleCategory = null;
    deliverySpeed = DELIVERY_SPEEDS.STANDARD;
    pickupSchedule = {
      preferredDate,
      timeSlot,
      notes: String(payload.pickupSchedule?.notes || '').trim(),
      confirmedAt: null,
    };
    deliveryAddress = pickupAddress;
    deliveryStatus = DELIVERY_REQUEST_STATUSES.PENDING_SELLER_CONFIRMATION;
  } else if (method === DELIVERY_METHODS.MUTUAL_ARRANGEMENT) {
    const meetingLocation = String(payload.mutualArrangement?.meetingLocation || '').trim();
    const proposedDate = String(payload.mutualArrangement?.proposedDate || '').trim();
    const proposedTime = String(payload.mutualArrangement?.proposedTime || '').trim();
    if (!meetingLocation || !proposedDate || !proposedTime) {
      throw new ApiError(400, 'Provide meeting location, proposed date, and time for Mutual Arrangement');
    }
    vehicleCategory = null;
    deliverySpeed = DELIVERY_SPEEDS.STANDARD;
    mutualArrangement = {
      meetingLocation,
      proposedDate,
      proposedTime,
      lastProposedBy: 'BUYER',
      notes: String(payload.mutualArrangement?.notes || '').trim(),
      confirmedAt: null,
    };
    deliveryStatus = DELIVERY_REQUEST_STATUSES.PENDING_SELLER_CONFIRMATION;
  }

  // Atomic per-order lock prevents simultaneous duplicate submissions (race condition -> clean 409)
  const lockedOrder = await Order.findOneAndUpdate(
    { _id: order._id, deliveryRequestInFlight: { $ne: true } },
    { $set: { deliveryRequestInFlight: true } },
    { returnDocument: 'after' }
  );
  if (!lockedOrder) {
    throw new ApiError(
      409,
      'A delivery request is already being submitted for this order. Please refresh and wait a moment.'
    );
  }

  let requestDoc;
  try {
    // Block creating a duplicate request if a Delivery booking is already active/paid for this order
    const existingDeliveryBooking = await Delivery.findOne({
      orderId: order._id,
      status: {
        $nin: [
          DELIVERY_STATUSES.CANCELLED,
          DELIVERY_STATUSES.REFUNDED,
          DELIVERY_STATUSES.FAILED,
          DELIVERY_STATUSES.SELLER_REJECTED,
          DELIVERY_STATUSES.DELIVERY_FAILED,
          DELIVERY_STATUSES.DELIVERED,
        ],
      },
    });
    if (existingDeliveryBooking) {
      throw new ApiError(
        409,
        `An active delivery booking (${existingDeliveryBooking.bookingNumber}) already exists for this order.`,
        [],
        {
          code: 'ACTIVE_DELIVERY_BOOKING_EXISTS',
          bookingId: existingDeliveryBooking._id.toString(),
          bookingNumber: existingDeliveryBooking.bookingNumber,
          bookingStatus: existingDeliveryBooking.status,
        }
      );
    }

    // Reject exact duplicate or locked active delivery requests across ALL active lifecycle states
    const existingActiveRequest = await DeliveryRequest.findOne({
      orderId: order._id,
      deliveryStatus: { $in: ACTIVE_DELIVERY_REQUEST_STATUSES },
    }).sort({ createdAt: -1 });

    if (existingActiveRequest) {
      if (idempotencyKey && existingActiveRequest.idempotencyKey === idempotencyKey) {
        const vehicleMap = await loadVehicleDetailsMap([existingActiveRequest]);
        return sanitizeDeliveryRequestForViewer(existingActiveRequest, buyerUser._id, buyerUser.role, vehicleMap);
      }
      const existingVehicleMap = await loadVehicleDetailsMap([existingActiveRequest]);
      const sanitizedExisting = sanitizeDeliveryRequestForViewer(
        existingActiveRequest,
        buyerUser._id,
        buyerUser.role,
        existingVehicleMap
      );
      const sameMethod = existingActiveRequest.deliveryMethod === method;
      const sameVehicle = (existingActiveRequest.vehicleCategory || '') === (vehicleCategory || '');
      const lockedStatuses = [
        DELIVERY_REQUEST_STATUSES.SELLER_ACCEPTED,
        DELIVERY_REQUEST_STATUSES.ACCEPTED,
        DELIVERY_REQUEST_STATUSES.ASSIGNED,
        DELIVERY_REQUEST_STATUSES.DELIVERY_BOY_ASSIGNED,
        DELIVERY_REQUEST_STATUSES.ASSIGNMENT_ACCEPTED,
        DELIVERY_REQUEST_STATUSES.ASSIGNMENT_REJECTED,
        DELIVERY_REQUEST_STATUSES.PICKUP_PENDING,
        DELIVERY_REQUEST_STATUSES.PICKED_UP,
        DELIVERY_REQUEST_STATUSES.OUT_FOR_DELIVERY,
        DELIVERY_REQUEST_STATUSES.REACHED_CUSTOMER_LOCATION,
      ];

      const hasExistingVehicle = Boolean(
        existingActiveRequest.approvedVehicle ||
          existingActiveRequest.preferredVehicle ||
          existingActiveRequest.vehicleCategory
      );
      if (
        ['ACCEPTED', 'SELLER_ACCEPTED'].includes(existingActiveRequest.deliveryStatus) &&
        !existingActiveRequest.assignedDeliveryPartnerId &&
        !hasExistingVehicle &&
        vehicleCategory
      ) {
        const now = new Date();
        existingActiveRequest.vehicleCategory = vehicleCategory;
        existingActiveRequest.preferredVehicle = vehicleCategory;
        existingActiveRequest.approvedVehicle = vehicleCategory;
        if (deliveryAddress.addressLine) {
          existingActiveRequest.deliveryAddress = {
            ...deliveryAddress,
            phone: maskPhone(rawDeliveryAddress.phone || deliveryAddress.phone),
          };
        }
        existingActiveRequest.statusHistory.push({
          previousStatus: existingActiveRequest.deliveryStatus,
          status: existingActiveRequest.deliveryStatus,
          changedBy: buyerUser._id,
          role: 'BUYER',
          note: `Customer selected ${selectedVehicleDoc?.name || vehicleCategory} vehicle for existing delivery request`,
          timestamp: now,
        });
        await existingActiveRequest.save();
        await createNotification({
          userId: order.sellerId,
          type: NOTIFICATION_TYPES.NEW_ORDER,
          category: 'DELIVERY',
          title: `Vehicle Selected for ${order.orderNumber}`,
          body: `${buyerUser.name} selected ${selectedVehicleDoc?.name || vehicleCategory}. You can now assign an eligible Delivery Boy in Seller Deliveries.`,
          link: '/seller/deliveries',
          metadata: {
            orderId: order._id,
            deliveryRequestId: existingActiveRequest._id,
            deliveryMethod: method,
            vehicleType: vehicleCategory,
          },
        }).catch(() => {});
        emitToUser(order.sellerId, 'delivery:updated', {
          deliveryRequestId: existingActiveRequest._id.toString(),
          orderId: order._id.toString(),
          deliveryMethod: method,
          vehicleType: vehicleCategory,
          deliveryStatus: existingActiveRequest.deliveryStatus,
        });
        const vMap = selectedVehicleDoc ? new Map([[selectedVehicleDoc.type, selectedVehicleDoc]]) : null;
        return sanitizeDeliveryRequestForViewer(
          existingActiveRequest,
          buyerUser._id,
          buyerUser.role,
          vMap
        );
      }

      if (lockedStatuses.includes(existingActiveRequest.deliveryStatus)) {
        throw new ApiError(
          409,
          `Delivery request is already ${existingActiveRequest.deliveryStatus.replace(/_/g, ' ').toLowerCase()} and cannot be duplicated.`,
          [],
          {
            code: 'DELIVERY_REQUEST_LOCKED',
            existingDeliveryRequest: sanitizedExisting,
          }
        );
      }

      if (sameMethod && sameVehicle) {
        throw new ApiError(
          409,
          'A delivery request for this order is already active. Wait for Seller review or select a different option.',
          [],
          {
            code: 'ACTIVE_DELIVERY_REQUEST_EXISTS',
            existingDeliveryRequest: sanitizedExisting,
          }
        );
      }

      await DeliveryRequest.updateMany(
        {
          orderId: order._id,
          deliveryStatus: {
            $in: [
              DELIVERY_REQUEST_STATUSES.REQUESTED,
              DELIVERY_REQUEST_STATUSES.PENDING_SELLER_CONFIRMATION,
              DELIVERY_REQUEST_STATUSES.PENDING_ASSIGNMENT,
              DELIVERY_REQUEST_STATUSES.DELIVERY_REQUESTED,
            ],
          },
        },
        {
          $set: {
            deliveryStatus: DELIVERY_REQUEST_STATUSES.CANCELLED,
            cancellationReason: 'Replaced by new customer delivery selection',
          },
        }
      );
    }

    try {
      requestDoc = await DeliveryRequest.create({
        orderReference: order.orderNumber,
        ...(idempotencyKey ? { idempotencyKey } : {}),
        orderId: order._id,
        dealId: order.dealId || null,
        listingId: order.listingId,
        buyerId: buyerUser._id,
        sellerId: order.sellerId,
        sellerProfileId: sellerProfile?._id || null,
        deliveryMethod: method,
        deliverySpeed,
        vehicleCategory,
        preferredVehicle: vehicleCategory,
        approvedVehicle: vehicleCategory,
        pickupAddress,
        deliveryAddress: {
          ...deliveryAddress,
          phone: maskPhone(rawDeliveryAddress.phone || deliveryAddress.phone),
        },
        pickupCoordinates: { lat: pickupCoords.lat, lng: pickupCoords.lng },
        deliveryCoordinates: deliveryCoords,
        distanceKm,
        serviceable,
        deliveryCharge,
        taxAmount,
        handlingFee,
        chargeApprovalStatus,
        estimatedDeliveryAt,
        deliveryStatus,
        assignedDeliveryPartnerId: null,
        pickupSchedule,
        mutualArrangement,
        buyerConfirmation,
        sellerConfirmation,
        statusHistory: [
          {
            status: deliveryStatus,
            changedBy: buyerUser._id,
            role: 'BUYER',
            note: `Created delivery request via ${method.replace(/_/g, ' ')}${
              selectedVehicleDoc ? ` (${selectedVehicleDoc.name})` : ''
            }`,
          },
        ],
      });
    } catch (err) {
      if (err?.code === 11000) {
        const winner = await DeliveryRequest.findOne({
          orderId: order._id,
          deliveryStatus: { $in: ACTIVE_DELIVERY_REQUEST_STATUSES },
        }).sort({ createdAt: -1 });
        if (winner && idempotencyKey && winner.idempotencyKey === idempotencyKey) {
          const vehicleMap = await loadVehicleDetailsMap([winner]);
          return sanitizeDeliveryRequestForViewer(winner, buyerUser._id, buyerUser.role, vehicleMap);
        }
        const winnerMap = winner ? await loadVehicleDetailsMap([winner]) : null;
        throw new ApiError(
          409,
          'A delivery request for this order is already active.',
          [],
          winner
            ? {
                code: 'ACTIVE_DELIVERY_REQUEST_EXISTS',
                existingDeliveryRequest: sanitizeDeliveryRequestForViewer(
                  winner,
                  buyerUser._id,
                  buyerUser.role,
                  winnerMap
                ),
              }
            : undefined
        );
      }
      throw err;
    }
  } finally {
    await Order.updateOne({ _id: order._id }, { $set: { deliveryRequestInFlight: false } }).catch(
      () => {}
    );
  }

  order.deliveryMethod = method;
  order.deliveryRequestId = requestDoc._id;
  order.deliveryMode =
    method === DELIVERY_METHODS.SELF_PICKUP
      ? 'LOCAL_PICKUP'
      : deliverySpeed === DELIVERY_SPEEDS.EXPRESS
        ? 'EXPRESS'
        : 'STANDARD_COURIER';
  order.deliveryCharges = deliveryCharge;
  order.taxAmount = taxAmount;
  if (method !== DELIVERY_METHODS.SELF_PICKUP && deliveryAddress.addressLine) {
    order.shippingAddress = {
      fullName: deliveryAddress.fullName || buyerUser.name,
      line1: deliveryAddress.addressLine,
      city: deliveryAddress.city,
      state: deliveryAddress.state,
      pincode: deliveryAddress.postalCode,
      maskedPhone: maskPhone(rawDeliveryAddress.phone || buyerUser.phone || ''),
    };
  }
  order.statusHistory.push({
    status: order.status,
    note: `Delivery request created (${method.replace(/_/g, ' ')}${
      selectedVehicleDoc ? ` - ${selectedVehicleDoc.name}` : ''
    })`,
    actorId: buyerUser._id,
    updatedAt: new Date(),
  });
  await order.save();

  const vehicleDisplay = selectedVehicleDoc?.name || vehicleCategory?.replace(/_/g, ' ') || '';
  await createNotification({
    userId: order.sellerId,
    type: NOTIFICATION_TYPES.NEW_ORDER,
    category: 'DELIVERY',
    title:
      method === DELIVERY_METHODS.SWAYYSL_DELIVERY
        ? `SWAYYSL Delivery selected for ${order.orderNumber}`
        : `Action required: ${method.replace(/_/g, ' ')} request (${order.orderNumber})`,
    body:
      method === DELIVERY_METHODS.SWAYYSL_DELIVERY
        ? `${buyerUser.name} selected ${vehicleDisplay} delivery.`
        : method === DELIVERY_METHODS.SELLER_DELIVERY
          ? `${buyerUser.name} requested Seller Delivery via ${vehicleDisplay}. Review and confirm in Seller Deliveries.`
          : `${buyerUser.name} requested ${method.replace(/_/g, ' ')}. Review and confirm in Seller Deliveries.`,
    link: '/seller/deliveries',
    metadata: {
      orderId: order._id,
      deliveryRequestId: requestDoc._id,
      deliveryMethod: method,
      vehicleType: vehicleCategory,
    },
  });

  const payloadSocket = {
    deliveryRequestId: requestDoc._id.toString(),
    orderId: order._id.toString(),
    deliveryMethod: method,
    vehicleType: vehicleCategory,
    deliveryStatus,
  };
  emitToUser(order.sellerId, 'delivery:updated', payloadSocket);
  emitToUser(order.buyerId, 'delivery:updated', payloadSocket);
  emitAdminEvent('delivery:request_created', payloadSocket);

  const vehicleMap = selectedVehicleDoc ? new Map([[selectedVehicleDoc.type, selectedVehicleDoc]]) : null;
  return sanitizeDeliveryRequestForViewer(requestDoc, buyerUser._id, buyerUser.role, vehicleMap);
}

// @desc    Fetch single DeliveryRequest strictly for authorized Buyer, Seller, or Admin
// @layer   Service
// @access  Private (Order Buyer / Seller / Admin)
// Ye function deliveryRequest ki detail ownership check karke authorized user ko return karta hai.
export async function getDeliveryRequestById(requestId, actorUser, sellerTenantId = null) {
  if (!mongoose.Types.ObjectId.isValid(requestId)) {
    throw new ApiError(400, 'Invalid delivery request ID');
  }
  const reqDoc = await DeliveryRequest.findById(requestId)
    .select('+pickupOtpEncrypted')
    .populate('listingId', 'title price images category location')
    .populate('buyerId', 'name location.city')
    .populate('sellerId', 'name location.city')
    .populate('assignedDeliveryPartnerId', 'name phone vehicleType vehicleNumber rating');

  if (!reqDoc) throw new ApiError(404, 'Delivery request not found');

  const isBuyer = reqDoc.buyerId._id.toString() === actorUser._id.toString();
  const isSeller =
    reqDoc.sellerId._id.toString() === resolveActorSellerId(actorUser, sellerTenantId);
  const isAdmin = ['ADMIN', 'SUPER_ADMIN'].includes(actorUser.role);

  if (!isBuyer && !isSeller && !isAdmin) {
    throw new ApiError(403, 'Not authorized to view this delivery request');
  }
  const vehicleMap = await loadVehicleDetailsMap([reqDoc]);
  return sanitizeDeliveryRequestForViewer(reqDoc, actorUser._id, actorUser.role, vehicleMap);
}

// @desc    List buyer's delivery requests
// @layer   Service
// @access  Private (Buyer)
// Ye function customer ke saare delivery requests list karta hai.
export async function listBuyerDeliveryRequests(buyerId) {
  const docs = await DeliveryRequest.find({ buyerId })
    .select('+pickupOtpEncrypted')
    .sort({ createdAt: -1 })
    .populate('orderId', 'orderNumber status paymentStatus totalAmount itemPrice')
    .populate('listingId', 'title price images category')
    .populate('sellerId', 'name location.city')
    .populate(
      'assignedDeliveryPartnerId',
      'fullName vehicleType vehicleModel registrationNumber verificationStatus isOnline isAvailable ratingAverage'
    )
    .populate('deliveryBookingId', 'bookingNumber status approvedVehicle vehicleType riderId statusHistory')
    .lean();
  const vehicleMap = await loadVehicleDetailsMap(docs);
  return docs.map((d) => sanitizeDeliveryRequestForViewer(d, buyerId, 'BUYER', vehicleMap));
}

// @desc    List incoming delivery requests assigned to seller
// @layer   Service
// @access  Private (Seller)
// Ye function seller ko aane waale Seller Delivery, Self Pickup aur Mutual Arrangement requests list karta hai.
export async function listSellerDeliveryRequests(sellerId) {
  const docs = await DeliveryRequest.find({
    sellerId,
    deliveryStatus: { $ne: DELIVERY_REQUEST_STATUSES.CANCELLED },
  })
    .sort({ createdAt: -1 })
    .populate('orderId', 'orderNumber status paymentStatus totalAmount itemPrice')
    .populate('listingId', 'title price images category location')
    .populate('buyerId', 'name phone location.city')
    .populate(
      'assignedDeliveryPartnerId',
      'fullName vehicleType vehicleModel registrationNumber verificationStatus isOnline isAvailable ratingAverage'
    )
    .populate('deliveryBookingId', 'bookingNumber status approvedVehicle vehicleType riderId statusHistory')
    .lean();
  const vehicleMap = await loadVehicleDetailsMap(docs);
  return docs.map((d) => sanitizeDeliveryRequestForViewer(d, sellerId, 'SELLER', vehicleMap));
}

// @desc    Accept Seller Delivery (setting optional charge/ETA), confirm Self Pickup slot (+ OTP), or accept/counter Mutual Arrangement
// @layer   Service
// @access  Private (Order Seller)
// Ye function seller ko non-SWAYYSL delivery requests accept karne, updated charges propose karne ya pickup OTP generate karne deta hai.
export async function acceptDeliveryRequest(requestId, actorUser, payload = {}, sellerTenantId = null) {
  if (!mongoose.Types.ObjectId.isValid(requestId)) {
    throw new ApiError(400, 'Invalid delivery request ID');
  }
  const reqDoc = await DeliveryRequest.findById(requestId);
  if (!reqDoc) throw new ApiError(404, 'Delivery request not found');

  const sellerId = resolveActorSellerId(actorUser, sellerTenantId);
  if (reqDoc.sellerId.toString() !== sellerId) {
    throw new ApiError(403, 'Only the seller of this product can accept this delivery request');
  }
  if (reqDoc.deliveryMethod === DELIVERY_METHODS.SWAYYSL_DELIVERY) {
    throw new ApiError(
      400,
      'SWAYYSL Delivery riders are automatically assigned after payment — seller does not assign riders manually'
    );
  }
  if (
    [DELIVERY_REQUEST_STATUSES.REJECTED, DELIVERY_REQUEST_STATUSES.CANCELLED].includes(
      reqDoc.deliveryStatus
    )
  ) {
    throw new ApiError(409, `Delivery request is already ${reqDoc.deliveryStatus}`);
  }

  // Strictly enforce no third-party rider on seller/pickup/mutual methods
  reqDoc.assignedDeliveryPartnerId = null;

  if (reqDoc.deliveryMethod === DELIVERY_METHODS.SELLER_DELIVERY) {
    const proposedCharge =
      payload.deliveryCharge !== undefined ? Math.max(0, Math.round(Number(payload.deliveryCharge || 0))) : 0;
    const taxRate = Number(payload.taxRate || 0);
    const computedTax = Math.round(proposedCharge * taxRate);

    reqDoc.sellerProposedCharge = proposedCharge;
    reqDoc.deliveryCharge = proposedCharge;
    reqDoc.taxAmount = computedTax;
    if (payload.estimatedDeliveryAt) {
      reqDoc.estimatedDeliveryAt = new Date(payload.estimatedDeliveryAt);
    } else if (payload.estimatedDays) {
      reqDoc.estimatedDeliveryAt = new Date(Date.now() + Number(payload.estimatedDays) * 86400000);
    } else {
      reqDoc.estimatedDeliveryAt = reqDoc.estimatedDeliveryAt || new Date(Date.now() + 3 * 86400000);
    }

    reqDoc.sellerConfirmation = {
      confirmed: true,
      confirmedBy: actorUser._id,
      confirmedAt: new Date(),
      note: String(payload.note || 'Seller accepted delivery request').trim(),
    };

    if (proposedCharge > 0) {
      reqDoc.chargeApprovalStatus = CHARGE_APPROVAL_STATUSES.PENDING_BUYER_APPROVAL;
      reqDoc.buyerConfirmation = {
        confirmed: false,
        confirmedBy: null,
        confirmedAt: null,
        note: 'Awaiting buyer approval of seller delivery charges',
      };
      reqDoc.deliveryStatus = DELIVERY_REQUEST_STATUSES.REQUESTED;
      reqDoc.statusHistory.push({
        status: DELIVERY_REQUEST_STATUSES.REQUESTED,
        changedBy: actorUser._id,
        role: 'SELLER',
        note: `Seller set delivery fee ₹${proposedCharge}; waiting for customer approval`,
      });
    } else {
      reqDoc.chargeApprovalStatus = CHARGE_APPROVAL_STATUSES.APPROVED;
      reqDoc.buyerConfirmation.confirmed = true;
      reqDoc.deliveryStatus = DELIVERY_REQUEST_STATUSES.ACCEPTED;
      reqDoc.statusHistory.push({
        status: DELIVERY_REQUEST_STATUSES.ACCEPTED,
        changedBy: actorUser._id,
        role: 'SELLER',
        note: 'Seller accepted free delivery request',
      });
    }
  } else if (reqDoc.deliveryMethod === DELIVERY_METHODS.SELF_PICKUP) {
    const otp = generateNumericOtp(6);
    reqDoc.pickupOtpHash = hashOtp(otp);
    reqDoc.pickupOtpEncrypted = encryptOtpForHolder(otp);
    reqDoc.pickupOtpExpiresAt = new Date(Date.now() + 14 * 86400000);
    reqDoc.pickupOtpAttempts = 0;
    reqDoc.pickupSchedule = {
      ...(reqDoc.pickupSchedule?.toObject?.() || reqDoc.pickupSchedule || {}),
      ...(payload.preferredDate ? { preferredDate: String(payload.preferredDate).trim() } : {}),
      ...(payload.timeSlot ? { timeSlot: String(payload.timeSlot).trim() } : {}),
      confirmedAt: new Date(),
    };
    reqDoc.sellerConfirmation = {
      confirmed: true,
      confirmedBy: actorUser._id,
      confirmedAt: new Date(),
      note: String(payload.note || 'Seller confirmed pickup slot & generated OTP').trim(),
    };
    reqDoc.buyerConfirmation.confirmed = true;
    reqDoc.deliveryStatus = DELIVERY_REQUEST_STATUSES.ACCEPTED;
    reqDoc.statusHistory.push({
      status: DELIVERY_REQUEST_STATUSES.ACCEPTED,
      changedBy: actorUser._id,
      role: 'SELLER',
      note: 'Seller confirmed Self Pickup appointment and generated pickup verification OTP',
    });
  } else if (reqDoc.deliveryMethod === DELIVERY_METHODS.MUTUAL_ARRANGEMENT) {
    const newLoc = payload.meetingLocation ? String(payload.meetingLocation).trim() : '';
    const newDate = payload.proposedDate ? String(payload.proposedDate).trim() : '';
    const newTime = payload.proposedTime ? String(payload.proposedTime).trim() : '';
    const isCounterProposal =
      (newLoc && newLoc !== reqDoc.mutualArrangement?.meetingLocation) ||
      (newDate && newDate !== reqDoc.mutualArrangement?.proposedDate) ||
      (newTime && newTime !== reqDoc.mutualArrangement?.proposedTime);

    reqDoc.sellerConfirmation = {
      confirmed: true,
      confirmedBy: actorUser._id,
      confirmedAt: new Date(),
      note: String(
        payload.note || (isCounterProposal ? 'Seller counter-proposed meetup details' : 'Seller agreed to meetup')
      ).trim(),
    };

    if (isCounterProposal) {
      reqDoc.mutualArrangement = {
        meetingLocation: newLoc || reqDoc.mutualArrangement?.meetingLocation || '',
        proposedDate: newDate || reqDoc.mutualArrangement?.proposedDate || '',
        proposedTime: newTime || reqDoc.mutualArrangement?.proposedTime || '',
        lastProposedBy: 'SELLER',
        notes: String(payload.note || '').trim(),
        confirmedAt: null,
      };
      reqDoc.buyerConfirmation = {
        confirmed: false,
        confirmedBy: null,
        confirmedAt: null,
        note: 'Awaiting buyer confirmation of seller counter-proposed meetup',
      };
      reqDoc.deliveryStatus = DELIVERY_REQUEST_STATUSES.REQUESTED;
      reqDoc.statusHistory.push({
        status: DELIVERY_REQUEST_STATUSES.REQUESTED,
        changedBy: actorUser._id,
        role: 'SELLER',
        note: `Seller counter-proposed meetup (${reqDoc.mutualArrangement.meetingLocation})`,
      });
    } else {
      const otp = generateNumericOtp(6);
      reqDoc.pickupOtpHash = hashOtp(otp);
      reqDoc.pickupOtpEncrypted = encryptOtpForHolder(otp);
      reqDoc.pickupOtpExpiresAt = new Date(Date.now() + 14 * 86400000);
      reqDoc.mutualArrangement = {
        ...(reqDoc.mutualArrangement?.toObject?.() || reqDoc.mutualArrangement || {}),
        confirmedAt: new Date(),
      };
      reqDoc.buyerConfirmation.confirmed = true;
      reqDoc.deliveryStatus = DELIVERY_REQUEST_STATUSES.ACCEPTED;
      reqDoc.statusHistory.push({
        status: DELIVERY_REQUEST_STATUSES.ACCEPTED,
        changedBy: actorUser._id,
        role: 'SELLER',
        note: 'Seller confirmed mutual arrangement meetup & handover OTP issued',
      });
    }
  }

  await reqDoc.save();

  await Order.updateOne(
    { _id: reqDoc.orderId },
    {
      $set: {
        deliveryCharges: reqDoc.deliveryCharge,
        taxAmount: reqDoc.taxAmount,
        deliveryRequestId: reqDoc._id,
      },
    }
  );

  await createNotification({
    userId: reqDoc.buyerId,
    type: NOTIFICATION_TYPES.NEW_ORDER,
    category: 'DELIVERY',
    title:
      reqDoc.chargeApprovalStatus === CHARGE_APPROVAL_STATUSES.PENDING_BUYER_APPROVAL
        ? `Approve Seller Delivery fee for ${reqDoc.orderReference}`
        : `Delivery update for ${reqDoc.orderReference}`,
    body:
      reqDoc.chargeApprovalStatus === CHARGE_APPROVAL_STATUSES.PENDING_BUYER_APPROVAL
        ? `Seller proposed ₹${reqDoc.deliveryCharge.toLocaleString('en-IN')} delivery charge. Confirm charges to unlock checkout.`
        : reqDoc.deliveryStatus === DELIVERY_REQUEST_STATUSES.ACCEPTED
          ? `Your ${reqDoc.deliveryMethod.replace(/_/g, ' ')} is confirmed. Proceed to final checkout!`
          : `Seller updated your meetup proposal. Review and confirm to continue.`,
    link: `/buyer/delivery?orderId=${reqDoc.orderId}`,
    metadata: { orderId: reqDoc.orderId, deliveryRequestId: reqDoc._id },
  });

  emitToUser(reqDoc.buyerId, 'delivery:updated', {
    deliveryRequestId: reqDoc._id.toString(),
    orderId: reqDoc.orderId.toString(),
    deliveryStatus: reqDoc.deliveryStatus,
    chargeApprovalStatus: reqDoc.chargeApprovalStatus,
  });
  emitToUser(reqDoc.sellerId, 'delivery:updated', {
    deliveryRequestId: reqDoc._id.toString(),
    orderId: reqDoc.orderId.toString(),
    deliveryStatus: reqDoc.deliveryStatus,
  });

  const updated = await DeliveryRequest.findById(reqDoc._id).select('+pickupOtpEncrypted');
  return sanitizeDeliveryRequestForViewer(updated, actorUser._id, actorUser.role);
}

// @desc    Confirm delivery request charges/proposal from Buyer (or confirm from Seller for Self Pickup)
// @layer   Service
// @access  Private (Order Buyer / Seller)
// Ye function customer ko updated seller delivery charges ya counter-proposed mutual arrangement confirm karne deta hai.
export async function confirmDeliveryRequest(requestId, actorUser, payload = {}, sellerTenantId = null) {
  if (!mongoose.Types.ObjectId.isValid(requestId)) {
    throw new ApiError(400, 'Invalid delivery request ID');
  }
  const reqDoc = await DeliveryRequest.findById(requestId).select('+pickupOtpEncrypted');
  if (!reqDoc) throw new ApiError(404, 'Delivery request not found');

  const isBuyer = reqDoc.buyerId.toString() === actorUser._id.toString();
  const isSeller = reqDoc.sellerId.toString() === resolveActorSellerId(actorUser, sellerTenantId);
  if (!isBuyer && !isSeller) {
    throw new ApiError(403, 'Not authorized to confirm this delivery request');
  }
  if (
    [DELIVERY_REQUEST_STATUSES.REJECTED, DELIVERY_REQUEST_STATUSES.CANCELLED].includes(
      reqDoc.deliveryStatus
    )
  ) {
    throw new ApiError(409, `Cannot confirm a ${reqDoc.deliveryStatus.toLowerCase()} delivery request`);
  }

  if (isSeller && !isBuyer) {
    return acceptDeliveryRequest(requestId, actorUser, payload, sellerTenantId);
  }

  if (reqDoc.deliveryMethod === DELIVERY_METHODS.SELLER_DELIVERY) {
    if (!reqDoc.sellerConfirmation?.confirmed) {
      throw new ApiError(409, 'Seller must accept the delivery request before buyer charge confirmation');
    }
    if (payload.approveCharges === false) {
      reqDoc.chargeApprovalStatus = CHARGE_APPROVAL_STATUSES.REJECTED;
      reqDoc.deliveryStatus = DELIVERY_REQUEST_STATUSES.REJECTED;
      reqDoc.rejectionReason = payload.reason || 'Buyer declined proposed seller delivery charges';
      reqDoc.statusHistory.push({
        status: DELIVERY_REQUEST_STATUSES.REJECTED,
        changedBy: actorUser._id,
        role: 'BUYER',
        note: reqDoc.rejectionReason,
      });
      await reqDoc.save();
      return sanitizeDeliveryRequestForViewer(reqDoc, actorUser._id, actorUser.role);
    }
    reqDoc.chargeApprovalStatus = CHARGE_APPROVAL_STATUSES.APPROVED;
    reqDoc.buyerConfirmation = {
      confirmed: true,
      confirmedBy: actorUser._id,
      confirmedAt: new Date(),
      note: 'Buyer approved seller delivery charges and ETA',
    };
    reqDoc.deliveryStatus = DELIVERY_REQUEST_STATUSES.ACCEPTED;
    reqDoc.statusHistory.push({
      status: DELIVERY_REQUEST_STATUSES.ACCEPTED,
      changedBy: actorUser._id,
      role: 'BUYER',
      note: `Buyer approved ₹${reqDoc.deliveryCharge} seller delivery fee`,
    });
  } else if (reqDoc.deliveryMethod === DELIVERY_METHODS.MUTUAL_ARRANGEMENT) {
    if (!reqDoc.sellerConfirmation?.confirmed) {
      throw new ApiError(409, 'Waiting for seller confirmation on the meetup details');
    }
    const otp = reqDoc.pickupOtpEncrypted ? decryptOtpForHolder(reqDoc.pickupOtpEncrypted) : generateNumericOtp(6);
    if (!reqDoc.pickupOtpHash) {
      reqDoc.pickupOtpHash = hashOtp(otp);
      reqDoc.pickupOtpEncrypted = encryptOtpForHolder(otp);
      reqDoc.pickupOtpExpiresAt = new Date(Date.now() + 14 * 86400000);
    }
    reqDoc.mutualArrangement = {
      ...(reqDoc.mutualArrangement?.toObject?.() || reqDoc.mutualArrangement || {}),
      confirmedAt: new Date(),
    };
    reqDoc.buyerConfirmation = {
      confirmed: true,
      confirmedBy: actorUser._id,
      confirmedAt: new Date(),
      note: 'Buyer confirmed final mutual meetup arrangement',
    };
    reqDoc.deliveryStatus = DELIVERY_REQUEST_STATUSES.ACCEPTED;
    reqDoc.statusHistory.push({
      status: DELIVERY_REQUEST_STATUSES.ACCEPTED,
      changedBy: actorUser._id,
      role: 'BUYER',
      note: 'Mutual meetup confirmed by both buyer and seller',
    });
  } else if (reqDoc.deliveryMethod === DELIVERY_METHODS.SWAYYSL_DELIVERY) {
    if (!reqDoc.serviceable) {
      throw new ApiError(400, 'Selected SWAYYSL delivery location is not serviceable');
    }
    reqDoc.buyerConfirmation = {
      confirmed: true,
      confirmedBy: actorUser._id,
      confirmedAt: new Date(),
      note: 'Buyer confirmed SWAYYSL delivery location & quotation',
    };
    if (reqDoc.deliveryStatus === DELIVERY_REQUEST_STATUSES.REQUESTED) {
      reqDoc.deliveryStatus = DELIVERY_REQUEST_STATUSES.PENDING_ASSIGNMENT;
    }
    reqDoc.statusHistory.push({
      status: reqDoc.deliveryStatus,
      changedBy: actorUser._id,
      role: 'BUYER',
      note: 'Buyer confirmed SWAYYSL delivery request',
    });
  } else if (reqDoc.deliveryMethod === DELIVERY_METHODS.SELF_PICKUP) {
    if (!reqDoc.sellerConfirmation?.confirmed) {
      throw new ApiError(409, 'Waiting for seller appointment confirmation for Self Pickup');
    }
    reqDoc.buyerConfirmation = {
      confirmed: true,
      confirmedBy: actorUser._id,
      confirmedAt: new Date(),
      note: 'Buyer confirmed pickup slot',
    };
    reqDoc.deliveryStatus = DELIVERY_REQUEST_STATUSES.ACCEPTED;
  }

  await reqDoc.save();

  emitToUser(reqDoc.sellerId, 'delivery:updated', {
    deliveryRequestId: reqDoc._id.toString(),
    orderId: reqDoc.orderId.toString(),
    deliveryStatus: reqDoc.deliveryStatus,
  });
  emitToUser(reqDoc.buyerId, 'delivery:updated', {
    deliveryRequestId: reqDoc._id.toString(),
    orderId: reqDoc.orderId.toString(),
    deliveryStatus: reqDoc.deliveryStatus,
  });

  return sanitizeDeliveryRequestForViewer(reqDoc, actorUser._id, actorUser.role);
}

// @desc    Seller (or authorized Buyer) rejects/cancels a pending DeliveryRequest
// @layer   Service
// @access  Private (Order Buyer / Seller)
// Ye function pending delivery request ko reason ke saath REJECTED/CANCELLED mark karke customer ko notify karta hai.
export async function rejectDeliveryRequest(requestId, actorUser, payload = {}, sellerTenantId = null) {
  if (!mongoose.Types.ObjectId.isValid(requestId)) {
    throw new ApiError(400, 'Invalid delivery request ID');
  }
  const reqDoc = await DeliveryRequest.findById(requestId);
  if (!reqDoc) throw new ApiError(404, 'Delivery request not found');

  const isBuyer = reqDoc.buyerId.toString() === actorUser._id.toString();
  const isSeller = reqDoc.sellerId.toString() === resolveActorSellerId(actorUser, sellerTenantId);
  if (!isBuyer && !isSeller) {
    throw new ApiError(403, 'Not authorized to reject or cancel this delivery request');
  }

  const reason = String(payload.reason || (isSeller ? 'Seller declined this delivery method' : 'Cancelled by buyer')).trim();
  if (isSeller && !payload.reason?.trim()) {
    throw new ApiError(400, 'Provide a rejection reason when declining a delivery request');
  }

  reqDoc.deliveryStatus = isSeller
    ? DELIVERY_REQUEST_STATUSES.REJECTED
    : DELIVERY_REQUEST_STATUSES.CANCELLED;
  if (isSeller) reqDoc.rejectionReason = reason;
  else reqDoc.cancellationReason = reason;
  reqDoc.statusHistory.push({
    status: reqDoc.deliveryStatus,
    changedBy: actorUser._id,
    role: isSeller ? 'SELLER' : 'BUYER',
    note: reason,
  });
  await reqDoc.save();

  await Order.updateOne(
    { _id: reqDoc.orderId, status: ORDER_STATUSES.AWAITING_DELIVERY_SELECTION },
    { $set: { deliveryMethod: '' } }
  );

  const targetUser = isSeller ? reqDoc.buyerId : reqDoc.sellerId;
  await createNotification({
    userId: targetUser,
    type: NOTIFICATION_TYPES.NEW_ORDER,
    category: 'DELIVERY',
    title: `Delivery request ${reqDoc.deliveryStatus.toLowerCase()} (${reqDoc.orderReference})`,
    body: reason,
    link: isSeller ? `/buyer/delivery?orderId=${reqDoc.orderId}` : '/seller/deliveries',
    metadata: { orderId: reqDoc.orderId, deliveryRequestId: reqDoc._id },
  });

  emitToUser(reqDoc.buyerId, 'delivery:updated', {
    deliveryRequestId: reqDoc._id.toString(),
    orderId: reqDoc.orderId.toString(),
    deliveryStatus: reqDoc.deliveryStatus,
  });
  emitToUser(reqDoc.sellerId, 'delivery:updated', {
    deliveryRequestId: reqDoc._id.toString(),
    orderId: reqDoc.orderId.toString(),
    deliveryStatus: reqDoc.deliveryStatus,
  });

  return sanitizeDeliveryRequestForViewer(reqDoc, actorUser._id, actorUser.role);
}

// @desc    Verify Self Pickup or Mutual Arrangement handover OTP & complete Order/Deal/Listing cleanly
// @layer   Service
// @access  Private (Order Seller)
// Ye function Self Pickup ya Mutual Arrangement handover par 6-digit OTP verify karke Order DELIVERED, Deal COMPLETED aur Listing SOLD karta hai.
export async function verifyDeliveryRequestOtp(requestId, actorUser, payload = {}, sellerTenantId = null) {
  if (!mongoose.Types.ObjectId.isValid(requestId)) {
    throw new ApiError(400, 'Invalid delivery request ID');
  }
  const reqDoc = await DeliveryRequest.findById(requestId).select('+pickupOtpHash +pickupOtpEncrypted');
  if (!reqDoc) throw new ApiError(404, 'Delivery request not found');

  const sellerId = resolveActorSellerId(actorUser, sellerTenantId);
  if (reqDoc.sellerId.toString() !== sellerId) {
    throw new ApiError(403, 'Only the seller can verify the customer handover OTP');
  }
  if (![DELIVERY_METHODS.SELF_PICKUP, DELIVERY_METHODS.MUTUAL_ARRANGEMENT].includes(reqDoc.deliveryMethod)) {
    throw new ApiError(400, 'Handover OTP verification on DeliveryRequest is only for Self Pickup or Mutual Arrangement');
  }
  if (reqDoc.pickupOtpVerifiedAt) {
    return { alreadyVerified: true, deliveryRequest: sanitizeDeliveryRequestForViewer(reqDoc, actorUser._id, actorUser.role) };
  }

  const order = await Order.findById(reqDoc.orderId);
  if (!order) throw new ApiError(404, 'Linked order not found');
  if (![PAYMENT_STATUSES.PAID, PAYMENT_STATUSES.CAPTURED].includes(order.paymentStatus)) {
    throw new ApiError(409, 'Order payment must be completed before OTP handover verification');
  }
  if (!reqDoc.pickupOtpHash) {
    throw new ApiError(400, 'No handover OTP has been generated for this pickup');
  }
  if (reqDoc.pickupOtpExpiresAt && new Date(reqDoc.pickupOtpExpiresAt) < new Date()) {
    throw new ApiError(400, 'Handover OTP has expired');
  }
  if (Number(reqDoc.pickupOtpAttempts || 0) >= 5) {
    throw new ApiError(429, 'Maximum handover OTP verification attempts exceeded');
  }

  const plainOtp = String(payload.otp || '').trim();
  if (!/^[0-9]{6}$/.test(plainOtp)) {
    throw new ApiError(400, 'Enter a valid 6-digit pickup verification OTP');
  }

  const matches = verifyOtpHash(plainOtp, reqDoc.pickupOtpHash);
  if (!matches) {
    reqDoc.pickupOtpAttempts = Number(reqDoc.pickupOtpAttempts || 0) + 1;
    await reqDoc.save();
    throw new ApiError(400, 'Incorrect handover verification OTP');
  }

  reqDoc.pickupOtpVerifiedAt = new Date();
  reqDoc.statusHistory.push({
    status: reqDoc.deliveryStatus,
    changedBy: actorUser._id,
    role: 'SELLER',
    note: 'Customer handover OTP verified successfully; item collected',
  });
  await reqDoc.save();

  order.status = ORDER_STATUSES.DELIVERED;
  order.tracking = {
    ...(order.tracking?.toObject?.() || order.tracking || {}),
    deliveredAt: new Date(),
  };
  order.statusHistory.push({
    status: ORDER_STATUSES.DELIVERED,
    note: `${reqDoc.deliveryMethod.replace(/_/g, ' ')} OTP verified; item handed over`,
    actorId: actorUser._id,
    updatedAt: new Date(),
  });
  await order.save();

  await Transaction.updateOne(
    { orderId: order._id, type: TRANSACTION_TYPES.ORDER_PAYMENT },
    { $set: { status: TRANSACTION_STATUSES.COMPLETED } }
  );
  await recordAnalyticsEvent({
    sellerId: order.sellerId,
    listingId: order.listingId,
    increments: { revenue: Math.max(0, Number(order.itemPrice || 0) - Number(order.platformFee || 0)) },
  }).catch(() => {});

  await Listing.updateOne(
    {
      _id: order.listingId,
      inventoryQuantity: { $lte: 0 },
      status: { $in: [LISTING_STATUSES.ACTIVE, LISTING_STATUSES.RESERVED] },
    },
    {
      $set: { status: LISTING_STATUSES.SOLD, inventoryStatus: INVENTORY_STATUSES.SOLD, soldAt: new Date() },
    }
  );

  if (order.dealId) {
    await Deal.updateOne(
      { _id: order.dealId },
      {
        $set: {
          status: DEAL_STATUSES.COMPLETED,
          completionStatus: DEAL_COMPLETION_STATUSES.COMPLETED,
          completedAt: new Date(),
        },
        $unset: { activeDealKey: 1 },
      }
    );
  }

  emitToUser(order.buyerId, 'order:updated', { orderId: order._id, status: ORDER_STATUSES.DELIVERED });
  emitToUser(order.sellerId, 'order:updated', { orderId: order._id, status: ORDER_STATUSES.DELIVERED });
  emitToUser(order.buyerId, 'delivery:updated', {
    deliveryRequestId: reqDoc._id.toString(),
    orderId: order._id.toString(),
    otpVerified: true,
  });

  return {
    verified: true,
    order,
    deliveryRequest: sanitizeDeliveryRequestForViewer(reqDoc, actorUser._id, actorUser.role),
  };
}
