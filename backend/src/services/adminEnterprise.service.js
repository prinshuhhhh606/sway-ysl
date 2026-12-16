import mongoose from 'mongoose';
import { User, USER_ROLES } from '../models/User.js';
import { Seller } from '../models/Seller.js';
import { SellerVerification } from '../models/SellerVerification.js';
import { Listing, LISTING_STATUSES } from '../models/Listing.js';
import { Category } from '../models/Category.js';
import { Order, ORDER_STATUSES, PAYMENT_STATUSES } from '../models/Order.js';
import { Transaction, TRANSACTION_STATUSES, TRANSACTION_TYPES } from '../models/Transaction.js';
import { SupportTicket } from '../models/SupportTicket.js';
import { PlatformReport } from '../models/PlatformReport.js';
import { Conversation } from '../models/Conversation.js';
import { Message } from '../models/Message.js';
import { Promotion } from '../models/Promotion.js';
import { SellerCoupon } from '../models/SellerCoupon.js';
import { CmsContent } from '../models/CmsContent.js';
import { BrowsingHistory } from '../models/BrowsingHistory.js';
import { AuditLog } from '../models/AuditLog.js';
import { NOTIFICATION_TYPES } from '../models/Notification.js';
import { recordAuditLog } from './audit.service.js';
import { createNotification } from './notification.service.js';
import { disconnectUserSockets } from '../socket/index.js';
import { ensureDefaultCatalog } from '../config/seedDefaults.js';
import { buildExportSpreadsheet } from '../utils/spreadsheet.js';
import { ApiError } from '../utils/ApiError.js';

// @desc    Resolve start/end Date window bounds for admin analytics presets (today/7d/30d/90d/1y/custom)
// @layer   Service Helper
// @access  Internal
// Ye helper enterprise admin reports aur charts ke liye normalized date range boundaries nikalta hai.
function resolveDateRange(range = '30d', fromStr = '', toStr = '') {
  const now = new Date();
  let start;
  let end = toStr ? new Date(toStr) : now;
  if (Number.isNaN(end.getTime())) end = now;

  if (range === 'today') {
    start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  } else if (range === '7d') {
    start = new Date(now.getTime() - 7 * 86400000);
  } else if (range === '90d') {
    start = new Date(now.getTime() - 90 * 86400000);
  } else if (range === '1y') {
    start = new Date(now.getTime() - 365 * 86400000);
  } else if (range === 'custom' && fromStr) {
    start = new Date(fromStr);
    if (Number.isNaN(start.getTime())) start = new Date(now.getTime() - 30 * 86400000);
  } else {
    start = new Date(now.getTime() - 30 * 86400000);
  }

  return { start, end };
}

