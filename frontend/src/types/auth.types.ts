export type UserRole = 'USER' | 'ADMIN' | 'SUPER_ADMIN';

export type AdminPermission =
  | 'MANAGE_USERS'
  | 'MODERATE_LISTINGS'
  | 'MANAGE_CATEGORIES'
  | 'MANAGE_REPORTS'
  | 'MANAGE_FEATURED_ADS'
  | 'MANAGE_SUPPORT'
  | 'VERIFY_SELLERS'
  | 'MANAGE_ORDERS_REFUNDS'
  | 'MANAGE_DISPUTES'
  | 'MANAGE_CMS'
  | 'MANAGE_FINANCE'
  | 'VIEW_ANALYTICS'
  | 'VIEW_SECURITY'
  | 'READ_ONLY';

export interface UserLocation {
  city?: string;
  state?: string;
  country?: string;
  pincode?: string;
}

export interface SavedAddress {
  _id?: string;
  label: string;
  fullName: string;
  line1: string;
  city: string;
  state: string;
  pincode: string;
  phone: string;
  isDefault?: boolean;
}

export interface PreferredLocation {
  city?: string;
  state?: string;
  pincode?: string;
  lat?: number | null;
  lng?: number | null;
  radiusKm?: number;
}

export interface User {
  id: string;
  name: string;
  email: string;
  phone?: string;
  role: UserRole;
  profileImage?: string;
  location?: UserLocation;
  preferredLocation?: PreferredLocation;
  savedAddresses?: SavedAddress[];
  notificationPreferences?: {
    inApp?: boolean;
    email?: boolean;
    push?: boolean;
    savedSearchAlerts?: boolean;
    priceDropAlerts?: boolean;
  };
  privacyPreferences?: {
    showCityOnly?: boolean;
    shareActivityForRecommendations?: boolean;
  };
  blockedUsers?: string[];
  suspensionReason?: string;
  deletionRequestedAt?: string | null;
  lastLoginAt?: string | null;
  isVerified: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AdminAccount extends User {
  roleTitle?: string;
  permissions: AdminPermission[];
  roleActive: boolean;
}

export interface AuditLogItem {
  _id: string;
  actorId: { _id: string; name: string; email: string; role: UserRole } | string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface AuthResponseData {
  user: User;
  accessToken: string;
}

export interface ApiEnvelope<T> {
  success: boolean;
  statusCode: number;
  message: string;
  data: T;
}
