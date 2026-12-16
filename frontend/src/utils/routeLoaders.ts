// Shared lazy chunk loaders so React.lazy routes and hover/idle prefetching reuse the exact same modules.

export const routeLoaders = {
  // Layouts
  customerLayout: () => import('../layouts/CustomerLayout').then((m) => ({ default: m.CustomerLayout })),
  sellerLayout: () => import('../layouts/SellerLayout').then((m) => ({ default: m.SellerLayout })),
  riderLayout: () => import('../layouts/RiderLayout').then((m) => ({ default: m.RiderLayout })),
  adminLayout: () => import('../layouts/AdminLayout').then((m) => ({ default: m.AdminLayout })),
  superAdminLayout: () =>
    import('../layouts/SuperAdminLayout').then((m) => ({ default: m.SuperAdminLayout })),

  // Public pages
  home: () => import('../panels/public/HomePage').then((m) => ({ default: m.HomePage })),
  listingDetail: () =>
    import('../panels/public/ListingDetailPage').then((m) => ({ default: m.ListingDetailPage })),
  publicSellerStore: () =>
    import('../panels/public/PublicSellerStorePage').then((m) => ({
      default: m.PublicSellerStorePage,
    })),
  compare: () => import('../panels/public/ComparePage').then((m) => ({ default: m.ComparePage })),
  savedSearches: () =>
    import('../panels/public/SavedSearchesPage').then((m) => ({ default: m.SavedSearchesPage })),
  safety: () =>
    import('../panels/public/SafetyCenterPage').then((m) => ({ default: m.SafetyCenterPage })),
  help: () => import('../panels/public/HelpCenterPage').then((m) => ({ default: m.HelpCenterPage })),
  login: () => import('../panels/public/LoginPage').then((m) => ({ default: m.LoginPage })),
  register: () => import('../panels/public/RegisterPage').then((m) => ({ default: m.RegisterPage })),
  forgotPassword: () =>
    import('../panels/public/ForgotPasswordPage').then((m) => ({ default: m.ForgotPasswordPage })),
  resetPassword: () =>
    import('../panels/public/ResetPasswordPage').then((m) => ({ default: m.ResetPasswordPage })),
  profile: () => import('../panels/public/ProfilePage').then((m) => ({ default: m.ProfilePage })),
  voiceAssistant: () =>
    import('../panels/public/VoiceAssistantPage').then((m) => ({ default: m.VoiceAssistantPage })),
  sellHub: () =>
    import('../panels/public/SellShowcasePages').then((m) => ({ default: m.SellHubPage })),
  sellPlans: () =>
    import('../panels/public/SellShowcasePages').then((m) => ({ default: m.SellPlansPage })),
  sellHelp: () =>
    import('../panels/public/SellShowcasePages').then((m) => ({ default: m.SellHelpPage })),

  // Customer / Buyer Hub pages
  customerDashboard: () =>
    import('../panels/customer/CustomerDashboardPage').then((m) => ({
      default: m.CustomerDashboardPage,
    })),
  customerWishlist: () =>
    import('../panels/customer/CustomerWishlistPage').then((m) => ({
      default: m.CustomerWishlistPage,
    })),
  customerSavedSearches: () =>
    import('../panels/customer/CustomerSavedSearchesPage').then((m) => ({
      default: m.CustomerSavedSearchesPage,
    })),
  customerPriceAlerts: () =>
    import('../panels/customer/CustomerPriceAlertsPage').then((m) => ({
      default: m.CustomerPriceAlertsPage,
    })),
  customerRecentlyViewed: () =>
    import('../panels/customer/CustomerRecentlyViewedPage').then((m) => ({
      default: m.CustomerRecentlyViewedPage,
    })),
  customerMessages: () =>
    import('../panels/customer/CustomerMessagesPage').then((m) => ({
      default: m.CustomerMessagesPage,
    })),
  deals: () => import('../panels/common/DealsPage').then((m) => ({ default: m.DealsPage })),
  customerOrders: () =>
    import('../panels/customer/CustomerOrdersPage').then((m) => ({
      default: m.CustomerOrdersPage,
    })),
  customerDelivery: () =>
    import('../panels/customer/CustomerDeliveryPage').then((m) => ({
      default: m.CustomerDeliveryPage,
    })),
  customerOffers: () =>
    import('../panels/customer/CustomerOffersPage').then((m) => ({
      default: m.CustomerOffersPage,
    })),
  customerNotifications: () =>
    import('../panels/customer/CustomerNotificationsPage').then((m) => ({
      default: m.CustomerNotificationsPage,
    })),
  customerDisputes: () =>
    import('../panels/customer/CustomerDisputesPage').then((m) => ({
      default: m.CustomerDisputesPage,
    })),
  customerReviews: () =>
    import('../panels/customer/CustomerReviewsPage').then((m) => ({
      default: m.CustomerReviewsPage,
    })),
  customerAddresses: () =>
    import('../panels/customer/CustomerAddressesPage').then((m) => ({
      default: m.CustomerAddressesPage,
    })),
  customerSettings: () =>
    import('../panels/customer/CustomerSettingsPage').then((m) => ({
      default: m.CustomerSettingsPage,
    })),

  // Seller Studio pages
  sellerLogin: () =>
    import('../panels/seller/SellerLoginPage').then((m) => ({ default: m.SellerLoginPage })),
  sellerRegister: () =>
    import('../panels/seller/SellerRegisterPage').then((m) => ({ default: m.SellerRegisterPage })),
  becomeSeller: () =>
    import('../panels/seller/BecomeSellerPage').then((m) => ({ default: m.BecomeSellerPage })),
  sellerForgotPassword: () =>
    import('../panels/seller/SellerForgotPasswordPage').then((m) => ({
      default: m.SellerForgotPasswordPage,
    })),
  sellerResetPassword: () =>
    import('../panels/seller/SellerResetPasswordPage').then((m) => ({
      default: m.SellerResetPasswordPage,
    })),
  acceptStaffInvite: () =>
    import('../panels/seller/AcceptStaffInvitePage').then((m) => ({
      default: m.AcceptStaffInvitePage,
    })),
  sellerDashboard: () =>
    import('../panels/seller/SellerDashboardPage').then((m) => ({
      default: m.SellerDashboardPage,
    })),
  postAd: () => import('../panels/seller/PostAdPage').then((m) => ({ default: m.PostAdPage })),
  myListings: () =>
    import('../panels/seller/MyListingsPage').then((m) => ({ default: m.MyListingsPage })),
  sellerOffers: () =>
    import('../panels/seller/SellerOffersPage').then((m) => ({ default: m.SellerOffersPage })),
  sellerLeads: () =>
    import('../panels/seller/SellerLeadsPage').then((m) => ({ default: m.SellerLeadsPage })),
  sellerMessages: () =>
    import('../panels/seller/SellerMessagesPage').then((m) => ({ default: m.SellerMessagesPage })),
  sellerOrders: () =>
    import('../panels/seller/SellerOrdersPage').then((m) => ({ default: m.SellerOrdersPage })),
  sellerDeliveries: () =>
    import('../panels/seller/SellerDeliveriesPage').then((m) => ({
      default: m.SellerDeliveriesPage,
    })),
  sellerPayments: () =>
    import('../panels/seller/SellerPaymentsPage').then((m) => ({ default: m.SellerPaymentsPage })),
  promoteListings: () =>
    import('../panels/seller/PromoteListingsPage').then((m) => ({
      default: m.PromoteListingsPage,
    })),
  sellerMarketing: () =>
    import('../panels/seller/SellerMarketingPage').then((m) => ({
      default: m.SellerMarketingPage,
    })),
  sellerStoreSettings: () =>
    import('../panels/seller/SellerStoreSettingsPage').then((m) => ({
      default: m.SellerStoreSettingsPage,
    })),
  sellerReviews: () =>
    import('../panels/seller/SellerReviewsPage').then((m) => ({ default: m.SellerReviewsPage })),
  sellerAiAssistant: () =>
    import('../panels/seller/SellerAiAssistantPage').then((m) => ({
      default: m.SellerAiAssistantPage,
    })),
  sellerTeam: () =>
    import('../panels/seller/SellerTeamPage').then((m) => ({ default: m.SellerTeamPage })),
  sellerAnalytics: () =>
    import('../panels/seller/SellerAnalyticsPage').then((m) => ({
      default: m.SellerAnalyticsPage,
    })),
  sellerNotifications: () =>
    import('../panels/seller/SellerNotificationsPage').then((m) => ({
      default: m.SellerNotificationsPage,
    })),
  sellerProfile: () =>
    import('../panels/seller/SellerProfilePage').then((m) => ({ default: m.SellerProfilePage })),
  sellerSettings: () =>
    import('../panels/seller/SellerSettingsPage').then((m) => ({ default: m.SellerSettingsPage })),
  sellerSupport: () =>
    import('../panels/seller/SellerSupportPage').then((m) => ({ default: m.SellerSupportPage })),

  // Rider / Admin / Super Admin
  riderDashboard: () =>
    import('../panels/rider/RiderDashboardPage').then((m) => ({ default: m.RiderDashboardPage })),
  riderLogin: () =>
    import('../panels/rider/RiderLoginPage').then((m) => ({ default: m.RiderLoginPage })),
  riderRegister: () =>
    import('../panels/rider/RiderRegisterPage').then((m) => ({ default: m.RiderRegisterPage })),
  adminDashboard: () =>
    import('../panels/admin/AdminDashboardPage').then((m) => ({ default: m.AdminDashboardPage })),
  adminSellerDetails: () =>
    import('../panels/admin/AdminSellerDetailsPage').then((m) => ({
      default: m.AdminSellerDetailsPage,
    })),
  adminLogin: () =>
    import('../panels/admin/AdminLoginPage').then((m) => ({ default: m.AdminLoginPage })),
  superAdminDashboard: () =>
    import('../panels/super-admin/SuperAdminDashboardPage').then((m) => ({
      default: m.SuperAdminDashboardPage,
    })),
};

