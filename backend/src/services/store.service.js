import { SellerStore } from '../models/SellerStore.js';
import { Seller } from '../models/Seller.js';
import { User } from '../models/User.js';
import { Listing, LISTING_STATUSES } from '../models/Listing.js';
import { SellerFollow } from '../models/SellerFollow.js';
import { SellerReview } from '../models/SellerReview.js';
import { ApiError } from '../utils/ApiError.js';
import { upsertBuyerLead } from './lead.service.js';
import { createNotification } from './notification.service.js';
import { NOTIFICATION_TYPES } from '../models/Notification.js';

export const RESERVED_STORE_USERNAMES = new Set([
  'login',
  'register',
  'forgot-password',
  'reset-password',
  'post-ad',
  'edit-ad',
  'listings',
  'messages',
  'orders',
  'payments',
  'promotions',
  'analytics',
  'notifications',
  'profile',
  'settings',
  'support',
  'offers',
  'leads',
  'store',
  'marketing',
  'ai-assistant',
  'team',
  'reviews',
  'accept-invite',
  'admin',
  'api',
]);

// @desc    Convert store name into URL-safe unique storefront handle excluding reserved route slugs
// @layer   Service Helper
// @access  Internal
// Ye helper store name se valid URL slug banata hai aur login/register/admin jaise reserved slugs avoid karta hai.
function sanitizeSlug(raw = '', fallback = 'seller') {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  if (cleaned.length < 3 || RESERVED_STORE_USERNAMES.has(cleaned)) {
    return `${fallback}-${Math.random().toString(36).slice(2, 6)}`;
  }
  return cleaned;
}

// @desc    Lazily create or fetch a seller's public SellerStore profile & default branch metadata
// @layer   Service
// @access  Private (Approved Seller)
// Ye function store service ke 'ensureSellerStoreForUser' operation se related hai — seller profile ke liye SellerStore document create ya fetch karta hai.
export async function ensureSellerStoreForUser(userId) {
  let store = await SellerStore.findOne({ userId });
  if (store) return store;

  const [user, seller] = await Promise.all([
    User.findById(userId).select('name email'),
    Seller.findOne({ userId }),
  ]);
  if (!user || !seller) {
    throw new ApiError(403, 'Approved seller profile required to access storefront settings');
  }
  const ensuredSeller = seller;

  let baseSlug = sanitizeSlug(ensuredSeller.businessName || ensuredSeller.displayName || user.name, 'shop');
  if (await SellerStore.exists({ username: baseSlug })) {
    baseSlug = `${baseSlug.slice(0, 26)}-${userId.toString().slice(-4)}`;
  }

  store = await SellerStore.create({
    userId,
    sellerId: ensuredSeller._id,
    storeName: ensuredSeller.businessName || `${ensuredSeller.displayName || user.name} Store`,
    username: baseSlug,
    logoUrl: ensuredSeller.profileImage || '',
    description: ensuredSeller.about || '',
    branches: ensuredSeller.city
      ? [
          {
            branchName: 'Main Store',
            city: ensuredSeller.city,
            state: ensuredSeller.state || '',
            pincode: ensuredSeller.pincode || '',
            address: ensuredSeller.address || '',
            isPrimary: true,
          },
        ]
      : [],
  });
  return store;
}

// @desc    Retrieve owner's storefront customization settings and branch config
// @layer   Service
// @access  Private (Approved Seller / MANAGE_STORE Staff)
// Ye function store service ke 'getMySellerStore' operation se related hai — seller ki storefront settings return karta hai.
export async function getMySellerStore(sellerTenantId) {
  return ensureSellerStoreForUser(sellerTenantId);
}

// @desc    Update storefront handle (with reserved/uniqueness validation), banner, branches & privacy toggles
// @layer   Service
// @access  Private (Approved Seller / MANAGE_STORE Staff)
// Ye function store service ke 'updateSellerStore' operation se related hai — unique store username validate karke storefront profile update karta hai.
export async function updateSellerStore(sellerTenantId, payload) {
  const store = await ensureSellerStoreForUser(sellerTenantId);

  if (payload.username !== undefined) {
    const cleanUsername = payload.username.trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9_-]{2,35}$/.test(cleanUsername)) {
      throw new ApiError(
        400,
        'Username must be 3-36 chars using lowercase letters, numbers, hyphens or underscores'
      );
    }
    if (RESERVED_STORE_USERNAMES.has(cleanUsername)) {
      throw new ApiError(400, 'This store username is reserved. Please choose another.');
    }
    const existing = await SellerStore.findOne({
      username: cleanUsername,
      userId: { $ne: sellerTenantId },
    });
    if (existing) {
      throw new ApiError(409, 'Store username is already taken');
    }
    store.username = cleanUsername;
  }

  const fields = [
    'storeName',
    'logoUrl',
    'bannerUrl',
    'description',
    'businessInfo',
    'branches',
    'socialLinks',
    'publicContactPreferences',
    'featuredListingIds',
  ];
  for (const field of fields) {
    if (payload[field] !== undefined) {
      if (field === 'businessInfo' || field === 'socialLinks' || field === 'publicContactPreferences') {
        store[field] = { ...store[field]?.toObject?.(), ...payload[field] };
      } else {
        store[field] = payload[field];
      }
    }
  }

  await store.save();
  return store;
}

