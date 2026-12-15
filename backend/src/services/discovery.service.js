import { Listing, LISTING_STATUSES } from '../models/Listing.js';
import { SavedSearch } from '../models/SavedSearch.js';
import { PriceAlert } from '../models/PriceAlert.js';
import { BrowsingHistory } from '../models/BrowsingHistory.js';
import { User } from '../models/User.js';
import { Seller } from '../models/Seller.js';
import { NOTIFICATION_TYPES } from '../models/Notification.js';
import { createNotification } from './notification.service.js';
import { ApiError } from '../utils/ApiError.js';
import { getFastCache, setFastCache } from '../utils/fastCache.js';

// @desc    Collect seller user IDs who are suspended, inactive, or rejected so public feeds exclude them
// @layer   Service Helper
// @access  Internal
// Ye helper suspended/rejected/inactive sellers ke user IDs list karta hai taaki public discovery mein unke ads na dikhe.
export async function getExcludedPublicSellerIds() {
  const cached = getFastCache('excluded:sellers');
  if (cached) return cached;

  const [restrictedSellers, inactiveUsers] = await Promise.all([
    Seller.find({
      $or: [
        { suspensionStatus: 'SUSPENDED' },
        { isActive: false },
        { approvalStatus: { $in: ['REJECTED', 'SUSPENDED'] } },
      ],
    }).distinct('userId'),
    User.find({ isActive: false }).distinct('_id'),
  ]);
  const map = new Map();
  for (const id of [...restrictedSellers, ...inactiveUsers]) {
    if (id) map.set(id.toString(), id);
  }
  const result = Array.from(map.values());
  setFastCache('excluded:sellers', result, 15000);
  return result;
}

// @desc    Construct base Mongo filter matching only ACTIVE, non-expired listings from eligible sellers
// @layer   Service Helper
// @access  Public
// Ye helper public browse queries ke liye base ACTIVE aur non-expired filter object banata hai.
export function buildPublicActiveFilter(excludedSellerIds = [], now = new Date()) {
  return {
    status: LISTING_STATUSES.ACTIVE,
    ...(excludedSellerIds.length ? { sellerId: { $nin: excludedSellerIds } } : {}),
    $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
  };
}

// @desc    Calculate great-circle distance in kilometers between two GPS lat/lng coordinates
// @layer   Service Utility
// @access  Internal
// Ye math helper Haversine formula se buyer aur seller city coordinates ke beech km distance nikalta hai.
export function haversineDistanceKm(lat1, lng1, lat2, lng2) {
  // @desc    Convert degrees to radians
  // @layer   Math Helper
  // @access  Internal
  // Ye nested helper trigonometric angles ko degrees se radians mein badalta hai.
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Number((R * c).toFixed(1));
}

// @desc    Maintain rolling 20-item BrowsingHistory.recentlyViewed timeline for logged-in user
// @layer   Service
// @access  Private (Authenticated User)
// Ye function discovery service ke 'recordViewedListing' operation se related hai — user ke recently viewed products timeline mein latest entry update karta hai.
export async function recordViewedListing(userId, listing) {
  if (!userId || !listing?._id) return;
  const doc = await BrowsingHistory.findOne({ userId });
  const entry = {
    listingId: listing._id,
    category: listing.category || '',
    price: Number(listing.price) || 0,
    city: listing.location?.city || '',
    viewedAt: new Date(),
  };

  if (!doc) {
    await BrowsingHistory.create({ userId, recentlyViewed: [entry], searchHistory: [] });
    return;
  }

  const filtered = (doc.recentlyViewed || []).filter(
    (item) => item.listingId?.toString() !== listing._id.toString()
  );
  doc.recentlyViewed = [entry, ...filtered].slice(0, 20);
  await doc.save();
}

