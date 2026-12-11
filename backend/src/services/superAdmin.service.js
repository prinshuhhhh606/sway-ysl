import mongoose from 'mongoose';
import { User, USER_ROLES } from '../models/User.js';
import { ADMIN_PERMISSIONS, ADMIN_ROLE_PRESETS, AdminRole } from '../models/AdminRole.js';
import { AuditLog } from '../models/AuditLog.js';
import { Seller } from '../models/Seller.js';
import { SellerSession } from '../models/SellerSession.js';
import { Listing, LISTING_STATUSES } from '../models/Listing.js';
import { Order, ORDER_STATUSES } from '../models/Order.js';
import { Deal, DEAL_STATUSES } from '../models/Deal.js';
import { Transaction, TRANSACTION_STATUSES, TRANSACTION_TYPES } from '../models/Transaction.js';
import { PlatformReport } from '../models/PlatformReport.js';
import { PlatformConfig } from '../models/PlatformConfig.js';
import { SupportTicket } from '../models/SupportTicket.js';
import { env } from '../config/env.js';
import { ensureDefaultCatalog } from '../config/seedDefaults.js';
import { ApiError } from '../utils/ApiError.js';
import { recordAuditLog } from './audit.service.js';
import { disconnectUserSockets } from '../socket/index.js';

