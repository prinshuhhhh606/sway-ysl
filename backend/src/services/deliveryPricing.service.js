import { Vehicle, VEHICLE_TYPES } from '../models/Vehicle.js';
import { DeliveryPricing } from '../models/DeliveryPricing.js';
import { ensureDefaultCatalog } from '../config/seedDefaults.js';
import { ApiError } from '../utils/ApiError.js';

export const CITY_CENTER_COORDS = Object.freeze({
  indore: { lat: 22.7196, lng: 75.8577 },
  bhopal: { lat: 23.2599, lng: 77.4126 },
  mumbai: { lat: 19.076, lng: 72.8777 },
  delhi: { lat: 28.6139, lng: 77.209 },
  'new delhi': { lat: 28.6139, lng: 77.209 },
  bengaluru: { lat: 12.9716, lng: 77.5946 },
  bangalore: { lat: 12.9716, lng: 77.5946 },
  pune: { lat: 18.5204, lng: 73.8567 },
  hyderabad: { lat: 17.385, lng: 78.4867 },
  jaipur: { lat: 26.9124, lng: 75.7873 },
  ahmedabad: { lat: 23.0225, lng: 72.5714 },
  chennai: { lat: 13.0827, lng: 80.2707 },
  kolkata: { lat: 22.5726, lng: 88.3639 },
  surat: { lat: 21.1702, lng: 72.8311 },
  lucknow: { lat: 26.8467, lng: 80.9462 },
  chandigarh: { lat: 30.7333, lng: 76.7794 },
});

const CATEGORY_DEFAULT_SPECS = Object.freeze({
  'Mobiles & Tablets': { weightKg: 0.8, lengthCm: 22, widthCm: 14, heightCm: 8 },
  Electronics: { weightKg: 6, lengthCm: 50, widthCm: 35, heightCm: 28 },
  'Computers & Laptops': { weightKg: 4, lengthCm: 44, widthCm: 32, heightCm: 12 },
  Fashion: { weightKg: 2, lengthCm: 38, widthCm: 28, heightCm: 15 },
  'Books & Hobbies': { weightKg: 3, lengthCm: 35, widthCm: 26, heightCm: 16 },
  'Sports Equipment': { weightKg: 14, lengthCm: 100, widthCm: 45, heightCm: 35 },
  'Home Appliances': { weightKg: 42, lengthCm: 75, widthCm: 70, heightCm: 105 },
  Furniture: { weightKg: 85, lengthCm: 175, widthCm: 90, heightCm: 95 },
  Vehicles: { weightKg: 250, lengthCm: 210, widthCm: 95, heightCm: 115 },
});

const HEAVY_TITLE_KEYWORDS = [
  'refrigerator',
  'fridge',
  'washing machine',
  'sofa',
  'wardrobe',
  'almirah',
  'bed',
  'mattress',
  'dining table',
  'cupboard',
  'ac ',
  'air conditioner',
  'treadmill',
];

const MEDIUM_TITLE_KEYWORDS = [
  'microwave',
  'oven',
  'monitor',
  'television',
  'led tv',
  'smart tv',
  'office chair',
  'study table',
  'printer',
  'inverter',
];

// @desc    Compute great-circle Haversine distance in kilometers between two GPS points
// @layer   Pricing Utility
// @access  Internal
// Ye helper pickup aur drop-off GPS coordinates ke beech exact kilometer distance Haversine formula se calculate karta hai.
export function haversineDistanceKm(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.max(0.5, Number((R * c).toFixed(2)));
}

// @desc    Validate or resolve GPS coordinates for pickup/drop-off using explicit coordinates or recognized city center
// @layer   Pricing Helper
// @access  Internal
// Ye helper location ke valid lat/lng coordinates validate karta hai ya known city center fallback deta hai.
export function resolveCoordinates(loc = {}, label = 'Location') {
  const latNum = loc.lat !== undefined && loc.lat !== null && loc.lat !== '' ? Number(loc.lat) : null;
  const lngNum = loc.lng !== undefined && loc.lng !== null && loc.lng !== '' ? Number(loc.lng) : null;

  if (
    latNum !== null &&
    lngNum !== null &&
    Number.isFinite(latNum) &&
    Number.isFinite(lngNum) &&
    latNum >= -90 &&
    latNum <= 90 &&
    lngNum >= -180 &&
    lngNum <= 180 &&
    (latNum !== 0 || lngNum !== 0)
  ) {
    return { lat: latNum, lng: lngNum, inferredFromCity: false };
  }

  const cityKey = String(loc.city || '').trim().toLowerCase();
  const cityCenter = CITY_CENTER_COORDS[cityKey];
  if (cityCenter) {
    return { lat: cityCenter.lat, lng: cityCenter.lng, inferredFromCity: true };
  }

  throw new ApiError(400, `${label} requires valid GPS coordinates or a recognized serviceable city`);
}

