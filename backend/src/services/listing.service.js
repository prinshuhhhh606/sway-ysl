import crypto from 'node:crypto';
import mongoose from 'mongoose';
import {
  INVENTORY_STATUSES,
  LISTING_CONDITIONS,
  LISTING_STATUSES,
  Listing,
} from '../models/Listing.js';
import { Category } from '../models/Category.js';
import { ListingTemplate } from '../models/ListingTemplate.js';
import { ListingVersion } from '../models/ListingVersion.js';
import { PlatformConfig } from '../models/PlatformConfig.js';
import { SellerCampaign } from '../models/SellerCampaign.js';
import { SellerStore } from '../models/SellerStore.js';
import { NOTIFICATION_TYPES } from '../models/Notification.js';
import { JOB_TYPES } from '../models/ScheduledJob.js';
import { ApiError } from '../utils/ApiError.js';
import { env } from '../config/env.js';
import { ensureDefaultCatalog } from '../config/seedDefaults.js';
import { ensureSellerProfileForUser } from './seller.service.js';
import { createNotification } from './notification.service.js';
import { recordAuditLog } from './audit.service.js';
import { cancelEntityJobs, enqueueScheduledJob } from './jobQueue.service.js';
import { recordAnalyticsEvent } from './analyticsRecorder.service.js';
import {
  evaluateSavedSearchesForListing,
  getExcludedPublicSellerIds,
  haversineDistanceKm,
  notifyPriceDropForListing,
  recordUserSearch,
  recordViewedListing,
} from './discovery.service.js';
import { emitAdminEvent } from '../socket/index.js';
import { buildExportSpreadsheet, parseUploadedSpreadsheet } from '../utils/spreadsheet.js';

const LISTING_DURATION_DAYS = 30;

function todayKey() {
  return new Date().toISOString().slice(0, 10);
}

function normalizeImages(images = []) {
  if (!images.length) return [];
  const hasCover = images.some((img) => img.isCover);
  return images.map((img, index) => ({
    url: img.url,
    filename: img.filename || '',
    isCover: hasCover ? Boolean(img.isCover) : index === 0,
    order: index,
  }));
}

function computeDuplicateHash({ sellerId, title = '', category = '', city = '' }) {
  const norm = `${sellerId}:${title.trim().toLowerCase().replace(/\s+/g, ' ')}:${category
    .trim()
    .toLowerCase()}:${city.trim().toLowerCase()}`;
  return crypto.createHash('sha256').update(norm).digest('hex').slice(0, 20);
}

async function checkProhibitedKeywords({ title = '', description = '', tags = [] }) {
  const config = await PlatformConfig.findOne({ key: 'GLOBAL' });
  const keywords = config?.prohibitedKeywords || [];
  const haystack = `${title} ${description} ${(tags || []).join(' ')}`.toLowerCase();
  const matched = keywords.filter((kw) => kw && haystack.includes(kw.toLowerCase()));
  return matched;
}

export function computeListingQuality(listing) {
  const suggestions = [];
  let filled = 0;
  const totalChecks = 10;

  if ((listing.title || '').trim().length >= 12) filled += 1;
  else suggestions.push('Make title descriptive (12+ chars with brand, model & key spec).');

  if ((listing.description || '').trim().length >= 60) filled += 1;
  else suggestions.push('Expand description to 60+ chars with condition history and accessories.');

  if ((listing.images || []).length >= 3) filled += 1;
  else suggestions.push('Add at least 3 clear photos from multiple angles.');

  if ((listing.brand || '').trim()) filled += 1;
  else suggestions.push('Add product brand for better buyer search filtering.');

  if ((listing.model || '').trim()) filled += 1;
  else suggestions.push('Include exact model name or variant.');

  if (listing.price > 0) filled += 1;
  else suggestions.push('Set a clear realistic selling price.');

  if (listing.location?.city && listing.location?.pincode) filled += 1;
  else suggestions.push('Include complete city and 6-digit PIN code.');

  if (listing.specifications && Object.keys(listing.specifications).length > 0) filled += 1;
  else suggestions.push('Fill category specifications (RAM, year, material, etc.).');

  if ((listing.seoTitle || '').trim() || (listing.tags || []).length >= 2) filled += 1;
  else suggestions.push('Add SEO title or at least 2 search tags.');

  if ((listing.sku || '').trim() || (listing.ageOfProduct || '').trim()) filled += 1;
  else suggestions.push('Add product age or SKU for buyer & inventory clarity.');

  const completenessPercent = Math.round((filled / totalChecks) * 100);
  // Weighted quality score rewards photos, specs & description depth
  let qualityScore = completenessPercent;
  if ((listing.images || []).length >= 5) qualityScore = Math.min(100, qualityScore + 5);
  if (listing.originalPrice && listing.originalPrice > listing.price) {
    qualityScore = Math.min(100, qualityScore + 3);
  }

  return {
    qualityScore: Math.max(0, Math.min(100, qualityScore)),
    completenessPercent,
    seoSuggestions: suggestions,
  };
}

async function createVersionSnapshot(listing, actorId, summary = 'Snapshot saved') {
  const latest = await ListingVersion.findOne({ listingId: listing._id })
    .sort({ versionNumber: -1 })
    .select('versionNumber');
  const nextVer = (latest?.versionNumber || 0) + 1;

  await ListingVersion.create({
    listingId: listing._id,
    sellerId: listing.sellerId,
    versionNumber: nextVer,
    changedBy: actorId,
    changeSummary: summary,
    snapshot: {
      title: listing.title,
      brand: listing.brand,
      model: listing.model,
      category: listing.category,
      subcategory: listing.subcategory,
      description: listing.description,
      condition: listing.condition,
      ageOfProduct: listing.ageOfProduct,
      warrantyAvailable: listing.warrantyAvailable,
      price: listing.price,
      originalPrice: listing.originalPrice,
      priceType: listing.priceType,
      checkoutEnabled: listing.checkoutEnabled,
      sku: listing.sku,
      inventoryQuantity: listing.inventoryQuantity,
      branchName: listing.branchName,
      seoTitle: listing.seoTitle,
      seoDescription: listing.seoDescription,
      tags: listing.tags,
      specifications: listing.specifications,
      location: listing.location,
      images: listing.images,
    },
  });
}

