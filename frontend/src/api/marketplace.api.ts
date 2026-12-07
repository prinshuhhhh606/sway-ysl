import { apiClient } from './axiosInstance';
import type { ApiEnvelope, User } from '../types/auth.types';
import type {
  ListingItem,
  SupportMessageItem,
  SupportTicketItem,
} from '../types/seller.types';

export interface SavedSearchItem {
  _id: string;
  name: string;
  query: string;
  category: string;
  city: string;
  state?: string;
  pincode?: string;
  condition: string;
  minPrice?: number | null;
  maxPrice?: number | null;
  radiusKm?: number | null;
  lat?: number | null;
  lng?: number | null;
  alertsEnabled: boolean;
  frequency: 'INSTANT' | 'DAILY' | 'WEEKLY';
  lastNotifiedAt?: string | null;
  createdAt: string;
}

export interface PlatformReportItem {
  _id: string;
  reporterId?: { _id?: string; name?: string; email?: string } | string;
  targetType: 'LISTING' | 'SELLER' | 'USER' | 'CONVERSATION' | 'REVIEW';
  targetId: string;
  reportType: string;
  description: string;
  evidenceUrls?: string[];
  status: 'NEW' | 'UNDER_REVIEW' | 'ACTION_REQUIRED' | 'RESOLVED' | 'DISMISSED';
  internalNotes?: string;
  resolutionNote?: string;
  createdAt: string;
}

