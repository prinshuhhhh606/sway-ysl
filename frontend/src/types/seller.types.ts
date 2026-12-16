export type ListingStatus =
  | 'DRAFT'
  | 'PENDING_APPROVAL'
  | 'ACTIVE'
  | 'RESERVED'
  | 'REJECTED'
  | 'SOLD'
  | 'EXPIRED'
  | 'REMOVED'
  | 'SUSPENDED'
  | 'BLOCKED'
  | 'INACTIVE';

export type InventoryStatus = 'AVAILABLE' | 'RESERVED' | 'SOLD' | 'OUT_OF_STOCK';
export type ListingCondition = 'New' | 'Like New' | 'Good' | 'Fair';

export interface CategorySpecField {
  key: string;
  label: string;
  type: 'text' | 'number' | 'select';
  options?: string[];
  required?: boolean;
  placeholder?: string;
}

export interface CategoryItem {
  _id: string;
  name: string;
  slug: string;
  description: string;
  icon: string;
  subcategories: string[];
  policyNote?: string;
  specFields: CategorySpecField[];
  isActive?: boolean;
}

export interface ListingImage {
  url: string;
  filename?: string;
  isCover: boolean;
  order: number;
}

export interface ListingItem {
  _id: string;
  sellerId: string | { _id: string; name: string; profileImage?: string; location?: { city?: string } };
  sellerProfileId?: {
    displayName?: string;
    businessName?: string;
    about?: string;
    city?: string;
    state?: string;
    memberSince?: string;
    ratingAverage?: number;
    ratingCount?: number;
    emailVerified?: boolean;
    phoneVerified?: boolean;
    kycStatus?: string;
    isVerifiedSeller?: boolean;
    businessVerified?: boolean;
    phone?: string;
  };
  title: string;
  brand: string;
  model: string;
  category: string;
  subcategory: string;
  description: string;
  condition: ListingCondition;
  ageOfProduct: string;
  warrantyAvailable: boolean;
  price: number;
  originalPrice?: number | null;
  negotiable: boolean;
  priceType: 'Fixed' | 'Negotiable';
  checkoutEnabled: boolean;
  shippingWeightKg?: number | null;
  dimensions?: {
    lengthCm?: number | null;
    widthCm?: number | null;
    heightCm?: number | null;
  };
  supportedDeliveryMethods?: DeliveryMethodType[];
  images: ListingImage[];
  videoUrl?: string;
  location: {
    state: string;
    city: string;
    area: string;
    pincode: string;
    lat?: number | null;
    lng?: number | null;
  };
  specifications: Record<string, string | number | boolean>;
  sku?: string;
  inventoryQuantity?: number;
  reservedQuantity?: number;
  inventoryStatus?: InventoryStatus;
  lowInventoryThreshold?: number;
  branchName?: string;
  scheduledPublishAt?: string | null;
  lastAutoSavedAt?: string | null;
  seoTitle?: string;
  seoDescription?: string;
  tags?: string[];
  qualityScore?: number;
  completenessPercent?: number;
  seoSuggestions?: string[];
  prohibitedFlags?: string[];
  status: ListingStatus;
  rejectionReason?: string;
  publishedAt?: string | null;
  expiresAt?: string | null;
  soldAt?: string | null;
  impressionsCount?: number;
  viewsCount: number;
  uniqueViewsCount: number;
  enquiriesCount: number;
  favouritesCount: number;
  shareClicksCount?: number;
  contactClicksCount?: number;
  activePromotion?: {
    planKey?: string;
    planTitle?: string;
    boostScore?: number;
    expiresAt?: string | null;
  };
  createdAt: string;
  updatedAt: string;
}

export interface ListingTemplateItem {
  _id: string;
  name: string;
  category: string;
  subcategory?: string;
  brand?: string;
  condition?: ListingCondition;
  priceType?: 'Fixed' | 'Negotiable';
  descriptionTemplate?: string;
  location?: { state?: string; city?: string; area?: string; pincode?: string };
  specifications?: Record<string, string>;
  tags?: string[];
  createdAt: string;
}

export interface ListingVersionItem {
  _id: string;
  listingId: string;
  versionNumber: number;
  snapshot: Partial<ListingItem>;
  changedBy?: { _id: string; name: string };
  changeSummary: string;
  createdAt: string;
}

export type OfferStatus = 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'COUNTERED' | 'EXPIRED' | 'WITHDRAWN';

export interface OfferItem {
  _id: string;
  listingId: {
    _id: string;
    title: string;
    price: number;
    images: ListingImage[];
    status: string;
    inventoryStatus?: InventoryStatus;
    inventoryQuantity?: number;
    reservedQuantity?: number;
  };
  sellerId: string | { _id: string; name: string; profileImage?: string };
  buyerId: { _id: string; name: string; profileImage?: string; location?: { city?: string } };
  offerId?: string | null;
  orderId?: string | null;
  conversationId?: string | null;
  originalListingPrice: number;
  offeredPrice: number;
  counterPrice?: number | null;
  quantity: number;
  note?: string;
  sellerNote?: string;
  status: OfferStatus;
  expiresAt: string;
  respondedAt?: string | null;
  history: Array<{
    action: string;
    actorRole: 'BUYER' | 'SELLER' | 'SYSTEM';
    price?: number | null;
    note?: string;
    createdAt: string;
  }>;
  createdAt: string;
}

