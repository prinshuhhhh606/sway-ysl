import { Router } from 'express';
import authRoutes from '../routes/auth.routes.js';
import userRoutes from '../routes/user.routes.js';
import superAdminRoutes from '../routes/superAdmin.routes.js';
import sellerRoutes from '../routes/seller.routes.js';
import listingRoutes from '../routes/listing.routes.js';
import categoryRoutes from '../routes/category.routes.js';
import messageRoutes from '../routes/message.routes.js';
import orderRoutes from '../routes/order.routes.js';
import paymentRoutes from '../routes/payment.routes.js';
import promotionRoutes from '../routes/promotion.routes.js';
import analyticsRoutes from '../routes/analytics.routes.js';
import notificationRoutes from '../routes/notification.routes.js';
import supportRoutes from '../routes/support.routes.js';
import reviewRoutes from '../routes/review.routes.js';
import adminRoutes from '../routes/admin.routes.js';
import offerRoutes from '../routes/offer.routes.js';
import dealRoutes from '../routes/deal.routes.js';
import leadRoutes from '../routes/lead.routes.js';
import storeRoutes from '../routes/store.routes.js';
import marketingRoutes from '../routes/marketing.routes.js';
import aiRoutes from '../routes/ai.routes.js';
import staffRoutes from '../routes/staff.routes.js';
import savedSearchRoutes from '../routes/savedSearch.routes.js';
import customerRoutes from '../routes/customer.routes.js';
import deliveryRoutes from '../routes/delivery.routes.js';
import deliveryRequestRoutes from '../routes/deliveryRequest.routes.js';
import publicRoutes from '../routes/public.routes.js';
import { getFastCacheStats } from '../utils/fastCache.js';

/**
 * Unified catalog of all SWAYYSL backend API modules mounted under `/api`.
 * Keeping all route registrations and sub-path summaries in one central file
 * while preserving modular route handlers across `backend/src/routes/`.
 */
