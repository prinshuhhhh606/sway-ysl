import { apiClient } from './axiosInstance';
import type { ApiEnvelope, User } from '../types/auth.types';
import type { CmsPageItem, PlatformReportItem } from './marketplace.api';
import type { CategoryItem, ListingItem, SupportTicketItem } from '../types/seller.types';

export interface EnterpriseOverviewData {
  window: { range: string; startDate: string; endDate: string };
  stats: Record<string, number>;
  charts: {
    dailyTrend: Array<{
      date: string;
      listings: number;
      orders: number;
      gmv: number;
      platformFees: number;
    }>;
    categoryPopularity: Array<{ category: string; count: number; views: number }>;
  };
  highlights: {
    mostViewedProducts: Array<{ _id: string; title: string; category: string; price: number; viewsCount: number; enquiriesCount: number }>;
    topSellers: Array<{ _id: string; displayName: string; city: string; ratingAverage: number; ratingCount: number; isVerifiedSeller?: boolean }>;
    topSearchTerms: Array<{ term: string; count: number }>;
    recentUsers: Array<{ _id: string; name: string; email: string; createdAt: string }>;
    recentListings: Array<{ _id: string; title: string; category: string; status: string; price: number; createdAt: string }>;
    recentOrders: Array<{ _id: string; orderNumber: string; totalAmount: number; status: string; createdAt: string }>;
    recentReports: Array<{ _id: string; targetType: string; reportType: string; status: string; createdAt: string }>;
  };
}

export const adminEnterpriseApi = {
  getPermissions: () =>
    apiClient.get<ApiEnvelope<{ roleTitle: string; permissions: string[]; isReadOnly: boolean }>>(
      '/admin/permissions'
    ),

  getAnalyticsOverview: (params?: { range?: string; from?: string; to?: string }) =>
    apiClient.get<ApiEnvelope<EnterpriseOverviewData>>('/admin/analytics/overview', { params }),

  exportAnalyticsBlob: (params: { range?: string; from?: string; to?: string; format: 'csv' | 'xlsx' }) =>
    apiClient.get('/admin/analytics/export', { params, responseType: 'blob' }),

  getCustomers: (params?: { q?: string; status?: string }) =>
    apiClient.get<
      ApiEnvelope<{
        customers: Array<User & { listingsCount: number; purchasesCount: number }>;
      }>
    >('/admin/customers', { params }),

  getCustomerDetail: (userId: string) =>
    apiClient.get<ApiEnvelope<Record<string, unknown>>>(`/admin/customers/${userId}`),

  updateCustomer: (
    userId: string,
    payload: { name?: string; isActive?: boolean; isVerified?: boolean; suspensionReason?: string }
  ) => apiClient.patch<ApiEnvelope<{ customer: User }>>(`/admin/customers/${userId}`, payload),

  createCategory: (payload: {
    name: string;
    description?: string;
    subcategories?: string[];
    policyNote?: string;
  }) => apiClient.post<ApiEnvelope<{ category: CategoryItem }>>('/admin/categories', payload),

  deleteCategory: (id: string, reassignTo?: string) =>
    apiClient.delete<ApiEnvelope<{ deleted: boolean }>>(`/admin/categories/${id}`, {
      params: reassignTo ? { reassignTo } : undefined,
    }),

  toggleFeaturedListing: (id: string, featured: boolean) =>
    apiClient.patch<ApiEnvelope<{ listing: ListingItem }>>(`/admin/listings/${id}/feature`, {
      featured,
    }),

  getReports: (params?: { status?: string; targetType?: string }) =>
    apiClient.get<ApiEnvelope<{ reports: PlatformReportItem[] }>>('/admin/reports', { params }),

  updateReport: (
    id: string,
    payload: { status?: string; internalNotes?: string; resolutionNote?: string }
  ) => apiClient.patch<ApiEnvelope<{ report: PlatformReportItem }>>(`/admin/reports/${id}`, payload),

  resolveDispute: (
    id: string,
    payload: { status?: string; disputeStatus?: string; internalNotes?: string; resolutionNote?: string }
  ) => apiClient.patch<ApiEnvelope<{ ticket: SupportTicketItem }>>(`/admin/disputes/${id}`, payload),

  getFlaggedConversations: () =>
    apiClient.get<ApiEnvelope<{ conversations: Array<Record<string, unknown>> }>>(
      '/admin/conversations/flagged'
    ),

  inspectFlaggedConversation: (id: string) =>
    apiClient.get<
      ApiEnvelope<{
        conversation: Record<string, unknown>;
        messages: Array<{ _id: string; senderId: string; text: string; createdAt: string; suspiciousReason?: string }>;
      }>
    >(`/admin/conversations/${id}/messages`),

  getMarketingOversight: () =>
    apiClient.get<
      ApiEnvelope<{
        coupons: Array<Record<string, unknown>>;
        promotions: Array<Record<string, unknown>>;
      }>
    >('/admin/marketing-oversight'),

  toggleCoupon: (id: string, isActive: boolean) =>
    apiClient.patch<ApiEnvelope<Record<string, unknown>>>(`/admin/coupons/${id}/toggle`, {
      isActive,
    }),

  updatePromotionStatus: (id: string, status: 'ACTIVE' | 'CANCELLED') =>
    apiClient.patch<ApiEnvelope<Record<string, unknown>>>(`/admin/promotions/${id}/status`, {
      status,
    }),

  getCmsPages: () => apiClient.get<ApiEnvelope<{ pages: CmsPageItem[] }>>('/admin/cms'),

  upsertCmsPage: (slug: string, payload: Partial<CmsPageItem>) =>
    apiClient.put<ApiEnvelope<{ page: CmsPageItem }>>(`/admin/cms/${slug}`, payload),

  getSystemSettings: () =>
    apiClient.get<ApiEnvelope<{ config: Record<string, unknown> }>>('/admin/system-settings'),

  updateSystemSettings: (payload: Record<string, unknown>) =>
    apiClient.put<ApiEnvelope<{ config: Record<string, unknown> }>>('/admin/system-settings', payload),
};
