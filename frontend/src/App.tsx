import { Suspense, lazy, useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { CompareProvider } from './context/CompareContext';
import { WishlistProvider } from './context/WishlistContext';
import { ProtectedRoute } from './components/common/ProtectedRoute';
import { PageRouteSkeleton } from './components/common/SkeletonLoader';
import { PublicLayout } from './layouts/PublicLayout';
import { CustomerLayout } from './layouts/CustomerLayout';
import { SellerLayout } from './layouts/SellerLayout';
import { RiderLayout } from './layouts/RiderLayout';
import { AdminLayout } from './layouts/AdminLayout';
import { SuperAdminLayout } from './layouts/SuperAdminLayout';

const HomePage = lazy(() => import('./panels/public/HomePage').then((m) => ({ default: m.HomePage })));
const ListingDetailPage = lazy(() => import('./panels/public/ListingDetailPage').then((m) => ({ default: m.ListingDetailPage })));
const PublicSellerStorePage = lazy(() => import('./panels/public/PublicSellerStorePage').then((m) => ({ default: m.PublicSellerStorePage })));
const ComparePage = lazy(() => import('./panels/public/ComparePage').then((m) => ({ default: m.ComparePage })));
const SavedSearchesPage = lazy(() => import('./panels/public/SavedSearchesPage').then((m) => ({ default: m.SavedSearchesPage })));
const SafetyCenterPage = lazy(() => import('./panels/public/SafetyCenterPage').then((m) => ({ default: m.SafetyCenterPage })));
const HelpCenterPage = lazy(() => import('./panels/public/HelpCenterPage').then((m) => ({ default: m.HelpCenterPage })));
const LoginPage = lazy(() => import('./panels/public/LoginPage').then((m) => ({ default: m.LoginPage })));
const RegisterPage = lazy(() => import('./panels/public/RegisterPage').then((m) => ({ default: m.RegisterPage })));
const ForgotPasswordPage = lazy(() => import('./panels/public/ForgotPasswordPage').then((m) => ({ default: m.ForgotPasswordPage })));
const ResetPasswordPage = lazy(() => import('./panels/public/ResetPasswordPage').then((m) => ({ default: m.ResetPasswordPage })));
const ProfilePage = lazy(() => import('./panels/public/ProfilePage').then((m) => ({ default: m.ProfilePage })));
const VoiceAssistantPage = lazy(() => import('./panels/public/VoiceAssistantPage').then((m) => ({ default: m.VoiceAssistantPage })));
const SellHubPage = lazy(() => import('./panels/public/SellShowcasePages').then((m) => ({ default: m.SellHubPage })));
const SellPlansPage = lazy(() => import('./panels/public/SellShowcasePages').then((m) => ({ default: m.SellPlansPage })));
const SellHelpPage = lazy(() => import('./panels/public/SellShowcasePages').then((m) => ({ default: m.SellHelpPage })));

const CustomerDashboardPage = lazy(() => import('./panels/customer/CustomerDashboardPage').then((m) => ({ default: m.CustomerDashboardPage })));
const CustomerWishlistPage = lazy(() => import('./panels/customer/CustomerWishlistPage').then((m) => ({ default: m.CustomerWishlistPage })));
const CustomerSavedSearchesPage = lazy(() => import('./panels/customer/CustomerSavedSearchesPage').then((m) => ({ default: m.CustomerSavedSearchesPage })));
const CustomerPriceAlertsPage = lazy(() => import('./panels/customer/CustomerPriceAlertsPage').then((m) => ({ default: m.CustomerPriceAlertsPage })));
const CustomerRecentlyViewedPage = lazy(() => import('./panels/customer/CustomerRecentlyViewedPage').then((m) => ({ default: m.CustomerRecentlyViewedPage })));
const CustomerMessagesPage = lazy(() => import('./panels/customer/CustomerMessagesPage').then((m) => ({ default: m.CustomerMessagesPage })));
const DealsPage = lazy(() => import('./panels/common/DealsPage').then((m) => ({ default: m.DealsPage })));
const CustomerOrdersPage = lazy(() => import('./panels/customer/CustomerOrdersPage').then((m) => ({ default: m.CustomerOrdersPage })));
const CustomerDeliveryPage = lazy(() => import('./panels/customer/CustomerDeliveryPage').then((m) => ({ default: m.CustomerDeliveryPage })));
const CustomerOffersPage = lazy(() => import('./panels/customer/CustomerOffersPage').then((m) => ({ default: m.CustomerOffersPage })));
const CustomerNotificationsPage = lazy(() => import('./panels/customer/CustomerNotificationsPage').then((m) => ({ default: m.CustomerNotificationsPage })));
const CustomerDisputesPage = lazy(() => import('./panels/customer/CustomerDisputesPage').then((m) => ({ default: m.CustomerDisputesPage })));
const CustomerReviewsPage = lazy(() => import('./panels/customer/CustomerReviewsPage').then((m) => ({ default: m.CustomerReviewsPage })));
const CustomerAddressesPage = lazy(() => import('./panels/customer/CustomerAddressesPage').then((m) => ({ default: m.CustomerAddressesPage })));
const CustomerSettingsPage = lazy(() => import('./panels/customer/CustomerSettingsPage').then((m) => ({ default: m.CustomerSettingsPage })));

const SellerLoginPage = lazy(() => import('./panels/seller/SellerLoginPage').then((m) => ({ default: m.SellerLoginPage })));
const SellerRegisterPage = lazy(() => import('./panels/seller/SellerRegisterPage').then((m) => ({ default: m.SellerRegisterPage })));
const BecomeSellerPage = lazy(() => import('./panels/seller/BecomeSellerPage').then((m) => ({ default: m.BecomeSellerPage })));
const SellerForgotPasswordPage = lazy(() => import('./panels/seller/SellerForgotPasswordPage').then((m) => ({ default: m.SellerForgotPasswordPage })));
const SellerResetPasswordPage = lazy(() => import('./panels/seller/SellerResetPasswordPage').then((m) => ({ default: m.SellerResetPasswordPage })));
const AcceptStaffInvitePage = lazy(() => import('./panels/seller/AcceptStaffInvitePage').then((m) => ({ default: m.AcceptStaffInvitePage })));
const SellerDashboardPage = lazy(() => import('./panels/seller/SellerDashboardPage').then((m) => ({ default: m.SellerDashboardPage })));
const PostAdPage = lazy(() => import('./panels/seller/PostAdPage').then((m) => ({ default: m.PostAdPage })));
const MyListingsPage = lazy(() => import('./panels/seller/MyListingsPage').then((m) => ({ default: m.MyListingsPage })));
const SellerOffersPage = lazy(() => import('./panels/seller/SellerOffersPage').then((m) => ({ default: m.SellerOffersPage })));
const SellerLeadsPage = lazy(() => import('./panels/seller/SellerLeadsPage').then((m) => ({ default: m.SellerLeadsPage })));
const SellerMessagesPage = lazy(() => import('./panels/seller/SellerMessagesPage').then((m) => ({ default: m.SellerMessagesPage })));
const SellerOrdersPage = lazy(() => import('./panels/seller/SellerOrdersPage').then((m) => ({ default: m.SellerOrdersPage })));
const SellerDeliveriesPage = lazy(() => import('./panels/seller/SellerDeliveriesPage').then((m) => ({ default: m.SellerDeliveriesPage })));
const SellerPaymentsPage = lazy(() => import('./panels/seller/SellerPaymentsPage').then((m) => ({ default: m.SellerPaymentsPage })));
const RiderDashboardPage = lazy(() => import('./panels/rider/RiderDashboardPage').then((m) => ({ default: m.RiderDashboardPage })));
const RiderLoginPage = lazy(() => import('./panels/rider/RiderLoginPage').then((m) => ({ default: m.RiderLoginPage })));
const RiderRegisterPage = lazy(() => import('./panels/rider/RiderRegisterPage').then((m) => ({ default: m.RiderRegisterPage })));
const PromoteListingsPage = lazy(() => import('./panels/seller/PromoteListingsPage').then((m) => ({ default: m.PromoteListingsPage })));
const SellerMarketingPage = lazy(() => import('./panels/seller/SellerMarketingPage').then((m) => ({ default: m.SellerMarketingPage })));
const SellerStoreSettingsPage = lazy(() => import('./panels/seller/SellerStoreSettingsPage').then((m) => ({ default: m.SellerStoreSettingsPage })));
const SellerReviewsPage = lazy(() => import('./panels/seller/SellerReviewsPage').then((m) => ({ default: m.SellerReviewsPage })));
const SellerAiAssistantPage = lazy(() => import('./panels/seller/SellerAiAssistantPage').then((m) => ({ default: m.SellerAiAssistantPage })));
const SellerTeamPage = lazy(() => import('./panels/seller/SellerTeamPage').then((m) => ({ default: m.SellerTeamPage })));
const SellerAnalyticsPage = lazy(() => import('./panels/seller/SellerAnalyticsPage').then((m) => ({ default: m.SellerAnalyticsPage })));
const SellerNotificationsPage = lazy(() => import('./panels/seller/SellerNotificationsPage').then((m) => ({ default: m.SellerNotificationsPage })));
const SellerProfilePage = lazy(() => import('./panels/seller/SellerProfilePage').then((m) => ({ default: m.SellerProfilePage })));
const SellerSettingsPage = lazy(() => import('./panels/seller/SellerSettingsPage').then((m) => ({ default: m.SellerSettingsPage })));
const SellerSupportPage = lazy(() => import('./panels/seller/SellerSupportPage').then((m) => ({ default: m.SellerSupportPage })));

const AdminDashboardPage = lazy(() => import('./panels/admin/AdminDashboardPage').then((m) => ({ default: m.AdminDashboardPage })));
const AdminSellerDetailsPage = lazy(() => import('./panels/admin/AdminSellerDetailsPage').then((m) => ({ default: m.AdminSellerDetailsPage })));
const AdminLoginPage = lazy(() => import('./panels/admin/AdminLoginPage').then((m) => ({ default: m.AdminLoginPage })));
const SuperAdminDashboardPage = lazy(() => import('./panels/super-admin/SuperAdminDashboardPage').then((m) => ({ default: m.SuperAdminDashboardPage })));

function PageLoader() {
  return <PageRouteSkeleton />;
}

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }, [pathname]);
  return null;
}

export function App() {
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
                  <Route element={<ProtectedRoute allowedRoles={['BUYER']} />}>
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
                  <Route element={<ProtectedRoute allowedRoles={['SELLER']} requireApprovedSeller />}>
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