const prefetchedKeys = new Set<string>();

const EXACT_PATH_TO_KEY: Record<string, Array<keyof typeof routeLoaders>> = {
  '/': ['home'],
  '/compare': ['compare'],
  '/saved-searches': ['savedSearches'],
  '/safety': ['safety'],
  '/help': ['help'],
  '/login': ['login'],
  '/register': ['register'],
  '/forgot-password': ['forgotPassword'],
  '/reset-password': ['resetPassword'],
  '/profile': ['profile'],
  '/voice-assistant': ['voiceAssistant'],
  '/sell': ['sellHub'],
  '/sell/plans': ['sellPlans'],
  '/sell/help': ['sellHelp'],
  '/become-seller': ['becomeSeller'],
  '/buyer': ['customerLayout', 'customerDashboard'],
  '/buyer/wishlist': ['customerLayout', 'customerWishlist'],
  '/buyer/saved-searches': ['customerLayout', 'customerSavedSearches'],
  '/buyer/price-alerts': ['customerLayout', 'customerPriceAlerts'],
  '/buyer/recently-viewed': ['customerLayout', 'customerRecentlyViewed'],
  '/buyer/messages': ['customerLayout', 'customerMessages'],
  '/buyer/seller-chats': ['customerLayout', 'customerMessages'],
  '/buyer/orders': ['customerLayout', 'customerOrders'],
  '/buyer/delivery': ['customerLayout', 'customerDelivery'],
  '/buyer/invoices': ['customerLayout', 'customerOrders'],
  '/buyer/offers': ['customerLayout', 'customerOffers'],
  '/buyer/deals': ['customerLayout', 'deals'],
  '/buyer/notifications': ['customerLayout', 'customerNotifications'],
  '/buyer/disputes': ['customerLayout', 'customerDisputes'],
  '/buyer/reviews': ['customerLayout', 'customerReviews'],
  '/buyer/addresses': ['customerLayout', 'customerAddresses'],
  '/buyer/settings': ['customerLayout', 'customerSettings'],
  '/buyer/become-seller': ['customerLayout', 'becomeSeller'],
  '/seller/login': ['sellerLogin'],
  '/seller/register': ['sellerRegister'],
  '/seller/forgot-password': ['sellerForgotPassword'],
  '/seller/reset-password': ['sellerResetPassword'],
  '/seller/accept-invite': ['acceptStaffInvite'],
  '/seller': ['sellerLayout', 'sellerDashboard'],
  '/seller/post-ad': ['sellerLayout', 'postAd'],
  '/seller/listings': ['sellerLayout', 'myListings'],
  '/seller/offers': ['sellerLayout', 'sellerOffers'],
  '/seller/deals': ['sellerLayout', 'deals'],
  '/seller/leads': ['sellerLayout', 'sellerLeads'],
  '/seller/messages': ['sellerLayout', 'sellerMessages'],
  '/seller/orders': ['sellerLayout', 'sellerOrders'],
  '/seller/deliveries': ['sellerLayout', 'sellerDeliveries'],
  '/seller/payments': ['sellerLayout', 'sellerPayments'],
  '/seller/promotions': ['sellerLayout', 'promoteListings'],
  '/seller/marketing': ['sellerLayout', 'sellerMarketing'],
  '/seller/store': ['sellerLayout', 'sellerStoreSettings'],
  '/seller/reviews': ['sellerLayout', 'sellerReviews'],
  '/seller/ai-assistant': ['sellerLayout', 'sellerAiAssistant'],
  '/seller/team': ['sellerLayout', 'sellerTeam'],
  '/seller/analytics': ['sellerLayout', 'sellerAnalytics'],
  '/seller/notifications': ['sellerLayout', 'sellerNotifications'],
  '/seller/profile': ['sellerLayout', 'sellerProfile'],
  '/seller/settings': ['sellerLayout', 'sellerSettings'],
  '/seller/support': ['sellerLayout', 'sellerSupport'],
  '/rider/login': ['riderLogin'],
  '/rider/register': ['riderRegister'],
  '/rider': ['riderLayout', 'riderDashboard'],
  '/rider/vehicle': ['riderLayout', 'riderRegister'],
  '/admin/login': ['adminLogin'],
  '/super-admin/login': ['adminLogin'],
  '/admin': ['adminLayout', 'adminDashboard'],
  '/super-admin': ['superAdminLayout', 'superAdminDashboard'],
};