// @desc    Aggregate comprehensive enterprise Admin KPIs, GMV trends, category stats, top sellers & highlights
// @layer   Service
// @access  Private (Admin / Super Admin)
// Ye function adminEnterprise service ke 'getEnterpriseOverview' operation se related hai — users, sellers, products, GMV, disputes aur daily trends analytics ikattha karta hai.
export async function getEnterpriseOverview({ range = '30d', from = '', to = '' } = {}) {
  await ensureDefaultCatalog();
  const { start, end } = resolveDateRange(range, from, to);
  const dateFilter = { createdAt: { $gte: start, $lte: end } };

  const [
    totalCustomers,
    totalSellers,
    verifiedSellers,
    pendingSellers,
    totalProducts,
    pendingApprovals,
    approvedProducts,
    rejectedProducts,
    activeListings,
    soldProducts,
    totalOrders,
    completedTxCount,
    pendingRefunds,
    openDisputes,
    openTickets,
    newReports,
    paidOrdersAgg,
    feeTxAgg,
    categoryPopularity,
    mostViewedProducts,
    topSellers,
    recentUsers,
    recentListings,
    recentOrders,
    recentReports,
    recentHistories,
  ] = await Promise.all([
    User.countDocuments({ roles: USER_ROLES.BUYER }),
    Seller.countDocuments(),
    Seller.countDocuments({ $or: [{ isVerifiedSeller: true }, { kycStatus: 'verified' }] }),
    SellerVerification.countDocuments({
      kycStatus: { $in: ['pending', 'UNDER_REVIEW', 'DOCUMENTS_REQUIRED'] },
    }),
    Listing.countDocuments(),
    Listing.countDocuments({ status: LISTING_STATUSES.PENDING_APPROVAL }),
    Listing.countDocuments({ status: { $in: [LISTING_STATUSES.ACTIVE, LISTING_STATUSES.SOLD] } }),
    Listing.countDocuments({ status: LISTING_STATUSES.REJECTED }),
    Listing.countDocuments({ status: LISTING_STATUSES.ACTIVE }),
    Listing.countDocuments({ status: LISTING_STATUSES.SOLD }),
    Order.countDocuments(dateFilter),
    Transaction.countDocuments({ ...dateFilter, status: TRANSACTION_STATUSES.COMPLETED }),
    Order.countDocuments({ status: ORDER_STATUSES.RETURN_REQUESTED }),
    SupportTicket.countDocuments({ type: 'DISPUTE', status: { $nin: ['RESOLVED', 'CLOSED'] } }),
    SupportTicket.countDocuments({ status: { $in: ['OPEN', 'IN_PROGRESS'] } }),
    PlatformReport.countDocuments({ status: { $in: ['NEW', 'UNDER_REVIEW', 'ACTION_REQUIRED'] } }),
    Order.aggregate([
      { $match: { ...dateFilter, paymentStatus: PAYMENT_STATUSES.PAID } },
      { $group: { _id: null, gmv: { $sum: '$totalAmount' }, fee: { $sum: '$platformFee' } } },
    ]),
    Transaction.aggregate([
      {
        $match: {
          ...dateFilter,
          type: { $in: [TRANSACTION_TYPES.PLATFORM_FEE, TRANSACTION_TYPES.PROMOTION_PAYMENT] },
          status: TRANSACTION_STATUSES.COMPLETED,
        },
      },
      { $group: { _id: null, total: { $sum: '$grossAmount' } } },
    ]),
    Listing.aggregate([
      { $match: { status: LISTING_STATUSES.ACTIVE } },
      { $group: { _id: '$category', count: { $sum: 1 }, views: { $sum: '$viewsCount' } } },
      { $sort: { count: -1 } },
      { $limit: 10 },
    ]),
    Listing.find({ status: LISTING_STATUSES.ACTIVE })
      .sort({ viewsCount: -1 })
      .limit(6)
      .select('title category price viewsCount enquiriesCount'),
    Seller.find().sort({ ratingAverage: -1, ratingCount: -1 }).limit(6).select('displayName city ratingAverage ratingCount isVerifiedSeller'),
    User.find({ roles: USER_ROLES.BUYER }).sort({ createdAt: -1 }).limit(5).select('name email createdAt'),
    Listing.find().sort({ createdAt: -1 }).limit(5).select('title category status price createdAt'),
    Order.find().sort({ createdAt: -1 }).limit(5).select('orderNumber totalAmount status createdAt'),
    PlatformReport.find().sort({ createdAt: -1 }).limit(5).select('targetType reportType status createdAt'),
    BrowsingHistory.find().select('searchHistory').limit(40),
  ]);

  const gmv = paidOrdersAgg[0]?.gmv || 0;
  const orderFees = paidOrdersAgg[0]?.fee || 0;
  const promoAndTxFees = feeTxAgg[0]?.total || 0;

  // Build daily trend buckets over last up to 14 intervals in range
  const dailyTrendAgg = await Order.aggregate([
    { $match: dateFilter },
    {
      $group: {
        _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
        orders: { $sum: 1 },
        gmv: { $sum: '$totalAmount' },
        platformFees: { $sum: '$platformFee' },
      },
    },
    { $sort: { _id: 1 } },
    { $limit: 30 },
  ]);

  const listingTrendAgg = await Listing.aggregate([
    { $match: dateFilter },
    {
      $group: {
        _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
        listings: { $sum: 1 },
      },
    },
    { $sort: { _id: 1 } },
    { $limit: 30 },
  ]);
  const listingByDay = new Map(listingTrendAgg.map((l) => [l._id, l.listings]));
  const allDays = Array.from(
    new Set([...dailyTrendAgg.map((d) => d._id), ...listingTrendAgg.map((l) => l._id)])
  ).sort();
  const orderByDay = new Map(dailyTrendAgg.map((d) => [d._id, d]));

  const dailyTrend = allDays.map((date) => ({
    date,
    listings: listingByDay.get(date) || 0,
    orders: orderByDay.get(date)?.orders || 0,
    gmv: orderByDay.get(date)?.gmv || 0,
    platformFees: orderByDay.get(date)?.platformFees || 0,
  }));

  const termCounts = new Map();
  for (const h of recentHistories) {
    for (const s of h.searchHistory || []) {
      const k = (s.query || s.category || '').trim();
      if (k) termCounts.set(k, (termCounts.get(k) || 0) + 1);
    }
  }
  const topSearchTerms = Array.from(termCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([term, count]) => ({ term, count }));

  return {
    window: { range, startDate: start, endDate: end },
    stats: {
      totalCustomers,
      totalSellers,
      verifiedSellers,
      pendingSellers,
      totalProducts,
      pendingApprovals,
      approvedProducts,
      rejectedProducts,
      activeListings,
      soldProducts,
      totalOrders,
      completedTransactions: completedTxCount,
      gmv,
      platformRevenue: orderFees + promoAndTxFees,
      pendingRefunds,
      openDisputes,
      openTickets,
      newReports,
    },
    charts: {
      dailyTrend,
      categoryPopularity: categoryPopularity.map((c) => ({
        category: c._id,
        count: c.count,
        views: c.views,
      })),
    },
    highlights: {
      mostViewedProducts,
      topSellers,
      topSearchTerms,
      recentUsers,
      recentListings,
      recentOrders,
      recentReports,
    },
  };
}

