import { Suspense, lazy, useEffect, type ComponentType } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { CompareProvider } from './context/CompareContext';
import { WishlistProvider } from './context/WishlistContext';
import {
  CustomerRoute,
  ProtectedRoute,
  SellerRoute,
} from './components/common/ProtectedRoute';
import { PageRouteSkeleton } from './components/common/SkeletonLoader';
import { PublicLayout } from './layouts/PublicLayout';
import { routeLoaders, scheduleIdlePrefetch } from './utils/routeLoaders';
import { importWithChunkRecovery } from './utils/chunkRecovery';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function lazyRoute<T extends ComponentType<any>>(loader: () => Promise<{ default: T }>) {
  return lazy(() => importWithChunkRecovery(loader));
}

const CustomerLayout = lazyRoute(routeLoaders.customerLayout);
const SellerLayout = lazyRoute(routeLoaders.sellerLayout);
const RiderLayout = lazyRoute(routeLoaders.riderLayout);
const AdminLayout = lazyRoute(routeLoaders.adminLayout);
const SuperAdminLayout = lazyRoute(routeLoaders.superAdminLayout);

const HomePage = lazyRoute(routeLoaders.home);
const ListingDetailPage = lazyRoute(routeLoaders.listingDetail);
const PublicSellerStorePage = lazyRoute(routeLoaders.publicSellerStore);
const ComparePage = lazyRoute(routeLoaders.compare);
const SavedSearchesPage = lazyRoute(routeLoaders.savedSearches);
const SafetyCenterPage = lazyRoute(routeLoaders.safety);
const HelpCenterPage = lazyRoute(routeLoaders.help);
const LoginPage = lazyRoute(routeLoaders.login);
const RegisterPage = lazyRoute(routeLoaders.register);
const ForgotPasswordPage = lazyRoute(routeLoaders.forgotPassword);
const ResetPasswordPage = lazyRoute(routeLoaders.resetPassword);
const ProfilePage = lazyRoute(routeLoaders.profile);
const VoiceAssistantPage = lazyRoute(routeLoaders.voiceAssistant);
const SellHubPage = lazyRoute(routeLoaders.sellHub);
const SellPlansPage = lazyRoute(routeLoaders.sellPlans);
const SellHelpPage = lazyRoute(routeLoaders.sellHelp);

const CustomerDashboardPage = lazyRoute(routeLoaders.customerDashboard);
const CustomerWishlistPage = lazyRoute(routeLoaders.customerWishlist);
const CustomerSavedSearchesPage = lazyRoute(routeLoaders.customerSavedSearches);
const CustomerPriceAlertsPage = lazyRoute(routeLoaders.customerPriceAlerts);
const CustomerRecentlyViewedPage = lazyRoute(routeLoaders.customerRecentlyViewed);
const CustomerMessagesPage = lazyRoute(routeLoaders.customerMessages);
const DealsPage = lazyRoute(routeLoaders.deals);
const CustomerOrdersPage = lazyRoute(routeLoaders.customerOrders);
const CustomerDeliveryPage = lazyRoute(routeLoaders.customerDelivery);
const CustomerOffersPage = lazyRoute(routeLoaders.customerOffers);
const CustomerNotificationsPage = lazyRoute(routeLoaders.customerNotifications);
const CustomerDisputesPage = lazyRoute(routeLoaders.customerDisputes);
const CustomerReviewsPage = lazyRoute(routeLoaders.customerReviews);
const CustomerAddressesPage = lazyRoute(routeLoaders.customerAddresses);
const CustomerSettingsPage = lazyRoute(routeLoaders.customerSettings);