export interface ReservationItem {
  _id: string;
  listingId: { _id: string; title: string; price: number; images: ListingImage[]; status: string; inventoryStatus?: InventoryStatus };
  buyerId?: { _id: string; name: string } | null;
  quantity: number;
  note?: string;
  status: 'ACTIVE' | 'RELEASED' | 'EXPIRED' | 'CONVERTED_TO_ORDER';
  expiresAt: string;
  createdAt: string;
}

export type LeadStatus = 'NEW' | 'CONTACTED' | 'NEGOTIATING' | 'CONVERTED' | 'LOST';
export type LeadPriority = 'LOW' | 'MEDIUM' | 'HIGH';

export interface BuyerLeadItem {
  _id: string;
  buyerId?: {
    _id: string;
    name: string;
    profileImage?: string;
    location?: { city?: string };
    email?: string;
    phone?: string;
  };
  listingId?: {
    _id: string;
    title: string;
    price: number;
    images: ListingImage[];
    status: string;
  } | null;
  conversationId?: {
    _id: string;
    lastMessageText?: string;
    lastMessageAt?: string;
    unreadBySeller?: number;
  } | null;
  source: string;
  status: LeadStatus;
  priority: LeadPriority;
  contactConsentGranted: boolean;
  lastContactAt: string;
  followUpAt?: string | null;
  enquiryCount: number;
  responseCount: number;
  isRepeatBuyer: boolean;
  notes: Array<{
    _id: string;
    text: string;
    authorId?: { _id?: string; name?: string } | string;
    createdAt: string;
  }>;
  createdAt: string;
}

export interface StoreBranch {
  _id?: string;
  branchName: string;
  city: string;
  state: string;
  pincode: string;
  address: string;
  phone?: string;
  isPrimary?: boolean;
}

export interface SellerStoreItem {
  _id?: string;
  userId?: string;
  sellerUserId?: string;
  storeName: string;
  username: string;
  displayName?: string;
  logoUrl: string;
  bannerUrl: string;
  description: string;
  businessInfo?: {
    legalName?: string;
    gstNumber?: string;
    businessType?: string;
    supportEmail?: string;
    supportHours?: string;
  };
  branches?: StoreBranch[];
  socialLinks?: {
    whatsapp?: string;
    instagram?: string;
    facebook?: string;
    website?: string;
  };
  publicContactPreferences?: {
    showPhone?: boolean;
    showEmail?: boolean;
    showAddress?: boolean;
    showSoldListings?: boolean;
    allowOffers?: boolean;
  };
  featuredListingIds?: string[];
  location?: { city?: string; state?: string; address?: string };
  verification?: {
    emailVerified?: boolean;
    phoneVerified?: boolean;
    kycVerified?: boolean;
    isVerifiedSeller?: boolean;
    businessVerified?: boolean;
  };
  ratingAverage?: number;
  ratingCount?: number;
  memberSince?: string;
  followersCount?: number;
  isFollowing?: boolean;
  isFeaturedStore?: boolean;
  showSoldListings?: boolean;
  allowOffers?: boolean;
  publicPhone?: string;
  publicEmail?: string;
  viewCount?: number;
  contactClicks?: number;
}

export interface SellerReviewItem {
  _id: string;
  rating: number;
  title?: string;
  comment: string;
  isVerifiedTransaction?: boolean;
  sellerResponse?: string;
  sellerRespondedAt?: string | null;
  moderationStatus?: 'VISIBLE' | 'FLAGGED' | 'HIDDEN';
  buyerId?: { name: string; profileImage?: string; location?: { city?: string } };
  listingId?: { _id: string; title: string } | null;
  createdAt: string;
}

export interface SellerCouponItem {
  _id: string;
  code: string;
  title?: string;
  discountType: 'PERCENT' | 'FLAT';
  discountValue: number;
  maxDiscountAmount?: number | null;
  minOrderAmount: number;
  maxUses: number;
  usedCount: number;
  expiresAt: string;
  isActive: boolean;
  createdAt: string;
}

export interface SellerCampaignItem {
  _id: string;
  campaignName: string;
  channel: 'WHATSAPP' | 'FACEBOOK' | 'INSTAGRAM' | 'QR_CODE' | 'DIRECT_LINK' | 'STOREFRONT';
  listingId?: { _id: string; title: string; price: number } | null;
  clicks: number;
  shareCount: number;
  qrScans: number;
  conversions: number;
  isActive: boolean;
  createdAt: string;
}

export type StaffRole = 'OWNER' | 'MANAGER' | 'LISTING_MANAGER' | 'SUPPORT_AGENT' | 'ANALYST';

export interface SellerStaffItem {
  _id: string;
  name: string;
  email: string;
  role: StaffRole;
  permissions: string[];
  assignedBranch: string;
  status: 'ACTIVE' | 'SUSPENDED' | 'REMOVED';
  staffUserId?: { _id: string; name: string; email: string; profileImage?: string };
  createdAt: string;
}

export interface SellerInvitationItem {
  _id: string;
  name: string;
  email: string;
  role: StaffRole;
  assignedBranch: string;
  status: 'PENDING' | 'ACCEPTED' | 'REVOKED' | 'EXPIRED';
  expiresAt: string;
  createdAt: string;
}

export interface SellerSession {
  sessionId: string;
  device: string;
  ip: string;
  locationHint?: string;
  isNewDevice?: boolean;
  isSuspicious?: boolean;
  suspiciousReason?: string;
  isActive?: boolean;
  rememberMe: boolean;
  createdAt: string;
  lastActiveAt: string;
}