// @desc    Resolve listing weight and box dimensions from explicit attributes or category/title defaults (never allowing client shrink)
// @layer   Pricing Helper
// @access  Internal
// Ye helper product ka weightKg aur length/width/height cm dimensions nikalta hai taaki vehicle capacity safe validate ho sake.
export function resolveProductPhysicalSpecs(listing, quantity = 1, declaredSpecs = {}) {
  const effectiveCategory = listing?.category || declaredSpecs?.category || '';
  const catDefaults = CATEGORY_DEFAULT_SPECS[effectiveCategory] || {
    weightKg: 5,
    lengthCm: 40,
    widthCm: 30,
    heightCm: 25,
  };

  let weightKg = Number(listing?.shippingWeightKg || 0);
  let lengthCm = Number(listing?.dimensions?.lengthCm || 0);
  let widthCm = Number(listing?.dimensions?.widthCm || 0);
  let heightCm = Number(listing?.dimensions?.heightCm || 0);

  if (!weightKg || weightKg <= 0) {
    weightKg = catDefaults.weightKg;
  }
  if (!lengthCm || lengthCm <= 0) lengthCm = catDefaults.lengthCm;
  if (!widthCm || widthCm <= 0) widthCm = catDefaults.widthCm;
  if (!heightCm || heightCm <= 0) heightCm = catDefaults.heightCm;

  const titleLower = String(listing?.title || '').toLowerCase();
  const isHeavyKeyword = HEAVY_TITLE_KEYWORDS.some((k) => titleLower.includes(k));
  const isMediumKeyword = MEDIUM_TITLE_KEYWORDS.some((k) => titleLower.includes(k));

  if (isHeavyKeyword && !listing?.shippingWeightKg) {
    weightKg = Math.max(weightKg, 55);
    lengthCm = Math.max(lengthCm, 145);
    widthCm = Math.max(widthCm, 75);
    heightCm = Math.max(heightCm, 100);
  } else if (isMediumKeyword && !listing?.shippingWeightKg) {
    weightKg = Math.max(weightKg, 18);
    lengthCm = Math.max(lengthCm, 75);
    widthCm = Math.max(widthCm, 55);
    heightCm = Math.max(heightCm, 50);
  }

  // Allow caller to declare heavier/larger custom packaging ONLY upward; never below listing/category defaults
  const dWeight = Number(declaredSpecs?.weightKg || 0);
  const dLen = Number(declaredSpecs?.lengthCm || 0);
  const dWid = Number(declaredSpecs?.widthCm || 0);
  const dHei = Number(declaredSpecs?.heightCm || 0);
  if (Number.isFinite(dWeight) && dWeight > 0) weightKg = Math.max(weightKg, dWeight);
  if (Number.isFinite(dLen) && dLen > 0) lengthCm = Math.max(lengthCm, dLen);
  if (Number.isFinite(dWid) && dWid > 0) widthCm = Math.max(widthCm, dWid);
  if (Number.isFinite(dHei) && dHei > 0) heightCm = Math.max(heightCm, dHei);

  const safeQty = Math.max(1, Number(quantity || 1));
  weightKg = Number((weightKg * safeQty).toFixed(2));
  if (safeQty > 1) {
    heightCm = Math.round(heightCm * safeQty);
  }

  return {
    weightKg,
    lengthCm,
    widthCm,
    heightCm,
    category: effectiveCategory,
    isHeavyKeyword,
    isMediumKeyword,
  };
}

