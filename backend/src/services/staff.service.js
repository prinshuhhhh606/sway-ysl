import crypto from 'node:crypto';
import {
  DEFAULT_ROLE_PERMISSIONS,
  STAFF_PERMISSIONS,
  STAFF_ROLES,
  SellerStaff,
} from '../models/SellerStaff.js';
import { SellerInvitation } from '../models/SellerInvitation.js';
import { Seller } from '../models/Seller.js';
import { SellerStore } from '../models/SellerStore.js';
import { Listing } from '../models/Listing.js';
import { Order } from '../models/Order.js';
import { User } from '../models/User.js';
import { NOTIFICATION_TYPES } from '../models/Notification.js';
import { ApiError } from '../utils/ApiError.js';
import { env } from '../config/env.js';
import { hashToken } from './token.service.js';
import { createNotification } from './notification.service.js';
import { buildExportSpreadsheet } from '../utils/spreadsheet.js';

// @desc    Fetch seller store's active/pending team members, pending invitations & role permission matrix
// @layer   Service
// @access  Private (Approved Seller / Staff Manager)
// Ye function staff service ke 'listStaffAndInvites' operation se related hai — store staff list, pending invites aur permission map laata hai.
export async function listStaffAndInvites(sellerTenantId) {
  const [staff, invitations] = await Promise.all([
    SellerStaff.find({ ownerUserId: sellerTenantId, status: { $ne: 'REMOVED' } })
      .sort({ createdAt: -1 })
      .populate('staffUserId', 'name email profileImage lastSeenAt'),
    SellerInvitation.find({ ownerUserId: sellerTenantId })
      .sort({ createdAt: -1 })
      .limit(30),
  ]);

  return {
    staff,
    invitations,
    rolePermissionsMap: DEFAULT_ROLE_PERMISSIONS,
    allPermissions: Object.values(STAFF_PERMISSIONS),
  };
}

// @desc    Generate 72-hour staff invitation token and notify existing registered invitee in-app
// @layer   Service
// @access  Private (Approved Seller / MANAGE_STAFF)
// Ye function staff service ke 'inviteStaffMember' operation se related hai — hashed invite token ke saath naya team invite create karke user ko alert bhejta hai.
export async function inviteStaffMember(sellerTenantId, inviterUserId, payload) {
  const email = payload.email.trim().toLowerCase();
  const role = payload.role || STAFF_ROLES.SUPPORT_AGENT;
  if (role === STAFF_ROLES.OWNER) {
    throw new ApiError(400, 'Cannot invite another OWNER account directly');
  }

  const permissions =
    Array.isArray(payload.permissions) && payload.permissions.length
      ? payload.permissions
      : DEFAULT_ROLE_PERMISSIONS[role] || [];

  const existingUser = await User.findOne({ email }).select('_id email name');
  if (existingUser && existingUser._id.toString() === sellerTenantId.toString()) {
    throw new ApiError(400, 'You are already the store owner');
  }

  if (existingUser) {
    const activeStaff = await SellerStaff.findOne({
      ownerUserId: sellerTenantId,
      staffUserId: existingUser._id,
      status: 'ACTIVE',
    });
    if (activeStaff) {
      throw new ApiError(409, 'This user is already an active staff member of your store');
    }
  }

  await SellerInvitation.updateMany(
    { ownerUserId: sellerTenantId, email, status: 'PENDING' },
    { $set: { status: 'REVOKED' } }
  );

  const rawToken = crypto.randomBytes(20).toString('hex');
  const invitation = await SellerInvitation.create({
    ownerUserId: sellerTenantId,
    email,
    name: payload.name.trim(),
    role,
    permissions,
    assignedBranch: payload.assignedBranch || 'All Branches',
    tokenHash: hashToken(rawToken),
    expiresAt: new Date(Date.now() + 72 * 3600 * 1000),
    status: 'PENDING',
    invitedBy: inviterUserId,
  });

  if (existingUser) {
    await createNotification({
      userId: existingUser._id,
      type: NOTIFICATION_TYPES.STAFF_INVITE,
      title: `Staff invitation (${role})`,
      body: `You were invited to manage a SWAYYSL store as ${role}. Use the invite link to accept.`,
      link: `/seller/accept-invite?token=${rawToken}`,
      metadata: { invitationId: invitation._id },
    });
  }

  return {
    invitation,
    ...(env.nodeEnv !== 'production' ? { devInviteToken: rawToken } : {}),
  };
}