export interface SellerVerificationInfo {
  emailVerified: boolean;
  phoneVerified: boolean;
  businessVerified: boolean;
  verificationBadge: 'NONE' | 'VERIFIED_SELLER' | 'VERIFIED_BUSINESS';
  kycStatus: 'unverified' | 'pending' | 'verified' | 'rejected';
  kycDocumentType?: string;
  kycDocumentLast4?: string;
  kycRejectionReason?: string;
  gstNumber?: string;
  twoFactorEnabled: boolean;
  suspensionStatus: 'ACTIVE' | 'SUSPENDED';
  suspensionReason?: string;
  appealStatus: 'NONE' | 'SUBMITTED' | 'APPROVED' | 'REJECTED';
  appealMessage?: string;
  appealAdminNote?: string;
  riskScore: number;
  securityEvents: Array<{
    event: string;
    severity: 'INFO' | 'WARNING' | 'CRITICAL';
    ip?: string;
    device?: string;
    details?: string;
    createdAt: string;
  }>;
}

export interface SellerProfile {
  id: string;
  userId: string;
  name: string;
  email: string;
  phone: string;
  storeName?: string;
  businessName: string;
  businessEmail?: string;
  businessPhone?: string;
  businessType?: 'INDIVIDUAL' | 'PROPRIETORSHIP' | 'PARTNERSHIP' | 'LLP' | 'PRIVATE_LIMITED';
  businessAddress?: {
    line1?: string;
    city?: string;
    state?: string;
    pincode?: string;
    country?: string;
  };
  gstNumber?: string;
  about: string;
  profileImage: string;
  address: string;
  city: string;
  state: string;
  pincode: string;
  emailVerified: boolean;
  phoneVerified: boolean;
  kycStatus: 'unverified' | 'pending' | 'verified' | 'rejected';
  verificationStatus?:
    | 'UNVERIFIED'
    | 'PENDING'
    | 'UNDER_REVIEW'
    | 'DOCUMENTS_REQUIRED'
    | 'VERIFIED'
    | 'REJECTED';
  approvalStatus?: 'PENDING' | 'UNDER_REVIEW' | 'APPROVED' | 'REJECTED' | 'SUSPENDED';
  isApproved?: boolean;
  isActive?: boolean;
  submittedAt?: string | null;
  rejectionReason?: string;
  rejectedBy?: string | null;
  rejectedAt?: string | null;
  approvedBy?: string | null;
  approvedAt?: string | null;
  suspendedBy?: string | null;
  suspendedAt?: string | null;
  resubmissionAllowed?: boolean;
  kycDocumentType?: string;
  kycDocumentLast4?: string;
  isVerifiedSeller?: boolean;
  businessVerified?: boolean;
  riskScore?: number;
  suspensionStatus?: 'ACTIVE' | 'SUSPENDED';
  suspensionReason?: string;
  memberSince: string;
  createdAt?: string;
  updatedAt?: string;
  ratingAverage: number;
  ratingCount: number;
  bankDetails: {
    accountHolderName: string;
    bankName: string;
    accountNumberMasked: string;
    accountLast4: string;
    ifscCode: string;
    upiId: string;
  };
  emailPreferences: {
    enquiries: boolean;
    orderUpdates: boolean;
    listingAlerts: boolean;
    promotions: boolean;
  };
  notificationPreferences: {
    inApp: boolean;
    email: boolean;
    push: boolean;
    soundEnabled: boolean;
  };
  privacySettings: {
    showPhoneToBuyers: boolean;
    showCityOnly: boolean;
    showOnlineStatus: boolean;
  };
  quickReplies?: Array<{ label: string; text: string }>;
  autoFaqEnabled?: boolean;
  autoFaqMessage?: string;
  blockedUsers: Array<{ _id: string; name: string; profileImage?: string; location?: { city?: string } }>;
  activeSessions: SellerSession[];
}

export interface SellerApplicationItem {
  _id: string;
  user: string;
  seller?: string | null;
  fullName: string;
  email: string;
  mobile: string;
  businessName?: string;
  sellerType: 'INDIVIDUAL' | 'BUSINESS' | 'PROPRIETORSHIP' | 'PARTNERSHIP' | 'LLP' | 'PRIVATE_LIMITED';
  address: {
    line1?: string;
    city?: string;
    state?: string;
    pincode?: string;
    country?: string;
  };
  identityVerification?: {
    documentType?: string;
    documentLast4?: string;
    gstNumber?: string;
    notes?: string;
  };
  documents?: Array<{
    _id?: string;
    label?: string;
    documentType: string;
    documentLast4?: string;
    mimeType?: string;
    status?: string;
    uploadedAt?: string;
  }>;
  termsAccepted: boolean;
  verificationStatus:
    | 'NOT_APPLIED'
    | 'PENDING_VERIFICATION'
    | 'APPROVED'
    | 'REJECTED'
    | 'SUSPENDED'
    | 'BLOCKED';
  rejectionReason?: string;
  reviewedBy?: { _id: string; name: string; email?: string } | string | null;
  reviewedAt?: string | null;
  history?: Array<{
    _id?: string;
    status: string;
    reason?: string;
    note?: string;
    actorId?: { _id?: string; name?: string; email?: string } | string | null;
    createdAt: string;
  }>;
  createdAt: string;
  updatedAt: string;
}

