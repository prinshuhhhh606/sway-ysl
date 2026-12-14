import type { LucideIcon } from 'lucide-react';
import {
  FileCheck2,
  FileText,
  Flag,
  FolderTree,
  LayoutDashboard,
  MessageSquare,
  Rocket,
  Scale,
  Settings,
  Store,
  Truck,
  Users,
  Wallet,
} from 'lucide-react';

export interface AdminRoleContext {
  roleTitle: string;
  permissions: string[];
  isReadOnly: boolean;
  permissionsLoaded: boolean;
}

export interface AdminNavItem {
  section: string;
  label: string;
  shortLabel: string;
  icon: LucideIcon;
  requiredPerms: string[];
}

export const ADMIN_NAV_ITEMS: AdminNavItem[] = [
  {
    section: 'overview',
    label: 'Overview & Analytics',
    shortLabel: 'Overview',
    icon: LayoutDashboard,
    requiredPerms: [],
  },
  {
    section: 'customers',
    label: 'Customers Directory',
    shortLabel: 'Customers',
    icon: Users,
    requiredPerms: ['MANAGE_USERS', 'READ_ONLY'],
  },
  {
    section: 'sellers',
    label: 'Sellers & KYC Verification',
    shortLabel: 'Sellers',
    icon: Store,
    requiredPerms: ['VERIFY_SELLERS', 'MANAGE_USERS', 'READ_ONLY'],
  },
  {
    section: 'moderation',
    label: 'Products & Moderation',
    shortLabel: 'Moderation',
    icon: FileCheck2,
    requiredPerms: ['MODERATE_LISTINGS', 'READ_ONLY'],
  },
  {
    section: 'catalog',
    label: 'Categories & Rules',
    shortLabel: 'Catalog',
    icon: FolderTree,
    requiredPerms: ['MANAGE_CATEGORIES', 'READ_ONLY'],
  },
  {
    section: 'finance',
    label: 'Orders, Payments & Refunds',
    shortLabel: 'Finance',
    icon: Wallet,
    requiredPerms: ['MANAGE_ORDERS_REFUNDS', 'MANAGE_FINANCE', 'VIEW_ANALYTICS', 'READ_ONLY'],
  },
  {
    section: 'deliveries',
    label: 'Delivery & Riders',
    shortLabel: 'Deliveries',
    icon: Truck,
    requiredPerms: ['MANAGE_DELIVERIES', 'MANAGE_ORDERS_REFUNDS', 'VERIFY_SELLERS', 'MANAGE_USERS', 'READ_ONLY'],
  },
  {
    section: 'disputes',
    label: 'Disputes & Resolutions',
    shortLabel: 'Disputes',
    icon: Scale,
    requiredPerms: ['MANAGE_DISPUTES', 'MANAGE_SUPPORT', 'MANAGE_REPORTS', 'READ_ONLY'],
  },
  {
    section: 'monitoring',
    label: 'Reports, Chats & Reviews',
    shortLabel: 'Monitoring',
    icon: Flag,
    requiredPerms: ['MANAGE_REPORTS', 'MANAGE_SUPPORT', 'READ_ONLY'],
  },
  {
    section: 'plans',
    label: 'Promotions, Coupons & Ads',
    shortLabel: 'Plans',
    icon: Rocket,
    requiredPerms: ['MANAGE_FEATURED_ADS', 'READ_ONLY'],
  },
  {
    section: 'tickets',
    label: 'Support Desk',
    shortLabel: 'Tickets',
    icon: MessageSquare,
    requiredPerms: ['MANAGE_SUPPORT', 'MANAGE_DISPUTES', 'READ_ONLY'],
  },
  {
    section: 'cms',
    label: 'CMS & Content Pages',
    shortLabel: 'CMS',
    icon: FileText,
    requiredPerms: ['MANAGE_CMS', 'READ_ONLY'],
  },
  {
    section: 'settings',
    label: 'System Settings',
    shortLabel: 'Settings',
    icon: Settings,
    requiredPerms: ['MANAGE_USERS', 'MANAGE_CMS', 'READ_ONLY'],
  },
];

export function hasAdminPermission(permissions: string[], ...required: string[]): boolean {
  if (required.length === 0) return true;
  if (permissions.includes('ALL')) return true;
  if (permissions.length === 0) return false;
  return required.some((perm) => permissions.includes(perm));
}

export function canAccessAdminSection(permissions: string[], section: string): boolean {
  const item = ADMIN_NAV_ITEMS.find((entry) => entry.section === section);
  if (!item) return true;
  return hasAdminPermission(permissions, ...item.requiredPerms);
}