// @desc    Compute platform-wide Super Admin KPIs: buyers, admins, listings & DB health
// @layer   Service
// @access  Private (Super Admin)
// Ye function superAdmin service ke 'getPlatformOverview' operation se related hai — users, admins, listings aur database runtime uptime metrics return karta hai.
export async function getPlatformOverview() {
  const [totalUsers, totalAdmins, activeAdmins, totalAuditLogs, totalListings, activeListings, pendingListings] = await Promise.all([
    User.countDocuments({ roles: USER_ROLES.BUYER }),
    User.countDocuments({ roles: USER_ROLES.ADMIN }),
    User.countDocuments({ roles: USER_ROLES.ADMIN, isActive: true }),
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

// @desc    List all ADMIN accounts merged with their AdminRole permission sets and status
// @layer   Service
// @access  Private (Super Admin)
// Ye function superAdmin service ke 'listAdmins' operation se related hai — har admin user aur uske assigned permission matrix ko join karke deta hai.
export async function listAdmins() {
  const admins = await User.find({ roles: USER_ROLES.ADMIN }).sort({ createdAt: -1 });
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

// @desc    Create a scoped Admin user with explicit AdminRole permissions and audit log entry
// @layer   Service
// @access  Private (Super Admin)
// Ye function superAdmin service ke 'createAdminAccount' operation se related hai — duplicate email rokkar ADMIN user, AdminRole document aur CREATE_ADMIN audit log banata hai.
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
    roles: [USER_ROLES.ADMIN],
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

// @desc    Update an Admin's roleTitle, permissions[], active flag, and revoke live sockets if suspended
// @layer   Service
// @access  Private (Super Admin)
// Ye function superAdmin service ke 'updateAdminAccess' operation se related hai — admin ke permissions aur status update karke suspend hone par sessions revoke karta hai.
export async function updateAdminAccess(actor, adminId, updates) {
  const adminUser = await User.findOne({ _id: adminId, roles: USER_ROLES.ADMIN });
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

// @desc    Fetch paginated platform AuditLog entries filterable by action and actorRole
// @layer   Service
// @access  Private (Super Admin)
// Ye function superAdmin service ke 'getAuditLogs' operation se related hai — searchable audit trail records paginate karke laata hai.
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

// @desc    Compile security center overview: suspended accounts, high-risk sellers, suspicious sessions & audit logs
// @layer   Service
// @access  Private (Super Admin)
// Ye function superAdmin service ke 'getSecurityCenterData' operation se related hai — security center view ke liye fraud, suspicious logins aur high-risk entities collect karta hai.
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

// @desc    Summarize open moderation reports, support/dispute tickets & global platform config
// @layer   Service
// @access  Private (Super Admin)
// Ye function superAdmin service ke 'getPlatformReportsSummary' operation se related hai — Trust & Safety complaints aur disputes dashboard ka data compile karta hai.
export async function getPlatformReportsSummary() {
  await ensureDefaultCatalog();
  const [reports, tickets, openReports, openTickets, config] = await Promise.all([
    PlatformReport.find()
      .sort({ createdAt: -1 })
      .limit(40)
      .populate('reporterId', 'name email')
      .populate('targetListingId', 'title status')
      .populate('targetUserId', 'name email'),
    SupportTicket.find().sort({ createdAt: -1 }).limit(30).populate('userId', 'name email'),
    PlatformReport.countDocuments({ status: { $in: ['OPEN', 'UNDER_REVIEW'] } }),
    SupportTicket.countDocuments({ status: { $in: ['OPEN', 'IN_PROGRESS'] } }),
    PlatformConfig.findOne({ key: 'GLOBAL' }),
  ]);

  return {
    reports,
    tickets,
    openReports,
    openTickets,
    config,
  };
}

// @desc    Aggregate platform-wide order GMV, commission revenue, promotions, refunds, payouts & offline deals volume
// @layer   Service
// @access  Private (Super Admin)
// Ye function superAdmin service ke 'getRevenueAnalyticsSummary' operation se related hai — completed transactions aur offline direct deals se net earnings calculate karta hai.
export async function getRevenueAnalyticsSummary() {
  await ensureDefaultCatalog();
  const [txRows, completedDealsCount, completedDealsAgg, totalOrders, paidOrders, config] =
    await Promise.all([
      Transaction.aggregate([
        {
          $group: {
            _id: { type: '$type', status: '$status' },
            gross: { $sum: '$grossAmount' },
            fee: { $sum: '$platformFee' },
            net: { $sum: '$netAmount' },
            count: { $sum: 1 },
          },
        },
      ]),
      Deal.countDocuments({ completionStatus: DEAL_STATUSES.COMPLETED }),
      Deal.aggregate([
        { $match: { completionStatus: DEAL_STATUSES.COMPLETED } },
        { $group: { _id: null, totalVolume: { $sum: '$finalAgreedPrice' } } },
      ]),
      Order.countDocuments(),
      Order.countDocuments({ status: { $ne: ORDER_STATUSES.CANCELLED }, paymentStatus: 'PAID' }),
      PlatformConfig.findOne({ key: 'GLOBAL' }),
    ]);

  let orderGmv = 0;
  let platformCommissionRevenue = 0;
  let promotionRevenue = 0;
  let refundVolume = 0;
  let payoutsSettled = 0;

  for (const row of txRows) {
    if (row._id.type === TRANSACTION_TYPES.ORDER_PAYMENT && row._id.status === TRANSACTION_STATUSES.COMPLETED) {
      orderGmv += row.gross || 0;
      platformCommissionRevenue += row.fee || 0;
    } else if (row._id.type === TRANSACTION_TYPES.PROMOTION_PAYMENT && row._id.status === TRANSACTION_STATUSES.COMPLETED) {
      promotionRevenue += row.gross || 0;
    } else if (row._id.type === TRANSACTION_TYPES.REFUND && row._id.status === TRANSACTION_STATUSES.COMPLETED) {
      refundVolume += Math.abs(row.gross || row.net || 0);
    } else if (row._id.type === TRANSACTION_TYPES.PAYOUT && row._id.status === TRANSACTION_STATUSES.COMPLETED) {
      payoutsSettled += Math.abs(row.gross || row.net || 0);
    }
  }

  return {
    orderGmv,
    platformCommissionRevenue,
    promotionRevenue,
    refundVolume,
    payoutsSettled,
    netPlatformEarnings: platformCommissionRevenue + promotionRevenue,
    totalOrders,
    paidOrders,
    completedDirectDealsCount: completedDealsCount,
    completedDirectDealsVolume: completedDealsAgg[0]?.totalVolume || 0,
    commissionRate: config?.commissionRate ?? env.defaultCommissionRate ?? 0.02,
    gatewayStatus: {
      razorpayConfigured: Boolean(env.razorpayKeyId && env.razorpayKeySecret),
      webhookConfigured: Boolean(env.razorpayWebhookSecret),
    },
  };
}

// @desc    Validate and update global platform commission rates, moderation keywords & operational toggles
// @layer   Service
// @access  Private (Super Admin)
// Ye function superAdmin service ke 'updateSuperAdminPlatformSettings' operation se related hai — commissionRate validate karke GLOBAL PlatformConfig update aur audit log karta hai.
export async function updateSuperAdminPlatformSettings(actor, updates = {}) {
  await ensureDefaultCatalog();
  const allowed = [
    'commissionRate',
    'prohibitedKeywords',
    'autoModerationEnabled',
    'autoApproveListings',
    'aiDailyLimitPerSeller',
    'siteName',
    'contactEmail',
    'supportPhone',
    'defaultCity',
    'maintenanceMode',
    'allowRegistrations',
    'allowSellerOnboarding',
  ];
  const patch = {};
  for (const key of allowed) {
    if (updates[key] !== undefined) {
      patch[key] = updates[key];
    }
  }
  if (patch.commissionRate !== undefined) {
    const rate = Number(patch.commissionRate);
    if (!Number.isFinite(rate) || rate < 0 || rate > 0.5) {
      throw new ApiError(400, 'Commission rate must be between 0 and 0.5');
    }
    patch.commissionRate = rate;
  }

  const config = await PlatformConfig.findOneAndUpdate(
    { key: 'GLOBAL' },
    { $set: patch },
    { upsert: true, returnDocument: 'after' }
  );

  await recordAuditLog({
    actorId: actor._id,
    actorRole: actor.role,
    action: 'UPDATE_PLATFORM_SETTINGS',
    entityType: 'PlatformConfig',
    entityId: config._id,
    metadata: patch,
  });

  return config;
}
