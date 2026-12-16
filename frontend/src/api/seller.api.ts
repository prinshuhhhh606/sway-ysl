import { apiClient } from './axiosInstance';
import type { ApiEnvelope, User } from '../types/auth.types';
import type {
  AnalyticsData,
  BuyerLeadItem,
  CategoryItem,
  CheckoutSummaryData,
  ConversationItem,
  DeliveryRequestItem,
  EarningsSummary,
  InvoiceData,
  ListingItem,
  ListingTemplateItem,
  ListingVersionItem,
  MessageItem,
  NotificationItem,
  OfferItem,
  OrderItem,
  OrderStatus,
  OrderTrackingResponse,
  PaymentRecordItem,
  PromotionItem,
  PromotionPlanItem,
  ReservationItem,
  SellerApplicationItem,
  SellerCampaignItem,
  SellerCouponItem,
  SellerDashboardResponse,
  SellerInvitationItem,
  SellerProfile,
  SellerReviewItem,
  SellerSession,
  SellerStaffItem,
  SellerStoreItem,
  SellerVerificationInfo,
  SupportMessageItem,
  SupportTicketItem,
  TransactionItem,
} from '../types/seller.types';

export const sellerApi = {
  // Auth & Providers
  getProviders: () =>
    apiClient.get<
      ApiEnvelope<{
        razorpayConfigured: boolean;
        googleLoginConfigured: boolean;
        smsConfigured: boolean;
        emailConfigured: boolean;
        mapsConfigured: boolean;
        aiConfigured?: boolean;
        geminiConfigured?: boolean;
        openaiConfigured?: boolean;
        pushConfigured?: boolean;
      }>
    >('/seller/providers'),

  registerSeller: (payload: {
    name: string;
    email: string;
    phone: string;
    password: string;
    confirmPassword: string;
    city: string;
    state: string;
    pincode: string;
    storeName?: string;
    businessName?: string;
    businessEmail?: string;
    businessPhone?: string;
    businessType?: string;
    businessAddress?: {
      line1?: string;
      city?: string;
      state?: string;
      pincode?: string;
      country?: string;
    };
    profileImage?: string;
    acceptTerms: boolean;
  }) =>
    apiClient.post<
      ApiEnvelope<{
        user: User;
        seller: SellerProfile;
        accessToken: string;
        emailVerificationSent: boolean;
        devEmailOtp?: string;
      }>
    >('/seller/register', payload),

  onboardSeller: (payload: {
    phone: string;
    city: string;
    state: string;
    pincode: string;
    storeName?: string;
    businessName?: string;
    businessEmail?: string;
    businessPhone?: string;
    businessType?: string;
    businessAddress?: {
      line1?: string;
      city?: string;
      state?: string;
      pincode?: string;
      country?: string;
    };
    profileImage?: string;
    acceptTerms: boolean;
  }) =>
    apiClient.post<
      ApiEnvelope<{
        user: User;
        seller: SellerProfile;
        accessToken?: string;
        emailVerificationRequired: boolean;
        devEmailOtp?: string;
      }>
    >('/seller/onboard', payload),

  applyAsSeller: (payload: FormData) =>
    apiClient.post<
      ApiEnvelope<{
        user: User;
        seller: SellerProfile;
        application: SellerApplicationItem;
        accessToken: string;
      }>
    >('/seller/apply', payload, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }),

  getMySellerApplication: () =>
    apiClient.get<
      ApiEnvelope<{
        sellerStatus: User['sellerStatus'];
        activeRole: User['activeRole'];
        roles: User['roles'];
        seller: SellerProfile | null;
        application: SellerApplicationItem | null;
      }>
    >('/seller/applications/me'),

  loginSeller: (payload: {
    identifier: string;
    password: string;
    rememberMe?: boolean;
    totpCode?: string;
  }) =>
    apiClient.post<
      ApiEnvelope<{
        requires2fa?: boolean;
        user: User;
        seller: SellerProfile;
        sellerApproval?: {
          approvalStatus: string;
          verificationStatus?: string;
          isApproved: boolean;
          rejectionReason?: string;
        };
        accessToken: string;
        sessionId: string;
      }>
    >('/seller/login', payload),

  verifyEmailOtp: (payload: { email: string; otp: string }) =>
    apiClient.post<ApiEnvelope<{ verified: boolean; user?: User; seller: SellerProfile }>>(
      '/seller/verify-email',
      payload
    ),

  resendEmailOtp: (email: string) =>
    apiClient.post<ApiEnvelope<{ sent: boolean; cooldownSeconds?: number; devEmailOtp?: string }>>(
      '/seller/resend-email-otp',
      { email }
    ),

  sendPhoneOtp: () =>
    apiClient.post<ApiEnvelope<{ sent: boolean; devPhoneOtp?: string }>>('/seller/send-phone-otp'),

  verifyPhoneOtp: (payload: { phone: string; otp: string }) =>
    apiClient.post<ApiEnvelope<{ verified: boolean; seller: SellerProfile }>>(
      '/seller/verify-phone',
      payload
    ),

  forgotPassword: (email: string) =>
    apiClient.post<ApiEnvelope<{ sent: boolean; resetToken?: string }>>(
      '/seller/forgot-password',
      { email }
    ),

  resetPassword: (payload: { token: string; password: string }) =>
    apiClient.post<ApiEnvelope<null>>('/seller/reset-password', payload),

  logoutSeller: () => apiClient.post<ApiEnvelope<null>>('/seller/logout'),

  // Profile, Verification, 2FA, Security & Settings
  getProfile: () =>
    apiClient.get<ApiEnvelope<{ user: User; seller: SellerProfile; providers: Record<string, boolean> }>>(
      '/seller/profile'
    ),

  updateProfile: (payload: Record<string, unknown>) =>
    apiClient.put<ApiEnvelope<{ user: User; seller: SellerProfile }>>('/seller/profile', payload),

  uploadAvatar: (file: File) => {
    const formData = new FormData();
    formData.append('image', file);
    return apiClient.post<ApiEnvelope<{ url: string; seller?: SellerProfile; user?: User }>>(
      '/seller/avatar',
      formData,
      { headers: { 'Content-Type': 'multipart/form-data' } }
    );
  },

  getSecurityCenter: () =>
    apiClient.get<
      ApiEnvelope<{
        verification: SellerVerificationInfo;
        sessions: SellerSession[];
        notificationPreferences: Record<string, unknown>;
        sellerStatus: {
          suspensionStatus: 'ACTIVE' | 'SUSPENDED';
          suspensionReason: string;
          riskScore: number;
          appealStatus: string;
        };
      }>
    >('/seller/security'),

  setup2fa: () =>
    apiClient.post<ApiEnvelope<{ secret: string; otpauthUrl: string; alreadyEnabled: boolean }>>(
      '/seller/2fa/setup'
    ),

  verify2fa: (code: string) =>
    apiClient.post<ApiEnvelope<{ twoFactorEnabled: boolean }>>('/seller/2fa/verify', { code }),

  disable2fa: (password: string) =>
    apiClient.post<ApiEnvelope<{ twoFactorEnabled: boolean }>>('/seller/2fa/disable', {
      password,
    }),

  uploadKycDocument: (formData: FormData) =>
    apiClient.post<
      ApiEnvelope<{ seller: SellerProfile; verification: SellerVerificationInfo }>
    >('/seller/kyc-upload', formData, { headers: { 'Content-Type': 'multipart/form-data' } }),

  submitAppeal: (appealMessage: string) =>
    apiClient.post<ApiEnvelope<{ verification: SellerVerificationInfo }>>('/seller/appeal', {
      appealMessage,
    }),

  submitFraudReport: (payload: {
    targetType: 'BUYER' | 'FAKE_LISTING';
    targetId: string;
    reason: string;
  }) => apiClient.post<ApiEnvelope<{ ticket: SupportTicketItem }>>('/seller/fraud-report', payload),

  updateNotificationPreferences: (payload: Record<string, unknown>) =>
    apiClient.put<ApiEnvelope<{ preferences: Record<string, unknown> }>>(
      '/seller/notification-preferences',
      payload
    ),

  changePassword: (payload: {
    currentPassword: string;
    newPassword: string;
    confirmPassword: string;
  }) => apiClient.post<ApiEnvelope<{ changed: boolean }>>('/seller/change-password', payload),

  revokeSession: (sessionId: string) =>
    apiClient.delete<ApiEnvelope<{ sessions: SellerSession[] }>>(`/seller/sessions/${sessionId}`),

  unblockUser: (userId: string) =>
    apiClient.delete<ApiEnvelope<{ blockedUsers: SellerProfile['blockedUsers'] }>>(
      `/seller/block-user/${userId}`
    ),

  deleteAccount: (password: string) =>
    apiClient.delete<ApiEnvelope<{ deleted: boolean }>>('/seller/account', { data: { password } }),

  // Dashboard
  getDashboard: () => apiClient.get<ApiEnvelope<SellerDashboardResponse>>('/seller/dashboard'),

  // Categories & Advanced Listings
  getCategories: () => apiClient.get<ApiEnvelope<{ categories: CategoryItem[] }>>('/categories'),

  uploadListingImages: (files: File[]) => {
    const formData = new FormData();
    files.forEach((f) => formData.append('images', f));
    return apiClient.post<ApiEnvelope<{ files: Array<{ url: string; filename: string }> }>>(
      '/listings/upload-media',
      formData,
      { headers: { 'Content-Type': 'multipart/form-data' } }
    );
  },

  uploadListingVideo: (file: File) => {
    const formData = new FormData();
    formData.append('video', file);
    return apiClient.post<ApiEnvelope<{ url: string; filename: string }>>(
      '/listings/upload-video',
      formData,
      { headers: { 'Content-Type': 'multipart/form-data' } }
    );
  },

  createListing: (payload: Record<string, unknown>) =>
    apiClient.post<ApiEnvelope<{ listing: ListingItem }>>('/listings', payload),

  saveAutoDraft: (id: string | null, payload: Record<string, unknown>) =>
    id
      ? apiClient.patch<ApiEnvelope<{ listing: ListingItem }>>(`/listings/${id}/auto-draft`, payload)
      : apiClient.post<ApiEnvelope<{ listing: ListingItem }>>('/listings/auto-draft', payload),

  getMyListings: (params?: {
    status?: string;
    category?: string;
    branchName?: string;
    q?: string;
    sort?: string;
    page?: number;
    limit?: number;
  }) =>
    apiClient.get<
      ApiEnvelope<{
        items: ListingItem[];
        counts: Record<string, number>;
        pagination: { page: number; pages: number; total: number };
      }>
    >('/listings/my-listings', { params }),

  getPublicListings: (params?: {
    q?: string;
    category?: string;
    city?: string;
    condition?: string;
    sort?: string;
    limit?: number;
  }) =>
    apiClient.get<ApiEnvelope<{ items: ListingItem[]; pagination: { total: number } }>>(
      '/listings/public',
      { params }
    ),

  getListingById: (id: string) =>
    apiClient.get<
      ApiEnvelope<{
        listing: ListingItem;
        isOwner: boolean;
        isFavourited: boolean;
        sellerStoreUsername?: string | null;
        sellerStoreName?: string | null;
      }>
    >(`/listings/${id}`),

  updateListing: (id: string, payload: Record<string, unknown>) =>
    apiClient.put<ApiEnvelope<{ listing: ListingItem }>>(`/listings/${id}`, payload),

  deleteListing: (id: string) =>
    apiClient.delete<ApiEnvelope<{ deleted: boolean }>>(`/listings/${id}`),

  updateListingStatus: (id: string, action: 'PAUSE' | 'RESUME' | 'RENEW' | 'SUBMIT' | 'DRAFT') =>
    apiClient.patch<ApiEnvelope<{ listing: ListingItem }>>(`/listings/${id}/status`, { action }),

  markListingSold: (id: string) =>
    apiClient.post<ApiEnvelope<{ listing: ListingItem }>>(`/listings/${id}/mark-sold`),

  duplicateListing: (id: string) =>
    apiClient.post<ApiEnvelope<{ listing: ListingItem }>>(`/listings/${id}/duplicate`),

  getListingVersions: (id: string) =>
    apiClient.get<ApiEnvelope<{ versions: ListingVersionItem[] }>>(`/listings/${id}/versions`),

  restoreListingVersion: (id: string, versionId: string) =>
    apiClient.post<ApiEnvelope<{ listing: ListingItem }>>(
      `/listings/${id}/versions/${versionId}/restore`
    ),

  getDuplicateListings: () =>
    apiClient.get<
      ApiEnvelope<{
        groups: Array<{
          _id: string;
          count: number;
          listings: Array<{ _id: string; title: string; price: number; status: string }>;
        }>;
      }>
    >('/listings/duplicates'),

  getListingTemplates: () =>
    apiClient.get<ApiEnvelope<{ templates: ListingTemplateItem[] }>>('/listings/templates'),

  createListingTemplate: (payload: Record<string, unknown>) =>
    apiClient.post<ApiEnvelope<{ template: ListingTemplateItem }>>('/listings/templates', payload),

  deleteListingTemplate: (templateId: string) =>
    apiClient.delete<ApiEnvelope<{ deleted: boolean }>>(`/listings/templates/${templateId}`),

  bulkUpdateListings: (payload: Record<string, unknown>) =>
    apiClient.patch<ApiEnvelope<{ operation: string; affectedCount: number }>>(
      '/listings/bulk-update',
      payload
    ),

  bulkImportListings: (formData: FormData) =>
    apiClient.post<
      ApiEnvelope<{
        importedCount: number;
        failedCount: number;
        errors: Array<{ row: number; error: string }>;
        listings: ListingItem[];
      }>
    >('/listings/bulk-import', formData, { headers: { 'Content-Type': 'multipart/form-data' } }),

  exportListingsBlob: (params?: { format?: 'csv' | 'xlsx'; status?: string; category?: string }) =>
    apiClient.get('/listings/export', { params, responseType: 'blob' }),

  trackListingMetric: (
    id: string,
    payload: { type: 'impression' | 'share' | 'contact' | 'qr_scan'; campaignId?: string }
  ) => apiClient.post<ApiEnvelope<{ tracked: boolean }>>(`/listings/${id}/track`, payload),

  toggleFavourite: (id: string) =>
    apiClient.post<ApiEnvelope<{ favourited: boolean; favouritesCount: number }>>(
      `/listings/${id}/favourite`
    ),

  sendListingEnquiry: (id: string, text: string) =>
    apiClient.post<ApiEnvelope<{ conversation: ConversationItem; message: MessageItem }>>(
      `/listings/${id}/enquire`,
      { text }
    ),

  placeListingOrder: (id: string, payload: Record<string, unknown>) =>
    apiClient.post<ApiEnvelope<{ order: OrderItem }>>(`/listings/${id}/order`, payload),

  // Offers & Reservations
  submitOffer: (payload: {
    listingId: string;
    offeredPrice: number;
    quantity?: number;
    note?: string;
    expiresInHours?: number;
  }) => apiClient.post<ApiEnvelope<{ offer: OfferItem }>>('/offers', payload),

  getSellerOffers: (params?: { status?: string; listingId?: string; page?: number }) =>
    apiClient.get<ApiEnvelope<{ offers: OfferItem[]; pagination: { page: number; pages: number; total: number } }>>(
      '/offers/seller',
      { params }
    ),

  getBuyerOffers: () => apiClient.get<ApiEnvelope<{ offers: OfferItem[] }>>('/offers/buyer'),

  acceptOffer: (offerId: string, payload?: { reserveListing?: boolean; note?: string }) =>
    apiClient.patch<ApiEnvelope<{ offer: OfferItem; reservation?: ReservationItem | null }>>(
      `/offers/${offerId}/accept`,
      payload || {}
    ),

  rejectOffer: (offerId: string, reason?: string) =>
    apiClient.patch<ApiEnvelope<{ offer: OfferItem }>>(`/offers/${offerId}/reject`, { reason }),

  counterOffer: (
    offerId: string,
    payload: { counterPrice: number; note?: string; expiresInHours?: number }
  ) => apiClient.patch<ApiEnvelope<{ offer: OfferItem }>>(`/offers/${offerId}/counter`, payload),

  withdrawOffer: (offerId: string) =>
    apiClient.patch<ApiEnvelope<{ offer: OfferItem }>>(`/offers/${offerId}/withdraw`),

  getSellerReservations: () =>
    apiClient.get<ApiEnvelope<{ reservations: ReservationItem[] }>>('/offers/reservations/seller'),

  reserveListingManually: (
    listingId: string,
    payload: { quantity?: number; expiresInHours?: number; note?: string }
  ) =>
    apiClient.post<ApiEnvelope<{ reservation: ReservationItem; listing: ListingItem }>>(
      `/offers/listings/${listingId}/reserve`,
      payload
    ),

  releaseReservation: (reservationId: string) =>
    apiClient.patch<ApiEnvelope<{ reservation: ReservationItem; listing: ListingItem }>>(
      `/offers/reservations/${reservationId}/release`
    ),

  extendReservation: (reservationId: string, expiresInHours = 24) =>
    apiClient.patch<ApiEnvelope<{ reservation: ReservationItem }>>(
      `/offers/reservations/${reservationId}/extend`,
      { expiresInHours }
    ),

  // Buyer Leads CRM
  getSellerLeads: (params?: {
    status?: string;
    priority?: string;
    source?: string;
    repeatOnly?: string;
    q?: string;
    page?: number;
  }) =>
    apiClient.get<
      ApiEnvelope<{
        leads: BuyerLeadItem[];
        counts: Record<string, number>;
        pagination: { page: number; pages: number; total: number };
      }>
    >('/leads/seller', { params }),

  getLeadDetail: (leadId: string) =>
    apiClient.get<ApiEnvelope<{ lead: BuyerLeadItem; offers: OfferItem[]; recentMessages: MessageItem[] }>>(
      `/leads/${leadId}`
    ),

  updateLead: (
    leadId: string,
    payload: { status?: string; priority?: string; followUpAt?: string | null }
  ) => apiClient.patch<ApiEnvelope<{ lead: BuyerLeadItem }>>(`/leads/${leadId}`, payload),

  addLeadNote: (leadId: string, text: string) =>
    apiClient.post<ApiEnvelope<{ lead: BuyerLeadItem }>>(`/leads/${leadId}/notes`, { text }),

  exportLeadsBlob: (params?: { format?: 'csv' | 'xlsx'; status?: string }) =>
    apiClient.get('/leads/export', { params, responseType: 'blob' }),

  // Seller Storefront (Public & Seller Customization)
  getPublicStore: (
    username: string,
    params?: { q?: string; category?: string; sort?: string }
  ) =>
    apiClient.get<
      ApiEnvelope<{
        store: SellerStoreItem;
        activeListings: ListingItem[];
        soldListings: ListingItem[];
        featuredProducts: ListingItem[];
        reviews: SellerReviewItem[];
        categories: string[];
      }>
    >(`/store/${username}`, { params }),

  toggleFollowStore: (username: string) =>
    apiClient.post<ApiEnvelope<{ following: boolean; followersCount: number }>>(
      `/store/${username}/follow`
    ),

  contactStore: (username: string, message?: string) =>
    apiClient.post<ApiEnvelope<{ contacted: boolean }>>(`/store/${username}/contact`, { message }),

  reportStore: (username: string, reason: string) =>
    apiClient.post<ApiEnvelope<{ reported: boolean }>>(`/store/${username}/report`, { reason }),

  getMyStoreSettings: () =>
    apiClient.get<ApiEnvelope<{ store: SellerStoreItem }>>('/seller/store'),

  updateMyStoreSettings: (payload: Record<string, unknown>) =>
    apiClient.put<ApiEnvelope<{ store: SellerStoreItem }>>('/seller/store', payload),

  uploadStoreAsset: (file: File, kind: 'logo' | 'banner') => {
    const formData = new FormData();
    formData.append('image', file);
    return apiClient.post<ApiEnvelope<{ url: string; store: SellerStoreItem }>>(
      `/seller/store/upload?kind=${kind}`,
      formData,
      { headers: { 'Content-Type': 'multipart/form-data' } }
    );
  },

  getMyStoreAnalytics: () =>
    apiClient.get<ApiEnvelope<{ analytics: Record<string, unknown> }>>('/seller/store/analytics'),

  // Marketing, Coupons & Campaigns
  getCoupons: () => apiClient.get<ApiEnvelope<{ coupons: SellerCouponItem[] }>>('/marketing/coupons'),
  createCoupon: (payload: Record<string, unknown>) =>
    apiClient.post<ApiEnvelope<{ coupon: SellerCouponItem }>>('/marketing/coupons', payload),
  toggleCoupon: (id: string) =>
    apiClient.patch<ApiEnvelope<{ coupon: SellerCouponItem }>>(`/marketing/coupons/${id}/toggle`),
  deleteCoupon: (id: string) =>
    apiClient.delete<ApiEnvelope<{ deleted: boolean }>>(`/marketing/coupons/${id}`),
  validateCoupon: (payload: { listingId: string; code: string; orderAmount: number }) =>
    apiClient.post<ApiEnvelope<{ valid: boolean; code: string; discountAmount: number; finalAmount: number }>>(
      '/marketing/coupons/validate',
      payload
    ),
  getCampaigns: () =>
    apiClient.get<ApiEnvelope<{ campaigns: SellerCampaignItem[] }>>('/marketing/campaigns'),
  createCampaign: (payload: Record<string, unknown>) =>
    apiClient.post<ApiEnvelope<{ campaign: SellerCampaignItem }>>('/marketing/campaigns', payload),
  updateListingSeo: (
    listingId: string,
    payload: { seoTitle?: string; seoDescription?: string; tags?: string[] }
  ) => apiClient.patch<ApiEnvelope<{ listing: ListingItem }>>(`/marketing/listings/${listingId}/seo`, payload),

  // Advanced Real-Time Messaging
  getConversations: (params?: { role?: string; archived?: string; unreadOnly?: string; q?: string }) =>
    apiClient.get<ApiEnvelope<{ conversations: ConversationItem[] }>>('/messages/conversations', {
      params,
    }),

  getConversationMessages: (
    conversationId: string,
    params?: { page?: number; limit?: number; search?: string; before?: string }
  ) =>
    apiClient.get<
      ApiEnvelope<{
        conversation: ConversationItem;
        messages: MessageItem[];
        offers?: OfferItem[];
        pagination?: {
          page: number;
          pages: number;
          total: number;
          hasMore?: boolean;
          oldestCursor?: string | null;
        };
      }>
    >(`/messages/${conversationId}`, { params }),

  sendMessage: (payload: {
    conversationId: string;
    text?: string;
    imageUrl?: string;
    voiceUrl?: string;
    documentUrl?: string;
    attachmentName?: string;
  }) => apiClient.post<ApiEnvelope<{ message: MessageItem }>>('/messages', payload),

  uploadChatImage: (file: File) => {
    const formData = new FormData();
    formData.append('image', file);
    return apiClient.post<ApiEnvelope<{ url: string }>>('/messages/upload-image', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
  },

  uploadChatVoice: (file: File) => {
    const formData = new FormData();
    formData.append('voice', file);
    return apiClient.post<ApiEnvelope<{ url: string }>>('/messages/upload-voice', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
  },

  uploadChatDocument: (file: File) => {
    const formData = new FormData();
    formData.append('document', file);
    return apiClient.post<ApiEnvelope<{ url: string; originalName: string }>>(
      '/messages/upload-document',
      formData,
      { headers: { 'Content-Type': 'multipart/form-data' } }
    );
  },

  togglePinMessage: (messageId: string) =>
    apiClient.patch<ApiEnvelope<{ pinned: boolean; message: MessageItem }>>(
      `/messages/${messageId}/pin`
    ),

  translateMessage: (messageId: string, targetLang: 'en' | 'hi' = 'hi') =>
    apiClient.post<
      ApiEnvelope<{ translatedText: string; mode: string; aiConfigured: boolean; note?: string }>
    >(`/messages/${messageId}/translate`, { targetLang }),

  getQuickReplies: () =>
    apiClient.get<
      ApiEnvelope<{
        quickReplies: Array<{ label: string; text: string }>;
        autoFaqEnabled: boolean;
        autoFaqMessage: string;
      }>
    >('/messages/quick-replies'),

  updateQuickReplies: (payload: {
    quickReplies?: Array<{ label: string; text: string }>;
    autoFaqEnabled?: boolean;
    autoFaqMessage?: string;
  }) => apiClient.put<ApiEnvelope<Record<string, unknown>>>('/messages/quick-replies', payload),

  markMessageRead: (messageId: string) =>
    apiClient.patch<ApiEnvelope<{ message: MessageItem }>>(`/messages/${messageId}/read`),

  archiveConversation: (conversationId: string, archived: boolean) =>
    apiClient.patch<ApiEnvelope<{ archived: boolean }>>(
      `/messages/conversations/${conversationId}/archive`,
      { archived }
    ),

  blockConversation: (conversationId: string, block: boolean) =>
    apiClient.post<ApiEnvelope<{ blocked: boolean }>>(
      `/messages/conversations/${conversationId}/block`,
      { block }
    ),

  reportConversation: (conversationId: string, reason: string) =>
    apiClient.post<ApiEnvelope<{ reported: boolean }>>(
      `/messages/conversations/${conversationId}/report`,
      { reason }
    ),

  // AI Seller Assistant
  getAiStatus: () =>
    apiClient.get<
      ApiEnvelope<{
        aiConfigured: boolean;
        geminiConfigured: boolean;
        openaiConfigured: boolean;
        usage: { usedToday: number; dailyLimit: number; remaining: number };
      }>
    >('/ai/status'),

  aiCreateListing: (payload: Record<string, unknown>) =>
    apiClient.post<ApiEnvelope<{ provider: string; suggestion: Record<string, unknown> }>>(
      '/ai/listing/create',
      payload
    ),

  aiPriceAdvice: (payload: Record<string, unknown>) =>
    apiClient.post<
      ApiEnvelope<{
        marketStats: Record<string, unknown> | null;
        aiNarrative: Record<string, unknown> | null;
        disclaimer: string;
      }>
    >('/ai/listing/price-advice', payload),

  aiAnalyzeImage: (payload: { listingId?: string; imageUrl?: string }) =>
    apiClient.post<ApiEnvelope<Record<string, unknown>>>('/ai/listing/analyze-image', payload),

  aiPerformanceAdvice: () =>
    apiClient.post<ApiEnvelope<Record<string, unknown>>>('/ai/seller/performance-advice'),

  aiChatReply: (payload: { conversationId: string; tone?: string; language?: 'en' | 'hi' }) =>
    apiClient.post<
      ApiEnvelope<{
        conversationSummary: string;
        suggestedReplies: string[];
        negotiationTip: string;
      }>
    >('/ai/chat/reply', payload),

  // Staff & Business Management
  getStaffTeam: () =>
    apiClient.get<
      ApiEnvelope<{
        staff: SellerStaffItem[];
        invitations: SellerInvitationItem[];
        rolePermissionsMap: Record<string, string[]>;
        allPermissions: string[];
      }>
    >('/seller/staff'),

  inviteStaff: (payload: {
    name: string;
    email: string;
    role: string;
    permissions?: string[];
    assignedBranch?: string;
  }) =>
    apiClient.post<
      ApiEnvelope<{ invitation: SellerInvitationItem; devInviteToken?: string }>
    >('/seller/staff/invite', payload),

  acceptStaffInvite: (token: string) =>
    apiClient.post<ApiEnvelope<{ staff: SellerStaffItem }>>('/seller/staff/accept-invite', {
      token,
    }),

  updateStaffPermissions: (staffId: string, payload: Record<string, unknown>) =>
    apiClient.patch<ApiEnvelope<{ staff: SellerStaffItem }>>(
      `/seller/staff/${staffId}/permissions`,
      payload
    ),

  removeStaff: (staffId: string) =>
    apiClient.delete<ApiEnvelope<{ removed: boolean }>>(`/seller/staff/${staffId}`),

  getBusinessInventory: () =>
    apiClient.get<
      ApiEnvelope<{
        businessProfile: Record<string, unknown>;
        branches: Array<Record<string, unknown>>;
        inventoryItems: ListingItem[];
        lowStockItems: ListingItem[];
      }>
    >('/seller/staff/business/inventory'),

  exportBusinessReportBlob: (params: {
    type: 'sales' | 'tax' | 'inventory' | 'accounting';
    format: 'csv' | 'xlsx';
  }) =>
    apiClient.get('/seller/staff/business/export', { params, responseType: 'blob' }),

  // Orders & Finance
  getSellerOrders: (status?: string) =>
    apiClient.get<ApiEnvelope<{ items: OrderItem[]; counts: Record<string, number> }>>(
      '/orders/seller',
      { params: status ? { status } : undefined }
    ),

  getBuyerOrders: () => apiClient.get<ApiEnvelope<{ orders: OrderItem[] }>>('/orders/buyer'),

  createOrderFromOffer: (
    offerId: string,
    payload?: {
      fullName?: string;
      line1?: string;
      city?: string;
      state?: string;
      pincode?: string;
      phone?: string;
      idempotencyKey?: string;
    }
  ) =>
    apiClient.post<ApiEnvelope<{ order: OrderItem; idempotent?: boolean }>>(
      `/orders/from-offer/${offerId}`,
      payload || {}
    ),

  createOrderFromDeal: (
    dealId: string,
    payload?: {
      fullName?: string;
      line1?: string;
      city?: string;
      state?: string;
      pincode?: string;
      phone?: string;
      idempotencyKey?: string;
    }
  ) =>
    apiClient.post<ApiEnvelope<{ order: OrderItem; idempotent?: boolean }>>(
      `/orders/from-deal/${dealId}`,
      payload || {}
    ),

  processToBuy: (payload: {
    dealId?: string;
    offerId?: string;
    listingId?: string;
    quantity?: number;
    idempotencyKey?: string;
  }) =>
    apiClient.post<ApiEnvelope<{ order: OrderItem; idempotent?: boolean }>>(
      '/orders/process-to-buy',
      payload
    ),

  checkoutOrder: (payload: {
    orderId: string;
    confirmUpdatedCharges?: boolean;
    paymentPreference?: string;
    couponCode?: string;
  }) =>
    apiClient.post<
      ApiEnvelope<{
        order: OrderItem;
        deliveryRequest?: DeliveryRequestItem | null;
        listing?: ListingItem;
        summary: CheckoutSummaryData;
        alreadyPaid?: boolean;
      }>
    >('/orders/checkout', payload),

  getOrderTracking: (orderId: string) =>
    apiClient.get<ApiEnvelope<OrderTrackingResponse>>(`/orders/${orderId}/tracking`),

  createPaymentOrder: (payload: {
    orderId: string;
    confirmUpdatedCharges?: boolean;
    forceNewAttempt?: boolean;
    paymentPreference?: string;
    couponCode?: string;
    idempotencyKey?: string;
  }) =>
    apiClient.post<
      ApiEnvelope<{
        alreadyPaid?: boolean;
        razorpayConfigured: boolean;
        mode: string;
        keyId?: string;
        razorpayKeyId?: string;
        razorpayOrderId?: string;
        orderId: string;
        orderNumber: string;
        paymentId: string;
        paymentNumber: string;
        attemptNumber: number;
        amount: number;
        amountPaise: number;
        currency: string;
        payment?: PaymentRecordItem;
        order?: OrderItem;
        idempotent?: boolean;
      }>
    >('/payments/create-order', payload),

  verifyRazorpayPayment: (payload: {
    orderId?: string;
    paymentId?: string;
    razorpayOrderId: string;
    razorpayPaymentId: string;
    razorpaySignature: string;
  }) =>
    apiClient.post<
      ApiEnvelope<{
        verified?: boolean;
        alreadyVerified?: boolean;
        order: OrderItem;
        payment?: PaymentRecordItem;
      }>
    >('/payments/verify', payload),

  failRazorpayPayment: (payload: {
    orderId?: string;
    paymentId?: string;
    razorpayOrderId?: string;
    razorpayPaymentId?: string;
    code?: string;
    reason?: string;
  }) =>
    apiClient.post<
      ApiEnvelope<{
        failed?: boolean;
        retryAllowed?: boolean;
        order: OrderItem;
        payment?: PaymentRecordItem;
      }>
    >('/payments/fail', payload),

  getBuyerPayments: () =>
    apiClient.get<ApiEnvelope<{ payments: PaymentRecordItem[] }>>('/payments/my'),

  getPaymentById: (paymentId: string) =>
    apiClient.get<ApiEnvelope<{ payment: PaymentRecordItem }>>(`/payments/${paymentId}`),

  selectDeliveryMethod: (
    orderId: string,
    payload: {
      deliveryMethod: 'SWAYYSL_DELIVERY' | 'SELLER_DELIVERY' | 'SELF_PICKUP' | 'MUTUAL_ARRANGEMENT';
      shippingAddress?: {
        fullName?: string;
        line1?: string;
        city?: string;
        state?: string;
        pincode?: string;
        phone?: string;
      };
    }
  ) =>
    apiClient.patch<ApiEnvelope<{ order: OrderItem; availableMethods: string[] }>>(
      `/orders/${orderId}/delivery-method`,
      payload
    ),

  updateOrderStatus: (
    orderId: string,
    payload: {
      status: OrderStatus;
      reason?: string;
      carrier?: string;
      trackingNumber?: string;
      trackingUrl?: string;
    }
  ) => apiClient.patch<ApiEnvelope<{ order: OrderItem }>>(`/orders/${orderId}/status`, payload),

  getOrderInvoice: (orderId: string) =>
    apiClient.get<ApiEnvelope<{ invoice: InvoiceData }>>(`/orders/${orderId}/invoice`),

  initiateOrderPayment: (orderId: string) =>
    apiClient.post<
      ApiEnvelope<{
        razorpayConfigured: boolean;
        mode: string;
        razorpayKeyId?: string;
        providerOrderId?: string;
        amount: number;
        currency: string;
        orderId: string;
        orderNumber: string;
        message?: string;
        idempotent?: boolean;
      }>
    >(`/orders/${orderId}/payment/initiate`),

  verifyOrderPayment: (
    orderId: string,
    payload: { razorpayOrderId: string; razorpayPaymentId: string; razorpaySignature: string }
  ) =>
    apiClient.post<ApiEnvelope<{ verified: boolean; order: OrderItem }>>(
      `/orders/${orderId}/payment/verify`,
      payload
    ),

  failOrderPayment: (orderId: string, reason?: string) =>
    apiClient.post<ApiEnvelope<{ order: OrderItem }>>(`/orders/${orderId}/payment/fail`, {
      reason,
    }),

  getEarnings: () => apiClient.get<ApiEnvelope<EarningsSummary>>('/payments/earnings'),

  getTransactions: (params?: { type?: string; status?: string }) =>
    apiClient.get<ApiEnvelope<{ transactions: TransactionItem[] }>>('/payments/seller', {
      params,
    }),

  requestPayout: (payload: { amount: number; method: 'BANK' | 'UPI' }) =>
    apiClient.post<ApiEnvelope<{ payout: TransactionItem; earnings: EarningsSummary }>>(
      '/payments/payout-request',
      payload
    ),

  // Promotions
  getPromotionPlans: () =>
    apiClient.get<ApiEnvelope<{ plans: PromotionPlanItem[] }>>('/promotions/plans'),

  getSellerPromotions: () =>
    apiClient.get<ApiEnvelope<{ promotions: PromotionItem[] }>>('/promotions/seller'),

  checkoutPromotion: (payload: { listingId: string; planKey: string }) =>
    apiClient.post<
      ApiEnvelope<{
        promotion: PromotionItem;
        plan: PromotionPlanItem;
        checkout: {
          mode: string;
          razorpayConfigured: boolean;
          razorpayKeyId?: string;
          providerOrderId: string;
          amount: number;
          checkoutSignature: string;
        };
      }>
    >('/promotions/checkout', payload),

  verifyPromotion: (payload: {
    promotionId: string;
    checkoutSignature?: string;
    razorpayOrderId?: string;
    razorpayPaymentId?: string;
    razorpaySignature?: string;
  }) => apiClient.post<ApiEnvelope<{ promotion: PromotionItem }>>('/promotions/verify', payload),

  // Analytics, Notifications, Support, Reviews
  getAnalytics: (
    range = '30d',
    params?: { startDate?: string; endDate?: string }
  ) =>
    apiClient.get<ApiEnvelope<AnalyticsData>>('/analytics/seller', {
      params: { range, ...(params || {}) },
    }),

  exportAnalyticsBlob: (params: {
    range?: string;
    startDate?: string;
    endDate?: string;
    format: 'csv' | 'xlsx';
  }) => apiClient.get('/analytics/seller/export', { params, responseType: 'blob' }),

  getNotifications: (
    type = 'ALL',
    params?: { category?: string; unreadOnly?: string; page?: number }
  ) =>
    apiClient.get<
      ApiEnvelope<{
        items: NotificationItem[];
        unreadCount: number;
        pagination?: { page: number; pages: number; total: number };
      }>
    >('/notifications', {
      params: { type, ...(params || {}) },
    }),

  markNotificationRead: (id: string) =>
    apiClient.patch<ApiEnvelope<{ notification: NotificationItem }>>(`/notifications/${id}/read`),

  markAllNotificationsRead: () =>
    apiClient.patch<ApiEnvelope<{ unreadCount: number }>>('/notifications/read-all'),

  deleteNotification: (id: string) =>
    apiClient.delete<ApiEnvelope<{ deleted: boolean }>>(`/notifications/${id}`),

  clearReadNotifications: () =>
    apiClient.delete<ApiEnvelope<{ cleared: boolean }>>('/notifications'),

  getSupportTickets: () =>
    apiClient.get<ApiEnvelope<{ tickets: SupportTicketItem[] }>>('/support/tickets'),

  getSupportTicketThread: (id: string) =>
    apiClient.get<ApiEnvelope<{ ticket: SupportTicketItem; messages: SupportMessageItem[] }>>(
      `/support/tickets/${id}`
    ),

  replySupportTicket: (id: string, payload: { body: string; attachments?: string[] }) =>
    apiClient.post<ApiEnvelope<{ ticket: SupportTicketItem; message: SupportMessageItem }>>(
      `/support/tickets/${id}/reply`,
      payload
    ),

  uploadSupportAttachment: (file: File) => {
    const formData = new FormData();
    formData.append('document', file);
    return apiClient.post<ApiEnvelope<{ url: string }>>('/support/upload-attachment', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
  },

  createSupportTicket: (payload: {
    type: 'SUPPORT' | 'BUG_REPORT' | 'DISPUTE';
    category: string;
    subject: string;
    description: string;
    priority?: 'LOW' | 'MEDIUM' | 'HIGH';
    attachments?: string[];
  }) => apiClient.post<ApiEnvelope<{ ticket: SupportTicketItem }>>('/support/tickets', payload),

  getMySellerReviews: () =>
    apiClient.get<
      ApiEnvelope<{
        reviews: SellerReviewItem[];
        summary: {
          averageRating: number;
          totalReviews: number;
          verifiedReviews: number;
          distribution: Record<number, number>;
        };
      }>
    >('/reviews/seller'),

  getSellerReviews: (sellerId: string) =>
    apiClient.get<
      ApiEnvelope<{
        reviews: SellerReviewItem[];
        summary: {
          averageRating: number;
          totalReviews: number;
          verifiedReviews: number;
          distribution: Record<number, number>;
        };
      }>
    >(`/reviews/seller/${sellerId}`),

  submitSellerReview: (payload: {
    sellerId: string;
    listingId?: string;
    orderId?: string;
    rating: number;
    title?: string;
    comment: string;
  }) => apiClient.post<ApiEnvelope<{ ratingAverage: number }>>('/reviews', payload),

  respondToReview: (reviewId: string, response: string) =>
    apiClient.post<ApiEnvelope<{ review: SellerReviewItem }>>(`/reviews/${reviewId}/respond`, {
      response,
    }),

  reportReview: (reviewId: string, reason: string) =>
    apiClient.post<ApiEnvelope<{ reported: boolean }>>(`/reviews/${reviewId}/report`, { reason }),

  resubmitApplication: (payload: Record<string, unknown>) =>
    apiClient.post<ApiEnvelope<{ user: User; seller: SellerProfile }>>('/seller/resubmit', payload),

  // Admin Moderation, Sellers, Categories, Config, Finance & Monitoring
  getAdminListings: (status = 'PENDING_APPROVAL') =>
    apiClient.get<ApiEnvelope<{ items: ListingItem[] }>>('/admin/listings', { params: { status } }),

  moderateListing: (
    id: string,
    payload: {
      decision: 'APPROVE' | 'REJECT' | 'BLOCK' | 'SUSPEND' | 'REMOVE';
      rejectionReason?: string;
    }
  ) =>
    apiClient.patch<ApiEnvelope<{ listing: ListingItem }>>(`/admin/listings/${id}/moderate`, payload),

  getAdminSellers: (params?: { status?: string; q?: string; fromDate?: string; toDate?: string }) =>
    apiClient.get<ApiEnvelope<{ sellers: Array<Record<string, unknown>> }>>('/admin/sellers', {
      params,
    }),

  getAdminSellerById: (id: string) =>
    apiClient.get<ApiEnvelope<{ seller: Record<string, unknown> }>>(`/admin/sellers/${id}`),

  approveAdminSeller: (
    id: string,
    payload?: {
      isVerifiedSeller?: boolean;
      businessVerified?: boolean;
      reason?: string;
      checklist?: {
        identityMatched?: boolean;
        addressMatched?: boolean;
        businessDocMatched?: boolean;
        notes?: string;
      };
    }
  ) => apiClient.patch<ApiEnvelope<Record<string, unknown>>>(`/admin/sellers/${id}/approve`, payload || {}),

  rejectAdminSeller: (id: string, payload: { reason: string; resubmissionAllowed?: boolean }) =>
    apiClient.patch<ApiEnvelope<Record<string, unknown>>>(`/admin/sellers/${id}/reject`, payload),

  requestSellerInfoAdmin: (id: string, payload: { reason: string }) =>
    apiClient.patch<ApiEnvelope<Record<string, unknown>>>(`/admin/sellers/${id}/request-info`, payload),

  reactivateAdminSeller: (id: string, payload?: { reason?: string }) =>
    apiClient.patch<ApiEnvelope<Record<string, unknown>>>(`/admin/sellers/${id}/reactivate`, payload || {}),

  verifyAdminSeller: (
    userId: string,
    payload: {
      kycDecision:
        | 'verify'
        | 'reject'
        | 'PENDING'
        | 'UNDER_REVIEW'
        | 'DOCUMENTS_REQUIRED'
        | 'APPROVED'
        | 'REJECTED'
        | 'SUSPENDED';
      isVerifiedSeller?: boolean;
      businessVerified?: boolean;
      reason?: string;
    }
  ) => apiClient.patch<ApiEnvelope<Record<string, unknown>>>(`/admin/sellers/${userId}/verify`, payload),

  suspendAdminSeller: (
    userId: string,
    payload: {
      suspended: boolean;
      blocked?: boolean;
      reason?: string;
      appealDecision?: 'APPROVED' | 'REJECTED';
      appealAdminNote?: string;
    }
  ) =>
    apiClient.patch<ApiEnvelope<Record<string, unknown>>>(`/admin/sellers/${userId}/suspend`, payload),

  toggleFeaturedStore: (userId: string, isFeaturedStore: boolean) =>
    apiClient.patch<ApiEnvelope<Record<string, unknown>>>(`/admin/stores/${userId}/featured`, {
      isFeaturedStore,
    }),

  getAdminCategories: () =>
    apiClient.get<ApiEnvelope<{ categories: CategoryItem[] }>>('/admin/categories'),

  updateAdminCategory: (id: string, payload: Record<string, unknown>) =>
    apiClient.put<ApiEnvelope<{ category: CategoryItem }>>(`/admin/categories/${id}`, payload),

  getAdminPlatformConfig: () =>
    apiClient.get<ApiEnvelope<{ config: Record<string, unknown> }>>('/admin/platform-config'),

  updateAdminPlatformConfig: (payload: Record<string, unknown>) =>
    apiClient.put<ApiEnvelope<{ config: Record<string, unknown> }>>('/admin/platform-config', payload),

  getAdminFinance: () =>
    apiClient.get<
      ApiEnvelope<{
        transactions: TransactionItem[];
        pendingPayouts: TransactionItem[];
        orders: OrderItem[];
        payments?: PaymentRecordItem[];
        paymentSummary?: {
          totalSuccessfulPayments: number;
          pendingPayments: number;
          failedPayments: number;
          refundedPayments: number;
          totalTransactionAmount: number;
        };
      }>
    >('/admin/finance'),

  processAdminPayout: (transactionId: string, decision: 'APPROVE' | 'REJECT') =>
    apiClient.patch<ApiEnvelope<{ transaction: TransactionItem }>>(`/admin/payouts/${transactionId}`, {
      decision,
    }),

  refundAdminOrder: (orderId: string, reason: string, amount?: number) =>
    apiClient.post<ApiEnvelope<{ order: OrderItem }>>(`/admin/orders/${orderId}/refund`, {
      reason,
      ...(amount ? { amount } : {}),
    }),

  getAdminMonitoring: () =>
    apiClient.get<ApiEnvelope<Record<string, unknown>>>('/admin/monitoring'),

  moderateAdminReview: (reviewId: string, moderationStatus: 'VISIBLE' | 'FLAGGED' | 'HIDDEN') =>
    apiClient.patch<ApiEnvelope<{ review: SellerReviewItem }>>(`/admin/reviews/${reviewId}/moderate`, {
      moderationStatus,
    }),

  broadcastAdminNotification: (payload: { title: string; body: string; link?: string }) =>
    apiClient.post<ApiEnvelope<{ recipientCount: number }>>('/admin/notifications/broadcast', payload),

  getAdminPromotionPlans: () =>
    apiClient.get<ApiEnvelope<{ plans: PromotionPlanItem[] }>>('/admin/promotion-plans'),

  updateAdminPromotionPlan: (planKey: string, payload: Partial<PromotionPlanItem>) =>
    apiClient.put<ApiEnvelope<{ plan: PromotionPlanItem }>>(
      `/admin/promotion-plans/${planKey}`,
      payload
    ),

  getAdminSupportTickets: () =>
    apiClient.get<ApiEnvelope<{ tickets: SupportTicketItem[] }>>('/admin/support-tickets'),

  replyAdminSupportTicket: (id: string, payload: { body: string; status?: string }) =>
    apiClient.post<ApiEnvelope<{ ticket: SupportTicketItem }>>(
      `/admin/support-tickets/${id}/reply`,
      payload
    ),

  updateAdminSupportTicket: (id: string, payload: { status: string; adminNotes?: string }) =>
    apiClient.patch<ApiEnvelope<{ ticket: SupportTicketItem }>>(
      `/admin/support-tickets/${id}`,
      payload
    ),
};
