export type UserRole = 'BUYER' | 'SELLER' | 'RIDER' | 'ADMIN' | 'SUPER_ADMIN';
export type ActivePanel = 'CUSTOMER' | 'SELLER';

export type SellerAccountStatus =
  | 'NOT_APPLIED'
  | 'PENDING_VERIFICATION'
  | 'APPROVED'
  | 'REJECTED'
  | 'SUSPENDED'
  | 'BLOCKED';

export type RiderAccountStatus =
  | 'NOT_APPLIED'
  | 'PENDING'
  | 'APPROVED'
  | 'REJECTED'
  | 'SUSPENDED';

export function getUserRoles(user?: { roles?: UserRole[]; role?: string } | null): UserRole[] {
  if (!user) return [];
  if (Array.isArray(user.roles) && user.roles.length > 0) {
    return user.roles.map((r) => (String(r) === 'USER' ? 'BUYER' : r)) as UserRole[];
  }
  if (user.role) {
    return [(String(user.role) === 'USER' ? 'BUYER' : user.role) as UserRole];
  }
  return [];
}

export function isApprovedSellerUser(
  user?: {
    roles?: UserRole[];
    role?: string;
    sellerStatus?: SellerAccountStatus;
    hasStaffAccess?: boolean;
  } | null
): boolean {
  if (!user) return false;
  return (
    (hasUserRole(user, 'SELLER') && user.sellerStatus === 'APPROVED') ||
    Boolean(user.hasStaffAccess)
  );
}

export function isApprovedRiderUser(
  user?: { roles?: UserRole[]; role?: string; riderStatus?: RiderAccountStatus } | null
): boolean {
  if (!user) return false;
  return hasUserRole(user, 'RIDER') && user.riderStatus === 'APPROVED';
}

export function hasUserRole(
  user?: { roles?: UserRole[]; role?: string } | null,
  role?: UserRole
): boolean {
  if (!role) return false;
  return getUserRoles(user).includes(role);
}

export function hasAnyUserRole(
  user?: { roles?: UserRole[]; role?: string } | null,
  allowedRoles?: UserRole[]
): boolean {
  if (!allowedRoles || allowedRoles.length === 0) return true;
  const userRoles = getUserRoles(user);
  return allowedRoles.some((r) => userRoles.includes(r));
}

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
  | 'MANAGE_DELIVERIES'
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
  roles: UserRole[];
  role?: UserRole;
  activeRole?: UserRole;
  activePanel?: ActivePanel;
  sellerStatus?: SellerAccountStatus;
  riderStatus?: RiderAccountStatus;
  hasStaffAccess?: boolean;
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