function resolvePrefetchKeys(pathOrUrl: string): Array<keyof typeof routeLoaders> {
  const clean = pathOrUrl.split(/[?#]/)[0] || '/';
  if (EXACT_PATH_TO_KEY[clean]) return EXACT_PATH_TO_KEY[clean];
  if (clean.startsWith('/listings/')) return ['listingDetail'];
  if (clean.startsWith('/seller/edit-ad/')) return ['sellerLayout', 'postAd'];
  if (clean.startsWith('/admin/sellers/')) return ['adminLayout', 'adminSellerDetails'];
  if (clean.startsWith('/seller/') && !EXACT_PATH_TO_KEY[clean]) return ['publicSellerStore'];
  return [];
}

export function prefetchRoute(pathOrUrl: string): void {
  const keys = resolvePrefetchKeys(pathOrUrl);
  for (const key of keys) {
    if (prefetchedKeys.has(key)) continue;
    prefetchedKeys.add(key);
    void routeLoaders[key]().catch(() => {
      prefetchedKeys.delete(key);
    });
  }
}

export function scheduleIdlePrefetch(): () => void {
  if (typeof window === 'undefined') return () => {};
  const conn = (navigator as unknown as { connection?: { saveData?: boolean; effectiveType?: string } })
    .connection;
  if (conn?.saveData || conn?.effectiveType === '2g' || conn?.effectiveType === 'slow-2g') {
    return () => {};
  }

  const topPaths = [
    '/listings/preview',
    '/saved-searches',
    '/buyer/messages',
    '/buyer/deals',
    '/buyer',
    '/buyer/orders',
    '/buyer/delivery',
    '/login',
    '/register',
    '/seller',
    '/voice-assistant',
    '/compare',
  ];

  const runPrefetch = () => {
    topPaths.forEach((p, idx) => {
      window.setTimeout(() => prefetchRoute(p), idx * 140);
    });
  };

  const win = window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    cancelIdleCallback?: (id: number) => void;
  };

  if (typeof win.requestIdleCallback === 'function') {
    const idleId = win.requestIdleCallback(runPrefetch, { timeout: 2500 });
    return () => {
      win.cancelIdleCallback?.(idleId);
    };
  }

  const timer = window.setTimeout(runPrefetch, 1200);
  return () => window.clearTimeout(timer);
}
