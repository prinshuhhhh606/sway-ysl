import mongoose from 'mongoose';

// @desc    Product Listing Lifecycle Statuses Enum
// @layer   Model / Constants
// @access  Internal (Listing Workflow)
// Ye constants Listing model ke 'listing status enum' operation se related hai — draft, approval queue, active, sold, expired aur blocked states define karta hai.
export const LISTING_STATUSES = Object.freeze({
  DRAFT: 'DRAFT',
  PENDING_APPROVAL: 'PENDING_APPROVAL',
  ACTIVE: 'ACTIVE',
  RESERVED: 'RESERVED',
  REJECTED: 'REJECTED',
  SOLD: 'SOLD',
  EXPIRED: 'EXPIRED',
  REMOVED: 'REMOVED',
  SUSPENDED: 'SUSPENDED',
  BLOCKED: 'BLOCKED',
  INACTIVE: 'INACTIVE',
});

// @desc    Listing Inventory Availability Statuses Enum
// @layer   Model / Constants
// @access  Internal (Inventory Control)
// Ye constants Listing model ke 'inventory status enum' operation se related hai — stock ke AVAILABLE, RESERVED, SOLD aur OUT_OF_STOCK states define karta hai.
export const INVENTORY_STATUSES = Object.freeze({
  AVAILABLE: 'AVAILABLE',
  RESERVED: 'RESERVED',
  SOLD: 'SOLD',
  OUT_OF_STOCK: 'OUT_OF_STOCK',
});

// @desc    Listing Product Conditions & Price Type Enums
// @layer   Model / Constants
// @access  Internal (Catalog Attributes)
// Ye constants Listing model ke 'condition & pricing enums' operation se related hai — product condition aur fixed/negotiable pricing types define karta hai.
export const LISTING_CONDITIONS = ['New', 'Like New', 'Good', 'Fair'];
export const PRICE_TYPES = ['Fixed', 'Negotiable'];

// @desc    Listing Media Image Sub-Schema
// @layer   Model / Sub-Schema
// @access  Database Layer (MongoDB)
// Ye sub-schema Listing model ke 'product image gallery' operation se related hai — har uploaded photo ka URL, cover flag aur display order store karta hai.
const imageSchema = new mongoose.Schema(
  {
    url: { type: String, required: true },
    filename: { type: String, default: '' },
    isCover: { type: Boolean, default: false },
    order: { type: Number, default: 0 },
  },
  { _id: false }
);

// @desc    Per-Day Listing Engagement Sub-Schema
// @layer   Model / Sub-Schema
// @access  Database Layer (MongoDB)
// Ye sub-schema Listing model ke 'daily listing telemetry' operation se related hai — har date ke views, unique views aur enquiries count store karta hai.
const dailyStatSchema = new mongoose.Schema(
  {
    date: { type: String, required: true },
    views: { type: Number, default: 0 },
    uniqueViews: { type: Number, default: 0 },
    enquiries: { type: Number, default: 0 },
  },
  { _id: false }
);

