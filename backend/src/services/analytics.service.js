import { Listing, LISTING_STATUSES } from '../models/Listing.js';
import { ListingAnalytics } from '../models/ListingAnalytics.js';
import { SellerAnalytics } from '../models/SellerAnalytics.js';
import { Order, ORDER_STATUSES } from '../models/Order.js';
import { Transaction, TRANSACTION_STATUSES, TRANSACTION_TYPES } from '../models/Transaction.js';
import { Offer, OFFER_STATUSES } from '../models/Offer.js';
import { SellerFollow } from '../models/SellerFollow.js';
import { Conversation } from '../models/Conversation.js';
import { buildExportSpreadsheet } from '../utils/spreadsheet.js';

// @desc    Compute start/end UTC dates and window length for 1d/7d/30d/90d/12m or custom range queries
// @layer   Service Helper
// @access  Internal
// Ye helper seller analytics charts ke liye date range aur day count resolve karta hai.
function resolveWindowDates({ range = '30d', startDate, endDate }) {
  const now = endDate ? new Date(endDate) : new Date();
  now.setUTCHours(23, 59, 59, 999);

  if (range === 'custom' && startDate) {
    const start = new Date(startDate);
    start.setUTCHours(0, 0, 0, 0);
    const diffDays = Math.max(1, Math.ceil((now.getTime() - start.getTime()) / (24 * 3600 * 1000)));
    return { start, end: now, days: diffDays };
  }

  const daysMap = { '1d': 1, '7d': 7, '30d': 30, '90d': 90, '12m': 365 };
  const days = daysMap[range] || 30;
  const start = new Date(now.getTime() - days * 24 * 3600 * 1000);
  start.setUTCHours(0, 0, 0, 0);
  return { start, end: now, days };
}

