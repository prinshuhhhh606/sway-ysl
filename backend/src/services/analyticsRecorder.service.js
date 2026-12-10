import { ListingAnalytics } from '../models/ListingAnalytics.js';
import { SellerAnalytics } from '../models/SellerAnalytics.js';

// @desc    Format a Date object into YYYY-MM-DD UTC bucket string for daily analytics aggregation
// @layer   Service Helper
// @access  Internal
// Ye helper daily analytics buckets ke liye ISO YYYY-MM-DD date string nikalta hai.
export function getDateKey(date = new Date()) {
  return new Date(date).toISOString().slice(0, 10);
}

// @desc    Atomically upsert daily SellerAnalytics and per-listing ListingAnalytics event counters
// @layer   Service
// @access  Internal
// Ye function analyticsRecorder service ke 'recordAnalyticsEvent' operation se related hai — views, enquiries, offers aur sales metrics ko daily analytics collections mein atomic $inc karta hai.
export async function recordAnalyticsEvent({
  sellerId,
  listingId = null,
  increments = {},
  date = new Date(),
}) {
  if (!sellerId) return;
  const dateKey = getDateKey(date);

  const safeInc = {};
  for (const [key, val] of Object.entries(increments)) {
    if (typeof val === 'number' && !Number.isNaN(val) && val !== 0) {
      safeInc[key] = val;
    }
  }
  if (!Object.keys(safeInc).length) return;

  const tasks = [
    SellerAnalytics.updateOne(
      { sellerId, date: dateKey },
      { $inc: safeInc, $setOnInsert: { sellerId, date: dateKey } },
      { upsert: true }
    ),
  ];

  if (listingId) {
    const listingInc = { ...safeInc };
    delete listingInc.soldCount;
    delete listingInc.responseTimeTotalMs;
    delete listingInc.responseCount;
    if (Object.keys(listingInc).length) {
      tasks.push(
        ListingAnalytics.updateOne(
          { listingId, date: dateKey },
          { $inc: listingInc, $setOnInsert: { listingId, sellerId, date: dateKey } },
          { upsert: true }
        )
      );
    }
  }

  await Promise.all(tasks);
}