// @desc    Verify email ownership & 72h token expiry to activate a user's SellerStaff membership
// @layer   Service
// @access  Private (Authenticated Invitee)
// Ye function staff service ke 'acceptStaffInvite' operation se related hai — invite token aur email verify karke staff member ko store tenant se link karta hai.
export async function acceptStaffInvite(acceptingUser, token) {
  if (!token || !token.trim()) {
    throw new ApiError(400, 'Invitation token is required');
  }

  const invitation = await SellerInvitation.findOne({
    tokenHash: hashToken(token.trim()),
    status: 'PENDING',
  }).select('+tokenHash');

  if (!invitation) {
    throw new ApiError(404, 'Invitation token is invalid or already used');
  }
  if (invitation.expiresAt < new Date()) {
    invitation.status = 'EXPIRED';
    await invitation.save();
    throw new ApiError(400, 'This staff invitation has expired');
  }
  if (invitation.email.toLowerCase() !== acceptingUser.email.toLowerCase()) {
    throw new ApiError(
      403,
      `This invitation was sent to ${invitation.email}. Please sign in with that email.`
    );
  }

  const staff = await SellerStaff.findOneAndUpdate(
    { ownerUserId: invitation.ownerUserId, staffUserId: acceptingUser._id },
    {
      $set: {
        email: acceptingUser.email,
        name: acceptingUser.name,
        role: invitation.role,
        permissions: invitation.permissions,
        assignedBranch: invitation.assignedBranch,
        status: 'ACTIVE',
        invitedBy: invitation.invitedBy,
      },
    },
    { upsert: true, returnDocument: 'after' }
  );

  invitation.status = 'ACCEPTED';
  invitation.acceptedBy = acceptingUser._id;
  await invitation.save();

  await createNotification({
    userId: invitation.ownerUserId,
    type: NOTIFICATION_TYPES.STAFF_INVITE,
    title: 'Staff invitation accepted',
    body: `${acceptingUser.name} joined your seller team as ${invitation.role}.`,
    link: '/seller/team',
    metadata: { staffId: staff._id },
  });

  return { staff };
}

// @desc    Update staff member role, scoped permissions array, assigned branch, or active status
// @layer   Service
// @access  Private (Approved Seller / MANAGE_STAFF)
// Ye function staff service ke 'updateStaffPermissions' operation se related hai — team member ka role, permissions aur store branch assignment update karta hai.
export async function updateStaffPermissions(sellerTenantId, staffId, payload) {
  const staff = await SellerStaff.findOne({
    _id: staffId,
    ownerUserId: sellerTenantId,
  });
  if (!staff) throw new ApiError(404, 'Staff member not found');

  if (payload.role && Object.values(STAFF_ROLES).includes(payload.role) && payload.role !== STAFF_ROLES.OWNER) {
    staff.role = payload.role;
    if (!payload.permissions) {
      staff.permissions = DEFAULT_ROLE_PERMISSIONS[payload.role] || staff.permissions;
    }
  }
  if (Array.isArray(payload.permissions)) {
    staff.permissions = payload.permissions;
  }
  if (payload.assignedBranch !== undefined) {
    staff.assignedBranch = payload.assignedBranch;
  }
  if (payload.status && ['ACTIVE', 'SUSPENDED'].includes(payload.status)) {
    staff.status = payload.status;
  }

  await staff.save();
  return staff;
}

// @desc    Soft-remove a staff member and revoke tenant workspace access immediately
// @layer   Service
// @access  Private (Approved Seller / MANAGE_STAFF)
// Ye function staff service ke 'removeStaffMember' operation se related hai — staff status REMOVED mark karke store access revoke karta hai.
export async function removeStaffMember(sellerTenantId, staffId) {
  const staff = await SellerStaff.findOne({
    _id: staffId,
    ownerUserId: sellerTenantId,
  });
  if (!staff) throw new ApiError(404, 'Staff member not found');
  staff.status = 'REMOVED';
  await staff.save();
  return { removed: true };
}