async function syncInventoryStatusAndAlerts(listing) {
  const qty = Math.max(0, Number(listing.inventoryQuantity ?? 1));
  const reserved = Math.max(0, Number(listing.reservedQuantity ?? 0));
  if (listing.status === LISTING_STATUSES.SOLD) {
    listing.inventoryStatus = INVENTORY_STATUSES.SOLD;
  } else if (qty <= 0) {
    listing.inventoryStatus = INVENTORY_STATUSES.OUT_OF_STOCK;
  } else if (reserved >= qty) {
    listing.inventoryStatus = INVENTORY_STATUSES.RESERVED;
  } else if (listing.inventoryStatus !== INVENTORY_STATUSES.RESERVED) {
    listing.inventoryStatus = INVENTORY_STATUSES.AVAILABLE;
  }

  if (
    listing.status === LISTING_STATUSES.ACTIVE &&
    qty <= (listing.lowInventoryThreshold ?? 1)
  ) {
    await createNotification({
      userId: listing.sellerId,
      type: NOTIFICATION_TYPES.LOW_INVENTORY,
      title: 'Low inventory alert',
      body: `"${listing.title}" (${listing.sku || 'No SKU'}) has only ${qty} unit(s) left.`,
      link: '/seller/listings',
      metadata: { listingId: listing._id, inventoryQuantity: qty },
    });
  }
}

async function scheduleLifecycleJobs(listing) {
  if (listing.scheduledPublishAt && new Date(listing.scheduledPublishAt) > new Date()) {
    await enqueueScheduledJob({
      jobType: JOB_TYPES.PUBLISH_LISTING,
      entityType: 'Listing',
      entityId: listing._id,
      runAt: listing.scheduledPublishAt,
    });
  }

  if (listing.status === LISTING_STATUSES.ACTIVE && listing.expiresAt) {
    const reminderDate = new Date(
      new Date(listing.expiresAt).getTime() - 3 * 24 * 60 * 60 * 1000
    );
    if (reminderDate > new Date()) {
      await enqueueScheduledJob({
        jobType: JOB_TYPES.EXPIRY_REMINDER,
        entityType: 'Listing',
        entityId: listing._id,
        runAt: reminderDate,
      });
    }
    await enqueueScheduledJob({
      jobType: JOB_TYPES.EXPIRE_LISTING,
      entityType: 'Listing',
      entityId: listing._id,
      runAt: listing.expiresAt,
    });
  }
}

export async function listCategories() {
  await ensureDefaultCatalog();
  return Category.find({ isActive: true }).sort({ sortOrder: 1 });
}

export async function createListing(actorUser, payload, sellerTenantId = null) {
  await ensureDefaultCatalog();
  const ownerId = sellerTenantId || actorUser._id;
  const seller = await ensureSellerProfileForUser(
    ownerId.toString() === actorUser._id.toString() ? actorUser : { _id: ownerId, name: actorUser.name }
  );

  const prohibitedFlags = await checkProhibitedKeywords(payload);
  if (prohibitedFlags.length > 0 && payload.action !== 'DRAFT') {
    throw new ApiError(
      400,
      `Listing contains prohibited item terms: ${prohibitedFlags.join(', ')}`
    );
  }

  const scheduledDate = payload.scheduledPublishAt
    ? new Date(payload.scheduledPublishAt)
    : null;
  const isFutureSchedule = Boolean(
    scheduledDate && !Number.isNaN(scheduledDate.getTime()) && scheduledDate > new Date()
  );

  const isPublish = payload.action === 'PUBLISH' && !isFutureSchedule;
  const initialStatus = !isPublish
    ? LISTING_STATUSES.DRAFT
    : env.autoApproveListings
      ? LISTING_STATUSES.ACTIVE
      : LISTING_STATUSES.PENDING_APPROVAL;

  const now = new Date();
  const expiresAt = isPublish
    ? new Date(now.getTime() + LISTING_DURATION_DAYS * 24 * 60 * 60 * 1000)
    : null;

  const quality = computeListingQuality(payload);
  const duplicateHash = computeDuplicateHash({
    sellerId: ownerId,
    title: payload.title,
    category: payload.category,
    city: payload.location?.city,
  });

  const listing = await Listing.create({
    sellerId: ownerId,
    sellerProfileId: seller._id,
    title: payload.title,
    brand: payload.brand || '',
    model: payload.model || '',
    category: payload.category,
    subcategory: payload.subcategory || '',
    description: payload.description,
    condition: payload.condition,
    ageOfProduct: payload.ageOfProduct || '',
    warrantyAvailable: Boolean(payload.warrantyAvailable),
    price: payload.price,
    originalPrice: payload.originalPrice ?? null,
    negotiable: payload.priceType === 'Negotiable' || Boolean(payload.negotiable),
    priceType: payload.priceType || (payload.negotiable ? 'Negotiable' : 'Fixed'),
    checkoutEnabled: payload.checkoutEnabled ?? true,
    images: normalizeImages(payload.images),
    videoUrl: payload.videoUrl || '',
    location: payload.location,
    specifications: payload.specifications || {},
    sku: payload.sku || '',
    inventoryQuantity: payload.inventoryQuantity ?? 1,
    lowInventoryThreshold: payload.lowInventoryThreshold ?? 1,
    branchName: payload.branchName || 'Main Store',
    scheduledPublishAt: isFutureSchedule ? scheduledDate : null,
    seoTitle: payload.seoTitle || payload.title.slice(0, 140),
    seoDescription: payload.seoDescription || payload.description.slice(0, 200),
    tags: payload.tags || [],
    qualityScore: quality.qualityScore,
    completenessPercent: quality.completenessPercent,
    seoSuggestions: quality.seoSuggestions,
    duplicateHash,
    prohibitedFlags,
    status: initialStatus,
    publishedAt: initialStatus === LISTING_STATUSES.ACTIVE ? now : null,
    expiresAt,
  });

  await syncInventoryStatusAndAlerts(listing);
  await listing.save();
  await createVersionSnapshot(listing, actorUser._id, 'Initial version created');
  await scheduleLifecycleJobs(listing);

  if (initialStatus === LISTING_STATUSES.ACTIVE) {
    await createNotification({
      userId: ownerId,
      type: NOTIFICATION_TYPES.LISTING_APPROVED,
      title: 'Listing published live',
      body: `"${listing.title}" is now live on SWAYYSL marketplace.`,
      link: '/seller/listings',
      metadata: { listingId: listing._id },
    });
    await evaluateSavedSearchesForListing(listing);
  } else if (initialStatus === LISTING_STATUSES.PENDING_APPROVAL) {
    emitAdminEvent('NEW_PRODUCT_SUBMISSION', { listingId: listing._id, title: listing.title });
  }

  return listing;
}