// @desc    Normalize city name for case-insensitive zone matching (handling Bengaluru/Bangalore & Delhi aliases)
// @layer   Pricing Helper
// @access  Internal
// Ye helper shehar ka naam normalize karta hai serviceability aur vehicle city support match karne ke liye.
export function normalizeCityName(city = '') {
  const clean = String(city || '').trim().toLowerCase();
  if (clean === 'bangalore') return 'bengaluru';
  if (clean === 'new delhi') return 'delhi';
  return clean;
}

// @desc    Fetch global DeliveryPricing settings and active vehicle catalog, lazily seeding defaults
// @layer   Pricing Service
// @access  Public / Admin
// Ye function deliveryPricing service ke 'getDeliveryConfiguration' operation se related hai — vehicles catalog aur global pricing rules DB se laata hai.
export async function getDeliveryConfiguration({ includeInactiveVehicles = false } = {}) {
  await ensureDefaultCatalog();
  const [pricingConfig, vehicles] = await Promise.all([
    DeliveryPricing.findOne({ key: 'GLOBAL' }),
    Vehicle.find(includeInactiveVehicles ? {} : { isActive: true }).sort({ sortOrder: 1 }),
  ]);
  return {
    pricingConfig: pricingConfig || (await DeliveryPricing.create({ key: 'GLOBAL' })),
    vehicles,
  };
}

// @desc    Check whether pickup and drop-off cities/pincodes/distance satisfy global serviceable delivery zone rules
// @layer   Pricing Helper
// @access  Internal
// Ye helper verify karta hai ki pickup aur drop-off dono serviceable zone aur max distance limit ke andar hain.
export function checkServiceability({ pricingConfig, pickupCity, dropoffCity, pickupPincode, dropoffPincode, distanceKm }) {
  const allowedCities = (pricingConfig?.serviceableCities || []).map(normalizeCityName).filter(Boolean);
  if (allowedCities.length > 0) {
    if (!allowedCities.includes(normalizeCityName(pickupCity))) {
      return { serviceable: false, reason: `Pickup city "${pickupCity}" is outside supported SWAYYSL delivery zones` };
    }
    if (!allowedCities.includes(normalizeCityName(dropoffCity))) {
      return { serviceable: false, reason: `Drop-off city "${dropoffCity}" is outside supported SWAYYSL delivery zones` };
    }
  }

  const allowedPins = (pricingConfig?.serviceablePincodes || []).map((p) => String(p).trim()).filter(Boolean);
  if (allowedPins.length > 0 && pricingConfig?.enforceServiceableZones !== false) {
    if (!pickupPincode || !allowedPins.includes(String(pickupPincode).trim())) {
      return { serviceable: false, reason: `Pickup PIN ${pickupPincode || '(missing)'} is not serviceable` };
    }
    if (!dropoffPincode || !allowedPins.includes(String(dropoffPincode).trim())) {
      return { serviceable: false, reason: `Drop-off PIN ${dropoffPincode || '(missing)'} is not serviceable` };
    }
  }

  const maxDist = Number(pricingConfig?.maxServiceDistanceKm || 150);
  if (distanceKm > maxDist) {
    return {
      serviceable: false,
      reason: `Delivery distance (${distanceKm} km) exceeds maximum supported service radius (${maxDist} km)`,
    };
  }

  return { serviceable: true, reason: '' };
}