// @desc    Export Enterprise Admin summary KPIs and category breakdown to CSV or Excel buffer
// @layer   Service
// @access  Private (Admin / Super Admin)
// Ye function adminEnterprise service ke 'exportEnterpriseReport' operation se related hai — admin KPI metrics aur category popularity ko Excel/CSV mein export karta hai.
export async function exportEnterpriseReport({ range = '30d', from = '', to = '', format = 'csv' }) {
  const data = await getEnterpriseOverview({ range, from, to });
  const rows = [
    ...Object.entries(data.stats).map(([metric, value]) => ({
      section: 'SUMMARY_KPI',
      metric,
      value,
      detail: data.window.range,
    })),
    ...data.charts.categoryPopularity.map((c) => ({
      section: 'CATEGORY',
      metric: c.category,
      value: c.count,
      detail: `${c.views} views`,
    })),
  ];

  return buildExportSpreadsheet({
    sheetName: 'SWAYYSL Admin Analytics',
    columns: [
      { header: 'Section', key: 'section', width: 18 },
      { header: 'Metric / Category', key: 'metric', width: 28 },
      { header: 'Value', key: 'value', width: 18 },
      { header: 'Detail', key: 'detail', width: 28 },
    ],
    rows,
    format: format === 'xlsx' ? 'xlsx' : 'csv',
  });
}

// @desc    Search buyer accounts with active/suspended filter and join listing & purchase counts
// @layer   Service
// @access  Private (Admin: MANAGE_USERS / READ_ONLY)
// Ye function adminEnterprise service ke 'listCustomersForAdmin' operation se related hai — buyers directory ko listing aur purchase counts ke saath list karta hai.
export async function listCustomersForAdmin({ q = '', status = 'ALL' }) {
  const filter = { roles: USER_ROLES.BUYER };
  if (status === 'ACTIVE') filter.isActive = true;
  else if (status === 'SUSPENDED') filter.isActive = false;
  if (q && q.trim()) {
    const rx = new RegExp(q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ name: rx }, { email: rx }, { phone: rx }, { 'location.city': rx }];
  }

  const users = await User.find(filter).sort({ createdAt: -1 }).limit(80);
  const ids = users.map((u) => u._id);

  const [listingCounts, orderCounts] = await Promise.all([
    Listing.aggregate([
      { $match: { sellerId: { $in: ids } } },
      { $group: { _id: '$sellerId', count: { $sum: 1 } } },
    ]),
    Order.aggregate([
      { $match: { buyerId: { $in: ids } } },
      { $group: { _id: '$buyerId', count: { $sum: 1 } } },
    ]),
  ]);

  const lMap = new Map(listingCounts.map((c) => [c._id.toString(), c.count]));
  const oMap = new Map(orderCounts.map((c) => [c._id.toString(), c.count]));

  return users.map((u) => ({
    ...u.toPublicProfile(),
    listingsCount: lMap.get(u._id.toString()) || 0,
    purchasesCount: oMap.get(u._id.toString()) || 0,
  }));
}

