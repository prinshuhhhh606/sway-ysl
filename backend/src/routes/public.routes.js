import { Router } from 'express';
import { CmsContent } from '../models/CmsContent.js';
import { PlatformConfig } from '../models/PlatformConfig.js';
import { Listing, LISTING_STATUSES } from '../models/Listing.js';
import { SellerStore } from '../models/SellerStore.js';
import { NewsletterSubscriber } from '../models/NewsletterSubscriber.js';
import { ensureDefaultCatalog } from '../config/seedDefaults.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { ApiError } from '../utils/ApiError.js';
import { env } from '../config/env.js';
import { fastPublicCache } from '../utils/fastCache.js';

const router = Router();

// @desc    Fetch public platform configuration, branding, and feature flags (cached 30s)
// @route   GET /api/public/settings
// @access  Public
// Ye route public module ke 'getSettings' operation se related hai — frontend branding, maintenance mode aur onboarding toggles deta hai.
router.get(
  '/settings',
  fastPublicCache({ namespace: 'public:', ttlMs: 30000, cacheControl: 'public, max-age=30, stale-while-revalidate=60' }),
  asyncHandler(async (_req, res) => {
    await ensureDefaultCatalog();
    const cfg = await PlatformConfig.findOne({ key: 'GLOBAL' })
      .select(
        'siteName logoUrl faviconUrl contactEmail supportPhone defaultCity currency timezone maintenanceMode allowRegistrations allowSellerOnboarding footerTagline socialLinks seoDefaultTitle seoDefaultDescription'
      )
      .lean();
    res.status(200).json(new ApiResponse(200, { settings: cfg || {} }, 'Public settings fetched'));
  })
);

// @desc    Fetch list of all published CMS informational pages
// @route   GET /api/public/cms
// @access  Public
// Ye route public module ke 'getCmsList' operation se related hai — published static/help CMS pages ki summary list return karta hai.
router.get(
  '/cms',
  fastPublicCache({ namespace: 'public:', ttlMs: 30000, cacheControl: 'public, max-age=30, stale-while-revalidate=60' }),
  asyncHandler(async (_req, res) => {
    await ensureDefaultCatalog();
    const pages = await CmsContent.find({
      status: 'PUBLISHED',
    })
      .select('slug title summary category updatedAt')
      .sort({ slug: 1 })
      .lean();
    res.status(200).json(new ApiResponse(200, { pages }, 'CMS pages fetched'));
  })
);

// @desc    Fetch single published CMS page by slug (About, Privacy, Terms, Safety)
// @route   GET /api/public/cms/:slug
// @access  Public
// Ye route public module ke 'getCmsBySlug' operation se related hai — slug ke basis par published CMS page content fetch karta hai.
router.get(
  '/cms/:slug',
  fastPublicCache({ namespace: 'public:', ttlMs: 30000, cacheControl: 'public, max-age=30, stale-while-revalidate=60' }),
  asyncHandler(async (req, res) => {
    await ensureDefaultCatalog();
    const page = await CmsContent.findOne({
      slug: req.params.slug.toLowerCase(),
      status: 'PUBLISHED',
    }).lean();
    if (!page) throw new ApiError(404, 'Content page not found');
    res.status(200).json(new ApiResponse(200, { page }, 'CMS page fetched'));
  })
);

// @desc    Generate dynamic XML sitemap of active listings and public seller stores for SEO
// @route   GET /api/public/sitemap.xml
// @access  Public
// Ye route public module ke 'getSitemap' operation se related hai — search engine indexing ke liye dynamic XML sitemap generate karta hai.
router.get(
  '/sitemap.xml',
  asyncHandler(async (_req, res) => {
    const base = env.frontendUrl.replace(/\/+$/, '');
    const [listings, stores] = await Promise.all([
      Listing.find({ status: LISTING_STATUSES.ACTIVE }).select('_id updatedAt').sort({ updatedAt: -1 }).limit(500),
      SellerStore.find({ isActive: true }).select('username updatedAt').limit(200),
    ]);

    const staticUrls = ['/', '/voice-assistant', '/compare', '/safety', '/help', '/saved-searches'];
    const urls = [
      ...staticUrls.map((u) => `<url><loc>${base}${u}</loc></url>`),
      ...listings.map(
        (l) =>
          `<url><loc>${base}/listings/${l._id}</loc><lastmod>${new Date(l.updatedAt).toISOString()}</lastmod></url>`
      ),
      ...stores.map(
        (s) =>
          `<url><loc>${base}/seller/${encodeURIComponent(s.username)}</loc><lastmod>${new Date(s.updatedAt).toISOString()}</lastmod></url>`
      ),
    ];

    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>`;
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.status(200).send(xml);
  })
);

// @desc    Subscribe email address to marketplace updates and newsletter
// @route   POST /api/public/subscribe
// @access  Public
// Ye route public module ke 'subscribeNewsletter' operation se related hai — email validate karke newsletter subscriber list mein save karta hai.
router.post(
  '/subscribe',
  asyncHandler(async (req, res) => {
    const rawEmail = String(req.body?.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(rawEmail)) {
      throw new ApiError(400, 'Please enter a valid email address');
    }

    const existing = await NewsletterSubscriber.findOne({ email: rawEmail });
    if (existing) {
      if (!existing.isActive) {
        existing.isActive = true;
        await existing.save();
      }
      return res.status(200).json(
        new ApiResponse(200, { subscribed: true, alreadySubscribed: true }, 'You are already subscribed to SWAYYSL updates')
      );
    }

    await NewsletterSubscriber.create({ email: rawEmail, source: 'footer' });
    return res.status(201).json(
      new ApiResponse(201, { subscribed: true, alreadySubscribed: false }, 'Subscribed to latest deals & marketplace updates')
    );
  })
);

export default router;