const SellerLoginPage = lazyRoute(routeLoaders.sellerLogin);
const SellerRegisterPage = lazyRoute(routeLoaders.sellerRegister);
const BecomeSellerPage = lazyRoute(routeLoaders.becomeSeller);
const SellerForgotPasswordPage = lazyRoute(routeLoaders.sellerForgotPassword);
const SellerResetPasswordPage = lazyRoute(routeLoaders.sellerResetPassword);
const AcceptStaffInvitePage = lazyRoute(routeLoaders.acceptStaffInvite);
const SellerDashboardPage = lazyRoute(routeLoaders.sellerDashboard);
const PostAdPage = lazyRoute(routeLoaders.postAd);
const MyListingsPage = lazyRoute(routeLoaders.myListings);
const SellerOffersPage = lazyRoute(routeLoaders.sellerOffers);
const SellerLeadsPage = lazyRoute(routeLoaders.sellerLeads);
const SellerMessagesPage = lazyRoute(routeLoaders.sellerMessages);
const SellerOrdersPage = lazyRoute(routeLoaders.sellerOrders);
const SellerDeliveriesPage = lazyRoute(routeLoaders.sellerDeliveries);
const SellerPaymentsPage = lazyRoute(routeLoaders.sellerPayments);
const RiderDashboardPage = lazyRoute(routeLoaders.riderDashboard);
const RiderLoginPage = lazyRoute(routeLoaders.riderLogin);
const RiderRegisterPage = lazyRoute(routeLoaders.riderRegister);
const PromoteListingsPage = lazyRoute(routeLoaders.promoteListings);
const SellerMarketingPage = lazyRoute(routeLoaders.sellerMarketing);
const SellerStoreSettingsPage = lazyRoute(routeLoaders.sellerStoreSettings);
const SellerReviewsPage = lazyRoute(routeLoaders.sellerReviews);
const SellerAiAssistantPage = lazyRoute(routeLoaders.sellerAiAssistant);
const SellerTeamPage = lazyRoute(routeLoaders.sellerTeam);
const SellerAnalyticsPage = lazyRoute(routeLoaders.sellerAnalytics);
const SellerNotificationsPage = lazyRoute(routeLoaders.sellerNotifications);
const SellerProfilePage = lazyRoute(routeLoaders.sellerProfile);
const SellerSettingsPage = lazyRoute(routeLoaders.sellerSettings);
const SellerSupportPage = lazyRoute(routeLoaders.sellerSupport);

const AdminDashboardPage = lazyRoute(routeLoaders.adminDashboard);
const AdminSellerDetailsPage = lazyRoute(routeLoaders.adminSellerDetails);
const AdminLoginPage = lazyRoute(routeLoaders.adminLogin);
const SuperAdminDashboardPage = lazyRoute(routeLoaders.superAdminDashboard);

function PageLoader() {
  return <PageRouteSkeleton />;
}

function ScrollToTop() {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    if (!hash) {
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    }
  }, [pathname, hash]);
  return null;
}