export interface SellerDashboardResponse {
  seller: SellerProfile;
  summary: {
    totalListings: number;
    totalActiveListings: number;
    pendingApproval: number;
    totalViews: number;
    totalEnquiries: number;
    totalFavourites: number;
    soldProducts: number;
    totalRevenue: number;
  };
  recentListings: ListingItem[];
  recentEnquiries: ConversationItem[];
  recentOrders: OrderItem[];
  listingPerformance: Array<{
    id: string;
    title: string;
    category: string;
    price: number;
    status: ListingStatus;
    views: number;
    enquiries: number;
    favourites: number;
    ctr: number;
  }>;
  monthlyCharts: Array<{
    key: string;
    month: string;
    views: number;
    enquiries: number;
  }>;
}

export interface ConversationItem {
  _id: string;
  listing: {
    _id: string;
    title: string;
    price: number;
    images: ListingImage[];
    status: ListingStatus;
    negotiable?: boolean;
    sellerId?: string;
    location?: { city?: string };
  };
  roleInConversation: 'seller' | 'buyer';
  otherUser: {
    id: string;
    name: string;
    profileImage: string;
    city: string;
    online: boolean;
    lastSeenAt?: string | null;
  };
  lastMessageText: string;
  lastMessageAt: string;
  unreadCount: number;
  isArchived: boolean;
  isBlocked: boolean;
  blockedByMe: boolean;
  suspiciousFlagged?: boolean;
  pinnedMessageIds?: string[];
  pinnedCount?: number;
}

export type DealStatus =
  | 'NEGOTIATING'
  | 'PENDING_CONFIRMATION'
  | 'SELLER_CONFIRMED'
  | 'CUSTOMER_PROCEEDING'
  | 'ORDER_CREATED'
  | 'PAYMENT_PENDING'
  | 'PAYMENT_CONFIRMED'
  | 'CONFIRMED'
  | 'REJECTED'
  | 'CANCELLED'
  | 'COMPLETED';