// @desc    Inspect single buyer account profile, listings, orders, wishlist count, reports, tickets & audit logs
// @layer   Service
// @access  Private (Admin: MANAGE_USERS / READ_ONLY)
// Ye function adminEnterprise service ke 'getCustomerDetailsForAdmin' operation se related hai — customer ke saare platform interactions ki detailed summary deta hai.
export async function getCustomerDetailsForAdmin(userId) {
  const user = await User.findById(userId);
  if (!user) throw new ApiError(404, 'Customer not found');

  const [listings, purchases, wishlistCount, reports, tickets, activityLogs] = await Promise.all([
    Listing.find({ sellerId: user._id }).sort({ createdAt: -1 }).limit(20).select('title category price status createdAt'),
    Order.find({ buyerId: user._id }).sort({ createdAt: -1 }).limit(20).select('orderNumber totalAmount status paymentStatus createdAt'),
    Listing.countDocuments({ favouritedBy: user._id }),
    PlatformReport.find({ $or: [{ reporterId: user._id }, { targetId: user._id.toString() }] })
      .sort({ createdAt: -1 })
      .limit(20),
    SupportTicket.find({ userId: user._id }).sort({ createdAt: -1 }).limit(20),
    AuditLog.find({ $or: [{ actorId: user._id }, { entityId: user._id.toString() }] })
      .sort({ createdAt: -1 })
      .limit(25),
  ]);

  return {
    profile: user.toPublicProfile(),
    overview: {
      listingsCount: listings.length,
      purchasesCount: purchases.length,
      wishlistCount,
      reportsCount: reports.length,
      ticketsCount: tickets.length,
    },
    listings,
    purchases,
    reports,
    tickets,
    activityLogs,
  };
}

// @desc    Update buyer account active/verified flags while blocking SuperAdmin/Admin tampering & role manipulation
// @layer   Service
// @access  Private (Admin: MANAGE_USERS)
// Ye function adminEnterprise service ke 'updateCustomerByAdmin' operation se related hai — buyer ko suspend/verify karta hai aur normal Admin ko SuperAdmin chhedne se rokta hai.
export async function updateCustomerByAdmin(actor, userId, payload) {
  const user = await User.findById(userId);
  if (!user) {
    throw new ApiError(404, 'Customer account not found');
  }

  // Normal Admin cannot modify or suspend Super Admin or fellow Admin accounts
  if (user.hasRole(USER_ROLES.SUPER_ADMIN) && !actor.hasRole(USER_ROLES.SUPER_ADMIN)) {
    throw new ApiError(403, 'Normal Admin cannot modify Super Admin accounts');
  }
  if (user.hasRole(USER_ROLES.ADMIN) && !actor.hasRole(USER_ROLES.SUPER_ADMIN)) {
    throw new ApiError(403, 'Only Super Admin can modify Admin accounts');
  }
  if (!user.hasRole(USER_ROLES.BUYER)) {
    throw new ApiError(404, 'Customer account not found');
  }
  if (
    payload.roles !== undefined ||
    payload.role !== undefined ||
    payload.activeRole !== undefined ||
    payload.sellerStatus !== undefined
  ) {
    throw new ApiError(403, 'Privileged role fields cannot be edited via customer updates');
  }

  if (payload.name !== undefined) user.name = String(payload.name).trim();
  if (payload.isActive !== undefined) {
    user.isActive = Boolean(payload.isActive);
    user.suspensionReason = user.isActive ? '' : payload.suspensionReason || 'Suspended by Admin';
    if (!user.isActive) {
      user.refreshTokenHash = null;
      user.tokenVersion = Number(user.tokenVersion ?? 0) + 1;
      disconnectUserSockets(user._id, 'ACCOUNT_SUSPENDED');
    }
  }
  if (payload.isVerified !== undefined) user.isVerified = Boolean(payload.isVerified);

  await user.save({ validateBeforeSave: false });
  await recordAuditLog({
    actorId: actor._id,
    actorRole: actor.role,
    action: user.isActive ? 'UPDATE_CUSTOMER' : 'SUSPEND_CUSTOMER',
    entityType: 'User',
    entityId: user._id,
    metadata: payload,
  });

  return user.toPublicProfile();
}

