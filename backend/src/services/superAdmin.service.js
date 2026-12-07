import mongoose from 'mongoose';
import { User, USER_ROLES } from '../models/User.js';
import { ADMIN_PERMISSIONS, ADMIN_ROLE_PRESETS, AdminRole } from '../models/AdminRole.js';
import { AuditLog } from '../models/AuditLog.js';
import { Seller } from '../models/Seller.js';
import { SellerSession } from '../models/SellerSession.js';
import { Listing, LISTING_STATUSES } from '../models/Listing.js';
import { ApiError } from '../utils/ApiError.js';
import { recordAuditLog } from './audit.service.js';
import { disconnectUserSockets } from '../socket/index.js';

export async function getPlatformOverview() {
  const [totalUsers, totalAdmins, activeAdmins, totalAuditLogs, totalListings, activeListings, pendingListings] = await Promise.all([
    User.countDocuments({ role: USER_ROLES.USER }),
    User.countDocuments({ role: USER_ROLES.ADMIN }),
    User.countDocuments({ role: USER_ROLES.ADMIN, isActive: true }),
    AuditLog.countDocuments(),
    Listing.countDocuments(),
    Listing.countDocuments({ status: LISTING_STATUSES.ACTIVE }),
    Listing.countDocuments({ status: LISTING_STATUSES.PENDING_APPROVAL }),
  ]);

  return {
    users: {
      totalUsers,
      totalAdmins,
      activeAdmins,
    },
    listings: {
      totalListings,
      activeListings,
      pendingListings,
    },
    system: {
      databaseStatus: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
      uptimeSeconds: Math.floor(process.uptime()),
      totalAuditLogs,
    },
  };
}

export async function listAdmins() {
  const admins = await User.find({ role: USER_ROLES.ADMIN }).sort({ createdAt: -1 });
  const roles = await AdminRole.find({ userId: { $in: admins.map((a) => a._id) } });
  const roleMap = new Map(roles.map((r) => [r.userId.toString(), r]));

  return admins.map((admin) => {
    const roleDoc = roleMap.get(admin._id.toString());
    return {
      ...admin.toPublicProfile(),
      roleTitle: roleDoc?.roleTitle || 'Admin',
      permissions: roleDoc?.permissions || [],
      roleActive: roleDoc?.isActive ?? admin.isActive,
    };
  });
}

export async function createAdminAccount(actor, payload) {
  const existing = await User.findOne({ email: payload.email });
  if (existing) {
    throw new ApiError(409, 'An account with this email already exists');
  }

  const adminUser = await User.create({
    name: payload.name,
    email: payload.email,
    phone: payload.phone || '',
    password: payload.password,
    role: USER_ROLES.ADMIN,
    isVerified: true,
    isActive: true,
  });

  const adminRole = await AdminRole.create({
    userId: adminUser._id,
    roleTitle: payload.roleTitle || 'Admin',
    permissions: payload.permissions,
    assignedBy: actor._id,
    isActive: true,
  });

  await recordAuditLog({
    actorId: actor._id,
    actorRole: actor.role,
    action: 'CREATE_ADMIN',
    entityType: 'User',
    entityId: adminUser._id,
    metadata: { email: adminUser.email, roleTitle: adminRole.roleTitle, permissions: payload.permissions },
  });

  return {
    ...adminUser.toPublicProfile(),
    roleTitle: adminRole.roleTitle,
    permissions: adminRole.permissions,
    roleActive: adminRole.isActive,
  };
}

export async function updateAdminAccess(actor, adminId, updates) {
  const adminUser = await User.findOne({ _id: adminId, role: USER_ROLES.ADMIN });
  if (!adminUser) {
    throw new ApiError(404, 'Admin account not found');
  }

  const adminRole = await AdminRole.findOne({ userId: adminUser._id });
  if (!adminRole) {
    throw new ApiError(404, 'Admin role record not found');
  }

  if (updates.roleTitle !== undefined) {
    adminRole.roleTitle = updates.roleTitle;
  }
  if (updates.permissions !== undefined) {
    adminRole.permissions = updates.permissions;
  }
  if (updates.isActive !== undefined) {
    adminRole.isActive = updates.isActive;
    adminUser.isActive = updates.isActive;
    if (!updates.isActive) {
      adminUser.refreshTokenHash = null;
      disconnectUserSockets(adminUser._id, 'ADMIN_SUSPENDED');
    }
    await adminUser.save({ validateBeforeSave: false });
  }

  await adminRole.save();

  await recordAuditLog({
    actorId: actor._id,
    actorRole: actor.role,
    action: 'UPDATE_ADMIN_ACCESS',
    entityType: 'AdminRole',
    entityId: adminUser._id,
    metadata: updates,
  });

  return {
    ...adminUser.toPublicProfile(),
    roleTitle: adminRole.roleTitle,
    permissions: adminRole.permissions,
    roleActive: adminRole.isActive,
  };
}

export async function getAuditLogs({ page = 1, limit = 20, action = '', actorRole = '' }) {
  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 20));
  const skip = (safePage - 1) * safeLimit;
  const filter = {};
  if (action && action !== 'ALL') filter.action = action;
  if (actorRole && actorRole !== 'ALL') filter.actorRole = actorRole;

  const [items, total] = await Promise.all([
    AuditLog.find(filter)
      .populate('actorId', 'name email role')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(safeLimit),
    AuditLog.countDocuments(filter),
  ]);

  return {
    items,
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      pages: Math.ceil(total / safeLimit),
    },
  };
}

export async function getSecurityCenterData() {
  const [suspendedUsers, highRiskSellers, recentSuspiciousSessions, securityLogs] = await Promise.all([
    User.find({ isActive: false }).select('name email role suspensionReason updatedAt').limit(30),
    Seller.find({ riskScore: { $gte: 10 } }).select('userId displayName riskScore suspensionStatus').limit(25),
    SellerSession.find({ isSuspicious: true }).sort({ lastActiveAt: -1 }).limit(30),
    AuditLog.find({
      action: {
        $in: [
          'SUSPEND_SELLER',
          'SUSPEND_CUSTOMER',
          'ADMIN_VIEW_CONVERSATION',
          'ADMIN_VIEW_KYC_DOCUMENT',
          'CUSTOMER_DELETE_REQUEST',
          'UPDATE_SYSTEM_SETTINGS',
          'UPDATE_ADMIN_ACCESS',
          'ADMIN_PAYOUT_DECISION',
          'ADMIN_REFUND_ORDER',
        ],
      },
    })
      .sort({ createdAt: -1 })
      .limit(40)
      .populate('actorId', 'name email role'),
  ]);

  return {
    rolePresets: ADMIN_ROLE_PRESETS,
    allPermissions: Object.values(ADMIN_PERMISSIONS),
    suspendedUsers,
    highRiskSellers,
    recentSuspiciousSessions,
    securityLogs,
  };
}