export async function saveAutoDraft(actorUser, sellerTenantId, listingId, payload) {
  const ownerId = sellerTenantId || actorUser._id;
  if (listingId) {
    const existing = await assertListingOwner(listingId, ownerId);
    const quality = computeListingQuality({ ...existing.toObject(), ...payload });
    Object.assign(existing, {
      ...(payload.title ? { title: payload.title } : {}),
      ...(payload.brand !== undefined ? { brand: payload.brand } : {}),
      ...(payload.model !== undefined ? { model: payload.model } : {}),
      ...(payload.category ? { category: payload.category } : {}),
      ...(payload.subcategory !== undefined ? { subcategory: payload.subcategory } : {}),
      ...(payload.description ? { description: payload.description } : {}),
      ...(payload.condition ? { condition: payload.condition } : {}),
      ...(payload.price !== undefined ? { price: payload.price } : {}),
      ...(payload.sku !== undefined ? { sku: payload.sku } : {}),
      ...(payload.inventoryQuantity !== undefined
        ? { inventoryQuantity: payload.inventoryQuantity }
        : {}),
      ...(payload.images !== undefined ? { images: normalizeImages(payload.images) } : {}),
      ...(payload.specifications !== undefined
        ? { specifications: payload.specifications }
        : {}),
      ...(payload.location
        ? { location: { ...existing.location, ...payload.location } }
        : {}),
      lastAutoSavedAt: new Date(),
      qualityScore: quality.qualityScore,
      completenessPercent: quality.completenessPercent,
      seoSuggestions: quality.seoSuggestions,
    });
    await existing.save({ validateBeforeSave: false });
    return existing;
  }

  const seller = await ensureSellerProfileForUser(
    ownerId.toString() === actorUser._id.toString()
      ? actorUser
      : { _id: ownerId, name: actorUser.name }
  );
  const quality = computeListingQuality(payload);
  const draft = await Listing.create({
    sellerId: ownerId,
    sellerProfileId: seller._id,
    title: payload.title || 'Untitled Draft',
    brand: payload.brand || '',
    model: payload.model || '',
    category: payload.category || 'Electronics',
    subcategory: payload.subcategory || '',
    description:
      payload.description || 'Draft saved automatically while composing listing.',
    condition: payload.condition || 'Good',
    price: Number(payload.price) || 0,
    priceType: payload.priceType || 'Fixed',
    images: normalizeImages(payload.images || []),
    location: payload.location || {
      state: seller.state || 'Madhya Pradesh',
      city: seller.city || 'Indore',
      area: '',
      pincode: seller.pincode || '452001',
    },
    specifications: payload.specifications || {},
    sku: payload.sku || '',
    inventoryQuantity: payload.inventoryQuantity ?? 1,
    qualityScore: quality.qualityScore,
    completenessPercent: quality.completenessPercent,
    seoSuggestions: quality.seoSuggestions,
    lastAutoSavedAt: new Date(),
    status: LISTING_STATUSES.DRAFT,
  });
  return draft;
}