// @desc    Create a new marketplace product category validating unique name and slug
// @layer   Service
// @access  Private (Admin: MANAGE_CATEGORIES)
// Ye function adminEnterprise service ke 'createAdminCategory' operation se related hai — unique slug check karke naya marketplace category banata hai.
export async function createAdminCategory(payload) {
  await ensureDefaultCatalog();
  const name = String(payload.name || '').trim();
  const slug =
    payload.slug?.trim().toLowerCase() ||
    name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  if (!name || !slug) throw new ApiError(400, 'Category name required');
  const existing = await Category.findOne({ $or: [{ name }, { slug }] });
  if (existing) throw new ApiError(409, 'Category with this name or slug already exists');

  return Category.create({
    name,
    slug,
    description: payload.description || '',
    icon: payload.icon || 'Package',
    subcategories: Array.isArray(payload.subcategories) ? payload.subcategories : [],
    policyNote: payload.policyNote || '',
    isActive: payload.isActive !== false,
    sortOrder: Number(payload.sortOrder) || 99,
  });
}

// @desc    Delete a category safely after optional listing reassignment to fallback category
// @layer   Service
// @access  Private (Admin: MANAGE_CATEGORIES)
// Ye function adminEnterprise service ke 'deleteAdminCategory' operation se related hai — listings ko fallback category mein reassign karke category delete karta hai.
export async function deleteAdminCategory(categoryId, reassignToName = '') {
  const cat = await Category.findById(categoryId);
  if (!cat) throw new ApiError(404, 'Category not found');

  const listingCount = await Listing.countDocuments({ category: cat.name });
  if (listingCount > 0) {
    if (!reassignToName) {
      throw new ApiError(
        409,
        `Cannot delete "${cat.name}" while ${listingCount} listing(s) reference it. Provide reassignTo category first.`
      );
    }
    const target = await Category.findOne({ name: reassignToName });
    if (!target) throw new ApiError(400, 'Reassignment target category not found');
    await Listing.updateMany({ category: cat.name }, { $set: { category: target.name } });
  }

  await Category.deleteOne({ _id: cat._id });
  return { deleted: true, id: categoryId, reassignedCount: listingCount };
}

// @desc    Grant or remove admin 14-day featured boost on a listing with audit log trail
// @layer   Service
// @access  Private (Admin: MANAGE_FEATURED_ADS / MODERATE_LISTINGS)
// Ye function adminEnterprise service ke 'toggleFeaturedListing' operation se related hai — listing par ADMIN_FEATURED spotlight lagata ya hatata hai.
export async function toggleFeaturedListing(actor, listingId, featured) {
  const listing = await Listing.findById(listingId);
  if (!listing) throw new ApiError(404, 'Listing not found');
  listing.activePromotion = {
    planKey: featured ? 'ADMIN_FEATURED' : '',
    planTitle: featured ? 'Featured by SWAYYSL' : '',
    promotionId: null,
    boostScore: featured ? 75 : 0,
    expiresAt: featured ? new Date(Date.now() + 14 * 86400000) : null,
  };
  await listing.save({ validateBeforeSave: false });
  await recordAuditLog({
    actorId: actor._id,
    actorRole: actor.role,
    action: featured ? 'FEATURE_LISTING' : 'UNFEATURE_LISTING',
    entityType: 'Listing',
    entityId: listing._id,
    metadata: { title: listing.title },
  });
  return listing;
}