const SWAYYSL_BACKEND_API_CATALOG_ENTRIES = Object.freeze([
 {
  prefix: '/health',
  module: 'system',
  description: 'Service health check & RAM cache telemetry',
  endpoints: [
    'GET /api/health',
    'GET /api/cache-stats',
    'GET /api/catalog',
  ],
},
  {
    prefix: '/auth',
    module: 'auth.routes.js',
    router: authRoutes,
    endpoints: [
      'POST /api/auth/register',
      'POST /api/auth/login',
      'POST /api/auth/refresh',
      'POST /api/auth/logout',
      'GET /api/auth/me',
      'PATCH /api/auth/active-role',
      'POST /api/auth/forgot-password',
      'POST /api/auth/reset-password',
    ],
  },
  {
    prefix: '/users',
    module: 'user.routes.js',
    router: userRoutes,
    endpoints: [
      'GET /api/users/profile',
      'PUT /api/users/profile',
      'POST /api/users/switch-role',
      'GET /api/users/buyer-dashboard',
      'GET /api/users/seller-dashboard',
      'GET /api/users/admin-dashboard',
    ],
  },
  {
    prefix: '/super-admin',
    module: 'superAdmin.routes.js',
    router: superAdminRoutes,
    endpoints: [
      'GET /api/super-admin/overview',
      'GET /api/super-admin/admins',
      'POST /api/super-admin/admins',
      'PATCH /api/super-admin/admins/:adminId/access',
      'GET /api/super-admin/audit-logs',
      'GET /api/super-admin/security-center',
      'GET /api/super-admin/reports',
      'GET /api/super-admin/revenue-analytics',
      'PUT /api/super-admin/platform-settings',
      'GET /api/super-admin/delivery-pricing',
      'PUT /api/super-admin/delivery-pricing',
    ],
  },
  {
    prefix: '/seller/staff',
    module: 'staff.routes.js',
    router: staffRoutes,
    endpoints: [
      'GET /api/seller/staff',
      'POST /api/seller/staff/invite',
      'POST /api/seller/staff/accept-invite',
      'PATCH /api/seller/staff/:staffId/permissions',
      'DELETE /api/seller/staff/:staffId',
      'GET /api/seller/staff/business/inventory',
      'GET /api/seller/staff/business/export',
    ],
  },
  {
    prefix: '/seller',
    module: 'seller.routes.js',
    router: sellerRoutes,
    endpoints: [
      'GET /api/seller/providers',
      'POST /api/seller/register',
      'POST /api/seller/onboard',
      'POST /api/seller/apply',
      'GET /api/seller/applications/me',
      'POST /api/seller/login',
      'POST /api/seller/google-login',
      'POST /api/seller/verify-email',
      'POST /api/seller/resend-email-otp',
      'POST /api/seller/forgot-password',
      'POST /api/seller/reset-password',
      'POST /api/seller/logout',
      'GET /api/seller/profile',
      'PUT /api/seller/profile',
      'POST /api/seller/avatar',
      'POST /api/seller/send-phone-otp',
      'POST /api/seller/verify-phone',
      'POST /api/seller/change-password',
      'DELETE /api/seller/sessions/:sessionId',
      'POST /api/seller/block-user/:userId',
      'DELETE /api/seller/block-user/:userId',
      'DELETE /api/seller/account',
      'GET /api/seller/dashboard',
      'GET /api/seller/security',
      'POST /api/seller/2fa/setup',
      'POST /api/seller/2fa/verify',
      'POST /api/seller/2fa/disable',
      'POST /api/seller/kyc-upload',
      'GET /api/seller/kyc-document/:userId?',
      'POST /api/seller/appeal',
      'POST /api/seller/fraud-report',
      'PUT /api/seller/notification-preferences',
      'GET /api/seller/store',
      'PUT /api/seller/store',
      'POST /api/seller/store/upload',
      'GET /api/seller/store/analytics',
    ],
  },
  {
    prefix: '/listings',
    module: 'listing.routes.js',
    router: listingRoutes,
    endpoints: [
      'GET /api/listings',
      'GET /api/listings/public',
      'POST /api/listings/voice-parse',
      'GET /api/listings/discover',
      'GET /api/listings/compare',
      'GET /api/listings/:id/similar',
      'POST /api/listings/:id/track',
      'POST /api/listings/:id/report',
      'GET /api/listings/my-listings',
      'GET /api/listings/export',
      'GET /api/listings/duplicates',
      'GET /api/listings/templates',
      'POST /api/listings/templates',
      'DELETE /api/listings/templates/:templateId',
      'POST /api/listings/bulk-import',
      'PATCH /api/listings/bulk-update',
      'POST /api/listings/auto-draft',
      'PATCH /api/listings/:id/auto-draft',
      'POST /api/listings/jobs/run-due',
      'POST /api/listings/upload-media',
      'POST /api/listings/upload-video',
      'POST /api/listings',
      'GET /api/listings/:id',
      'PUT /api/listings/:id',
      'DELETE /api/listings/:id',
      'PATCH /api/listings/:id/status',
      'POST /api/listings/:id/mark-sold',
      'POST /api/listings/:id/duplicate',
      'GET /api/listings/:id/versions',
      'POST /api/listings/:id/versions/:versionId/restore',
      'POST /api/listings/:id/favourite',
      'POST /api/listings/:id/enquire',
      'POST /api/listings/:id/order',
    ],
  },
  {
    prefix: '/categories',
    module: 'category.routes.js',
    router: categoryRoutes,
    endpoints: ['GET /api/categories'],
  },
  {
    prefix: '/messages',
    module: 'message.routes.js',
    router: messageRoutes,
    endpoints: [
      'GET /api/messages/conversations',
      'GET /api/messages/quick-replies',
      'PUT /api/messages/quick-replies',
      'POST /api/messages/upload-image',
      'POST /api/messages/upload-voice',
      'POST /api/messages/upload-document',
      'POST /api/messages',
      'GET /api/messages/:conversationId',
      'PATCH /api/messages/:id/read',
      'PATCH /api/messages/:id/pin',
      'POST /api/messages/:id/translate',
      'PATCH /api/messages/conversations/:conversationId/archive',
      'POST /api/messages/conversations/:conversationId/block',
      'POST /api/messages/conversations/:conversationId/report',
    ],
  },
  {
    prefix: '/orders',
    module: 'order.routes.js',
    router: orderRoutes,
    endpoints: [
      'GET /api/orders/seller',
      'GET /api/orders/buyer',
      'POST /api/orders/listing/:listingId',
      'POST /api/orders/from-offer/:offerId',
      'POST /api/orders/from-deal/:dealId',
      'GET /api/orders/:id',
      'GET /api/orders/:id/invoice',
      'PATCH /api/orders/:id/delivery-method',
      'PATCH /api/orders/:id/status',
      'POST /api/orders/:id/payment/initiate',
      'POST /api/orders/:id/payment/verify',
      'POST /api/orders/:id/payment/fail',
      'POST /api/orders/:id/return',
      'POST /api/orders/:id/cancel',
    ],
  },
  {
    prefix: '/deals',
    module: 'deal.routes.js',
    router: dealRoutes,
    endpoints: [
      'GET /api/deals/buyer',
      'GET /api/deals/seller',
      'GET /api/deals/conversation/:conversationId',
      'POST /api/deals',
      'PATCH /api/deals/:id/accept',
      'PATCH /api/deals/:id/reject',
      'GET /api/deals/:id',
      'PATCH /api/deals/:id/confirm',
      'PATCH /api/deals/:id/cancel',
    ],
  },
  {
    prefix: '/payments',
    module: 'payment.routes.js',
    router: paymentRoutes,
    endpoints: [
      'POST /api/payments/razorpay/webhook',
      'POST /api/payments/webhook',
      'POST /api/payments/create-order',
      'POST /api/payments/verify',
      'POST /api/payments/fail',
      'GET /api/payments/my',
      'GET /api/payments/seller',
      'GET /api/payments/earnings',
      'POST /api/payments/payout-request',
      'GET /api/payments/:paymentId',
    ],
  },
  {
    prefix: '/delivery-requests',
    module: 'deliveryRequest.routes.js',
    router: deliveryRequestRoutes,
    endpoints: [
      'POST /api/delivery-requests',
      'GET /api/delivery-requests/my',
      'GET /api/delivery-requests/seller',
      'GET /api/delivery-requests/:id',
      'PATCH /api/delivery-requests/:id/confirm',
      'PATCH /api/delivery-requests/:id/accept',
      'PATCH /api/delivery-requests/:id/reject',
      'PATCH /api/delivery-requests/:id/verify-otp',
    ],
  },
  {
    prefix: '/promotions',
    module: 'promotion.routes.js',
    router: promotionRoutes,
    endpoints: [
      'GET /api/promotions/plans',
      'GET /api/promotions/seller',
      'POST /api/promotions/checkout',
      'POST /api/promotions/verify',
    ],
  },
  {
    prefix: '/analytics',
    module: 'analytics.routes.js',
    router: analyticsRoutes,
    endpoints: ['GET /api/analytics/seller', 'GET /api/analytics/seller/export'],
  },
  {
    prefix: '/notifications',
    module: 'notification.routes.js',
    router: notificationRoutes,
    endpoints: [
      'GET /api/notifications',
      'PATCH /api/notifications/:id/read',
      'PATCH /api/notifications/read-all',
      'DELETE /api/notifications/:id',
      'DELETE /api/notifications',
    ],
  },
  {
    prefix: '/support',
    module: 'support.routes.js',
    router: supportRoutes,
    endpoints: [
      'GET /api/support/tickets',
      'POST /api/support/tickets',
      'GET /api/support/tickets/:id',
      'POST /api/support/tickets/:id/reply',
      'POST /api/support/upload-attachment',
    ],
  },
  {
    prefix: '/reviews',
    module: 'review.routes.js',
    router: reviewRoutes,
    endpoints: [
      'GET /api/reviews/my',
      'GET /api/reviews/seller',
      'GET /api/reviews/seller/:sellerId',
      'POST /api/reviews',
      'PATCH /api/reviews/:id',
      'DELETE /api/reviews/:id',
      'POST /api/reviews/:reviewId/respond',
      'POST /api/reviews/:reviewId/report',
    ],
  },
  {
    prefix: '/admin',
    module: 'admin.routes.js',
    router: adminRoutes,
    endpoints: [
      'GET /api/admin/permissions',
      'GET /api/admin/analytics/overview',
      'GET /api/admin/analytics/export',
      'GET /api/admin/customers',
      'GET /api/admin/customers/:userId',
      'PATCH /api/admin/customers/:userId',
      'GET /api/admin/listings',
      'PATCH /api/admin/listings/:id/moderate',
      'PATCH /api/admin/listings/:id/feature',
      'GET /api/admin/sellers',
      'GET /api/admin/seller-applications',
      'GET /api/admin/sellers/:id',
      'PATCH /api/admin/sellers/:id/approve',
      'PATCH /api/admin/sellers/:id/reject',
      'PATCH /api/admin/sellers/:id/reactivate',
      'PATCH /api/admin/sellers/:userId/verify',
      'PATCH /api/admin/sellers/:userId/approval',
      'PATCH /api/admin/sellers/:userId/suspend',
      'GET /api/admin/sellers/:userId/kyc-document',
      'PATCH /api/admin/stores/:userId/featured',
      'GET /api/admin/categories',
      'POST /api/admin/categories',
      'PUT /api/admin/categories/:id',
      'DELETE /api/admin/categories/:id',
      'GET /api/admin/platform-config',
      'PUT /api/admin/platform-config',
      'GET /api/admin/finance',
      'GET /api/admin/orders',
      'GET /api/admin/deals',
      'GET /api/admin/activity',
      'PATCH /api/admin/payouts/:transactionId',
      'POST /api/admin/orders/:orderId/refund',
      'GET /api/admin/monitoring',
      'PATCH /api/admin/reviews/:id/moderate',
      'POST /api/admin/notifications/broadcast',
      'GET /api/admin/promotion-plans',
      'PUT /api/admin/promotion-plans/:planKey',
      'GET /api/admin/reports',
      'PATCH /api/admin/reports/:id',
      'PATCH /api/admin/disputes/:id',
      'GET /api/admin/conversations/flagged',
      'GET /api/admin/conversations/:id/messages',
      'GET /api/admin/marketing-oversight',
      'PATCH /api/admin/coupons/:id/toggle',
      'PATCH /api/admin/promotions/:id/status',
      'GET /api/admin/cms',
      'PUT /api/admin/cms/:slug',
      'GET /api/admin/system-settings',
      'PUT /api/admin/system-settings',
      'GET /api/admin/support-tickets',
      'GET /api/admin/support-tickets/:id',
      'POST /api/admin/support-tickets/:id/reply',
      'PATCH /api/admin/support-tickets/:id',
      'GET /api/admin/deliveries',
      'GET /api/admin/deliveries/analytics',
      'PATCH /api/admin/deliveries/:id/assign',
      'GET /api/admin/riders',
      'PATCH /api/admin/riders/:id/verify',
      'GET /api/admin/riders/:id/kyc-document',
      'GET /api/admin/delivery-config',
      'PUT /api/admin/delivery-config/vehicles/:type',
      'PUT /api/admin/delivery-config/pricing',
    ],
  },
  {
    prefix: '/offers',
    module: 'offer.routes.js',
    router: offerRoutes,
    endpoints: [
      'POST /api/offers',
      'GET /api/offers/seller',
      'GET /api/offers/buyer',
      'GET /api/offers/reservations/seller',
      'POST /api/offers/listings/:listingId/reserve',
      'PATCH /api/offers/reservations/:reservationId/release',
      'PATCH /api/offers/reservations/:reservationId/extend',
      'GET /api/offers/:id',
      'PATCH /api/offers/:id/accept',
      'PATCH /api/offers/:id/reject',
      'PATCH /api/offers/:id/counter',
      'PATCH /api/offers/:id/withdraw',
      'PATCH /api/offers/:id/cancel',
    ],
  },
  {
    prefix: '/leads',
    module: 'lead.routes.js',
    router: leadRoutes,
    endpoints: [
      'GET /api/leads/seller',
      'GET /api/leads/:leadId',
      'PATCH /api/leads/:leadId',
      'POST /api/leads/:leadId/notes',
      'GET /api/leads/export',
    ],
  },
  {
    prefix: '/store',
    module: 'store.routes.js',
    router: storeRoutes,
    endpoints: [
      'GET /api/store/:username',
      'POST /api/store/:username/follow',
      'POST /api/store/:username/contact',
      'POST /api/store/:username/report',
    ],
  },
  {
    prefix: '/marketing',
    module: 'marketing.routes.js',
    router: marketingRoutes,
    endpoints: [
      'GET /api/marketing/coupons',
      'POST /api/marketing/coupons',
      'PATCH /api/marketing/coupons/:id/toggle',
      'DELETE /api/marketing/coupons/:id',
      'POST /api/marketing/coupons/validate',
      'GET /api/marketing/campaigns',
      'POST /api/marketing/campaigns',
      'PATCH /api/marketing/listings/:listingId/seo',
    ],
  },
  {
    prefix: '/ai',
    module: 'ai.routes.js',
    router: aiRoutes,
    endpoints: [
      'GET /api/ai/status',
      'POST /api/ai/listing/create',
      'POST /api/ai/listing/price-advice',
      'POST /api/ai/listing/analyze-image',
      'POST /api/ai/seller/performance-advice',
      'POST /api/ai/chat/reply',
    ],
  },
  {
    prefix: '/saved-searches',
    module: 'savedSearch.routes.js',
    router: savedSearchRoutes,
    endpoints: [
      'GET /api/saved-searches',
      'POST /api/saved-searches',
      'PATCH /api/saved-searches/:id',
      'DELETE /api/saved-searches/:id',
    ],
  },
  {
    prefix: '/customer',
    module: 'customer.routes.js',
    router: customerRoutes,
    endpoints: [
      'GET /api/customer/seller-status',
      'GET /api/customer/wishlist',
      'GET /api/customer/activity',
      'GET /api/customer/blocked-users',
      'POST /api/customer/avatar',
      'POST /api/customer/addresses',
      'PATCH /api/customer/addresses/:addressId',
      'DELETE /api/customer/addresses/:addressId',
      'GET /api/customer/price-alerts',
      'POST /api/customer/price-alerts',
      'PATCH /api/customer/price-alerts/:alertId',
      'DELETE /api/customer/price-alerts/:alertId',
      'PUT /api/customer/preferences',
      'POST /api/customer/block/:targetUserId',
      'DELETE /api/customer/block/:targetUserId',
      'GET /api/customer/data-export',
      'POST /api/customer/delete-request',
      'GET /api/customer/reports',
      'POST /api/customer/reports',
      'GET /api/customer/disputes',
      'POST /api/customer/disputes',
      'GET /api/customer/disputes/:id',
      'POST /api/customer/disputes/:id/reply',
    ],
  },
  {
    prefix: '/public',
    module: 'public.routes.js',
    router: publicRoutes,
    endpoints: [
      'GET /api/public/settings',
      'GET /api/public/cms',
      'GET /api/public/cms/:slug',
      'GET /api/public/sitemap.xml',
      'POST /api/public/subscribe',
    ],
  },
  {
    name: 'Delivery Booking, Dispatch & Rider Panel',
    prefix: '/delivery',
    router: deliveryRoutes,
    endpoints: [
      'GET /api/delivery/vehicles',
      'POST /api/delivery/rider/apply',
      'POST /api/delivery/rider/application-status',
      'POST /api/delivery/quote',
      'POST /api/delivery/book',
      'GET /api/delivery/my-bookings',
      'GET /api/delivery/seller/orders',
      'GET /api/delivery/rider/profile',
      'GET /api/delivery/rider/requests',
      'POST /api/delivery/rider/register',
      'PATCH /api/delivery/rider/availability',
      'GET /api/delivery/:id',
      'POST /api/delivery/:id/payment/initiate',
      'POST /api/delivery/:id/payment/verify',
      'POST /api/delivery/:id/payment/fail',
      'POST /api/delivery/:id/cancel',
      'POST /api/delivery/:id/accept',
      'POST /api/delivery/:id/reject',
      'POST /api/delivery/:id/reached-pickup',
      'POST /api/delivery/:id/pickup',
      'POST /api/delivery/:id/transit',
      'POST /api/delivery/:id/location',
      'POST /api/delivery/:id/verify-otp',
      'POST /api/delivery/:id/fail',
    ],
  },
]);