// @desc    Aggregate multi-branch inventory counts, stock quantities, and low-stock alerts
// @layer   Service
// @access  Private (Approved Seller / Authorized Staff)
// Ye function staff service ke 'getBusinessInventoryAndBranches' operation se related hai — har store branch ke inventory totals aur low-stock warnings calculate karta hai.
export async function getBusinessInventoryAndBranches(sellerTenantId) {
  const [seller, store, listings] = await Promise.all([
    Seller.findOne({ userId: sellerTenantId }).select(
      'businessName gstNumber businessVerified address city state pincode'
    ),
    SellerStore.findOne({ userId: sellerTenantId }).select('branches businessInfo storeName username'),
    Listing.find({ sellerId: sellerTenantId }).select(
      'title sku category branchName price inventoryQuantity reservedQuantity inventoryStatus lowInventoryThreshold status'
    ),
  ]);

  const branchSummaryMap = new Map();
  for (const b of store?.branches || []) {
    branchSummaryMap.set(b.branchName, {
      ...b.toObject(),
      listingCount: 0,
      totalUnits: 0,
      lowStockCount: 0,
    });
  }

  const lowStockItems = [];
  for (const l of listings) {
    const branchKey = l.branchName || 'Main Store';
    if (!branchSummaryMap.has(branchKey)) {
      branchSummaryMap.set(branchKey, {
        branchName: branchKey,
        city: seller?.city || '',
        listingCount: 0,
        totalUnits: 0,
        lowStockCount: 0,
      });
    }
    const entry = branchSummaryMap.get(branchKey);
    entry.listingCount += 1;
    entry.totalUnits += l.inventoryQuantity ?? 0;

    if ((l.inventoryQuantity ?? 0) <= (l.lowInventoryThreshold ?? 1) && l.status === 'ACTIVE') {
      entry.lowStockCount += 1;
      lowStockItems.push(l);
    }
  }

  return {
    businessProfile: {
      businessName: seller?.businessName || store?.storeName || '',
      gstNumber: seller?.gstNumber || store?.businessInfo?.gstNumber || '',
      businessVerified: Boolean(seller?.businessVerified),
      legalName: store?.businessInfo?.legalName || '',
      businessType: store?.businessInfo?.businessType || '',
    },
    branches: Array.from(branchSummaryMap.values()),
    inventoryItems: listings,
    lowStockItems,
  };
}

// @desc    Generate GST-aware sales, accounting, or branch inventory CSV/XLSX reports
// @layer   Service
// @access  Private (Approved Seller / VIEW_ANALYTICS or MANAGE_FINANCE Staff)
// Ye function staff service ke 'exportBusinessReport' operation se related hai — seller store ki inventory ya GST sales ledger report Excel/CSV mein export karta hai.
export async function exportBusinessReport(sellerTenantId, { type = 'sales', format = 'csv' }) {
  const cleanFormat = format === 'xlsx' ? 'xlsx' : 'csv';

  if (type === 'inventory') {
    const items = await Listing.find({ sellerId: sellerTenantId }).sort({ createdAt: -1 });
    return buildExportSpreadsheet({
      sheetName: 'Inventory Report',
      columns: [
        { header: 'SKU', key: 'sku', width: 16 },
        { header: 'Title', key: 'title', width: 34 },
        { header: 'Branch', key: 'branch', width: 18 },
        { header: 'Category', key: 'category', width: 18 },
        { header: 'Unit Price', key: 'price', width: 14 },
        { header: 'Stock Qty', key: 'qty', width: 12 },
        { header: 'Reserved Qty', key: 'reserved', width: 14 },
        { header: 'Inventory Status', key: 'invStatus', width: 18 },
        { header: 'Low Stock Alert', key: 'lowStock', width: 16 },
      ],
      rows: items.map((l) => ({
        sku: l.sku || 'N/A',
        title: l.title,
        branch: l.branchName || 'Main Store',
        category: l.category,
        price: l.price,
        qty: l.inventoryQuantity ?? 0,
        reserved: l.reservedQuantity ?? 0,
        invStatus: l.inventoryStatus || 'AVAILABLE',
        lowStock: (l.inventoryQuantity ?? 0) <= (l.lowInventoryThreshold ?? 1) ? 'YES' : 'NO',
      })),
      format: cleanFormat,
    });
  }

  // Sales / Tax / Accounting report based on Orders
  const orders = await Order.find({ sellerId: sellerTenantId })
    .sort({ createdAt: -1 })
    .populate('listingId', 'title sku category');

  return buildExportSpreadsheet({
    sheetName: type === 'tax' ? 'GST & Tax Report' : 'Sales & Accounting',
    columns: [
      { header: 'Order Number', key: 'orderNumber', width: 20 },
      { header: 'Date', key: 'date', width: 14 },
      { header: 'Product', key: 'title', width: 30 },
      { header: 'SKU', key: 'sku', width: 16 },
      { header: 'Status', key: 'status', width: 15 },
      { header: 'Payment', key: 'paymentStatus', width: 14 },
      { header: 'Gross Amount (INR)', key: 'gross', width: 18 },
      { header: 'Platform Fee (INR)', key: 'fee', width: 18 },
      { header: 'Est. GST Included 18%', key: 'gstInfo', width: 20 },
      { header: 'Net Settlement (INR)', key: 'net', width: 20 },
    ],
    rows: orders.map((o) => {
      const gross = o.totalAmount || 0;
      const gstIncluded = Math.round(gross - gross / 1.18);
      return {
        orderNumber: o.orderNumber,
        date: o.createdAt.toISOString().slice(0, 10),
        title: o.listingId?.title || 'Listing',
        sku: o.listingId?.sku || '',
        status: o.status,
        paymentStatus: o.paymentStatus,
        gross,
        fee: o.platformFee || 0,
        gstInfo: gstIncluded,
        net: Math.max(0, gross - (o.platformFee || 0)),
      };
    }),
    format: cleanFormat,
  });
}