// @desc    Validate vehicle eligibility against product weight, dimensions, category, distance, and location support
// @layer   Pricing Helper
// @access  Internal
// Ye helper check karta hai ki selected vehicle listing ke weight, dimensions, category aur city support ke hisaab se safe hai ya nahi.
export function evaluateVehicleEligibility(vehicle, listing, physicalSpecs, distanceKm, pickupCity, dropoffCity) {
  if (!vehicle.isActive) {
    return { eligible: false, reason: `${vehicle.name} is currently disabled` };
  }

  const eligibleCats = (vehicle.eligibleCategories || []).map((c) => c.toLowerCase()).filter(Boolean);
  if (eligibleCats.length > 0 && !eligibleCats.includes(String(listing?.category || '').toLowerCase())) {
    return { eligible: false, reason: `${vehicle.name} is restricted to ${vehicle.eligibleCategories.join(', ')}` };
  }

  const restricted = (vehicle.restrictedCategories || []).map((c) => c.toLowerCase());
  if (restricted.includes(String(listing?.category || '').toLowerCase())) {
    return { eligible: false, reason: `${vehicle.name} does not support ${listing.category} items` };
  }

  if (
    [VEHICLE_TYPES.BICYCLE, VEHICLE_TYPES.BIKE, VEHICLE_TYPES.SCOOTER, VEHICLE_TYPES.TWO_WHEELER].includes(vehicle.type) &&
    (physicalSpecs.isHeavyKeyword || listing?.category === 'Home Appliances' || listing?.category === 'Furniture')
  ) {
    return { eligible: false, reason: 'Heavy or oversized appliance/furniture requires E-Rickshaw or Mini Truck transport' };
  }

  if (physicalSpecs.weightKg > vehicle.maxWeightKg) {
    return {
      eligible: false,
      reason: `Product weight (${physicalSpecs.weightKg} kg) exceeds ${vehicle.name} capacity (${vehicle.maxWeightKg} kg)`,
    };
  }

  const sortedItemDims = [physicalSpecs.lengthCm, physicalSpecs.widthCm, physicalSpecs.heightCm].sort((a, b) => b - a);
  const sortedMaxDims = [
    vehicle.maxDimensionsCm?.length || 0,
    vehicle.maxDimensionsCm?.width || 0,
    vehicle.maxDimensionsCm?.height || 0,
  ].sort((a, b) => b - a);

  if (
    sortedItemDims[0] > sortedMaxDims[0] ||
    sortedItemDims[1] > sortedMaxDims[1] ||
    sortedItemDims[2] > sortedMaxDims[2]
  ) {
    return {
      eligible: false,
      reason: `Product dimensions (${sortedItemDims.join('x')} cm) exceed ${vehicle.name} bay (${sortedMaxDims.join('x')} cm)`,
    };
  }

  if (vehicle.maxDistanceKm && distanceKm > vehicle.maxDistanceKm) {
    return {
      eligible: false,
      reason: `Distance (${distanceKm} km) exceeds ${vehicle.name} route range (${vehicle.maxDistanceKm} km)`,
    };
  }

  const supportedCities = (vehicle.supportedCities || []).map(normalizeCityName).filter(Boolean);
  if (supportedCities.length > 0) {
    if (!supportedCities.includes(normalizeCityName(pickupCity)) || !supportedCities.includes(normalizeCityName(dropoffCity))) {
      return {
        eligible: false,
        reason: `${vehicle.name} is only available in supported metro hubs (${vehicle.supportedCities.slice(0, 4).join(', ')})`,
      };
    }
  }

  return { eligible: true, reason: '' };
}

