import { apiClient } from './axiosInstance';
import type { ApiEnvelope, AuthResponseData, User, UserLocation } from '../types/auth.types';

export interface RegisterPayload {
  name: string;
  email: string;
  phone?: string;
  password: string;
  location?: UserLocation;
}

export interface LoginPayload {
  email: string;
  password: string;
}

export const authApi = {
  register: (payload: RegisterPayload) =>
    apiClient.post<ApiEnvelope<AuthResponseData>>('/auth/register', payload),

  login: (payload: LoginPayload) =>
    apiClient.post<ApiEnvelope<AuthResponseData>>('/auth/login', payload),

  logout: () => apiClient.post<ApiEnvelope<null>>('/auth/logout'),

  refresh: () => apiClient.post<ApiEnvelope<AuthResponseData>>('/auth/refresh'),

  me: () => apiClient.get<ApiEnvelope<{ user: User }>>('/auth/me'),

  switchActiveRole: (activeRole: 'BUYER' | 'SELLER') =>
    apiClient.post<ApiEnvelope<AuthResponseData>>('/users/switch-role', { activeRole }),

  forgotPassword: (email: string) =>
    apiClient.post<ApiEnvelope<{ sent: boolean; resetToken?: string }>>('/auth/forgot-password', {
      email,
    }),

  resetPassword: (payload: { token: string; password: string }) =>
    apiClient.post<ApiEnvelope<null>>('/auth/reset-password', payload),

  updateProfile: (payload: {
    name?: string;
    phone?: string;
    profileImage?: string;
    location?: UserLocation;
  }) => apiClient.put<ApiEnvelope<{ user: User }>>('/users/profile', payload),

  getBuyerDashboard: () => apiClient.get<ApiEnvelope<{ role: string; summary: Record<string, number> }>>('/users/buyer-dashboard'),

  getSellerDashboard: () => apiClient.get<ApiEnvelope<{ role: string; summary: Record<string, number> }>>('/users/seller-dashboard'),

  getAdminDashboard: () => apiClient.get<ApiEnvelope<{ role: string; summary: Record<string, number> }>>('/users/admin-dashboard'),
};