// @desc    Append search query, category & city into rolling 25-entry user BrowsingHistory.searchHistory
// @layer   Service
// @access  Private (Authenticated User)
// Ye function discovery service ke 'recordUserSearch' operation se related hai — recommendations aur history ke liye user searches record karta hai.
export async function recordUserSearch(userId, { query = '', category = '', city = '' }) {
  if (!userId || (!query && !category && !city)) return;
  const entry = {
    query: String(query || '').trim().slice(0, 120),
    category: String(category || '').trim(),
    city: String(city || '').trim(),
    searchedAt: new Date(),
  };

  const doc = await BrowsingHistory.findOne({ userId });
  if (!doc) {
    await BrowsingHistory.create({ userId, recentlyViewed: [], searchHistory: [entry] });
    return;
  }

  doc.searchHistory = [entry, ...(doc.searchHistory || [])].slice(0, 25);
  await doc.save();
}

// @desc    Notify wishlist followers and trigger customer PriceAlert watchers when listing price drops
// @layer   Service
// @access  Internal
// Ye function discovery service ke 'notifyPriceDropForListing' operation se related hai — listing daam ghatne par wishlist aur price-alert users ko real-time PRICE_DROP alert bhejta hai.
export async function notifyPriceDropForListing(listing, previousPrice) {
  if (!listing?._id || !previousPrice || listing.price >= previousPrice) return;
  const dropPercent = Math.round(((previousPrice - listing.price) / previousPrice) * 100);
  if (dropPercent <= 0) return;

  const recipients = await User.find({
    _id: { $in: listing.favouritedBy || [] },
    isActive: true,
  }).select('_id notificationPreferences');

  const notifiedUserIds = new Set();
  await Promise.all(
    recipients.map((u) => {
      if (u.notificationPreferences?.priceDropAlerts === false) return null;
      notifiedUserIds.add(u._id.toString());
      return createNotification({
        userId: u._id,
        type: NOTIFICATION_TYPES.PRICE_DROP,
        category: 'LISTINGS',
        title: `Price dropped ${dropPercent}% on wishlist item`,
        body: `"${listing.title}" is now ₹${listing.price.toLocaleString('en-IN')} (was ₹${previousPrice.toLocaleString('en-IN')}).`,
        link: `/listings/${listing._id}`,
        metadata: { listingId: listing._id, newPrice: listing.price, oldPrice: previousPrice },
      });
    })
  );

  // Trigger enabled customer PriceAlerts where listing price dropped to or below targetPrice
  const matchingAlerts = await PriceAlert.find({
    listingId: listing._id,
    enabled: true,
    targetPrice: { $gte: listing.price },
  });
  await Promise.all(
    matchingAlerts.map(async (alert) => {
      alert.triggeredAt = new Date();
      alert.triggeredPrice = listing.price;
      await alert.save();
      if (notifiedUserIds.has(alert.userId.toString())) return null;
      return createNotification({
        userId: alert.userId,
        type: NOTIFICATION_TYPES.PRICE_DROP,
        category: 'LISTINGS',
        title: `Target price met on ${listing.title}`,
        body: `Dropped to ₹${listing.price.toLocaleString('en-IN')} (your target was ₹${alert.targetPrice.toLocaleString('en-IN')}).`,
        link: `/buyer/price-alerts`,
        metadata: { listingId: listing._id, newPrice: listing.price, targetPrice: alert.targetPrice },
      });
    })
  );
}