// @desc    Aggregate seller funnel KPIs, daily/monthly performance charts, CTR & category breakdowns
// @layer   Service
// @access  Private (Approved Seller / VIEW_ANALYTICS Staff)
// Ye function analytics service ke 'getSellerAnalytics' operation se related hai — seller listings, offers, orders, leads aur chat metrics se sales funnel aur timeline series banata hai.
export async function getSellerAnalytics(userId, query = {}) {
  const { range = '30d', startDate, endDate } = query;
  const { start, end, days } = resolveWindowDates({ range, startDate, endDate });
  const startKey = start.toISOString().slice(0, 10);
  const endKey = end.toISOString().slice(0, 10);

  const prevStart = new Date(start.getTime() - days * 24 * 3600 * 1000);
  const prevStartKey = prevStart.toISOString().slice(0, 10);

  const [
    listings,
    sellerDailyRows,
    prevSellerRows,
    listingDailyRows,
    orders,
    completedTx,
    offers,
    followersCount,
    conversationsCount,
    sellerRepliedConvs,
  ] = await Promise.all([
    Listing.find({ sellerId: userId }),
    SellerAnalytics.find({
      sellerId: userId,
      date: { $gte: startKey, $lte: endKey },
    }).sort({ date: 1 }),
    SellerAnalytics.find({
      sellerId: userId,
      date: { $gte: prevStartKey, $lt: startKey },
    }),
    ListingAnalytics.find({
      sellerId: userId,
      date: { $gte: startKey, $lte: endKey },
    }),
    Order.find({ sellerId: userId, createdAt: { $gte: start, $lte: end } }),
    Transaction.find({
      sellerId: userId,
      type: TRANSACTION_TYPES.ORDER_PAYMENT,
      status: TRANSACTION_STATUSES.COMPLETED,
      createdAt: { $gte: start, $lte: end },
    }),
    Offer.find({ sellerId: userId, createdAt: { $gte: start, $lte: end } }),
    SellerFollow.countDocuments({ sellerId: userId }),
    Conversation.countDocuments({ sellerId: userId }),
    Conversation.countDocuments({
      sellerId: userId,
      lastSenderId: userId,
    }),
  ]);

  let totalImpressions = 0;
  let totalViews = 0;
  let uniqueViews = 0;
  let buyerEnquiries = 0;
  let favourites = 0;
  let shareClicks = 0;
  let contactClicks = 0;
  let soldListings = 0;
  let soldPriceSum = 0;

  const categoryStatsMap = new Map();
  const dailyBuckets = new Map();

  for (const listing of listings) {
    totalImpressions += listing.impressionsCount || listing.viewsCount || 0;
    totalViews += listing.viewsCount || 0;
    uniqueViews += listing.uniqueViewsCount || 0;
    buyerEnquiries += listing.enquiriesCount || 0;
    favourites += listing.favouritesCount || 0;
    shareClicks += listing.shareClicksCount || 0;
    contactClicks += listing.contactClicksCount || 0;
    if (listing.status === LISTING_STATUSES.SOLD) {
      soldListings += 1;
      soldPriceSum += listing.price || 0;
    }

    const catKey = listing.category || 'Uncategorized';
    if (!categoryStatsMap.has(catKey)) {
      categoryStatsMap.set(catKey, {
        category: catKey,
        listings: 0,
        impressions: 0,
        views: 0,
        enquiries: 0,
        sold: 0,
        revenue: 0,
      });
    }
    const catEntry = categoryStatsMap.get(catKey);
    catEntry.listings += 1;
    catEntry.impressions += listing.impressionsCount || listing.viewsCount || 0;
    catEntry.views += listing.viewsCount || 0;
    catEntry.enquiries += listing.enquiriesCount || 0;
    if (listing.status === LISTING_STATUSES.SOLD) {
      catEntry.sold += 1;
      catEntry.revenue += listing.price || 0;
    }

    // Backfill timeline buckets from Listing dailyStats if SellerAnalytics doesn't have historical rows yet
    if (!sellerDailyRows.length) {
      if (listing.dailyStats?.length) {
        for (const s of listing.dailyStats) {
          if (s.date >= startKey && s.date <= endKey) {
            const prev = dailyBuckets.get(s.date) || {
              date: s.date,
              impressions: 0,
              views: 0,
              uniqueViews: 0,
              enquiries: 0,
              shareClicks: 0,
              contactClicks: 0,
              revenue: 0,
            };
            prev.views += s.views || 0;
            prev.impressions += s.views || 0;
            prev.uniqueViews += s.uniqueViews || 0;
            prev.enquiries += s.enquiries || 0;
            dailyBuckets.set(s.date, prev);
          }
        }
      } else if (listing.createdAt >= start && listing.createdAt <= end) {
        const key = listing.createdAt.toISOString().slice(0, 10);
        const prev = dailyBuckets.get(key) || {
          date: key,
          impressions: 0,
          views: 0,
          uniqueViews: 0,
          enquiries: 0,
          shareClicks: 0,
          contactClicks: 0,
          revenue: 0,
        };
        prev.views += listing.viewsCount || 0;
        prev.impressions += listing.impressionsCount || listing.viewsCount || 0;
        prev.uniqueViews += listing.uniqueViewsCount || 0;
        prev.enquiries += listing.enquiriesCount || 0;
        dailyBuckets.set(key, prev);
      }
    }
  }

  let responseTimeSumMs = 0;
  let responseSamples = 0;
  for (const row of sellerDailyRows) {
    dailyBuckets.set(row.date, {
      date: row.date,
      impressions: row.impressions || row.views || 0,
      views: row.views || 0,
      uniqueViews: row.uniqueViews || 0,
      enquiries: row.enquiries || 0,
      shareClicks: row.shareClicks || 0,
      contactClicks: row.contactClicks || 0,
      revenue: row.revenue || 0,
    });
    responseTimeSumMs += row.responseTimeTotalMs || 0;
    responseSamples += row.responseCount || 0;
  }

  // Timeline series across selected range
  const timeline = [];
  if (range === '12m') {
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const now = new Date();
    for (let i = 11; i >= 0; i -= 1) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const prefix = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      let views = 0;
      let uViews = 0;
      let enquiries = 0;
      let revenue = 0;
      for (const [k, val] of dailyBuckets.entries()) {
        if (k.startsWith(prefix)) {
          views += val.views;
          uViews += val.uniqueViews;
          enquiries += val.enquiries;
          revenue += val.revenue;
        }
      }
      timeline.push({
        label: `${monthNames[d.getMonth()]} ${String(d.getFullYear()).slice(2)}`,
        views,
        uniqueViews: uViews,
        enquiries,
        revenue,
      });
    }
  } else {
    const stepDays = days > 45 ? 7 : 1;
    for (let offset = Math.min(days, 90) - 1; offset >= 0; offset -= stepDays) {
      const startD = new Date(end.getTime() - offset * 24 * 60 * 60 * 1000);
      if (stepDays === 1) {
        const key = startD.toISOString().slice(0, 10);
        const b = dailyBuckets.get(key) || { views: 0, uniqueViews: 0, enquiries: 0, revenue: 0 };
        timeline.push({
          label: `${startD.getDate()}/${startD.getMonth() + 1}`,
          views: b.views,
          uniqueViews: b.uniqueViews,
          enquiries: b.enquiries,
          revenue: b.revenue,
        });
      } else {
        let views = 0;
        let uViews = 0;
        let enquiries = 0;
        let revenue = 0;
        for (let k = 0; k < stepDays; k += 1) {
          const dayStr = new Date(startD.getTime() + k * 24 * 60 * 60 * 1000)
            .toISOString()
            .slice(0, 10);
          const b = dailyBuckets.get(dayStr);
          if (b) {
            views += b.views;
            uViews += b.uniqueViews;
            enquiries += b.enquiries;
            revenue += b.revenue;
          }
        }
        timeline.push({
          label: `${startD.getDate()}/${startD.getMonth() + 1}`,
          views,
          uniqueViews: uViews,
          enquiries,
          revenue,
        });
      }
    }
  }

  const platformRevenue = completedTx.reduce((s, t) => s + (t.netAmount || 0), 0);
  const deliveredOrdersCount = orders.filter((o) => o.status === ORDER_STATUSES.DELIVERED).length;
  const ctr = totalImpressions > 0 ? Number(((totalViews / totalImpressions) * 100).toFixed(2)) : 0;
  const enquiryConversionRate =
    totalViews > 0 ? Number(((buyerEnquiries / totalViews) * 100).toFixed(2)) : 0;
  const conversionRate =
    listings.length > 0 ? Number(((soldListings / listings.length) * 100).toFixed(2)) : 0;
  const avgSellingPrice = soldListings > 0 ? Math.round(soldPriceSum / soldListings) : 0;
  const avgResponseMinutes =
    responseSamples > 0 ? Number((responseTimeSumMs / responseSamples / 60000).toFixed(1)) : 0;
  const responseRate =
    conversationsCount > 0
      ? Number(
          (
            (Math.min(conversationsCount, Math.max(sellerRepliedConvs, responseSamples)) /
              conversationsCount) *
            100
          ).toFixed(1)
        )
      : 100;

  // Window comparison metrics
  const prevViews = prevSellerRows.reduce((s, r) => s + (r.views || 0), 0);
  const prevEnquiries = prevSellerRows.reduce((s, r) => s + (r.enquiries || 0), 0);
  const curWindowViews = sellerDailyRows.reduce((s, r) => s + (r.views || 0), 0) || totalViews;
  const curWindowEnq = sellerDailyRows.reduce((s, r) => s + (r.enquiries || 0), 0) || buyerEnquiries;

  // @desc    Calculate percentage period-over-period growth between current & previous windows
  // @layer   Helper Function
  // @access  Internal
  // Ye inline helper current aur previous period ke beech percentage change compute karta hai.
  const pctChange = (cur, prev) =>
    prev > 0 ? Number((((cur - prev) / prev) * 100).toFixed(1)) : cur > 0 ? 100 : 0;

  const bestPerformingListings = [...listings]
    .sort(
      (a, b) =>
        (b.viewsCount || 0) +
        (b.enquiriesCount || 0) * 5 -
        ((a.viewsCount || 0) + (a.enquiriesCount || 0) * 5)
    )
    .slice(0, 10)
    .map((l) => ({
      id: l._id,
      title: l.title,
      category: l.category,
      price: l.price,
      status: l.status,
      impressions: l.impressionsCount || l.viewsCount || 0,
      views: l.viewsCount || 0,
      uniqueViews: l.uniqueViewsCount || 0,
      enquiries: l.enquiriesCount || 0,
      favourites: l.favouritesCount || 0,
      shareClicks: l.shareClicksCount || 0,
      contactClicks: l.contactClicksCount || 0,
      qualityScore: l.qualityScore || 0,
      ctr: l.viewsCount ? Number((((l.enquiriesCount || 0) / l.viewsCount) * 100).toFixed(1)) : 0,
    }));

  const categoryPerformance = Array.from(categoryStatsMap.values()).sort(
    (a, b) => b.views - a.views
  );

  return {
    range,
    window: { startDate: startKey, endDate: endKey, days },
    kpis: {
      totalImpressions,
      totalListingViews: totalViews,
      uniqueViews,
      buyerEnquiries,
      favourites,
      shareClicks,
      contactClicks,
      clickThroughRate: ctr,
      enquiryConversionRate,
      soldListings,
      conversionRate,
      averageSellingPrice: avgSellingPrice,
      averageResponseMinutes: avgResponseMinutes,
      sellerResponseRate: responseRate,
      platformRevenue,
      deliveredOrdersCount,
      totalOffers: offers.length,
      acceptedOffers: offers.filter((o) => o.status === OFFER_STATUSES.ACCEPTED).length,
      followersCount,
      totalListings: listings.length,
    },
    salesFunnel: [
      { stage: 'Impressions', count: totalImpressions },
      { stage: 'Listing Views', count: totalViews },
      { stage: 'Buyer Enquiries', count: buyerEnquiries },
      { stage: 'Offers Received', count: offers.length },
      { stage: 'Sold / Ordered', count: Math.max(soldListings, deliveredOrdersCount) },
    ],
    comparison: {
      viewsChangePct: pctChange(curWindowViews, prevViews),
      enquiriesChangePct: pctChange(curWindowEnq, prevEnquiries),
    },
    performanceSeries: timeline,
    bestPerformingListings,
    categoryPerformance,
    listingDailyRowsCount: listingDailyRows.length,
  };
}