export async function getSellerListings(userId, query = {}) {
  const { status, category, branchName, q, sort = 'newest', page = 1, limit = 24 } = query;

  const baseFilter = { sellerId: userId };
  const filter = { ...baseFilter };

  if (status && status !== 'ALL' && Object.values(LISTING_STATUSES).includes(status)) {
    filter.status = status;
  }
  if (category && category !== 'ALL') {
    filter.category = category;
  }
  if (branchName && branchName !== 'ALL') {
    filter.branchName = branchName;
  }
  if (q && q.trim()) {
    const safeRegex = new RegExp(q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [
      { title: safeRegex },
      { brand: safeRegex },
      { model: safeRegex },
      { sku: safeRegex },
      { category: safeRegex },
      { 'location.city': safeRegex },
    ];
  }

  const sortMap = {
    newest: { createdAt: -1 },
    oldest: { createdAt: 1 },
    price_asc: { price: 1 },
    price_desc: { price: -1 },
    quality_desc: { qualityScore: -1 },
  };
  const sortOrder = sortMap[sort] || sortMap.newest;

  const pageNum = Math.max(1, Number(page) || 1);
  const limitNum = Math.min(100, Math.max(1, Number(limit) || 24));

  const [items, total, groupedCounts] = await Promise.all([
    Listing.find(filter)
      .sort(sortOrder)
      .skip((pageNum - 1) * limitNum)
      .limit(limitNum),
    Listing.countDocuments(filter),
    Listing.aggregate([
      { $match: { sellerId: new mongoose.Types.ObjectId(userId) } },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]),
  ]);

  const counts = {
    ALL: 0,
    ACTIVE: 0,
    PENDING_APPROVAL: 0,
    REJECTED: 0,
    DRAFT: 0,
    SOLD: 0,
    EXPIRED: 0,
    INACTIVE: 0,
  };
  for (const row of groupedCounts) {
    counts[row._id] = row.count;
    counts.ALL += row.count;
  }

  return {
    items,
    counts,
    pagination: {
      page: pageNum,
      limit: limitNum,
      total,
      pages: Math.ceil(total / limitNum) || 1,
    },
  };
}

export async function getPublicListings(query = {}, viewer = null) {
  const {
    q,
    category,
    city,
    state,
    pincode,
    condition,
    minPrice,
    maxPrice,
    lat,
    lng,
    radiusKm,
    includeSold,
    sort = 'featured',
    page = 1,
    limit = 24,
  } = query;

  const excludedSellerIds = await getExcludedPublicSellerIds();
  const now = new Date();
  const activeNotExpired = { $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }] };
  const filter =
    includeSold === 'true'
      ? {
          ...(excludedSellerIds.length ? { sellerId: { $nin: excludedSellerIds } } : {}),
          $or: [
            { status: LISTING_STATUSES.ACTIVE, ...activeNotExpired },
            { status: LISTING_STATUSES.SOLD },
          ],
        }
      : {
          status: LISTING_STATUSES.ACTIVE,
          ...(excludedSellerIds.length ? { sellerId: { $nin: excludedSellerIds } } : {}),
          ...activeNotExpired,
        };

  if (category && category !== 'ALL') {
    filter.category = category;
  }
  if (city && city.trim()) {
    filter['location.city'] = new RegExp(city.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  }
  if (state && state.trim()) {
    filter['location.state'] = new RegExp(state.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  }
  if (pincode && pincode.trim()) {
    filter['location.pincode'] = pincode.trim();
  }
  if (condition && condition !== 'ALL') {
    filter.condition = condition;
  }
  if (minPrice !== undefined || maxPrice !== undefined) {
    filter.price = {};
    if (minPrice !== undefined && minPrice !== '') filter.price.$gte = Number(minPrice);
    if (maxPrice !== undefined && maxPrice !== '') filter.price.$lte = Number(maxPrice);
  }
  const refLat = Number(lat);
  const refLng = Number(lng);
  const radius = Number(radiusKm);
  if (
    Number.isFinite(refLat) &&
    Number.isFinite(refLng) &&
    refLat !== 0 &&
    refLng !== 0 &&
    Number.isFinite(radius) &&
    radius > 0
  ) {
    filter.geo = {
      $geoWithin: {
        $centerSphere: [[refLng, refLat], Math.min(500, Math.max(1, radius)) / 6378.1],
      },
    };
  }
  if (q && q.trim()) {
    const safeRegex = new RegExp(q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [
      { title: safeRegex },
      { brand: safeRegex },
      { model: safeRegex },
      { category: safeRegex },
      { subcategory: safeRegex },
      { description: safeRegex },
      { tags: safeRegex },
      { 'location.city': safeRegex },
      { 'location.state': safeRegex },
      { 'location.pincode': safeRegex },
    ];
  }

  if (viewer?._id && (q || category || city)) {
    await recordUserSearch(viewer._id, { query: q || '', category: category || '', city: city || '' });
  }

  const sortMap = {
    featured: { 'activePromotion.boostScore': -1, createdAt: -1 },
    newest: { createdAt: -1 },
    price_asc: { price: 1 },
    price_desc: { price: -1 },
    popular: { viewsCount: -1, favouritesCount: -1 },
  };
  const sortOrder = sortMap[sort] || sortMap.featured;
  const pageNum = Math.max(1, Number(page) || 1);
  const limitNum = Math.min(50, Math.max(1, Number(limit) || 24));

  const [rawItems, total] = await Promise.all([
    Listing.find(filter)
      .sort(sortOrder)
      .skip((pageNum - 1) * limitNum)
      .limit(limitNum)
      .populate('sellerId', 'name profileImage location.city')
      .populate(
        'sellerProfileId',
        'displayName ratingAverage ratingCount city state emailVerified kycStatus isVerifiedSeller businessVerified'
      )
      .lean(),
    Listing.countDocuments(filter),
  ]);

  const items = rawItems.map((obj) => {
    if (
      Number.isFinite(refLat) &&
      Number.isFinite(refLng) &&
      refLat !== 0 &&
      refLng !== 0 &&
      obj.geo?.coordinates?.length === 2
    ) {
      obj.distanceKm = haversineDistanceKm(
        refLat,
        refLng,
        obj.geo.coordinates[1],
        obj.geo.coordinates[0]
      );
    }
    return obj;
  });

  return {
    items,
    pagination: {
      page: pageNum,
      limit: limitNum,
      total,
      pages: Math.ceil(total / limitNum) || 1,
    },
  };
}

export async function getListingById(listingId, viewer = null, viewerMeta = {}) {
  const listing = await Listing.findById(listingId)
    .select('+viewerFingerprints')
    .populate('sellerId', 'name profileImage location.city createdAt')
    .populate(
      'sellerProfileId',
      'displayName businessName about profileImage city state memberSince ratingAverage ratingCount emailVerified phoneVerified kycStatus isVerifiedSeller businessVerified privacySettings phone'
    );

  if (!listing) {
    throw new ApiError(404, 'Listing not found');
  }

  const sellerIdStr = listing.sellerId?._id?.toString() || listing.sellerId?.toString();
  const isOwner = Boolean(viewer && sellerIdStr === viewer._id.toString());
  const isPrivileged = Boolean(viewer && ['ADMIN', 'SUPER_ADMIN'].includes(viewer.role));

  if (
    !isOwner &&
    !isPrivileged &&
    (
      ![LISTING_STATUSES.ACTIVE, LISTING_STATUSES.SOLD].includes(listing.status) ||
      (listing.status === LISTING_STATUSES.ACTIVE && listing.expiresAt && listing.expiresAt <= new Date())
    )
  ) {
    throw new ApiError(404, 'Listing is not publicly available');
  }

  if (!isOwner && !isPrivileged) {
    const excludedIds = await getExcludedPublicSellerIds();
    if (excludedIds.some((id) => id.toString() === sellerIdStr)) {
      throw new ApiError(404, 'Listing is not publicly available');
    }
  }

  // Track views & unique views for public views by non-owners
  if (!isOwner && listing.status === LISTING_STATUSES.ACTIVE) {
    const rawKey = viewer?._id
      ? `u:${viewer._id.toString()}`
      : `anon:${viewerMeta.ip || '0.0.0.0'}:${viewerMeta.userAgent || ''}`;
    const fingerprint = crypto.createHash('sha256').update(rawKey).digest('hex').slice(0, 24);
    const isUnique = !(listing.viewerFingerprints || []).includes(fingerprint);

    listing.viewsCount = (listing.viewsCount || 0) + 1;
    listing.impressionsCount = (listing.impressionsCount || 0) + 1;
    if (isUnique) {
      listing.uniqueViewsCount = (listing.uniqueViewsCount || 0) + 1;
      listing.viewerFingerprints.push(fingerprint);
    }

    const today = todayKey();
    const existingStat = listing.dailyStats.find((s) => s.date === today);
    if (existingStat) {
      existingStat.views += 1;
      if (isUnique) existingStat.uniqueViews += 1;
    } else {
      listing.dailyStats.push({
        date: today,
        views: 1,
        uniqueViews: isUnique ? 1 : 0,
        enquiries: 0,
      });
    }
    await listing.save({ validateBeforeSave: false });
    await recordAnalyticsEvent({
      sellerId: sellerIdStr,
      listingId: listing._id,
      increments: {
        views: 1,
        impressions: 1,
        uniqueViews: isUnique ? 1 : 0,
      },
    });
  }

  const obj = listing.toObject();
  delete obj.viewerFingerprints;

  // Enforce seller privacy controls — never expose phone unless seller enabled showPhoneToBuyers
  if (!isOwner && !isPrivileged && obj.sellerProfileId) {
    const showPhone = Boolean(obj.sellerProfileId.privacySettings?.showPhoneToBuyers);
    if (!showPhone) {
      delete obj.sellerProfileId.phone;
    }
  }

  const isFavourited = Boolean(
    viewer && (listing.favouritedBy || []).some((id) => id.toString() === viewer._id.toString())
  );

  const storeDoc = await SellerStore.findOne({ userId: sellerIdStr, isActive: true }).select(
    'username storeName'
  );

  if (viewer?._id && !isOwner) {
    await recordViewedListing(viewer._id, listing);
  }

  return {
    listing: obj,
    isOwner,
    isFavourited,
    sellerStoreUsername: storeDoc?.username || null,
    sellerStoreName: storeDoc?.storeName || null,
  };
}

async function assertListingOwner(listingId, userId) {
  const listing = await Listing.findById(listingId);
  if (!listing) {
    throw new ApiError(404, 'Listing not found');
  }
  if (listing.sellerId.toString() !== userId.toString()) {
    throw new ApiError(403, 'You do not have permission to modify this listing');
  }
  return listing;
}

export async function updateListing(listingId, sellerTenantId, payload, actorUserId = null) {
  const listing = await assertListingOwner(listingId, sellerTenantId);

  const prohibitedFlags = await checkProhibitedKeywords({
    title: payload.title ?? listing.title,
    description: payload.description ?? listing.description,
    tags: payload.tags ?? listing.tags,
  });
  if (prohibitedFlags.length > 0 && payload.action === 'PUBLISH') {
    throw new ApiError(
      400,
      `Listing contains prohibited item terms: ${prohibitedFlags.join(', ')}`
    );
  }

  const previousPrice = listing.price;
  await createVersionSnapshot(
    listing,
    actorUserId || sellerTenantId,
    payload.changeSummary || 'Before listing edit'
  );

  const updatableFields = [
    'title',
    'brand',
    'model',
    'category',
    'subcategory',
    'description',
    'condition',
    'ageOfProduct',
    'warrantyAvailable',
    'price',
    'originalPrice',
    'negotiable',
    'priceType',
    'checkoutEnabled',
    'videoUrl',
    'specifications',
    'sku',
    'inventoryQuantity',
    'inventoryStatus',
    'lowInventoryThreshold',
    'branchName',
    'seoTitle',
    'seoDescription',
    'tags',
  ];

  for (const field of updatableFields) {
    if (payload[field] !== undefined) {
      listing[field] = payload[field];
    }
  }

  if (payload.priceType !== undefined) {
    listing.negotiable = payload.priceType === 'Negotiable';
  }
  if (payload.images !== undefined) {
    listing.images = normalizeImages(payload.images);
  }
  if (payload.location !== undefined) {
    listing.location = { ...listing.location, ...payload.location };
  }

  if (payload.scheduledPublishAt !== undefined) {
    const sched = payload.scheduledPublishAt ? new Date(payload.scheduledPublishAt) : null;
    if (sched && !Number.isNaN(sched.getTime()) && sched > new Date()) {
      listing.scheduledPublishAt = sched;
      if (listing.status !== LISTING_STATUSES.ACTIVE) {
        listing.status = LISTING_STATUSES.DRAFT;
      }
    } else {
      listing.scheduledPublishAt = null;
    }
  }

  if (payload.action === 'DRAFT') {
    listing.status = LISTING_STATUSES.DRAFT;
  } else if (payload.action === 'PUBLISH' && !listing.scheduledPublishAt) {
    const nextStatus = env.autoApproveListings
      ? LISTING_STATUSES.ACTIVE
      : LISTING_STATUSES.PENDING_APPROVAL;
    if (listing.status === LISTING_STATUSES.DRAFT || listing.status === LISTING_STATUSES.REJECTED) {
      listing.status = nextStatus;
      listing.rejectionReason = '';
      if (!listing.expiresAt) {
        listing.expiresAt = new Date(Date.now() + LISTING_DURATION_DAYS * 24 * 60 * 60 * 1000);
      }
      if (nextStatus === LISTING_STATUSES.ACTIVE && !listing.publishedAt) {
        listing.publishedAt = new Date();
      }
    }
  }

  const quality = computeListingQuality(listing);
  listing.qualityScore = quality.qualityScore;
  listing.completenessPercent = quality.completenessPercent;
  listing.seoSuggestions = quality.seoSuggestions;
  listing.prohibitedFlags = prohibitedFlags;
  listing.duplicateHash = computeDuplicateHash({
    sellerId: sellerTenantId,
    title: listing.title,
    category: listing.category,
    city: listing.location?.city,
  });

  if (payload.price !== undefined && Number(payload.price) < previousPrice) {
    listing.previousPrice = previousPrice;
    listing.priceDropAt = new Date();
  }

  await syncInventoryStatusAndAlerts(listing);
  await listing.save();
  await scheduleLifecycleJobs(listing);

  if (listing.status === LISTING_STATUSES.ACTIVE && listing.price < previousPrice) {
    await notifyPriceDropForListing(listing, previousPrice);
  }

  return listing;
}

export async function deleteListing(listingId, sellerTenantId) {
  const listing = await assertListingOwner(listingId, sellerTenantId);
  await cancelEntityJobs(listing._id);
  await ListingVersion.deleteMany({ listingId: listing._id });
  await Listing.deleteOne({ _id: listing._id });
  return { deleted: true, id: listingId };
}

export async function updateListingStatus(listingId, sellerTenantId, action) {
  const listing = await assertListingOwner(listingId, sellerTenantId);
  const now = new Date();

  if (action === 'PAUSE') {
    if (listing.status !== LISTING_STATUSES.ACTIVE) {
      throw new ApiError(400, 'Only active listings can be paused');
    }
    listing.previousStatus = listing.status;
    listing.status = LISTING_STATUSES.INACTIVE;
  } else if (action === 'RESUME') {
    if (listing.status !== LISTING_STATUSES.INACTIVE) {
      throw new ApiError(400, 'Only paused/inactive listings can be resumed');
    }
    listing.status = LISTING_STATUSES.ACTIVE;
  } else if (action === 'RENEW') {
    if (
      ![LISTING_STATUSES.EXPIRED, LISTING_STATUSES.INACTIVE, LISTING_STATUSES.ACTIVE].includes(
        listing.status
      )
    ) {
      throw new ApiError(400, 'Only expired, inactive, or active listings can be renewed');
    }
    listing.status = env.autoApproveListings
      ? LISTING_STATUSES.ACTIVE
      : LISTING_STATUSES.PENDING_APPROVAL;
    listing.expiresAt = new Date(now.getTime() + LISTING_DURATION_DAYS * 24 * 60 * 60 * 1000);
    listing.expiryReminderSentAt = null;
    if (listing.status === LISTING_STATUSES.ACTIVE) {
      listing.publishedAt = now;
    }
    await createNotification({
      userId: sellerTenantId,
      type: NOTIFICATION_TYPES.LISTING_RENEWED,
      title: 'Listing renewed',
      body: `"${listing.title}" validity extended for 30 days.`,
      link: '/seller/listings',
      metadata: { listingId: listing._id },
    });
  } else if (action === 'SUBMIT') {
    if (![LISTING_STATUSES.DRAFT, LISTING_STATUSES.REJECTED].includes(listing.status)) {
      throw new ApiError(400, 'Only drafts or rejected listings can be submitted for approval');
    }
    const prohibitedFlags = await checkProhibitedKeywords(listing);
    if (prohibitedFlags.length > 0) {
      throw new ApiError(
        400,
        `Listing contains prohibited item terms: ${prohibitedFlags.join(', ')}`
      );
    }
    listing.status = env.autoApproveListings
      ? LISTING_STATUSES.ACTIVE
      : LISTING_STATUSES.PENDING_APPROVAL;
    listing.rejectionReason = '';
    listing.expiresAt = new Date(now.getTime() + LISTING_DURATION_DAYS * 24 * 60 * 60 * 1000);
    if (listing.status === LISTING_STATUSES.ACTIVE) {
      listing.publishedAt = now;
    }
  } else if (action === 'DRAFT') {
    listing.status = LISTING_STATUSES.DRAFT;
  }

  await listing.save();
  await scheduleLifecycleJobs(listing);
  return listing;
}

export async function markListingAsSold(listingId, sellerTenantId) {
  const listing = await assertListingOwner(listingId, sellerTenantId);
  listing.status = LISTING_STATUSES.SOLD;
  listing.inventoryStatus = INVENTORY_STATUSES.SOLD;
  listing.inventoryQuantity = 0;
  listing.soldAt = new Date();
  listing.activePromotion = {
    planKey: '',
    planTitle: '',
    promotionId: null,
    boostScore: 0,
    expiresAt: null,
  };
  await listing.save();
  await cancelEntityJobs(listing._id, [JOB_TYPES.EXPIRE_LISTING, JOB_TYPES.EXPIRY_REMINDER]);
  await recordAnalyticsEvent({
    sellerId: sellerTenantId,
    listingId: listing._id,
    increments: { soldCount: 1 },
  });
  return listing;
}

export async function duplicateListing(listingId, sellerTenantId) {
  const source = await assertListingOwner(listingId, sellerTenantId);
  const quality = computeListingQuality(source);
  const copy = await Listing.create({
    sellerId: source.sellerId,
    sellerProfileId: source.sellerProfileId,
    title: `${source.title.slice(0, 130)} (Copy)`,
    brand: source.brand,
    model: source.model,
    category: source.category,
    subcategory: source.subcategory,
    description: source.description,
    condition: source.condition,
    ageOfProduct: source.ageOfProduct,
    warrantyAvailable: source.warrantyAvailable,
    price: source.price,
    originalPrice: source.originalPrice,
    negotiable: source.negotiable,
    priceType: source.priceType,
    checkoutEnabled: source.checkoutEnabled,
    images: source.images,
    videoUrl: source.videoUrl,
    location: source.location,
    specifications: source.specifications,
    sku: source.sku ? `${source.sku}-COPY` : '',
    inventoryQuantity: source.inventoryQuantity || 1,
    lowInventoryThreshold: source.lowInventoryThreshold ?? 1,
    branchName: source.branchName || 'Main Store',
    seoTitle: source.seoTitle,
    seoDescription: source.seoDescription,
    tags: source.tags,
    qualityScore: quality.qualityScore,
    completenessPercent: quality.completenessPercent,
    seoSuggestions: quality.seoSuggestions,
    status: LISTING_STATUSES.DRAFT,
  });
  return copy;
}

export async function toggleFavouriteListing(listingId, userId) {
  const listing = await Listing.findById(listingId);
  if (!listing) throw new ApiError(404, 'Listing not found');

  const already = (listing.favouritedBy || []).some((id) => id.toString() === userId.toString());
  if (already) {
    listing.favouritedBy = listing.favouritedBy.filter((id) => id.toString() !== userId.toString());
  } else {
    listing.favouritedBy.push(userId);
    await recordAnalyticsEvent({
      sellerId: listing.sellerId,
      listingId: listing._id,
      increments: { favourites: 1 },
    });
  }
  listing.favouritesCount = listing.favouritedBy.length;
  await listing.save({ validateBeforeSave: false });

  return {
    favourited: !already,
    favouritesCount: listing.favouritesCount,
  };
}

export async function trackListingMetric(listingId, { type, campaignId }) {
  const listing = await Listing.findById(listingId);
  if (!listing) throw new ApiError(404, 'Listing not found');

  const inc = {};
  if (type === 'impression') {
    listing.impressionsCount = (listing.impressionsCount || 0) + 1;
    inc.impressions = 1;
  } else if (type === 'share') {
    listing.shareClicksCount = (listing.shareClicksCount || 0) + 1;
    inc.shareClicks = 1;
  } else if (type === 'contact') {
    listing.contactClicksCount = (listing.contactClicksCount || 0) + 1;
    inc.contactClicks = 1;
  } else if (type === 'qr_scan') {
    listing.impressionsCount = (listing.impressionsCount || 0) + 1;
    listing.shareClicksCount = (listing.shareClicksCount || 0) + 1;
    inc.impressions = 1;
    inc.shareClicks = 1;
  }

  await listing.save({ validateBeforeSave: false });
  await recordAnalyticsEvent({
    sellerId: listing.sellerId,
    listingId: listing._id,
    increments: inc,
  });

  if (campaignId && mongoose.Types.ObjectId.isValid(campaignId)) {
    const campaignInc = type === 'qr_scan' ? { qrScans: 1, clicks: 1 } : { clicks: 1, shareCount: type === 'share' ? 1 : 0 };
    await SellerCampaign.updateOne(
      { _id: campaignId, sellerId: listing.sellerId },
      { $inc: campaignInc }
    );
  }

  return { tracked: true };
}

export async function getListingVersions(listingId, sellerTenantId) {
  await assertListingOwner(listingId, sellerTenantId);
  return ListingVersion.find({ listingId, sellerId: sellerTenantId })
    .sort({ versionNumber: -1 })
    .limit(25)
    .populate('changedBy', 'name');
}

export async function restoreListingVersion(listingId, versionId, sellerTenantId, actorUserId) {
  const listing = await assertListingOwner(listingId, sellerTenantId);
  const version = await ListingVersion.findOne({
    _id: versionId,
    listingId,
    sellerId: sellerTenantId,
  });
  if (!version) throw new ApiError(404, 'Listing version not found');

  await createVersionSnapshot(
    listing,
    actorUserId,
    `Auto-saved before restoring v${version.versionNumber}`
  );

  const snap = version.snapshot || {};
  const restoreKeys = [
    'title',
    'brand',
    'model',
    'category',
    'subcategory',
    'description',
    'condition',
    'ageOfProduct',
    'warrantyAvailable',
    'price',
    'originalPrice',
    'priceType',
    'checkoutEnabled',
    'sku',
    'inventoryQuantity',
    'branchName',
    'seoTitle',
    'seoDescription',
    'tags',
    'specifications',
    'location',
    'images',
  ];
  for (const k of restoreKeys) {
    if (snap[k] !== undefined) {
      listing[k] = snap[k];
    }
  }
  const quality = computeListingQuality(listing);
  listing.qualityScore = quality.qualityScore;
  listing.completenessPercent = quality.completenessPercent;
  listing.seoSuggestions = quality.seoSuggestions;
  await listing.save();

  return listing;
}

export async function detectDuplicateListings(sellerTenantId) {
  const dupGroups = await Listing.aggregate([
    {
      $match: {
        sellerId: new mongoose.Types.ObjectId(sellerTenantId),
        duplicateHash: { $ne: '' },
      },
    },
    {
      $group: {
        _id: '$duplicateHash',
        count: { $sum: 1 },
        listings: {
          $push: {
            _id: '$_id',
            title: '$title',
            category: '$category',
            price: '$price',
            status: '$status',
          },
        },
      },
    },
    { $match: { count: { $gt: 1 } } },
  ]);
  return dupGroups;
}

export async function listTemplates(sellerTenantId) {
  return ListingTemplate.find({ sellerId: sellerTenantId }).sort({ createdAt: -1 });
}

export async function createTemplate(sellerTenantId, payload) {
  return ListingTemplate.create({
    sellerId: sellerTenantId,
    ...payload,
  });
}

export async function deleteTemplate(sellerTenantId, templateId) {
  const removed = await ListingTemplate.findOneAndDelete({
    _id: templateId,
    sellerId: sellerTenantId,
  });
  if (!removed) throw new ApiError(404, 'Template not found');
  return { deleted: true };
}

export async function bulkUpdateSellerListings(actorUser, sellerTenantId, payload) {
  const { listingIds, operation } = payload;
  const listings = await Listing.find({
    _id: { $in: listingIds },
    sellerId: sellerTenantId,
  });
  if (!listings.length) {
    throw new ApiError(404, 'No matching listings found under your account');
  }

  let updatedCount = 0;

  if (operation === 'DELETE') {
    const ids = listings.map((l) => l._id);
    await ListingVersion.deleteMany({ listingId: { $in: ids } });
    await Listing.deleteMany({ _id: { $in: ids } });
    return { operation, affectedCount: ids.length };
  }

  for (const listing of listings) {
    await createVersionSnapshot(listing, actorUser._id, `Bulk ${operation} update`);

    if (operation === 'STATUS') {
      if (payload.statusAction === 'INACTIVE' || payload.statusAction === 'PAUSE') {
        listing.status = LISTING_STATUSES.INACTIVE;
      } else if (payload.statusAction === 'DRAFT') {
        listing.status = LISTING_STATUSES.DRAFT;
      } else if (payload.statusAction === 'ACTIVE') {
        listing.status = env.autoApproveListings
          ? LISTING_STATUSES.ACTIVE
          : LISTING_STATUSES.PENDING_APPROVAL;
      } else if (payload.statusAction === 'SUBMIT') {
        listing.status = env.autoApproveListings
          ? LISTING_STATUSES.ACTIVE
          : LISTING_STATUSES.PENDING_APPROVAL;
      }
    } else if (operation === 'CATEGORY' && payload.category) {
      listing.category = payload.category;
      if (payload.subcategory !== undefined) listing.subcategory = payload.subcategory;
    } else if (operation === 'PRICE_UPDATE' && payload.priceValue !== undefined) {
      const val = Number(payload.priceValue);
      let nextPrice = listing.price;
      if (payload.priceMode === 'SET') nextPrice = val;
      else if (payload.priceMode === 'INCREASE_PERCENT') nextPrice = listing.price * (1 + val / 100);
      else if (payload.priceMode === 'DECREASE_PERCENT') nextPrice = listing.price * (1 - val / 100);
      else if (payload.priceMode === 'INCREASE_FLAT') nextPrice = listing.price + val;
      else if (payload.priceMode === 'DECREASE_FLAT') nextPrice = listing.price - val;
      listing.price = Math.max(1, Math.round(nextPrice));
    } else if (operation === 'INVENTORY') {
      if (payload.inventoryQuantity !== undefined) {
        listing.inventoryQuantity = Math.max(0, Number(payload.inventoryQuantity));
      }
      if (payload.branchName) {
        listing.branchName = payload.branchName;
      }
      await syncInventoryStatusAndAlerts(listing);
    } else if (operation === 'IMAGES' && Array.isArray(payload.images)) {
      listing.images = normalizeImages(payload.images);
    }

    const quality = computeListingQuality(listing);
    listing.qualityScore = quality.qualityScore;
    listing.completenessPercent = quality.completenessPercent;
    listing.seoSuggestions = quality.seoSuggestions;
    await listing.save();
    updatedCount += 1;
  }

  return { operation, affectedCount: updatedCount };
}

export async function bulkImportListings(actorUser, sellerTenantId, file, jsonListings = null, defaultAction = 'DRAFT') {
  let rawRows = [];
  if (file) {
    const parsed = await parseUploadedSpreadsheet(file.buffer, file.originalname);
    rawRows = parsed.rows;
  } else if (Array.isArray(jsonListings)) {
    rawRows = jsonListings;
  }

  if (!rawRows.length) {
    throw new ApiError(400, 'No listing rows found in uploaded file or payload');
  }

  const created = [];
  const errors = [];

  for (let i = 0; i < Math.min(rawRows.length, 200); i += 1) {
    const r = rawRows[i];
    try {
      const title = (r.title || r.Title || '').toString().trim();
      const category = (r.category || r.Category || 'Electronics').toString().trim();
      const description = (
        r.description ||
        r.Description ||
        `${title} in good condition uploaded via SWAYYSL bulk catalog.`
      )
        .toString()
        .trim();
      const price = Number(r.price ?? r.Price ?? 0);
      const conditionRaw = (r.condition || r.Condition || 'Good').toString().trim();
      const condition = LISTING_CONDITIONS.includes(conditionRaw) ? conditionRaw : 'Good';

      if (title.length < 3 || Number.isNaN(price) || price < 0) {
        errors.push({ row: i + 1, error: 'Title (3+ chars) and valid non-negative price required' });
        continue;
      }

      const listing = await createListing(
        actorUser,
        {
          title,
          brand: (r.brand || r.Brand || '').toString().trim(),
          model: (r.model || r.Model || '').toString().trim(),
          category,
          subcategory: (r.subcategory || r.Subcategory || '').toString().trim(),
          description: description.length >= 10 ? description : `${description} Verified seller item.`,
          condition,
          price,
          originalPrice: r.originalPrice ? Number(r.originalPrice) : null,
          priceType: (r.priceType || r.PriceType) === 'Fixed' ? 'Fixed' : 'Negotiable',
          sku: (r.sku || r.SKU || '').toString().trim(),
          inventoryQuantity: Number(r.inventoryQuantity ?? r.Quantity ?? 1) || 1,
          branchName: (r.branchName || r.Branch || 'Main Store').toString().trim(),
          tags: r.tags
            ? String(r.tags)
                .split(',')
                .map((t) => t.trim())
                .filter(Boolean)
            : [],
          location: {
            state: (r.state || r.State || 'Madhya Pradesh').toString().trim(),
            city: (r.city || r.City || 'Indore').toString().trim(),
            area: (r.area || r.Area || '').toString().trim(),
            pincode: /^[0-9]{6}$/.test(String(r.pincode || r.Pincode || '').trim())
              ? String(r.pincode || r.Pincode).trim()
              : '452001',
          },
          action: defaultAction === 'PUBLISH' ? 'PUBLISH' : 'DRAFT',
        },
        sellerTenantId
      );
      created.push(listing);
    } catch (err) {
      errors.push({ row: i + 1, error: err.message });
    }
  }

  return {
    importedCount: created.length,
    failedCount: errors.length,
    errors,
    listings: created,
  };
}

export async function exportSellerListings(sellerTenantId, query = {}) {
  const format = query.format === 'xlsx' ? 'xlsx' : 'csv';
  const { items } = await getSellerListings(sellerTenantId, {
    ...query,
    page: 1,
    limit: 500,
  });

  const columns = [
    { header: 'ID', key: 'id', width: 26 },
    { header: 'SKU', key: 'sku', width: 16 },
    { header: 'Title', key: 'title', width: 36 },
    { header: 'Category', key: 'category', width: 20 },
    { header: 'Brand', key: 'brand', width: 16 },
    { header: 'Condition', key: 'condition', width: 14 },
    { header: 'Price (INR)', key: 'price', width: 14 },
    { header: 'Status', key: 'status', width: 18 },
    { header: 'Inventory Qty', key: 'inventoryQuantity', width: 14 },
    { header: 'Inventory Status', key: 'inventoryStatus', width: 16 },
    { header: 'Branch', key: 'branchName', width: 18 },
    { header: 'City', key: 'city', width: 16 },
    { header: 'Views', key: 'viewsCount', width: 10 },
    { header: 'Enquiries', key: 'enquiriesCount', width: 12 },
    { header: 'Quality Score', key: 'qualityScore', width: 14 },
  ];

  const rows = items.map((l) => ({
    id: l._id.toString(),
    sku: l.sku || '',
    title: l.title,
    category: l.category,
    brand: l.brand || '',
    condition: l.condition,
    price: l.price,
    status: l.status,
    inventoryQuantity: l.inventoryQuantity ?? 1,
    inventoryStatus: l.inventoryStatus || 'AVAILABLE',
    branchName: l.branchName || 'Main Store',
    city: l.location?.city || '',
    viewsCount: l.viewsCount || 0,
    enquiriesCount: l.enquiriesCount || 0,
    qualityScore: l.qualityScore || 0,
  }));

  return buildExportSpreadsheet({
    sheetName: 'SWAYYSL Listings',
    columns,
    rows,
    format,
  });
}

export async function listListingsForAdmin(query = {}) {
  const filter = {};
  if (query.status && query.status !== 'ALL') {
    filter.status = query.status;
  }
  const items = await Listing.find(filter)
    .sort({ createdAt: -1 })
    .limit(80)
    .populate('sellerId', 'name email location.city');
  return items;
}

export async function moderateListing(actor, listingId, { decision, rejectionReason = '' }) {
  const listing = await Listing.findById(listingId);
  if (!listing) throw new ApiError(404, 'Listing not found');

  if (decision === 'APPROVE' && listing.status === LISTING_STATUSES.ACTIVE) {
    return listing;
  }

  if (decision === 'REJECT' && !rejectionReason.trim()) {
    throw new ApiError(400, 'Please provide a rejection reason for the seller');
  }

  const now = new Date();
  listing.moderatedBy = actor._id;
  listing.moderatedAt = now;

  if (decision === 'APPROVE') {
    listing.status = LISTING_STATUSES.ACTIVE;
    listing.rejectionReason = '';
    listing.publishedAt = now;
    if (!listing.expiresAt) {
      listing.expiresAt = new Date(now.getTime() + LISTING_DURATION_DAYS * 24 * 60 * 60 * 1000);
    }
  } else {
    listing.status = LISTING_STATUSES.REJECTED;
    listing.rejectionReason = rejectionReason.trim();
  }

  await listing.save();
  await scheduleLifecycleJobs(listing);

  if (decision === 'APPROVE') {
    await evaluateSavedSearchesForListing(listing);
  }

  await recordAuditLog({
    actorId: actor._id,
    actorRole: actor.role,
    action: decision === 'APPROVE' ? 'APPROVE_LISTING' : 'REJECT_LISTING',
    entityType: 'Listing',
    entityId: listing._id,
    metadata: { title: listing.title, rejectionReason: listing.rejectionReason },
  });

  await createNotification({
    userId: listing.sellerId,
    type:
      decision === 'APPROVE'
        ? NOTIFICATION_TYPES.LISTING_APPROVED
        : NOTIFICATION_TYPES.LISTING_REJECTED,
    title: decision === 'APPROVE' ? 'Listing approved!' : 'Listing needs attention',
    body:
      decision === 'APPROVE'
        ? `"${listing.title}" is approved and live for buyers on SWAYYSL.`
        : `"${listing.title}" was rejected: ${listing.rejectionReason}`,
    link: '/seller/listings',
    metadata: { listingId: listing._id },
  });

  return listing;
}

export async function incrementListingEnquiryStat(listingId) {
  const listing = await Listing.findById(listingId);
  if (!listing) return;
  listing.enquiriesCount = (listing.enquiriesCount || 0) + 1;
  const today = todayKey();
  const stat = listing.dailyStats.find((s) => s.date === today);
  if (stat) {
    stat.enquiries += 1;
  } else {
    listing.dailyStats.push({ date: today, views: 0, uniqueViews: 0, enquiries: 1 });
  }
  await listing.save({ validateBeforeSave: false });
  await recordAnalyticsEvent({
    sellerId: listing.sellerId,
    listingId: listing._id,
    increments: { enquiries: 1 },
  });
}