export interface PriceAlertItem {
  _id: string;
  listingId?: ListingItem | null;
  listingTitle: string;
  initialPrice: number;
  targetPrice: number;
  enabled: boolean;
  triggeredAt?: string | null;
  triggeredPrice?: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface MyReviewResponse {
  reviews: Array<{
    _id: string;
    sellerId?: { _id: string; name?: string; profileImage?: string; location?: { city?: string } } | string;
    listingId?: { _id: string; title?: string; price?: number; images?: ListingItem['images'] } | string;
    orderId?: string | null;
    rating: number;
    title: string;
    comment: string;
    sellerResponse?: string;
    sellerRespondedAt?: string | null;
    isVerifiedTransaction?: boolean;
    moderationStatus?: string;
    createdAt: string;
  }>;
  eligibleToReview: Array<{
    key: string;
    source: 'ORDER' | 'OFFER';
    orderId?: string;
    orderNumber?: string;
    sellerId: string;
    sellerName: string;
    listingId: string;
    listingTitle: string;
    listingImage: string;
  }>;
}

export interface CmsPageItem {
  _id?: string;
  slug: string;
  title: string;
  summary: string;
  content: string;
  category: 'PAGE' | 'GUIDE' | 'POLICY' | 'FAQ' | 'BANNER';
  seoTitle?: string;
  seoDescription?: string;
  status: 'DRAFT' | 'PUBLISHED' | 'SCHEDULED';
  publishAt?: string | null;
  updatedAt?: string;
}

export const marketplaceApi = {
  searchPublicListings: (params: Record<string, string | number | boolean | undefined>) =>
    apiClient.get<
      ApiEnvelope<{
        items: Array<ListingItem & { distanceKm?: number }>;
        pagination: { page: number; pages: number; total: number };
      }>
    >('/listings/public', { params }),

  discover: (params?: { lat?: number; lng?: number; radiusKm?: number; city?: string }) =>
    apiClient.get<
      ApiEnvelope<{
        engine: string;
        trending: ListingItem[];
        newlyAdded: ListingItem[];
        budgetFriendly: ListingItem[];
        featured: ListingItem[];
        nearby: Array<ListingItem & { distanceKm?: number }>;
        recentlyViewed: ListingItem[];
        recommendedForYou: ListingItem[];
        recentSearchCategories: string[];
      }>
    >('/listings/discover', { params }),

  compareListings: (ids: string[]) =>
    apiClient.get<
      ApiEnvelope<{
        items: ListingItem[];
        specKeys: string[];
        differingKeys: string[];
        bestValueListingId: string | null;
      }>
    >('/listings/compare', { params: { ids: ids.join(',') } }),

  getSimilarListings: (id: string) =>
    apiClient.get<
      ApiEnvelope<{
        similar: ListingItem[];
        alternatives: ListingItem[];
        moreFromSeller: ListingItem[];
      }>
    >(`/listings/${id}/similar`),

  reportListing: (id: string, payload: { reportType?: string; description: string }) =>
    apiClient.post<ApiEnvelope<{ report: PlatformReportItem }>>(`/listings/${id}/report`, payload),

  // Saved Searches & Smart Alerts
  getSavedSearches: () =>
    apiClient.get<ApiEnvelope<{ savedSearches: SavedSearchItem[] }>>('/saved-searches'),

  createSavedSearch: (payload: Partial<SavedSearchItem> & { name: string }) =>
    apiClient.post<ApiEnvelope<{ savedSearch: SavedSearchItem; currentMatchCount: number }>>(
      '/saved-searches',
      payload
    ),

  updateSavedSearch: (id: string, payload: Partial<SavedSearchItem>) =>
    apiClient.patch<ApiEnvelope<{ savedSearch: SavedSearchItem }>>(`/saved-searches/${id}`, payload),

  deleteSavedSearch: (id: string) =>
    apiClient.delete<ApiEnvelope<{ deleted: boolean }>>(`/saved-searches/${id}`),

  // Customer Hub & Account Features
  getSellerOnboardingStatus: () =>
    apiClient.get<
      ApiEnvelope<{
        hasSellerProfile: boolean;
        kycStatus: string;
        kycRejectionReason: string;
        isVerifiedSeller: boolean;
        suspensionStatus: string;
        suspensionReason: string;
      }>
    >('/customer/seller-status'),

  getWishlist: () =>
    apiClient.get<ApiEnvelope<{ items: Array<ListingItem & { previousPrice?: number; priceDropAt?: string }> }>>(
      '/customer/wishlist'
    ),

  getActivity: () =>
    apiClient.get<
      ApiEnvelope<{
        history: {
          recentlyViewed: Array<{ listingId: ListingItem; viewedAt: string }>;
          searchHistory: Array<{ query: string; category: string; city: string; searchedAt: string }>;
        };
      }>
    >('/customer/activity'),

  uploadCustomerAvatar: (file: File) => {
    const formData = new FormData();
    formData.append('image', file);
    return apiClient.post<ApiEnvelope<{ user: User; url: string }>>('/customer/avatar', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
  },

  addAddress: (payload: {
    label: string;
    fullName: string;
    line1: string;
    city: string;
    state: string;
    pincode: string;
    phone: string;
    isDefault?: boolean;
  }) => apiClient.post<ApiEnvelope<{ savedAddresses: User['savedAddresses'] }>>('/customer/addresses', payload),

  deleteAddress: (addressId: string) =>
    apiClient.delete<ApiEnvelope<{ savedAddresses: User['savedAddresses'] }>>(
      `/customer/addresses/${addressId}`
    ),

  updateAddress: (
    addressId: string,
    payload: Partial<{
      label: string;
      fullName: string;
      line1: string;
      city: string;
      state: string;
      pincode: string;
      phone: string;
      isDefault: boolean;
    }>
  ) =>
    apiClient.patch<ApiEnvelope<{ savedAddresses: User['savedAddresses'] }>>(
      `/customer/addresses/${addressId}`,
      payload
    ),

  getPriceAlerts: () =>
    apiClient.get<ApiEnvelope<{ alerts: PriceAlertItem[] }>>('/customer/price-alerts'),

  createPriceAlert: (payload: { listingId: string; targetPrice: number }) =>
    apiClient.post<ApiEnvelope<{ alert: PriceAlertItem }>>('/customer/price-alerts', payload),

  updatePriceAlert: (alertId: string, payload: { targetPrice?: number; enabled?: boolean }) =>
    apiClient.patch<ApiEnvelope<{ alert: PriceAlertItem }>>(
      `/customer/price-alerts/${alertId}`,
      payload
    ),

  deletePriceAlert: (alertId: string) =>
    apiClient.delete<ApiEnvelope<{ deleted: boolean }>>(`/customer/price-alerts/${alertId}`),

  getBlockedUsers: () =>
    apiClient.get<
      ApiEnvelope<{
        blockedUsers: Array<{ _id: string; name: string; email?: string; profileImage?: string; location?: { city?: string } }>;
      }>
    >('/customer/blocked-users'),

  getMyReviews: () => apiClient.get<ApiEnvelope<MyReviewResponse>>('/reviews/my'),

  updateMyReview: (reviewId: string, payload: { rating?: number; title?: string; comment?: string }) =>
    apiClient.patch<ApiEnvelope<{ review: Record<string, unknown>; ratingAverage: number; ratingCount: number }>>(
      `/reviews/${reviewId}`,
      payload
    ),

  deleteMyReview: (reviewId: string) =>
    apiClient.delete<ApiEnvelope<{ deleted: boolean; ratingAverage: number; ratingCount: number }>>(
      `/reviews/${reviewId}`
    ),

  updatePreferences: (payload: {
    preferredLocation?: User['preferredLocation'];
    notificationPreferences?: User['notificationPreferences'];
    privacyPreferences?: User['privacyPreferences'];
  }) => apiClient.put<ApiEnvelope<{ user: User }>>('/customer/preferences', payload),

  blockUser: (targetUserId: string) =>
    apiClient.post<ApiEnvelope<{ blockedUsers: string[] }>>(`/customer/block/${targetUserId}`),

  unblockUser: (targetUserId: string) =>
    apiClient.delete<ApiEnvelope<{ blockedUsers: string[] }>>(`/customer/block/${targetUserId}`),

  exportAccountData: () =>
    apiClient.get<ApiEnvelope<Record<string, unknown>>>('/customer/data-export'),

  requestAccountDeletion: (payload: { password?: string; reason?: string }) =>
    apiClient.post<ApiEnvelope<{ requestedAt: string }>>('/customer/delete-request', payload),

  // Trust & Safety Reports + Customer Support/Disputes
  getCustomerReports: () =>
    apiClient.get<ApiEnvelope<{ reports: PlatformReportItem[] }>>('/customer/reports'),

  submitCustomerReport: (payload: {
    targetType: 'LISTING' | 'SELLER' | 'USER' | 'CONVERSATION' | 'REVIEW';
    targetId: string;
    reportType?: string;
    description: string;
  }) => apiClient.post<ApiEnvelope<{ report: PlatformReportItem }>>('/customer/reports', payload),

  getCustomerDisputes: () =>
    apiClient.get<ApiEnvelope<{ tickets: SupportTicketItem[] }>>('/customer/disputes'),

  createCustomerDispute: (payload: {
    type?: 'SUPPORT' | 'BUG_REPORT' | 'DISPUTE';
    disputeType?: string;
    category?: string;
    subject: string;
    description: string;
    priority?: 'LOW' | 'MEDIUM' | 'HIGH';
    listingId?: string;
    orderId?: string;
    attachments?: string[];
  }) => apiClient.post<ApiEnvelope<{ ticket: SupportTicketItem }>>('/customer/disputes', payload),

  getCustomerDisputeThread: (id: string) =>
    apiClient.get<ApiEnvelope<{ ticket: SupportTicketItem; messages: SupportMessageItem[] }>>(
      `/customer/disputes/${id}`
    ),

  replyCustomerDispute: (id: string, body: string) =>
    apiClient.post<ApiEnvelope<{ ticket: SupportTicketItem; message: SupportMessageItem }>>(
      `/customer/disputes/${id}/reply`,
      { body }
    ),

  cancelBuyerOrder: (orderId: string, reason: string) =>
    apiClient.post<ApiEnvelope<Record<string, unknown>>>(`/orders/${orderId}/cancel`, { reason }),

  requestOrderReturn: (orderId: string, reason: string) =>
    apiClient.post<ApiEnvelope<Record<string, unknown>>>(`/orders/${orderId}/return`, { reason }),

  // Public CMS & Site Settings
  getPublicSettings: () =>
    apiClient.get<ApiEnvelope<{ settings: Record<string, unknown> }>>('/public/settings'),

  getCmsPages: () => apiClient.get<ApiEnvelope<{ pages: CmsPageItem[] }>>('/public/cms'),

  getCmsPage: (slug: string) =>
    apiClient.get<ApiEnvelope<{ page: CmsPageItem }>>(`/public/cms/${slug}`),

  subscribeNewsletter: (email: string) =>
    apiClient.post<ApiEnvelope<{ subscribed: boolean; alreadySubscribed: boolean }>>(
      '/public/subscribe',
      { email }
    ),

  voiceParseAndSearch: (transcript: string) =>
    apiClient.post<
      ApiEnvelope<{
        transcript: string;
        intent: string;
        filters: {
          q: string;
          category: string;
          maxPrice: string;
          city: string;
          condition: string;
        };
        parserMode: string;
        results: ListingItem[];
        pagination: { page: number; limit: number; total: number; pages: number };
        capabilities: Record<string, boolean>;
      }>
    >('/listings/voice-parse', { transcript }),
};