// @desc    Export top-performing seller listings metrics table to CSV or styled Excel workbook
// @layer   Service
// @access  Private (Approved Seller / VIEW_ANALYTICS Staff)
// Ye function analytics service ke 'exportSellerAnalytics' operation se related hai — seller ke top listings KPIs ko CSV ya XLSX spreadsheet mein export karta hai.
export async function exportSellerAnalytics(userId, query = {}) {
  const format = query.format === 'xlsx' ? 'xlsx' : 'csv';
  const analytics = await getSellerAnalytics(userId, query);

  const columns = [
    { header: 'Listing Title', key: 'title', width: 34 },
    { header: 'Category', key: 'category', width: 20 },
    { header: 'Status', key: 'status', width: 16 },
    { header: 'Price (INR)', key: 'price', width: 14 },
    { header: 'Impressions', key: 'impressions', width: 14 },
    { header: 'Views', key: 'views', width: 12 },
    { header: 'Unique Views', key: 'uniqueViews', width: 14 },
    { header: 'Enquiries', key: 'enquiries', width: 12 },
    { header: 'Favourites', key: 'favourites', width: 12 },
    { header: 'Shares', key: 'shareClicks', width: 12 },
    { header: 'Contact Clicks', key: 'contactClicks', width: 14 },
    { header: 'Enquiry Rate %', key: 'ctr', width: 15 },
    { header: 'Quality Score', key: 'qualityScore', width: 14 },
  ];

  return buildExportSpreadsheet({
    sheetName: 'SWAYYSL Analytics',
    columns,
    rows: analytics.bestPerformingListings,
    format,
  });
}
