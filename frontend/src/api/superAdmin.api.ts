import { apiClient } from './axiosInstance';
import type {
  AdminAccount,
  AdminPermission,
  ApiEnvelope,
  AuditLogItem,
} from '../types/auth.types';

export interface PlatformOverview {
  users: { totalUsers: number; totalAdmins: number; activeAdmins: number };
  listings: { totalListings: number; activeListings: number; pendingListings: number };
  system: { databaseStatus: string; uptimeSeconds: number; totalAuditLogs: number };
}

export const superAdminApi = {
  getOverview: () => apiClient.get<ApiEnvelope<PlatformOverview>>('/super-admin/overview'),

  getAdmins: () =>
    apiClient.get<ApiEnvelope<{ admins: AdminAccount[] }>>('/super-admin/admins'),

  createAdmin: (payload: {
    name: string;
    email: string;
    phone?: string;
    roleTitle?: string;
    password: string;
    permissions: AdminPermission[];
  }) => apiClient.post<ApiEnvelope<{ admin: AdminAccount }>>('/super-admin/admins', payload),

  updateAdminAccess: (
    adminId: string,
    payload: { roleTitle?: string; permissions?: AdminPermission[]; isActive?: boolean }
  ) =>
    apiClient.patch<ApiEnvelope<{ admin: AdminAccount }>>(
      `/super-admin/admins/${adminId}/access`,
      payload
    ),

  getAuditLogs: (page = 1, limit = 15, params?: { action?: string; actorRole?: string }) =>
    apiClient.get<
      ApiEnvelope<{
        items: AuditLogItem[];
        pagination: { page: number; limit: number; total: number; pages: number };
      }>
    >('/super-admin/audit-logs', { params: { page, limit, ...(params || {}) } }),

  getSecurityCenter: () =>
    apiClient.get<
      ApiEnvelope<{
        rolePresets: Record<string, AdminPermission[]>;
        allPermissions: AdminPermission[];
        suspendedUsers: Array<Record<string, unknown>>;
        highRiskSellers: Array<Record<string, unknown>>;
        recentSuspiciousSessions: Array<Record<string, unknown>>;
        securityLogs: AuditLogItem[];
      }>
    >('/super-admin/security-center'),
};