// @desc    Match a newly published listing against INSTANT SavedSearches and notify buyers without duplicates
// @layer   Service
// @access  Internal
// Ye function discovery service ke 'evaluateSavedSearchesForListing' operation se related hai — nayi ACTIVE listing par INSTANT saved searches match karke alerts bhejta hai.
export async function evaluateSavedSearchesForListing(listing) {
  if (!listing || listing.status !== LISTING_STATUSES.ACTIVE) return 0;

  const activeSearches = await SavedSearch.find({ alertsEnabled: true, frequency: 'INSTANT' }).limit(1000);
  let matchedCount = 0;

  for (const ss of activeSearches) {
    // Avoid alerting seller on their own listing and prevent duplicate alerts per listing
    if (ss.userId.toString() === listing.sellerId.toString()) continue;
    if ((ss.notifiedListingIds || []).some((id) => id.toString() === listing._id.toString())) {
      continue;
    }

    if (ss.category && ss.category !== 'ALL' && ss.category !== listing.category) continue;
    if (ss.condition && ss.condition !== 'ALL' && ss.condition !== listing.condition) continue;
    if (ss.minPrice !== null && ss.minPrice !== undefined && listing.price < ss.minPrice) continue;
    if (ss.maxPrice !== null && ss.maxPrice !== undefined && listing.price > ss.maxPrice) continue;
    if (ss.city) {
      const listingCity = String(listing.location?.city || '').toLowerCase();
      if (!listingCity || !listingCity.includes(ss.city.toLowerCase())) continue;
    }
    if (ss.state) {
      const listingState = String(listing.location?.state || '').toLowerCase();
      if (!listingState || !listingState.includes(ss.state.toLowerCase())) continue;
    }
    if (ss.pincode && String(listing.location?.pincode || '').trim() !== String(ss.pincode).trim()) {
      continue;
    }
    if (ss.query && ss.query.trim()) {
      const q = ss.query.trim().toLowerCase();
      const hay = `${listing.title} ${listing.brand} ${listing.model} ${listing.description} ${listing.category}`.toLowerCase();
      if (!hay.includes(q)) continue;
    }
    if (ss.lat && ss.lng && ss.radiusKm && listing.geo?.coordinates?.length === 2) {
      const [lng2, lat2] = listing.geo.coordinates;
      if (haversineDistanceKm(ss.lat, ss.lng, lat2, lng2) > ss.radiusKm) continue;
    }

    const userDoc = await User.findById(ss.userId).select('isActive notificationPreferences');
    if (!userDoc || !userDoc.isActive || userDoc.notificationPreferences?.savedSearchAlerts === false) {
      continue;
    }

    ss.notifiedListingIds = [listing._id, ...(ss.notifiedListingIds || [])].slice(0, 100);
    ss.lastNotifiedAt = new Date();
    await ss.save();

    await createNotification({
      userId: ss.userId,
      type: NOTIFICATION_TYPES.SAVED_SEARCH_MATCH,
      category: 'LISTINGS',
      title: `New match for "${ss.name}"`,
      body: `${listing.title} · ₹${listing.price.toLocaleString('en-IN')} in ${listing.location?.city || 'India'}`,
      link: `/listings/${listing._id}`,
      metadata: { savedSearchId: ss._id, listingId: listing._id },
    });
    matchedCount += 1;
  }

  return matchedCount;
}