function deriveRouterEndpoints(prefix, router) {
  return (router.stack || [])
    .filter((layer) => layer.route)
    .map((layer) => {
      const method = Object.keys(layer.route.methods)[0].toUpperCase();
      const routePath = layer.route.path === '/' ? '' : layer.route.path;
      return `${method} /api${prefix}${routePath}`;
    });
}

// Keep the public catalog synchronized with the actual Express routers instead of
// maintaining a second, manually updated endpoint list.
export const SWAYYSL_BACKEND_API_CATALOG = Object.freeze(
  SWAYYSL_BACKEND_API_CATALOG_ENTRIES.map((entry) => ({
    ...entry,
    endpoints: entry.router
      ? deriveRouterEndpoints(entry.prefix, entry.router)
      : entry.endpoints,
  }))
);


// @desc    Mount all SWAYYSL backend feature routers, health probe, cache metrics, and endpoint catalog
// @layer   API Registry
// @access  Public / Mixed
// Ye function allProjectApis module ke 'mountAllProjectApis' operation se related hai — central router par saare module sub-routers aur telemetry endpoints register karta hai.
export function mountAllProjectApis(targetRouter = Router()) {

  // @desc    API root status endpoint
  // @route   GET /api/
  // @access  Public
  // Ye route backend service ka welcome status aur health/catalog links return karta hai.
  targetRouter.get('/', (_req, res) => {
    res.status(200).json({
      success: true,
      service: 'swayysl-backend',
      message: 'SwayYSL API is running',
      health: '/api/health',
      catalog: '/api/catalog',
    });
  });

  // @desc    Liveness health probe for API router
  // @route   GET /api/health
  // @access  Public
  // Ye route monitoring aur deployment probes ke liye service uptime timestamp return karta hai.
  targetRouter.get('/health', (_req, res) => {
    res.status(200).json({
      success: true,
      service: 'swayysl-backend',
      status: 'ok',
      timestamp: new Date().toISOString(),
    });
  });

  // @desc    Inspect in-memory fast public cache hit/miss telemetry
  // @route   GET /api/cache-stats
  // @access  Public
  // Ye route RAM fast-cache performance aur key count metrics debug karne ke liye deta hai.
  targetRouter.get('/cache-stats', (_req, res) => {
    res.status(200).json({
      success: true,
      cache: getFastCacheStats(),
    });
  });

  // @desc    Return catalog of all registered API modules and endpoint paths
  // @route   GET /api/catalog
  // @access  Public
  // Ye route backend ke saare mounted modules aur unke endpoint paths ki structured directory list return karta hai.
  targetRouter.get('/catalog', (_req, res) => {
    res.status(200).json({
      success: true,
      totalModules: SWAYYSL_BACKEND_API_CATALOG.length,
      totalEndpoints: SWAYYSL_BACKEND_API_CATALOG.reduce(
        (acc, item) => acc + item.endpoints.length,
        0
      ),
      modules: SWAYYSL_BACKEND_API_CATALOG.map(({ prefix, module, endpoints }) => ({
        prefix: `/api${prefix}`,
        module,
        endpoints,
      })),
    });
  });

  // Mount all project modules
  for (const entry of SWAYYSL_BACKEND_API_CATALOG) {
    if (entry.router) {
      targetRouter.use(entry.prefix, entry.router);
    }
  }

  return targetRouter;
}