// @desc    Load public storefront with privacy-filtered contact info, active/sold catalog & verified reviews
// @layer   Service
// @access  Public (Optional Auth)
// Ye function store service ke 'getPublicSellerStore' operation se related hai — store username ke hisaab se public shop, catalog aur follower state return karta hai.
export async function getPublicSellerStore(username, viewer = null, query = {}) {
  const cleanUsername = (username || '').trim().toLowerCase();
  const store = await SellerStore.findOne({ username: cleanUsername, isActive: true });
  if (!store) {
    throw new ApiError(404, 'Seller storefront not found');
  }

  const [user, seller] = await Promise.all([
    User.findById(store.userId).select('name email phone isActive location createdAt'),
    Seller.findOne({ userId: store.userId }),
  ]);
  if (!user || !user.isActive || seller?.suspensionStatus === 'SUSPENDED') {
    throw new ApiError(404, 'This storefront is currently unavailable');
  }

  const isOwner = Boolean(viewer && viewer._id.toString() === store.userId.toString());
  if (!isOwner) {
    store.viewCount = (store.viewCount || 0) + 1;
    await store.save({ validateBeforeSave: false });
  }

  const { q, category, sort = 'featured' } = query;
  const listingFilter = {
    sellerId: store.userId,
    status: LISTING_STATUSES.ACTIVE,
    $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }],
  };
  if (category && category !== 'ALL') {
    listingFilter.category = category;
  }
  if (q && q.trim()) {
    const safeRegex = new RegExp(q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    listingFilter.$or = [{ title: safeRegex }, { brand: safeRegex }, { model: safeRegex }, { category: safeRegex }];
  }

  const sortMap = {
    featured: { 'activePromotion.boostScore': -1, createdAt: -1 },
    newest: { createdAt: -1 },
    price_asc: { price: 1 },
    price_desc: { price: -1 },
  };

  const showSold = Boolean(store.publicContactPreferences?.showSoldListings);

  const [activeListings, soldListings, reviews, isFollowing] = await Promise.all([
    Listing.find(listingFilter).sort(sortMap[sort] || sortMap.featured).limit(60),
    showSold
      ? Listing.find({ sellerId: store.userId, status: LISTING_STATUSES.SOLD })
          .sort({ soldAt: -1 })
          .limit(20)
      : Promise.resolve([]),
    SellerReview.find({ sellerId: store.userId, moderationStatus: 'VISIBLE' })
      .sort({ createdAt: -1 })
      .limit(20)
      .populate('buyerId', 'name profileImage location.city')
      .populate('listingId', 'title'),
    viewer
      ? SellerFollow.exists({ sellerId: store.userId, followerId: viewer._id })
      : Promise.resolve(false),
  ]);

  const featuredProducts = activeListings.filter((l) =>
    (store.featuredListingIds || []).some((fid) => fid.toString() === l._id.toString())
  );

  // Enforce strict privacy filtering on public storefront payload
  const prefs = store.publicContactPreferences || {};
  const publicProfile = {
    sellerUserId: store.userId,
    storeName: store.storeName,
    username: store.username,
    displayName: seller?.displayName || user.name,
    logoUrl: store.logoUrl || seller?.profileImage || '',
    bannerUrl: store.bannerUrl || '',
    description: store.description || seller?.about || '',
    businessInfo: {
      legalName: store.businessInfo?.legalName || '',
      businessType: store.businessInfo?.businessType || '',
      supportHours: store.businessInfo?.supportHours || '',
      ...(seller?.businessVerified && store.businessInfo?.gstNumber
        ? { gstNumber: store.businessInfo.gstNumber }
        : {}),
    },
    socialLinks: store.socialLinks || {},
    location: {
      city: seller?.city || user.location?.city || '',
      state: seller?.state || user.location?.state || '',
      ...(prefs.showAddress ? { address: seller?.address || '' } : {}),
    },
    verification: {
      emailVerified: Boolean(seller?.emailVerified),
      phoneVerified: Boolean(seller?.phoneVerified),
      kycVerified: seller?.kycStatus === 'verified',
      isVerifiedSeller: Boolean(seller?.isVerifiedSeller || seller?.kycStatus === 'verified'),
      businessVerified: Boolean(seller?.businessVerified),
    },
    ratingAverage: seller?.ratingAverage || 0,
    ratingCount: seller?.ratingCount || 0,
    memberSince: seller?.memberSince || user.createdAt,
    followersCount: store.followersCount || 0,
    isFollowing: Boolean(isFollowing),
    isFeaturedStore: Boolean(store.isFeaturedStore),
    showSoldListings: showSold,
    allowOffers: prefs.allowOffers !== false,
    ...(prefs.showPhone ? { publicPhone: seller?.phone || user.phone || '' } : {}),
    ...(prefs.showEmail
      ? { publicEmail: store.businessInfo?.supportEmail || user.email || '' }
      : {}),
  };

  return {
    store: publicProfile,
    activeListings,
    soldListings,
    featuredProducts,
    reviews,
    categories: Array.from(new Set(activeListings.map((l) => l.category))),
  };
}