// @desc    List Trust & Safety reports or resolve/dismiss a specific complaint with audit log
// @layer   Service
// @access  Private (Admin: MANAGE_REPORTS / READ_ONLY)
// Ye function adminEnterprise service ke 'listAndUpdateReports' operation se related hai — moderation reports list ya update/resolve karta hai.
export async function listAndUpdateReports(actor = null, reportId = null, payload = null, filterQuery = {}) {
  if (!reportId) {
    const filter = {};
    if (filterQuery.status && filterQuery.status !== 'ALL') filter.status = filterQuery.status;
    if (filterQuery.targetType && filterQuery.targetType !== 'ALL') filter.targetType = filterQuery.targetType;
    return PlatformReport.find(filter)
      .sort({ createdAt: -1 })
      .limit(80)
      .populate('reporterId', 'name email');
  }

  const report = await PlatformReport.findById(reportId);
  if (!report) throw new ApiError(404, 'Report not found');
  if (payload.status) report.status = payload.status;
  if (payload.internalNotes !== undefined) report.internalNotes = payload.internalNotes;
  if (payload.resolutionNote !== undefined) report.resolutionNote = payload.resolutionNote;
  if (['RESOLVED', 'DISMISSED'].includes(report.status)) {
    report.resolvedBy = actor._id;
    report.resolvedAt = new Date();
  }
  await report.save();

  await recordAuditLog({
    actorId: actor._id,
    actorRole: actor.role,
    action: 'UPDATE_PLATFORM_REPORT',
    entityType: 'PlatformReport',
    entityId: report._id,
    metadata: { status: report.status, resolutionNote: report.resolutionNote },
  });

  return report;
}

// @desc    Resolve or escalate an order dispute ticket, record AuditLog & notify requester
// @layer   Service
// @access  Private (Admin: MANAGE_DISPUTES / MANAGE_SUPPORT)
// Ye function adminEnterprise service ke 'resolveDisputeTicket' operation se related hai — dispute status update karke buyer/seller ko notification bhejta hai.
export async function resolveDisputeTicket(actor, ticketId, payload) {
  const ticket = await SupportTicket.findById(ticketId);
  if (!ticket) throw new ApiError(404, 'Ticket not found');

  const prev = { status: ticket.status, disputeStatus: ticket.disputeStatus };
  if (payload.status) ticket.status = payload.status;
  if (payload.disputeStatus) ticket.disputeStatus = payload.disputeStatus;
  if (payload.internalNotes !== undefined) ticket.internalNotes = payload.internalNotes;
  if (payload.resolutionNote !== undefined) ticket.resolutionNote = payload.resolutionNote;
  if (payload.disputeStatus === 'ESCALATED') ticket.escalatedAt = new Date();
  if (['RESOLVED', 'CLOSED'].includes(ticket.status)) ticket.resolvedAt = new Date();
  ticket.assignedAdminId = actor._id;
  await ticket.save();

  await recordAuditLog({
    actorId: actor._id,
    actorRole: actor.role,
    action: 'RESOLVE_DISPUTE_TICKET',
    entityType: 'SupportTicket',
    entityId: ticket._id,
    metadata: { prev, next: { status: ticket.status, disputeStatus: ticket.disputeStatus }, resolutionNote: ticket.resolutionNote },
  });

  await createNotification({
    userId: ticket.userId,
    type: NOTIFICATION_TYPES.DISPUTE_UPDATED,
    category: 'ORDERS',
    title: `Dispute ${ticket.ticketNumber} updated`,
    body: `Status: ${ticket.disputeStatus || ticket.status}. ${ticket.resolutionNote || ''}`.trim(),
    link: ticket.requesterRole === 'CUSTOMER' ? '/buyer' : '/seller/support',
  });

  return ticket;
}