const listingStatusHistorySchema = new mongoose.Schema(
  {
    status: {
      type: String,
      enum: Object.values(LISTING_STATUSES),
      required: true,
    },
    actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    actorRole: {
      type: String,
      enum: ['SELLER', 'ADMIN', 'SUPER_ADMIN', 'SYSTEM'],
      default: 'SYSTEM',
    },
    reason: { type: String, trim: true, default: '', maxlength: 500 },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

// @desc    Marketplace Product Listing Schema
// @layer   Model / Schema
// @access  Database Layer (MongoDB)
// Ye schema Listing model ke 'C2C product catalog storage' operation se related hai — seller product details, pricing, stock, geo location, SEO aur moderation metadata store karta hai.
const listingSchema = new mongoose.Schema(
  {
    sellerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    sellerProfileId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Seller',
      default: null,
    },
    title: {
      type: String,
      required: [true, 'Product title is required'],
      trim: true,
      minlength: 3,
      maxlength: 140,
    },
    brand: { type: String, trim: true, default: '', maxlength: 80 },
    model: { type: String, trim: true, default: '', maxlength: 80 },
    category: { type: String, required: true, trim: true, index: true },
    subcategory: { type: String, trim: true, default: '', maxlength: 80 },
    description: {
      type: String,
      required: [true, 'Product description is required'],
      trim: true,
      minlength: 10,
      maxlength: 5000,
    },
    condition: {
      type: String,
      enum: LISTING_CONDITIONS,
      default: 'Good',
    },
    ageOfProduct: { type: String, trim: true, default: '', maxlength: 60 },
    warrantyAvailable: { type: Boolean, default: false },
    price: { type: Number, required: true, min: 0 },
    previousPrice: { type: Number, min: 0, default: null },
    priceDropAt: { type: Date, default: null },
    originalPrice: { type: Number, min: 0, default: null },
    negotiable: { type: Boolean, default: false },
    priceType: { type: String, enum: PRICE_TYPES, default: 'Fixed' },
    checkoutEnabled: { type: Boolean, default: true },
    images: {
      type: [imageSchema],
      default: [],
      validate: {
        // @desc    Maximum Listing Images Array Validator
        // @layer   Model / Schema Validator
        // @access  Internal (Data Integrity)
        // Ye validator Listing model ke 'image limit enforcement' operation se related hai — ensure karta hai ki ek listing me maximum 10 images hi attach ho sakein.
        validator: (arr) => arr.length <= 10,
        message: 'A listing can have at most 10 images',
      },
    },
    videoUrl: { type: String, trim: true, default: '' },
    location: {
      state: { type: String, trim: true, default: '' },
      city: { type: String, trim: true, default: '', index: true },
      area: { type: String, trim: true, default: '' },
      pincode: { type: String, trim: true, default: '' },
      lat: { type: Number, default: null },
      lng: { type: Number, default: null },
    },
    geo: {
      type: {
        type: String,
        enum: ['Point'],
      },
      coordinates: {
        type: [Number],
      },
    },
    specifications: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    shippingWeightKg: { type: Number, min: 0, default: null },
    dimensions: {
      lengthCm: { type: Number, min: 0, default: null },
      widthCm: { type: Number, min: 0, default: null },
      heightCm: { type: Number, min: 0, default: null },
    },
    supportedDeliveryMethods: {
      type: [String],
      enum: ['SWAYYSL_DELIVERY', 'SELLER_DELIVERY', 'SELF_PICKUP', 'MUTUAL_ARRANGEMENT'],
      default: () => ['SWAYYSL_DELIVERY', 'SELLER_DELIVERY', 'SELF_PICKUP', 'MUTUAL_ARRANGEMENT'],
    },
    sku: { type: String, trim: true, default: '', maxlength: 64, index: true },
    inventoryQuantity: { type: Number, default: 1, min: 0 },
    reservedQuantity: { type: Number, default: 0, min: 0 },
    inventoryStatus: {
      type: String,
      enum: Object.values(INVENTORY_STATUSES),
      default: INVENTORY_STATUSES.AVAILABLE,
      index: true,
    },
    lowInventoryThreshold: { type: Number, default: 1, min: 0 },
    branchName: { type: String, trim: true, default: 'Main Store', maxlength: 80 },
    scheduledPublishAt: { type: Date, default: null, index: true },
    expiryReminderSentAt: { type: Date, default: null },
    lastAutoSavedAt: { type: Date, default: null },
    seoTitle: { type: String, trim: true, default: '', maxlength: 160 },
    seoDescription: { type: String, trim: true, default: '', maxlength: 320 },
    tags: { type: [String], default: [] },
    qualityScore: { type: Number, default: 0, min: 0, max: 100 },
    completenessPercent: { type: Number, default: 0, min: 0, max: 100 },
    seoSuggestions: { type: [String], default: [] },
    duplicateHash: { type: String, default: '', index: true },
    prohibitedFlags: { type: [String], default: [] },
    reportCount: { type: Number, default: 0, min: 0 },
    status: {
      type: String,
      enum: Object.values(LISTING_STATUSES),
      default: LISTING_STATUSES.DRAFT,
      index: true,
    },
    previousStatus: { type: String, default: '' },
    statusHistory: { type: [listingStatusHistorySchema], default: [] },
    rejectionReason: { type: String, trim: true, default: '' },
    moderatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    moderatedAt: { type: Date, default: null },
    publishedAt: { type: Date, default: null },
    expiresAt: { type: Date, default: null },
    soldAt: { type: Date, default: null },
    viewsCount: { type: Number, default: 0, min: 0 },
    uniqueViewsCount: { type: Number, default: 0, min: 0 },
    impressionsCount: { type: Number, default: 0, min: 0 },
    shareClicksCount: { type: Number, default: 0, min: 0 },
    contactClicksCount: { type: Number, default: 0, min: 0 },
    viewerFingerprints: { type: [String], select: false, default: [] },
    enquiriesCount: { type: Number, default: 0, min: 0 },
    favouritesCount: { type: Number, default: 0, min: 0 },
    favouritedBy: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    dailyStats: { type: [dailyStatSchema], default: [] },
    activePromotion: {
      planKey: { type: String, default: '' },
      planTitle: { type: String, default: '' },
      promotionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Promotion', default: null },
      boostScore: { type: Number, default: 0 },
      expiresAt: { type: Date, default: null },
    },
  },
  { timestamps: true }
);

listingSchema.index({
  title: 'text',
  brand: 'text',
  model: 'text',
  description: 'text',
  category: 'text',
  'location.city': 'text',
  'location.area': 'text',
});

listingSchema.index({ status: 1, 'activePromotion.boostScore': -1, createdAt: -1 });
listingSchema.index({ sellerId: 1, createdAt: -1 });
listingSchema.index({ sellerId: 1, status: 1, createdAt: -1 });
listingSchema.index({ geo: '2dsphere' }, { sparse: true });

const CITY_CENTER_COORDS = {
  indore: [75.8577, 22.7196],
  bhopal: [77.4126, 23.2599],
  mumbai: [72.8777, 19.076],
  delhi: [77.209, 28.6139],
  'new delhi': [77.209, 28.6139],
  bengaluru: [77.5946, 12.9716],
  bangalore: [77.5946, 12.9716],
  pune: [73.8567, 18.5204],
  hyderabad: [78.4867, 17.385],
  jaipur: [75.7873, 26.9124],
  ahmedabad: [72.5714, 23.0225],
  chennai: [80.2707, 13.0827],
  kolkata: [88.3639, 22.5726],
  surat: [72.8311, 21.1702],
  lucknow: [80.9462, 26.8467],
  chandigarh: [76.7794, 30.7333],
};

// @desc    Sync 2dsphere GeoJSON Point Pre-Save Hook
// @layer   Model / Mongoose Pre-Hook
// @access  Internal (Geo-Indexing)
// Ye hook Listing model ke 'geo coordinate synchronization' operation se related hai — save se pehle explicit lat/lng ya city center coordinates ko 2dsphere Point me sync karta hai.
listingSchema.pre('save', function syncGeoCoordinates() {
  const lat = Number(this.location?.lat);
  const lng = Number(this.location?.lng);
  if (Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
    this.geo = { type: 'Point', coordinates: [lng, lat] };
  } else {
    const cityKey = (this.location?.city || '').trim().toLowerCase();
    const cityCoords = CITY_CENTER_COORDS[cityKey];
    if (cityCoords) {
      this.geo = { type: 'Point', coordinates: cityCoords };
    } else {
      this.geo = undefined;
    }
  }
});

listingSchema.pre('save', function recordStatusTransition() {
  if (!this.isModified('status')) return;
  this.statusHistory.push({
    status: this.status,
    actorId: this.$locals.statusActorId || null,
    actorRole: this.$locals.statusActorRole || 'SYSTEM',
    reason: this.$locals.statusReason || '',
  });
});

export const Listing = mongoose.model('Listing', listingSchema);