// @desc    Dispatch DAILY and WEEKLY saved search digest alerts for newly listed active matches
// @layer   Job Service
// @access  Internal
// Ye function discovery service ke 'runScheduledSavedSearchDigests' operation se related hai — DAILY/WEEKLY subscribers ko naye matching products ka digest bhejta hai.
export async function runScheduledSavedSearchDigests(now = new Date()) {
  const excludedIds = await getExcludedPublicSellerIds();
  const baseActive = buildPublicActiveFilter(excludedIds, now);
  const digestSearches = await SavedSearch.find({
    alertsEnabled: true,
    frequency: { $in: ['DAILY', 'WEEKLY'] },
  }).limit(200);

  let sentCount = 0;
  for (const ss of digestSearches) {
    const minIntervalMs = ss.frequency === 'WEEKLY' ? 7 * 86400000 : 86400000;
    if (ss.lastNotifiedAt && now.getTime() - ss.lastNotifiedAt.getTime() < minIntervalMs) {
      continue;
    }

    const userDoc = await User.findById(ss.userId).select('isActive notificationPreferences');
    if (!userDoc || !userDoc.isActive || userDoc.notificationPreferences?.savedSearchAlerts === false) {
      continue;
    }

    const filter = {
      ...baseActive,
      sellerId: excludedIds.length ? { $nin: [...excludedIds, ss.userId] } : { $ne: ss.userId },
      _id: { $nin: ss.notifiedListingIds || [] },
    };
    if (ss.category && ss.category !== 'ALL') filter.category = ss.category;
    if (ss.condition && ss.condition !== 'ALL') filter.condition = ss.condition;
    if (ss.city) filter['location.city'] = new RegExp(ss.city.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    if (ss.minPrice !== null && ss.minPrice !== undefined) filter.price = { ...(filter.price || {}), $gte: ss.minPrice };
    if (ss.maxPrice !== null && ss.maxPrice !== undefined) filter.price = { ...(filter.price || {}), $lte: ss.maxPrice };

    const candidates = await Listing.find(filter).sort({ createdAt: -1 }).limit(10);
    const matched = candidates.filter((lst) => {
      if (ss.query && ss.query.trim()) {
        const q = ss.query.trim().toLowerCase();
        const hay = `${lst.title} ${lst.brand} ${lst.model} ${lst.description}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (ss.lat && ss.lng && ss.radiusKm && lst.geo?.coordinates?.length === 2) {
        const [lng2, lat2] = lst.geo.coordinates;
        if (haversineDistanceKm(ss.lat, ss.lng, lat2, lng2) > ss.radiusKm) return false;
      }
      return true;
    });

    if (!matched.length) continue;

    ss.notifiedListingIds = [...matched.map((m) => m._id), ...(ss.notifiedListingIds || [])].slice(0, 100);
    ss.lastNotifiedAt = now;
    await ss.save();

    await createNotification({
      userId: ss.userId,
      type: NOTIFICATION_TYPES.SAVED_SEARCH_MATCH,
      category: 'LISTINGS',
      title: `${ss.frequency === 'WEEKLY' ? 'Weekly' : 'Daily'} digest: ${matched.length} new match(es) for "${ss.name}"`,
      body: `${matched[0].title}${matched.length > 1 ? ` and ${matched.length - 1} more` : ''} matched your saved filters.`,
      link: '/saved-searches',
      metadata: { savedSearchId: ss._id, count: matched.length },
    });
    sentCount += 1;
  }

  return sentCount;
}

const POPULATE_SPEC = [
  { path: 'sellerId', select: 'name profileImage location.city' },
  {
    path: 'sellerProfileId',
    select:
      'displayName ratingAverage ratingCount city state emailVerified kycStatus isVerifiedSeller businessVerified',
  },
];

// @desc    Build homepage/explore buckets: trending, newlyAdded, budget, featured, geo nearby, recent & rule-based recs
// @layer   Service
// @access  Public (Optional Auth)
// Ye function discovery service ke 'getDiscoveryCollections' operation se related hai — trending, nearby geo listings, recently viewed aur rule-based personalized buckets return karta hai.
export async function getDiscoveryCollections(viewerUser = null, params = {}) {
  const { lat, lng, radiusKm = 50, city } = params;
  const excludedIds = await getExcludedPublicSellerIds();
  const activeFilter = buildPublicActiveFilter(excludedIds);

  const [trending, newlyAdded, budgetFriendly, featured, historyDoc, savedSearches] =
    await Promise.all([
      Listing.find(activeFilter)
        .sort({ viewsCount: -1, favouritesCount: -1, enquiriesCount: -1 })
        .limit(8)
        .populate(POPULATE_SPEC)
        .lean(),
      Listing.find(activeFilter)
        .sort({ publishedAt: -1, createdAt: -1 })
        .limit(8)
        .populate(POPULATE_SPEC)
        .lean(),
      Listing.find({ ...activeFilter, price: { $gt: 0, $lte: 20000 } })
        .sort({ price: 1, 'activePromotion.boostScore': -1 })
        .limit(8)
        .populate(POPULATE_SPEC)
        .lean(),
      Listing.find({ ...activeFilter, 'activePromotion.boostScore': { $gt: 0 } })
        .sort({ 'activePromotion.boostScore': -1, createdAt: -1 })
        .limit(8)
        .populate(POPULATE_SPEC)
        .lean(),
      viewerUser ? BrowsingHistory.findOne({ userId: viewerUser._id }).lean() : null,
      viewerUser ? SavedSearch.find({ userId: viewerUser._id }).limit(10).lean() : [],
    ]);

  let nearby = [];
  const refLat = Number(lat ?? viewerUser?.preferredLocation?.lat);
  const refLng = Number(lng ?? viewerUser?.preferredLocation?.lng);
  const radius = Math.min(500, Math.max(2, Number(radiusKm || viewerUser?.preferredLocation?.radiusKm || 50)));
  if (Number.isFinite(refLat) && Number.isFinite(refLng) && refLat !== 0 && refLng !== 0) {
    const geoRaw = await Listing.find({
      ...activeFilter,
      geo: {
        $geoWithin: {
          $centerSphere: [[refLng, refLat], radius / 6378.1],
        },
      },
    })
      .limit(8)
      .populate(POPULATE_SPEC)
      .lean();
    nearby = geoRaw.map((doc) => {
      const obj = typeof doc.toObject === 'function' ? doc.toObject() : { ...doc };
      if (obj.geo?.coordinates?.length === 2) {
        obj.distanceKm = haversineDistanceKm(
          refLat,
          refLng,
          obj.geo.coordinates[1],
          obj.geo.coordinates[0]
        );
      }
      return obj;
    });
  } else if (city || viewerUser?.preferredLocation?.city) {
    const targetCity = (city || viewerUser?.preferredLocation?.city || '').trim();
    if (targetCity) {
      nearby = await Listing.find({
        ...activeFilter,
        'location.city': new RegExp(targetCity.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'),
      })
        .sort({ createdAt: -1 })
        .limit(8)
        .populate(POPULATE_SPEC)
        .lean();
    }
  }

  // Recently viewed details
  let recentlyViewed = [];
  if (historyDoc?.recentlyViewed?.length) {
    const ids = historyDoc.recentlyViewed.map((r) => r.listingId).slice(0, 8);
    const rvDocs = await Listing.find({
      _id: { $in: ids },
      ...(excludedIds.length ? { sellerId: { $nin: excludedIds } } : {}),
      status: { $in: [LISTING_STATUSES.ACTIVE, LISTING_STATUSES.SOLD] },
    })
      .populate(POPULATE_SPEC)
      .lean();
    const rvMap = new Map(rvDocs.map((d) => [d._id.toString(), d]));
    recentlyViewed = ids.map((id) => rvMap.get(id.toString())).filter(Boolean);
  }

  // Rule-based personalization engine (no fake AI labels)
  const shareActivity = viewerUser?.privacyPreferences?.shareActivityForRecommendations !== false;
  let recommendedForYou = [];
  const preferredCats = new Set();
  if (viewerUser && shareActivity) {
    (historyDoc?.recentlyViewed || []).forEach((v) => v.category && preferredCats.add(v.category));
    (historyDoc?.searchHistory || []).forEach((s) => s.category && preferredCats.add(s.category));
    (savedSearches || []).forEach((ss) => ss.category && ss.category !== 'ALL' && preferredCats.add(ss.category));
  }

  if (preferredCats.size > 0) {
    recommendedForYou = await Listing.find({
      ...activeFilter,
      category: { $in: Array.from(preferredCats) },
      ...(viewerUser
        ? { sellerId: { $nin: [...excludedIds, viewerUser._id] } }
        : excludedIds.length
          ? { sellerId: { $nin: excludedIds } }
          : {}),
    })
      .sort({ 'activePromotion.boostScore': -1, viewsCount: -1, createdAt: -1 })
      .limit(8)
      .populate(POPULATE_SPEC)
      .lean();
  }

  // Fallback to curated popular + fresh listings when user has no history
  if (!recommendedForYou.length) {
    recommendedForYou = trending.length ? trending.slice(0, 8) : newlyAdded.slice(0, 8);
  }

  const recentSearchCategories = Array.from(
    new Set(
      (historyDoc?.searchHistory || [])
        .map((s) => s.category || s.query)
        .filter(Boolean)
    )
  ).slice(0, 6);

  return {
    engine: preferredCats.size > 0 ? 'rule_based_personalized' : 'rule_based_popular_fallback',
    trending,
    newlyAdded,
    budgetFriendly,
    featured,
    nearby,
    recentlyViewed,
    recommendedForYou,
    recentSearchCategories,
  };
}

// @desc    Fetch similar category listings, lower-priced alternatives & other items from same seller
// @layer   Service
// @access  Public
// Ye function discovery service ke 'getSimilarAndAlternativeListings' operation se related hai — product page par similar ads, budget alternatives aur seller ke baaki products laata hai.
export async function getSimilarAndAlternativeListings(listingId) {
  const base = await Listing.findById(listingId)
    .select('category subcategory price brand location.city sellerId')
    .lean();
  if (!base) throw new ApiError(404, 'Listing not found');
  const excludedIds = await getExcludedPublicSellerIds();
  const baseActive = buildPublicActiveFilter(excludedIds);

  const [similar, alternatives, moreFromSeller] = await Promise.all([
    Listing.find({
      ...baseActive,
      _id: { $ne: base._id },
      category: base.category,
      price: { $gte: Math.max(0, base.price * 0.5), $lte: Math.max(100, base.price * 1.6) },
    })
      .sort({ 'activePromotion.boostScore': -1, viewsCount: -1 })
      .limit(4)
      .populate(POPULATE_SPEC)
      .lean(),
    Listing.find({
      ...baseActive,
      _id: { $ne: base._id },
      $or: [{ brand: base.brand || '__none__' }, { category: base.category }],
      price: { $lt: base.price },
    })
      .sort({ price: -1 })
      .limit(4)
      .populate(POPULATE_SPEC)
      .lean(),
    excludedIds.some((id) => id.toString() === base.sellerId.toString())
      ? Promise.resolve([])
      : Listing.find({
          ...baseActive,
          _id: { $ne: base._id },
          sellerId: base.sellerId,
        })
          .sort({ createdAt: -1 })
          .limit(4)
          .populate(POPULATE_SPEC)
          .lean(),
  ]);

  return { similar, alternatives, moreFromSeller };
}

// @desc    Load up to 4 listings side-by-side highlighting differing attributes & best value item
// @layer   Service
// @access  Public
// Ye function discovery service ke 'compareListingsByIds' operation se related hai — selected products ki specs aur keemat side-by-side compare karke bestValueListingId nikalta hai.
export async function compareListingsByIds(ids = []) {
  const uniqueIds = Array.from(new Set(ids.filter(Boolean))).slice(0, 4);
  if (uniqueIds.length === 0) {
    return { items: [], specKeys: [], differingKeys: [], bestValueListingId: null };
  }

  const excludedIds = await getExcludedPublicSellerIds();
  const items = await Listing.find({
    _id: { $in: uniqueIds },
    ...(excludedIds.length ? { sellerId: { $nin: excludedIds } } : {}),
    status: { $in: [LISTING_STATUSES.ACTIVE, LISTING_STATUSES.SOLD] },
  })
    .populate('sellerId', 'name profileImage location.city')
    .populate('sellerProfileId', 'displayName ratingAverage ratingCount isVerifiedSeller businessVerified kycStatus')
    .lean();

  const specSet = new Set();
  for (const item of items) {
    Object.keys(item.specifications || {}).forEach((k) => specSet.add(k));
  }
  const specKeys = Array.from(specSet);

  const differingKeys = [];
  if (items.length >= 2) {
    if (new Set(items.map((i) => i.price)).size > 1) differingKeys.push('price');
    if (new Set(items.map((i) => i.brand)).size > 1) differingKeys.push('brand');
    if (new Set(items.map((i) => i.condition)).size > 1) differingKeys.push('condition');
    if (new Set(items.map((i) => i.location?.city)).size > 1) differingKeys.push('city');
    for (const key of specKeys) {
      if (new Set(items.map((i) => String(i.specifications?.[key] ?? '—'))).size > 1) {
        differingKeys.push(`spec:${key}`);
      }
    }
  }

  let bestValueListingId = null;
  if (items.length >= 2) {
    const priced = items.filter((i) => i.price > 0 && i.status === LISTING_STATUSES.ACTIVE);
    if (priced.length >= 2) {
      const sorted = [...priced].sort((a, b) => a.price - b.price);
      if (sorted[0].price < sorted[sorted.length - 1].price) {
        bestValueListingId = sorted[0]._id.toString();
      }
    }
  }

  return { items, specKeys, differingKeys, bestValueListingId };
}

const KNOWN_VOICE_CITIES = [
  'indore', 'bhopal', 'mumbai', 'delhi', 'new delhi', 'noida', 'gurgaon', 'gurugram',
  'bengaluru', 'bangalore', 'pune', 'hyderabad', 'chennai', 'kolkata', 'jaipur',
  'ahmedabad', 'surat', 'lucknow', 'chandigarh', 'kochi', 'nagpur',
];

const CATEGORY_KEYWORD_MAP = [
  { category: 'Mobiles & Tablets', keys: ['mobile', 'phone', 'iphone', 'samsung', 'oneplus', 'redmi', 'pixel', 'tablet', 'ipad'] },
  { category: 'Computers & Laptops', keys: ['laptop', 'macbook', 'dell', 'lenovo', 'hp', 'asus', 'computer', 'pc', 'desktop', 'monitor'] },
  { category: 'Electronics', keys: ['camera', 'sony', 'speaker', 'headphone', 'earbuds', 'airpods', 'tv', 'television', 'watch', 'electronic', 'gadget', 'console', 'ps5'] },
  { category: 'Vehicles', keys: ['car', 'bike', 'scooter', 'activa', 'bullet', 'royal enfield', 'hyundai', 'maruti', 'honda', 'vehicle', 'scooty'] },
  { category: 'Furniture', keys: ['sofa', 'bed', 'table', 'chair', 'wardrobe', 'almari', 'desk', 'furniture'] },
  { category: 'Home Appliances', keys: ['fridge', 'refrigerator', 'washing machine', 'ac', 'air conditioner', 'microwave', 'oven', 'appliance'] },
  { category: 'Fashion', keys: ['jacket', 'shoes', 'sneaker', 'dress', 'saree', 'kurta', 'watch', 'bag', 'handbag', 'clothes', 'fashion'] },
  { category: 'Books & Hobbies', keys: ['book', 'novel', 'guitar', 'cycle', 'bicycle', 'hobby'] },
  { category: 'Properties', keys: ['flat', 'apartment', 'house', 'room', 'rent', 'pg', 'property'] },
  { category: 'Sports Equipment', keys: ['cricket', 'badminton', 'gym', 'treadmill', 'dumbbell', 'sports'] },
];

// @desc    Parse English/Hinglish voice search transcript into clean category, city, maxPrice, condition & query filters
// @layer   Service
// @access  Public
// Ye function discovery service ke 'parseVoiceMarketplaceQuery' operation se related hai — boley gaye Hinglish/English phrases ("20k ke andar Indore mein iPhone") ko structured search filters mein badalta hai.
export function parseVoiceMarketplaceQuery(rawText = '') {
  const original = String(rawText || '').trim();
  const lower = original.toLowerCase().replace(/,/g, '');

  let city = '';
  for (const c of KNOWN_VOICE_CITIES) {
    const regex = new RegExp(`\\b${c}\\b`, 'i');
    if (regex.test(lower)) {
      city = c === 'bangalore' ? 'Bengaluru' : c === 'gurgaon' ? 'Gurugram' : c.replace(/\b\w/g, (m) => m.toUpperCase());
      break;
    }
  }

  let category = '';
  for (const group of CATEGORY_KEYWORD_MAP) {
    for (const kw of group.keys) {
      if (new RegExp(`\\b${kw}s?\\b`, 'i').test(lower)) {
        if (!category) category = group.category;
      }
    }
  }

  let maxPrice = '';
  const priceMatch =
    lower.match(/(?:under|below|less\s+than|upto|up\s*to|budget|max|ke\s+andar|se\s+kam|tak)\s*₹?\s*(\d+(?:\.\d+)?)\s*(k|hajar|hazaar|lakh)?/i) ||
    lower.match(/₹?\s*(\d+(?:\.\d+)?)\s*(k|hajar|hazaar|lakh)?\s*(?:rupaye|rupees|rs)?\s*(?:ke\s+andar|se\s+kam|tak|under|below)/i);

  if (priceMatch) {
    let num = Number(priceMatch[1]);
    const unit = (priceMatch[2] || '').toLowerCase();
    if (unit === 'k' || unit === 'hajar' || unit === 'hazaar') num *= 1000;
    else if (unit === 'lakh') num *= 100000;
    else if (num < 200 && /\b(k|hajar|hazaar)\b/i.test(lower)) num *= 1000;
    if (Number.isFinite(num) && num > 0) {
      maxPrice = String(Math.round(num));
    }
  }

  let condition = '';
  if (/\b(like\s+new|mint|unboxed)\b/i.test(lower)) condition = 'Like New';
  else if (/\b(brand\s+new|naya|new)\b/i.test(lower) && !/\bused|second\s*-?\s*hand|purana\b/i.test(lower)) condition = 'New';
  else if (/\b(second\s*-?\s*hand|used|purana|purani|good)\b/i.test(lower)) condition = 'Good';
  else if (/\bfair\b/i.test(lower)) condition = 'Fair';

  const genericCategoryNouns = new Set([
    'mobile', 'mobiles', 'phone', 'phones', 'laptop', 'laptops', 'computer', 'computers',
    'car', 'cars', 'bike', 'bikes', 'vehicle', 'vehicles', 'furniture', 'electronics',
    'electronic', 'appliance', 'appliances', 'clothes', 'fashion', 'book', 'books', 'sports',
  ]);
  const stopWords = new Set([
    'mujhe', 'chahiye', 'dikhao', 'dikhana', 'dikha', 'find', 'show', 'me', 'search', 'for', 'a', 'an', 'the',
    'in', 'mein', 'me', 'ke', 'andar', 'se', 'kam', 'tak', 'under', 'below', 'upto', 'rupaye',
    'rupees', 'rs', 'second', 'hand', 'used', 'good', 'fair', 'new', 'like', 'mint', 'price',
    'near', 'pas', 'paas', 'k', 'hajar', 'hazaar', 'lakh', 'want', 'buy', 'kharidna', 'hai',
    'with', 'wala', 'wali', 'budget', 'around', 'please', 'pls', 'ke', 'sasta',
  ]);
  const cityTokens = new Set(city.toLowerCase().split(/\s+/).filter(Boolean));
  const tokens = lower
    .replace(/[₹,.!?"'()-]/g, ' ')
    .split(/\s+/)
    .filter(
      (t) =>
        t &&
        !stopWords.has(t) &&
        !cityTokens.has(t) &&
        (!category || !genericCategoryNouns.has(t)) &&
        t !== maxPrice &&
        !/^\d+k?$/.test(t)
    );

  const query = tokens.join(' ').trim();

  let intent = 'SEARCH_PRODUCT';
  if (category && !query && !maxPrice && !city) intent = 'CATEGORY_SEARCH';
  else if (maxPrice && !query && !category) intent = 'PRICE_FILTER';
  else if (city && !query && !category) intent = 'LOCATION_FILTER';
  else if (condition && !query && !category) intent = 'CONDITION_FILTER';

  return {
    transcript: original,
    intent,
    filters: {
      q: query,
      category,
      maxPrice,
      city,
      condition,
    },
    parserMode: 'rule_based_multilingual_parser',
  };
}