export interface DealItem {
  _id: string;
  dealNumber: string;
  listingId:
    | string
    | {
        _id: string;
        title: string;
        price: number;
        images: ListingImage[];
        status: ListingStatus;
        condition?: string;
        location?: { city?: string };
      };
  buyerId: string | { _id: string; name: string; profileImage?: string };
  sellerId: string | { _id: string; name: string; profileImage?: string };
  initiatedBy: string;
  initiatedByRole?: 'BUYER' | 'SELLER';
  offerId?: string | null;
  orderId?: string | null;
  conversationId?: string | null;
  finalAgreedPrice: number;
  currency: 'INR';
  status?: DealStatus;
  completionStatus?: 'NEGOTIATED' | 'BUYER_CONFIRMED' | 'SELLER_CONFIRMED' | 'COMPLETED' | 'CANCELLED';
  expiresAt?: string | null;
  buyerConfirmedAt?: string | null;
  sellerConfirmedAt?: string | null;
  confirmedBy?: string | null;
  confirmedAt?: string | null;
  agreedPrice?: number | null;
  buyerCompletedAt?: string | null;
  sellerCompletedAt?: string | null;
  rejectionReason?: string;
  cancellationReason?: string;
  completedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MessageItem {
  _id: string;
  conversationId: string;
  senderId: string;
  receiverId: string;
  type: 'text' | 'image' | 'enquiry' | 'system' | 'voice' | 'document' | 'offer';
  text: string;
  imageUrl?: string;
  voiceUrl?: string;
  documentUrl?: string;
  attachmentName?: string;
  offerId?: OfferItem | string | null;
  pinned?: boolean;
  translatedText?: string;
  spamFlag?: boolean;
  suspiciousReason?: string;
  deliveryStatus?: 'SENT' | 'DELIVERED' | 'READ';
  isRead: boolean;
  readAt?: string | null;
  createdAt: string;
  localStatus?: 'sending' | 'sent' | 'failed';
  localError?: string;
}

export type OrderStatus =
  | 'AWAITING_DELIVERY_SELECTION'
  | 'PENDING_PAYMENT'
  | 'CONFIRMED'
  | 'NEW'
  | 'ACCEPTED'
  | 'REJECTED'
  | 'PROCESSING'
  | 'READY_FOR_PICKUP'
  | 'SHIPPED'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED'
  | 'REFUND_PENDING'
  | 'RETURN_REQUESTED'
  | 'REFUNDED';

export type DeliveryMethodType =
  | 'SWAYYSL_DELIVERY'
  | 'SELLER_DELIVERY'
  | 'SELF_PICKUP'
  | 'MUTUAL_ARRANGEMENT';

export type DeliveryVehicleType =
  | 'BICYCLE'
  | 'BIKE'
  | 'SCOOTER'
  | 'CAR'
  | 'PICKUP'
  | 'E_RICKSHAW'
  | 'MINI_TRUCK'
  | 'TWO_WHEELER'
  | 'THREE_WHEELER'
  | 'MINI_PICKUP'
  | 'LARGE_TRANSPORT';

export type DeliveryStatusType =
  | 'QUOTATION_PENDING'
  | 'QUOTATION_CONFIRMED'
  | 'DELIVERY_REQUESTED'
  | 'SELLER_ACCEPTED'
  | 'SELLER_REJECTED'
  | 'AWAITING_CUSTOMER_APPROVAL'
  | 'PAYMENT_PENDING'
  | 'PAYMENT_VERIFIED'
  | 'PAYMENT_COMPLETED'
  | 'PENDING_ASSIGNMENT'
  | 'DELIVERY_BOY_ASSIGNED'
  | 'RIDER_ASSIGNED'
  | 'ASSIGNMENT_ACCEPTED'
  | 'RIDER_ACCEPTED'
  | 'ASSIGNMENT_REJECTED'
  | 'PICKUP_PENDING'
  | 'PICKUP_IN_PROGRESS'
  | 'REACHED_PICKUP'
  | 'PICKED_UP'
  | 'OUT_FOR_DELIVERY'
  | 'IN_TRANSIT'
  | 'REACHED_CUSTOMER_LOCATION'
  | 'REACHED_DESTINATION'
  | 'DELIVERED'
  | 'DELIVERY_FAILED'
  | 'FAILED'
  | 'CANCELLED'
  | 'REFUND_PENDING'
  | 'REFUNDED';

export interface EligibleRiderSummary {
  _id: string;
  userId?: string;
  fullName: string;
  profileImage?: string;
  maskedPhone?: string;
  vehicleType: DeliveryVehicleType;
  vehicleModel?: string;
  registrationNumber: string;
  maxWeightKg: number;
  isVerified: boolean;
  verificationStatus: string;
  isOnline: boolean;
  isAvailable: boolean;
  completedDeliveries: number;
  ratingAverage: number;
  city: string;
  distanceKm: number;
}

export interface AlternativeVehicleSuggestion {
  vehicleType: DeliveryVehicleType;
  name: string;
  tagline?: string;
  maxWeightKg: number;
  availableRidersCount: number;
}

export interface DeliveryVehicleConfig {
  _id?: string;
  type: DeliveryVehicleType;
  name: string;
  description: string;
  imageUrl: string;
  maxWeightKg: number;
  maxDimensionsCm: { length: number; width: number; height: number };
  maxDistanceKm: number;
  baseFare: number;
  perKmRate: number;
  handlingCharge: number;
  minFare: number;
  taxRate: number;
  estimatedSpeedKmH?: number;
  supportedCities: string[];
  eligibleCategories?: string[];
  restrictedCategories?: string[];
  isPrimaryVehicle?: boolean;
  tagline?: string;
  isActive: boolean;
}

export interface DeliveryPricingConfig {
  key: string;
  serviceableCities: string[];
  serviceablePincodes: string[];
  maxServiceDistanceKm: number;
  maxDistanceKm?: number;
  riderSearchRadiusKm: number;
  riderAssignmentTimeoutSeconds: number;
  waitingChargePerMinute: number;
  taxRate: number;
  platformDeliveryFeeRate: number;
  otpExpiryMinutes: number;
  otpMaxAttempts: number;
  allowCodDelivery: boolean;
  enforceServiceableZones: boolean;
}

export interface VehicleQuotationOption {
  vehicleType: DeliveryVehicleType;
  name: string;
  description: string;
  imageUrl: string;
  maxWeightKg: number;
  maxDimensionsCm: { length: number; width: number; height: number };
  deliverySpeed?: 'STANDARD' | 'EXPRESS';
  eligible: boolean;
  ineligibleReason?: string;
  distanceKm: number;
  estimatedMinutes: number;
  baseFare: number;
  distanceCharge: number;
  handlingCharge: number;
  expressSurcharge?: number;
  waitingCharge: number;
  taxAmount: number;
  deliveryTotal: number;
  grandTotal: number;
}

export interface DeliveryQuotationResponse {
  serviceable: boolean;
  serviceabilityError?: string;
  distanceKm: number;
  productAmount: number;
  preferredDeliveryTime?: string;
  physicalSpecs: { weightKg: number; lengthCm: number; widthCm: number; heightCm: number; category?: string };
  pickup: {
    contactName: string;
    addressLine: string;
    area?: string;
    city: string;
    state: string;
    pincode: string;
    lat: number;
    lng: number;
  };
  dropoff: {
    city: string;
    state: string;
    pincode: string;
    lat: number;
    lng: number;
  };
  eligibleVehicles?: VehicleQuotationOption[];
  quotes: VehicleQuotationOption[];
}

export interface DeliveryBoyItem {
  _id: string;
  userId?: { _id: string; name: string; email?: string; phone?: string } | string;
  fullName: string;
  phone: string;
  email: string;
  city: string;
  state: string;
  pincode: string;
  serviceZones: string[];
  vehicleType: DeliveryVehicleType;
  vehicleModel: string;
  registrationNumber: string;
  maxWeightKg: number;
  isOnline: boolean;
  isAvailable: boolean;
  activeDeliveryId?: string | null;
  currentLocation?: { lat: number | null; lng: number | null; updatedAt?: string };
  verificationStatus: 'PENDING' | 'APPROVED' | 'REJECTED' | 'SUSPENDED';
  rejectionReason?: string;
  rating?: number;
  completedDeliveriesCount?: number;
  rejectedRequestsCount?: number;
  totalEarnings?: number;
  documents?: Array<{
    documentType: string;
    documentLast4?: string;
    status: string;
    uploadedAt: string;
  }>;
  isPreRegistrationRequest?: boolean;
  createdAt?: string;
}

export interface DeliveryBookingItem {
  _id: string;
  bookingNumber: string;
  orderId: string | { _id: string; orderNumber?: string; itemPrice?: number; totalAmount?: number; status?: string };
  listingId:
    | string
    | { _id: string; title: string; price?: number; images?: ListingImage[]; location?: { city?: string } };
  offerId?: string | null;
  buyerId: string | { _id: string; name?: string; email?: string };
  sellerId: string | { _id: string; name?: string; email?: string };
  riderId?: DeliveryBoyItem | string | null;
  riderUserId?: string | null;
  deliveryMethod: DeliveryMethodType;
  vehicleType: DeliveryVehicleType;
  preferredVehicle?: DeliveryVehicleType | null;
  approvedVehicle?: DeliveryVehicleType | null;
  proposedAlternativeVehicle?: DeliveryVehicleType | null;
  vehicleProposalNote?: string;
  vehicleApprovalStatus?: 'NOT_REQUIRED' | 'PENDING_CUSTOMER_APPROVAL' | 'APPROVED' | 'REJECTED';
  sellerReviewStatus?: 'PENDING_REVIEW' | 'ACCEPTED' | 'REJECTED' | 'AWAITING_CUSTOMER_APPROVAL';
  sellerRejectedReason?: string;
  activeAssignmentId?: string | null;
  quotation: {
    distanceKm: number;
    estimatedMinutes: number;
    baseFare: number;
    distanceCharge: number;
    handlingCharge: number;
    waitingCharge: number;
    taxAmount: number;
    deliveryTotal: number;
    productAmount: number;
    grandTotal: number;
  };
  pickup: {
    contactName: string;
    maskedPhone: string;
    addressLine: string;
    area?: string;
    city: string;
    state?: string;
    pincode?: string;
    lat?: number;
    lng?: number;
  };
  dropoff: {
    fullName: string;
    maskedPhone: string;
    addressLine: string;
    city: string;
    state?: string;
    pincode?: string;
    lat?: number;
    lng?: number;
  };
  instructions?: string;
  preferredDeliveryTime?: string;
  packageSpecs?: { weightKg?: number; lengthCm?: number; widthCm?: number; heightCm?: number; category?: string };
  sellerReadyAt?: string | null;
  sellerReadyNote?: string;
  assignedAt?: string | null;
  assignedVehicle?: {
    vehicleType?: string;
    vehicleModel?: string;
    registrationNumber?: string;
    maxWeightKg?: number;
  };
  paymentMethod: 'RAZORPAY' | 'COD_DELIVERY';
  paymentStatus: 'PENDING' | 'PROCESSING' | 'PAID' | 'FAILED' | 'REFUNDED';
  paidAmount?: number;
  paidAt?: string | null;
  refundStatus?: 'NONE' | 'PENDING' | 'COMPLETED' | 'FAILED';
  status: DeliveryStatusType;
  pickupOtp?: string;
  deliveryOtp?: string;
  buyerContactMasked?: string;
  riderEarning?: number;
  platformDeliveryFee?: number;
  pickedUpAt?: string | null;
  deliveredAt?: string | null;
  deliveryRequestId?: string | null;
  liveLocation?: {
    lat?: number | null;
    lng?: number | null;
    heading?: number;
    speedKmH?: number;
    updatedAt?: string | null;
  };
  estimatedArrivalAt?: string | null;
  cancellationReason?: string;
  failureReason?: string;
  proofNote?: string;
  statusHistory: Array<{ previousStatus?: string; status: string; note: string; actorRole?: string; createdAt: string }>;
  createdAt: string;
}

export interface RejectedAssignmentItem {
  _id: string;
  deliveryId?: string | null;
  bookingNumber: string;
  orderNumber?: string;
  listingTitle: string;
  sellerName: string;
  buyerName: string;
  pickupCity?: string;
  pickupAddress?: string;
  dropoffCity?: string;
  dropoffAddress?: string;
  vehicleType: string;
  registrationNumber?: string;
  rejectionReason: string;
  assignedAt?: string | null;
  rejectedAt?: string | null;
}

export interface OrderItem {
  _id: string;
  orderNumber: string;
  listingId: {
    _id: string;
    title: string;
    sku?: string;
    price: number;
    images: ListingImage[];
    category: string;
    location?: { city?: string };
  };
  buyerId: { _id: string; name: string; location?: { city?: string } };
  offerId?: string | null;
  dealId?: string | null;
  deliveryId?: string | null;
  deliveryRequestId?: string | null;
  negotiatedPriceLocked?: boolean;
  deliveryMethod?: DeliveryMethodType | '';
  checkoutConfirmedAt?: string | null;
  checkoutSummary?: CheckoutSummaryData;
  deliveryCharges?: number;
  taxAmount?: number;
  discountAmount?: number;
  productSnapshot?: {
    title?: string;
    price?: number;
    originalPrice?: number;
    image?: string;
    condition?: string;
    category?: string;
    sellerName?: string;
    locationCity?: string;
  };
  quantity: number;
  itemPrice: number;
  platformFee: number;
  totalAmount: number;
  status: OrderStatus;
  paymentStatus:
    | 'PENDING'
    | 'PAID'
    | 'AUTHORIZED'
    | 'CAPTURED'
    | 'FAILED'
    | 'REFUND_PENDING'
    | 'PARTIALLY_REFUNDED'
    | 'REFUNDED';
  paymentMethod: string;
  shippingAddress: {
    fullName: string;
    line1: string;
    city: string;
    state: string;
    pincode: string;
    maskedPhone: string;
  };
  tracking?: {
    carrier?: string;
    trackingNumber?: string;
    trackingUrl?: string;
    shippedAt?: string | null;
    deliveredAt?: string | null;
  };
  rejectionReason?: string;
  returnReason?: string;
  statusHistory: Array<{ status: string; note: string; updatedAt: string }>;
  createdAt: string;
}

export interface CheckoutSummaryData {
  productPrice: number;
  deliveryCharges: number;
  taxAmount: number;
  discountAmount: number;
  platformFee: number;
  totalPayable: number;
  chargesApprovedByBuyer: boolean;
  deliveryRequestStatus?: string;
  confirmedAt?: string | null;
}

export type DeliveryRequestStatusType =
  | 'DELIVERY_REQUESTED'
  | 'SELLER_ACCEPTED'
  | 'SELLER_REJECTED'
  | 'AWAITING_CUSTOMER_APPROVAL'
  | 'DELIVERY_BOY_ASSIGNED'
  | 'ASSIGNMENT_ACCEPTED'
  | 'ASSIGNMENT_REJECTED'
  | 'PICKUP_PENDING'
  | 'PICKED_UP'
  | 'OUT_FOR_DELIVERY'
  | 'REACHED_CUSTOMER_LOCATION'
  | 'DELIVERED'
  | 'DELIVERY_FAILED'
  | 'REQUESTED'
  | 'PENDING_SELLER_CONFIRMATION'
  | 'PENDING_ASSIGNMENT'
  | 'ACCEPTED'
  | 'ASSIGNED'
  | 'REJECTED'
  | 'CANCELLED';

export interface DeliveryRequestItem {
  _id: string;
  orderReference: string;
  orderId: string | { _id: string; orderNumber?: string; status?: string; paymentStatus?: string; totalAmount?: number; itemPrice?: number };
  dealId?: string | null;
  listingId: string | { _id: string; title: string; price?: number; images?: ListingImage[]; location?: { city?: string } };
  buyerId: string | { _id: string; name?: string; location?: { city?: string } };
  sellerId: string | { _id: string; name?: string; location?: { city?: string } };
  deliveryMethod: DeliveryMethodType;
  deliverySpeed?: 'STANDARD' | 'EXPRESS';
  vehicleCategory?: DeliveryVehicleType | null;
  preferredVehicle?: DeliveryVehicleType | null;
  approvedVehicle?: DeliveryVehicleType | null;
  vehicleType?: DeliveryVehicleType | null;
  vehicleDetails?: {
    type: DeliveryVehicleType;
    name: string;
    tagline?: string;
    description?: string;
    imageUrl?: string;
    maxWeightKg?: number;
    maxDimensionsCm?: { length: number; width: number; height: number };
  } | null;
  pickupAddress?: { fullName?: string; phone?: string; addressLine?: string; city?: string; state?: string; postalCode?: string };
  deliveryAddress?: { fullName?: string; phone?: string; addressLine?: string; city?: string; state?: string; postalCode?: string };
  distanceKm?: number;
  serviceable?: boolean;
  deliveryCharge: number;
  sellerProposedCharge?: number | null;
  taxAmount?: number;
  handlingFee?: number;
  chargeApprovalStatus?: 'NOT_REQUIRED' | 'PENDING_BUYER_APPROVAL' | 'APPROVED' | 'REJECTED';
  estimatedDeliveryAt?: string | null;
  deliveryStatus: DeliveryRequestStatusType;
  assignedDeliveryPartnerId?: DeliveryBoyItem | string | null;
  deliveryBookingId?: string | DeliveryBookingItem | null;
  pickupSchedule?: { preferredDate?: string; timeSlot?: string; notes?: string; confirmedAt?: string | null };
  mutualArrangement?: { meetingLocation?: string; proposedDate?: string; proposedTime?: string; lastProposedBy?: 'BUYER' | 'SELLER' | null; notes?: string; confirmedAt?: string | null };
  pickupOtp?: string;
  buyerContactMasked?: string;
  pickupOtpVerifiedAt?: string | null;
  rejectionReason?: string;
  cancellationReason?: string;
  buyerConfirmation?: { confirmed: boolean; confirmedAt?: string | null; note?: string };
  sellerConfirmation?: { confirmed: boolean; confirmedAt?: string | null; note?: string };
  statusHistory?: Array<{ status: string; role?: string; note?: string; timestamp: string }>;
  createdAt: string;
}

export type PaymentRecordStatus = 'CREATED' | 'PENDING' | 'SUCCESS' | 'FAILED' | 'REFUNDED';

export interface PaymentRecordItem {
  _id: string;
  paymentNumber: string;
  orderId: string | { _id: string; orderNumber?: string; status?: string; deliveryMethod?: string; totalAmount?: number; paymentStatus?: string };
  listingId?: string | { _id: string; title: string; price?: number; images?: ListingImage[] };
  buyerId?: string | { _id: string; name?: string; email?: string };
  sellerId?: string | { _id: string; name?: string; email?: string };
  attemptNumber: number;
  amount: number;
  currency: string;
  method: string;
  status: PaymentRecordStatus;
  razorpayOrderId?: string;
  razorpayPaymentId?: string;
  failureCode?: string;
  failureReason?: string;
  paidAt?: string | null;
  failedAt?: string | null;
  refundedAt?: string | null;
  refundAmount?: number;
  createdAt: string;
}

export interface OrderTrackingStage {
  key: string;
  label: string;
  completed: boolean;
  state: 'completed' | 'active' | 'pending';
}

export interface OrderTrackingResponse {
  order: OrderItem;
  deliveryMethod: DeliveryMethodType;
  deliveryRequest: DeliveryRequestItem | null;
  deliveryBooking: DeliveryBookingItem | null;
  payments: PaymentRecordItem[];
  latestPayment: PaymentRecordItem | null;
  pickupOtpForBuyer?: string;
  riderDeliveryOtpForBuyer?: string;
  courierPickupOtpForSeller?: string;
  timeline: OrderTrackingStage[];
}

export interface InvoiceData {
  invoiceNumber: string;
  issuedAt: string;
  orderNumber: string;
  sellerName: string;
  sellerGstNumber?: string;
  sellerAddress?: string;
  buyerName: string;
  buyerCity: string;
  buyerState: string;
  buyerPincode: string;
  itemTitle: string;
  sku?: string;
  quantity: number;
  itemPrice: number;
  platformFee: number;
  netSellerAmount: number;
  totalPaidByBuyer: number;
  paymentMethod: string;
  paymentStatus: string;
  orderStatus: string;
}

export interface EarningsSummary {
  totalEarnings: number;
  pendingPayments: number;
  completedPayments: number;
  refunds: number;
  commissionFees: number;
  totalPayouts: number;
  availableBalance: number;
  bankDetails: SellerProfile['bankDetails'];
  razorpayConfigured: boolean;
}

export interface TransactionItem {
  _id: string;
  type: 'ORDER_PAYMENT' | 'PLATFORM_FEE' | 'PAYOUT' | 'REFUND' | 'PROMOTION_PAYMENT';
  grossAmount: number;
  platformFee: number;
  netAmount: number;
  currency: string;
  status: 'PENDING' | 'COMPLETED' | 'FAILED' | 'REFUNDED';
  provider: string;
  reference: string;
  payoutDestination?: { method?: string; maskedTarget?: string };
  orderId?: { orderNumber?: string; status?: string };
  promotionId?: { planTitle?: string; durationDays?: number };
  createdAt: string;
}

export interface PromotionPlanItem {
  _id: string;
  key: string;
  title: string;
  tagline: string;
  durationDays: number;
  price: number;
  boostScore: number;
  benefits: string[];
  badgeLabel: string;
  isActive: boolean;
}

export interface PromotionItem {
  _id: string;
  listingId: { _id: string; title: string; price: number; images: ListingImage[]; status: string };
  planKey: string;
  planTitle: string;
  durationDays: number;
  price: number;
  status: 'PENDING_PAYMENT' | 'ACTIVE' | 'EXPIRED' | 'CANCELLED';
  startsAt?: string | null;
  expiresAt?: string | null;
  createdAt: string;
}

export interface AnalyticsData {
  range: string;
  window?: { startDate: string; endDate: string; days: number };
  kpis: {
    totalImpressions?: number;
    totalListingViews: number;
    uniqueViews: number;
    buyerEnquiries: number;
    favourites: number;
    shareClicks?: number;
    contactClicks?: number;
    clickThroughRate: number;
    enquiryConversionRate?: number;
    soldListings: number;
    conversionRate: number;
    averageSellingPrice?: number;
    averageResponseMinutes?: number;
    sellerResponseRate?: number;
    platformRevenue?: number;
    deliveredOrdersCount?: number;
    totalOffers?: number;
    acceptedOffers?: number;
    followersCount?: number;
    totalListings: number;
  };
  salesFunnel?: Array<{ stage: string; count: number }>;
  comparison?: { viewsChangePct: number; enquiriesChangePct: number };
  performanceSeries: Array<{
    label: string;
    views: number;
    uniqueViews: number;
    enquiries: number;
    revenue?: number;
  }>;
  bestPerformingListings: Array<{
    id: string;
    title: string;
    category: string;
    price: number;
    status: string;
    impressions?: number;
    views: number;
    uniqueViews: number;
    enquiries: number;
    favourites: number;
    shareClicks?: number;
    contactClicks?: number;
    qualityScore?: number;
    ctr: number;
  }>;
  categoryPerformance: Array<{
    category: string;
    listings: number;
    impressions?: number;
    views: number;
    enquiries: number;
    sold: number;
    revenue?: number;
  }>;
}

export interface NotificationItem {
  _id: string;
  type: string;
  category?: string;
  title: string;
  body: string;
  link: string;
  isRead: boolean;
  createdAt: string;
}

export interface SupportTicketItem {
  _id: string;
  ticketNumber: string;
  type: 'SUPPORT' | 'BUG_REPORT' | 'DISPUTE';
  category: string;
  subject: string;
  description: string;
  priority: 'LOW' | 'MEDIUM' | 'HIGH';
  status: 'OPEN' | 'IN_PROGRESS' | 'WAITING_FOR_SELLER' | 'RESOLVED' | 'CLOSED';
  attachments?: string[];
  adminNotes?: string;
  createdAt: string;
}

export interface SupportMessageItem {
  _id: string;
  ticketId: string;
  senderId: { _id: string; name: string; role: string } | string;
  senderRole: 'SELLER' | 'ADMIN' | 'SUPER_ADMIN';
  body: string;
  attachments?: string[];
  createdAt: string;
}

export type SellerDeliveryTab =
  | 'AWAITING_ASSIGNMENT'
  | 'ACTIVE'
  | 'REQUESTS'
  | 'AWAITING_CUSTOMER'
  | 'COMPLETED';

export interface SellerDeliveryDashboardCounts {
  awaitingAssignment: number;
  activeDeliveries: number;
  pickupOtpPending: number;
  pendingRequests: number;
  awaitingCustomerMethod: number;
  completedDeliveries: number;
  completedDeliveredSuccess: number;
}

export interface SellerDeliveryDashboardResponse {
  tab: SellerDeliveryTab;
  counts: SellerDeliveryDashboardCounts;
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasNext: boolean;
    hasPrev: boolean;
  };
  awaitingRequestItems?: DeliveryRequestItem[];
  awaitingBookingItems?: DeliveryBookingItem[];
  deliveries?: DeliveryBookingItem[];
  deliveryRequests?: DeliveryRequestItem[];
  awaitingOrders?: OrderItem[];
}
