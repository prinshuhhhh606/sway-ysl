import { apiClient } from './axiosInstance';
import type { ApiEnvelope } from '../types/auth.types';
import type { DealItem } from '../types/seller.types';

export const dealsApi = {
  getBuyerDeals: () =>
    apiClient.get<ApiEnvelope<{ deals: DealItem[] }>>('/deals/buyer'),

  getSellerDeals: () =>
    apiClient.get<ApiEnvelope<{ deals: DealItem[] }>>('/deals/seller'),

  getConversationDeals: (conversationId: string) =>
    apiClient.get<ApiEnvelope<{ deals: DealItem[] }>>(
      `/deals/conversation/${conversationId}`
    ),

  getDeal: (dealId: string) =>
    apiClient.get<ApiEnvelope<{ deal: DealItem }>>(`/deals/${dealId}`),

  createDeal: (payload: {
    listingId: string;
    conversationId: string;
    finalAgreedPrice: number;
    offerId?: string;
  }) => apiClient.post<ApiEnvelope<{ deal: DealItem }>>('/deals', payload),

  acceptDeal: (dealId: string, agreedPrice: number) =>
    apiClient.patch<ApiEnvelope<{ deal: DealItem }>>(`/deals/${dealId}/accept`, {
      agreedPrice,
    }),

  confirmSellerDeal: (dealId: string, agreedPrice: number) =>
    apiClient.patch<ApiEnvelope<{ deal: DealItem }>>(`/deals/${dealId}/seller-confirm`, {
      agreedPrice,
    }),

  rejectDeal: (dealId: string, reason?: string) =>
    apiClient.patch<ApiEnvelope<{ deal: DealItem }>>(`/deals/${dealId}/reject`, { reason }),

  cancelDeal: (dealId: string, reason?: string) =>
    apiClient.patch<ApiEnvelope<{ deal: DealItem }>>(`/deals/${dealId}/cancel`, { reason }),

  confirmCompletion: (dealId: string, note?: string) =>
    apiClient.patch<ApiEnvelope<{ deal: DealItem }>>(`/deals/${dealId}/confirm`, { note }),
};