export function App() {
  useEffect(() => scheduleIdlePrefetch(), []);

  return (
    <ThemeProvider>
      <AuthProvider>
        <CompareProvider>
          <BrowserRouter>
            <WishlistProvider>
              <ScrollToTop />
              <Suspense fallback={<PageLoader />}>
              <Routes>
                <Route element={<PublicLayout />}>
                  <Route path="/" element={<HomePage />} />
                  <Route path="/listings/:id" element={<ListingDetailPage />} />
                  <Route path="/seller/:username" element={<PublicSellerStorePage />} />
                  <Route path="/compare" element={<ComparePage />} />
                  <Route path="/saved-searches" element={<SavedSearchesPage />} />
                  <Route path="/safety" element={<SafetyCenterPage />} />
                  <Route path="/help" element={<HelpCenterPage />} />
                  <Route path="/login" element={<LoginPage />} />
                  <Route path="/register" element={<RegisterPage />} />
                  <Route path="/forgot-password" element={<ForgotPasswordPage />} />
                  <Route path="/reset-password" element={<ResetPasswordPage />} />
                  <Route path="/voice-assistant" element={<VoiceAssistantPage />} />
                  <Route path="/sell" element={<SellHubPage />} />
                  <Route path="/sell/plans" element={<SellPlansPage />} />
                  <Route path="/sell/help" element={<SellHelpPage />} />

                  <Route element={<ProtectedRoute allowedRoles={['BUYER', 'SELLER', 'ADMIN', 'SUPER_ADMIN']} />}>
                    <Route path="/profile" element={<ProfilePage />} />
                  </Route>
                </Route>

                {/* Protected Premium Customer Hub Routes */}
                  <Route element={<CustomerRoute />}>
                    <Route path="/buyer" element={<CustomerLayout />}>
                      <Route index element={<CustomerDashboardPage />} />
                      <Route path="wishlist" element={<CustomerWishlistPage />} />
                      <Route path="saved-searches" element={<CustomerSavedSearchesPage />} />
                      <Route path="price-alerts" element={<CustomerPriceAlertsPage />} />
                      <Route path="recently-viewed" element={<CustomerRecentlyViewedPage />} />
                      <Route path="messages" element={<CustomerMessagesPage mode="all" />} />
                      <Route path="seller-chats" element={<CustomerMessagesPage mode="seller-chats" />} />
                      <Route path="orders" element={<CustomerOrdersPage view="orders" />} />
                      <Route path="delivery" element={<CustomerDeliveryPage />} />
                      <Route path="invoices" element={<CustomerOrdersPage view="invoices" />} />
                      <Route path="offers" element={<CustomerOffersPage />} />
                      <Route path="deals" element={<DealsPage mode="buyer" />} />
                      <Route path="notifications" element={<CustomerNotificationsPage />} />
                      <Route path="disputes" element={<CustomerDisputesPage />} />
                      <Route path="reviews" element={<CustomerReviewsPage />} />
                      <Route path="addresses" element={<CustomerAddressesPage />} />
                      <Route path="settings" element={<CustomerSettingsPage />} />
                      <Route path="become-seller" element={<BecomeSellerPage />} />
                    </Route>
                  </Route>

                  <Route element={<ProtectedRoute allowedRoles={['BUYER', 'SELLER', 'ADMIN', 'SUPER_ADMIN']} />}>
                    <Route path="/become-seller" element={<BecomeSellerPage />} />
                  </Route>

                  {/* Dedicated Seller Auth Routes */}
                  <Route path="/seller/login" element={<SellerLoginPage />} />
                  <Route path="/seller/register" element={<SellerRegisterPage />} />
                  <Route path="/seller/forgot-password" element={<SellerForgotPasswordPage />} />
                  <Route path="/seller/reset-password" element={<SellerResetPasswordPage />} />
                  <Route path="/seller/accept-invite" element={<AcceptStaffInvitePage />} />

                {/* Protected Seller Panel Routes (Requires SELLER role AND APPROVED sellerStatus) */}
                  <Route element={<SellerRoute />}>
                  <Route path="/seller" element={<SellerLayout />}>
                    <Route index element={<SellerDashboardPage />} />
                    <Route path="post-ad" element={<PostAdPage />} />
                    <Route path="edit-ad/:id" element={<PostAdPage />} />
                    <Route path="listings" element={<MyListingsPage />} />
                    <Route path="offers" element={<SellerOffersPage />} />
                    <Route path="deals" element={<DealsPage mode="seller" />} />
                    <Route path="leads" element={<SellerLeadsPage />} />
                    <Route path="messages" element={<SellerMessagesPage />} />
                    <Route path="orders" element={<SellerOrdersPage />} />
                    <Route path="deliveries" element={<SellerDeliveriesPage />} />
                    <Route path="payments" element={<SellerPaymentsPage />} />
                    <Route path="promotions" element={<PromoteListingsPage />} />
                    <Route path="marketing" element={<SellerMarketingPage />} />
                    <Route path="store" element={<SellerStoreSettingsPage />} />
                    <Route path="reviews" element={<SellerReviewsPage />} />
                    <Route path="ai-assistant" element={<SellerAiAssistantPage />} />
                    <Route path="team" element={<SellerTeamPage />} />
                    <Route path="analytics" element={<SellerAnalyticsPage />} />
                    <Route path="notifications" element={<SellerNotificationsPage />} />
                    <Route path="profile" element={<SellerProfilePage />} />
                    <Route path="settings" element={<SellerSettingsPage />} />
                    <Route path="support" element={<SellerSupportPage />} />
                  </Route>
                </Route>

                {/* Dedicated Delivery Partner Auth & Onboarding */}
                <Route path="/rider/login" element={<RiderLoginPage />} />
                <Route path="/rider/register" element={<RiderRegisterPage />} />

                {/* Delivery Partner / Rider Portal (Unlocks ONLY after Admin Approval + RIDER role) */}
                <Route element={<ProtectedRoute allowedRoles={['RIDER']} requireApprovedRider />}>
                  <Route path="/rider" element={<RiderLayout />}>
                    <Route index element={<RiderDashboardPage />} />
                    <Route path="vehicle" element={<RiderRegisterPage />} />
                  </Route>
                </Route>

                <Route path="/admin/login" element={<AdminLoginPage panelMode="admin" />} />
                <Route path="/super-admin/login" element={<AdminLoginPage panelMode="super-admin" />} />

                <Route element={<ProtectedRoute allowedRoles={['ADMIN', 'SUPER_ADMIN']} />}>
                  <Route element={<AdminLayout />}>
                    <Route path="/admin" element={<AdminDashboardPage />} />
                    <Route path="/admin/sellers/:id" element={<AdminSellerDetailsPage />} />
                  </Route>
                </Route>

                <Route element={<ProtectedRoute allowedRoles={['SUPER_ADMIN']} />}>
                  <Route element={<SuperAdminLayout />}>
                    <Route path="/super-admin" element={<SuperAdminDashboardPage />} />
                  </Route>
                </Route>

                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
              </Suspense>
            </WishlistProvider>
          </BrowserRouter>
        </CompareProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}

export default App;