// @desc    List flagged conversations or inspect messages strictly on reported/suspicious chats with audit trail
// @layer   Service
// @access  Private (Admin: MANAGE_REPORTS / MANAGE_SUPPORT)
// Ye function adminEnterprise service ke 'listAndInspectFlaggedConversations' operation se related hai — sirf flagged conversations audit log banakar admin ko padhne deta hai.
export async function listAndInspectFlaggedConversations(actor, conversationId = null) {
  if (!conversationId) {
    return Conversation.find({ $or: [{ suspiciousFlagged: true }, { 'reports.0': { $exists: true } }] })
      .sort({ updatedAt: -1 })
      .limit(50)
      .populate('buyerId', 'name email')
      .populate('sellerId', 'name email')
      .populate('listingId', 'title');
  }

  const conv = await Conversation.findById(conversationId)
    .populate('buyerId', 'name email')
    .populate('sellerId', 'name email');
  if (!conv) throw new ApiError(404, 'Conversation not found');
  if (!conv.suspiciousFlagged && !(conv.reports?.length > 0)) {
    throw new ApiError(403, 'Admins can only inspect flagged or reported conversations');
  }

  const messages = await Message.find({ conversationId: conv._id }).sort({ createdAt: 1 }).limit(100);
  await recordAuditLog({
    actorId: actor._id,
    actorRole: actor.role,
    action: 'ADMIN_VIEW_CONVERSATION',
    entityType: 'Conversation',
    entityId: conv._id,
    metadata: { reason: 'Moderation investigation of flagged conversation' },
  });

  return { conversation: conv, messages };
}

// @desc    Strip XSS script/iframe tags and inline event handlers from CMS text fields
// @layer   Service Security Helper
// @access  Internal
// Ye security helper CMS content se unsafe HTML script/iframe tags aur inline JS handlers sanitize karta hai.
function sanitizeCmsText(input = '') {
  return String(input)
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/<(iframe|object|embed|form)[\s\S]*?>[\s\S]*?<\/\1>/gi, '')
    .replace(/<(iframe|object|embed)\b[^>]*\/?>/gi, '')
    .replace(/\bon\w+\s*=\s*"[^"]*"/gi, '')
    .replace(/\bon\w+\s*=\s*'[^']*'/gi, '')
    .replace(/javascript:/gi, '')
    .trim();
}

// @desc    Create or update sanitized CMS page by slug with admin audit record
// @layer   Service
// @access  Private (Admin: MANAGE_CMS)
// Ye function adminEnterprise service ke 'upsertCmsPage' operation se related hai — sanitized CMS page save ya publish karta hai.
export async function upsertCmsPage(actor, slug, payload) {
  await ensureDefaultCatalog();
  const cleanSlug = slug.trim().toLowerCase().replace(/[^a-z0-9-]/g, '-');
  const doc = await CmsContent.findOneAndUpdate(
    { slug: cleanSlug },
    {
      $set: {
        slug: cleanSlug,
        title: sanitizeCmsText(payload.title || cleanSlug),
        summary: sanitizeCmsText(payload.summary || ''),
        content: sanitizeCmsText(payload.content || ''),
        category: payload.category || 'PAGE',
        seoTitle: sanitizeCmsText(payload.seoTitle || ''),
        seoDescription: sanitizeCmsText(payload.seoDescription || ''),
        status: payload.status || 'PUBLISHED',
        publishAt: payload.publishAt ? new Date(payload.publishAt) : null,
        updatedBy: actor._id,
      },
    },
    { upsert: true, returnDocument: 'after' }
  );

  await recordAuditLog({
    actorId: actor._id,
    actorRole: actor.role,
    action: 'UPDATE_CMS_CONTENT',
    entityType: 'CmsContent',
    entityId: doc._id,
    metadata: { slug: cleanSlug, status: doc.status },
  });

  return doc;
}

// @desc    Fetch active & past seller coupons and paid listing promotions for admin oversight
// @layer   Service
// @access  Private (Admin: MANAGE_FEATURED_ADS / READ_ONLY)
// Ye function adminEnterprise service ke 'manageAdminCouponsAndPromotions' operation se related hai — marketplace ke recent seller coupons aur promotions return karta hai.
export async function manageAdminCouponsAndPromotions() {
  const [coupons, promotions] = await Promise.all([
    SellerCoupon.find().sort({ createdAt: -1 }).limit(50).populate('sellerId', 'name email'),
    Promotion.find().sort({ createdAt: -1 }).limit(50).populate('listingId', 'title price').populate('sellerId', 'name email'),
  ]);
  return { coupons, promotions };
}