// @desc    Toggle buyer follow state on a seller storefront and update follower counter atomically
// @layer   Service
// @access  Private (Authenticated User)
// Ye function store service ke 'toggleFollowStore' operation se related hai — buyer dwara storefront follow/unfollow aur count increment/decrement karta hai.
export async function toggleFollowStore(username, followerUser) {
  const store = await SellerStore.findOne({
    username: username.trim().toLowerCase(),
    isActive: true,
  });
  if (!store) throw new ApiError(404, 'Storefront not found');
  if (store.userId.toString() === followerUser._id.toString()) {
    throw new ApiError(400, 'You cannot follow your own storefront');
  }

  const existing = await SellerFollow.findOne({
    sellerId: store.userId,
    followerId: followerUser._id,
  });
  let following = false;
  if (existing) {
    await SellerFollow.deleteOne({ _id: existing._id });
    store.followersCount = Math.max(0, (store.followersCount || 0) - 1);
  } else {
    await SellerFollow.create({ sellerId: store.userId, followerId: followerUser._id });
    store.followersCount = (store.followersCount || 0) + 1;
    following = true;
  }
  await store.save({ validateBeforeSave: false });

  return { following, followersCount: store.followersCount };
}

// @desc    Record storefront contact click, create CRM BuyerLead, and notify seller in-app
// @layer   Service
// @access  Private (Authenticated User)
// Ye function store service ke 'contactSellerStore' operation se related hai — storefront contact enquiry par CRM lead aur seller alert generate karta hai.
export async function contactSellerStore(username, buyerUser, messageText = '') {
  const store = await SellerStore.findOne({
    username: username.trim().toLowerCase(),
    isActive: true,
  });
  if (!store) throw new ApiError(404, 'Storefront not found');
  if (store.userId.toString() === buyerUser._id.toString()) {
    throw new ApiError(400, 'Cannot send store contact to yourself');
  }

  store.contactClicks = (store.contactClicks || 0) + 1;
  await store.save({ validateBeforeSave: false });

  await upsertBuyerLead({
    sellerId: store.userId,
    buyerId: buyerUser._id,
    listingId: null,
    source: 'STORE',
    priority: 'MEDIUM',
  });

  await createNotification({
    userId: store.userId,
    type: NOTIFICATION_TYPES.NEW_ENQUIRY,
    title: 'Storefront buyer enquiry',
    body: `${buyerUser.name} sent a storefront message${messageText ? `: "${messageText.slice(0, 80)}"` : '.'}`,
    link: '/seller/leads',
    metadata: { storeUsername: store.username, buyerId: buyerUser._id },
  });

  return { contacted: true };
}

// @desc    Submit a policy violation report against a public storefront and raise seller riskScore
// @layer   Service
// @access  Private (Authenticated User)
// Ye function store service ke 'reportSellerStore' operation se related hai — storefront report store karke seller riskScore +10 badhata hai.
export async function reportSellerStore(username, reporterUser, reason) {
  const store = await SellerStore.findOne({ username: username.trim().toLowerCase() });
  if (!store) throw new ApiError(404, 'Storefront not found');
  if (store.userId.toString() === reporterUser._id.toString()) {
    throw new ApiError(400, 'Cannot report your own storefront');
  }

  store.reports.push({
    reporterId: reporterUser._id,
    reason: (reason || 'Suspicious activity').trim(),
  });
  await store.save();

  await Seller.updateOne(
    { userId: store.userId },
    { $inc: { riskScore: 10 } }
  );

  return { reported: true };
}

// @desc    Summarize storefront views, shares, contact clicks, followers, active/sold listings & visible reviews
// @layer   Service
// @access  Private (Approved Seller / VIEW_ANALYTICS Staff)
// Ye function store service ke 'getStoreAnalytics' operation se related hai — storefront conversion aur engagement stats compile karta hai.
export async function getStoreAnalytics(sellerTenantId) {
  const store = await ensureSellerStoreForUser(sellerTenantId);
  const [activeCount, soldCount, followersCount, reviewsCount] = await Promise.all([
    Listing.countDocuments({ sellerId: sellerTenantId, status: LISTING_STATUSES.ACTIVE }),
    Listing.countDocuments({ sellerId: sellerTenantId, status: LISTING_STATUSES.SOLD }),
    SellerFollow.countDocuments({ sellerId: sellerTenantId }),
    SellerReview.countDocuments({ sellerId: sellerTenantId, moderationStatus: 'VISIBLE' }),
  ]);

  return {
    username: store.username,
    storeName: store.storeName,
    viewCount: store.viewCount || 0,
    shareCount: store.shareCount || 0,
    contactClicks: store.contactClicks || 0,
    followersCount,
    activeListings: activeCount,
    soldListings: soldCount,
    reviewsCount,
    isFeaturedStore: Boolean(store.isFeaturedStore),
  };
}
