import { Suspense, lazy, useEffect } from 'react';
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

const CustomerLayout = lazy(routeLoaders.customerLayout);
const SellerLayout = lazy(routeLoaders.sellerLayout);
const RiderLayout = lazy(routeLoaders.riderLayout);
const AdminLayout = lazy(routeLoaders.adminLayout);
const SuperAdminLayout = lazy(routeLoaders.superAdminLayout);

const HomePage = lazy(routeLoaders.home);
const ListingDetailPage = lazy(routeLoaders.listingDetail);
const PublicSellerStorePage = lazy(routeLoaders.publicSellerStore);
const ComparePage = lazy(routeLoaders.compare);
const SavedSearchesPage = lazy(routeLoaders.savedSearches);
const SafetyCenterPage = lazy(routeLoaders.safety);
const HelpCenterPage = lazy(routeLoaders.help);
const LoginPage = lazy(routeLoaders.login);
const RegisterPage = lazy(routeLoaders.register);
const ForgotPasswordPage = lazy(routeLoaders.forgotPassword);
const ResetPasswordPage = lazy(routeLoaders.resetPassword);
const ProfilePage = lazy(routeLoaders.profile);
const VoiceAssistantPage = lazy(routeLoaders.voiceAssistant);
const SellHubPage = lazy(routeLoaders.sellHub);
const SellPlansPage = lazy(routeLoaders.sellPlans);
const SellHelpPage = lazy(routeLoaders.sellHelp);

const CustomerDashboardPage = lazy(routeLoaders.customerDashboard);
const CustomerWishlistPage = lazy(routeLoaders.customerWishlist);
const CustomerSavedSearchesPage = lazy(routeLoaders.customerSavedSearches);
const CustomerPriceAlertsPage = lazy(routeLoaders.customerPriceAlerts);
const CustomerRecentlyViewedPage = lazy(routeLoaders.customerRecentlyViewed);
const CustomerMessagesPage = lazy(routeLoaders.customerMessages);
const DealsPage = lazy(routeLoaders.deals);
const CustomerOrdersPage = lazy(routeLoaders.customerOrders);
const CustomerDeliveryPage = lazy(routeLoaders.customerDelivery);
const CustomerOffersPage = lazy(routeLoaders.customerOffers);
const CustomerNotificationsPage = lazy(routeLoaders.customerNotifications);
const CustomerDisputesPage = lazy(routeLoaders.customerDisputes);
const CustomerReviewsPage = lazy(routeLoaders.customerReviews);
const CustomerAddressesPage = lazy(routeLoaders.customerAddresses);
const CustomerSettingsPage = lazy(routeLoaders.customerSettings);

const SellerLoginPage = lazy(routeLoaders.sellerLogin);
const SellerRegisterPage = lazy(routeLoaders.sellerRegister);
const BecomeSellerPage = lazy(routeLoaders.becomeSeller);
const SellerForgotPasswordPage = lazy(routeLoaders.sellerForgotPassword);
const SellerResetPasswordPage = lazy(routeLoaders.sellerResetPassword);
const AcceptStaffInvitePage = lazy(routeLoaders.acceptStaffInvite);
const SellerDashboardPage = lazy(routeLoaders.sellerDashboard);
const PostAdPage = lazy(routeLoaders.postAd);
const MyListingsPage = lazy(routeLoaders.myListings);
const SellerOffersPage = lazy(routeLoaders.sellerOffers);
const SellerLeadsPage = lazy(routeLoaders.sellerLeads);
const SellerMessagesPage = lazy(routeLoaders.sellerMessages);
const SellerOrdersPage = lazy(routeLoaders.sellerOrders);
const SellerDeliveriesPage = lazy(routeLoaders.sellerDeliveries);
const SellerPaymentsPage = lazy(routeLoaders.sellerPayments);
const RiderDashboardPage = lazy(routeLoaders.riderDashboard);
const RiderLoginPage = lazy(routeLoaders.riderLogin);
const RiderRegisterPage = lazy(routeLoaders.riderRegister);
const PromoteListingsPage = lazy(routeLoaders.promoteListings);
const SellerMarketingPage = lazy(routeLoaders.sellerMarketing);
const SellerStoreSettingsPage = lazy(routeLoaders.sellerStoreSettings);
const SellerReviewsPage = lazy(routeLoaders.sellerReviews);
const SellerAiAssistantPage = lazy(routeLoaders.sellerAiAssistant);
const SellerTeamPage = lazy(routeLoaders.sellerTeam);
const SellerAnalyticsPage = lazy(routeLoaders.sellerAnalytics);
const SellerNotificationsPage = lazy(routeLoaders.sellerNotifications);
const SellerProfilePage = lazy(routeLoaders.sellerProfile);
const SellerSettingsPage = lazy(routeLoaders.sellerSettings);
const SellerSupportPage = lazy(routeLoaders.sellerSupport);

const AdminDashboardPage = lazy(routeLoaders.adminDashboard);
const AdminSellerDetailsPage = lazy(routeLoaders.adminSellerDetails);
const AdminLoginPage = lazy(routeLoaders.adminLogin);
const SuperAdminDashboardPage = lazy(routeLoaders.superAdminDashboard);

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