// @desc    Compute server-authoritative itemized delivery quotations for all vehicle options
// @layer   Pricing Service
// @access  Private (Buyer)
// Ye function deliveryPricing service ke 'buildDeliveryQuotations' operation se related hai — server-side Haversine distance, capacity checks aur configurable rate cards se quotation array generate karta hai.
export async function buildDeliveryQuotations({
  listing,
  productAmount,
  quantity = 1,
  declaredSpecs = {},
  pickup = {},
  dropoff = {},
  waitingMinutes = 0,
  deliverySpeed = 'STANDARD',
}) {
  const { pricingConfig, vehicles } = await getDeliveryConfiguration();

  const resolvedPickupCoords = resolveCoordinates(
    {
      lat: listing?.location?.lat ?? pickup.lat,
      lng: listing?.location?.lng ?? pickup.lng,
      city: listing?.location?.city || pickup.city,
    },
    'Pickup location'
  );
  const resolvedDropoffCoords = resolveCoordinates(
    {
      lat: dropoff.lat,
      lng: dropoff.lng,
      city: dropoff.city,
    },
    'Drop-off location'
  );

  const pickupCity = String(listing?.location?.city || pickup.city || '').trim();
  const dropoffCity = String(dropoff.city || '').trim();
  const pickupPincode = String(listing?.location?.pincode || pickup.pincode || '').trim();
  const dropoffPincode = String(dropoff.pincode || '').trim();

  const distanceKm = haversineDistanceKm(
    resolvedPickupCoords.lat,
    resolvedPickupCoords.lng,
    resolvedDropoffCoords.lat,
    resolvedDropoffCoords.lng
  );

  const serviceCheck = checkServiceability({
    pricingConfig,
    pickupCity,
    dropoffCity,
    pickupPincode,
    dropoffPincode,
    distanceKm,
  });

  const physicalSpecs = resolveProductPhysicalSpecs(listing, quantity, declaredSpecs);
  const effectiveListing = listing || { category: physicalSpecs.category || '', title: '' };
  const waitMins = Math.max(0, Math.min(180, Number(waitingMinutes) || 0));

  const quotes = vehicles.map((v) => {
    const eligibility = serviceCheck.serviceable
      ? evaluateVehicleEligibility(v, effectiveListing, physicalSpecs, distanceKm, pickupCity, dropoffCity)
      : { eligible: false, reason: serviceCheck.reason };

    const speedMode = String(deliverySpeed || 'STANDARD').toUpperCase() === 'EXPRESS' ? 'EXPRESS' : 'STANDARD';
    const expressMultiplier = speedMode === 'EXPRESS' ? 1.35 : 1;
    const baseFare = Math.round(Number(v.baseFare || 0) * expressMultiplier);
    const distanceCharge = Math.round(distanceKm * Number(v.perKmRate || 0) * expressMultiplier);
    const handlingCharge = Math.round(Number(v.handlingCharge || 0));
    const expressSurcharge = speedMode === 'EXPRESS' ? Math.round((Number(v.baseFare || 0) + distanceKm * Number(v.perKmRate || 0)) * 0.35) : 0;
    const waitingCharge = Math.round(waitMins * Number(v.waitingChargePerMin || 0));
    const subtotal = baseFare + distanceCharge + handlingCharge + waitingCharge;
    const taxRate = Number(v.taxRate ?? pricingConfig.taxRate ?? 0.05);
    const taxAmount = Math.round(subtotal * taxRate);
    const deliveryTotal = subtotal + taxAmount;
    const rawEtaMinutes = Math.max(
      Number(v.baseEtaMins || 15),
      Math.round(Number(v.baseEtaMins || 15) + (distanceKm / Math.max(10, Number(v.avgSpeedKmH || 25))) * 60)
    );
    const estimatedMinutes =
      speedMode === 'EXPRESS' ? Math.max(12, Math.round(rawEtaMinutes * 0.7)) : rawEtaMinutes;

    return {
      vehicleType: v.type,
      name: v.name,
      tagline: v.tagline,
      description: v.description,
      imageUrl: v.imageUrl,
      isPrimaryVehicle: v.isPrimaryVehicle !== false,
      maxWeightKg: v.maxWeightKg,
      maxDimensionsCm: v.maxDimensionsCm,
      deliverySpeed: speedMode,
      eligible: eligibility.eligible,
      ineligibleReason: eligibility.reason,
      distanceKm,
      estimatedMinutes,
      baseFare,
      perKmRate: v.perKmRate,
      distanceCharge,
      handlingCharge,
      expressSurcharge,
      waitingCharge,
      taxRate,
      taxAmount,
      deliveryTotal,
      productAmount: Math.round(Number(productAmount || 0)),
      grandTotal: Math.round(Number(productAmount || 0)) + deliveryTotal,
    };
  });

  return {
    serviceable: serviceCheck.serviceable,
    serviceabilityError: serviceCheck.reason,
    distanceKm,
    physicalSpecs,
    pricingConfig: {
      taxRate: pricingConfig.taxRate,
      maxServiceDistanceKm: pricingConfig.maxServiceDistanceKm,
      allowCodDelivery: Boolean(pricingConfig.allowCodDelivery),
      riderAssignmentTimeoutSeconds: pricingConfig.riderAssignmentTimeoutSeconds,
    },
    pickup: {
      ...pickup,
      city: pickupCity,
      pincode: pickupPincode,
      lat: resolvedPickupCoords.lat,
      lng: resolvedPickupCoords.lng,
    },
    dropoff: {
      ...dropoff,
      city: dropoffCity,
      pincode: dropoffPincode,
      lat: resolvedDropoffCoords.lat,
      lng: resolvedDropoffCoords.lng,
    },
    eligibleVehicles: quotes.filter((q) => q.eligible),
    quotes,
  };
}
