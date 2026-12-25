import { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from '@/src/app/AuthContext';
import { LoadingState } from '@/src/components';
import {
  AUTH_ROUTES,
  DEV_ROUTES,
  NOTIFICATION_ROUTES,
  PUBLIC_ROUTES,
  ROUTE_NAMESPACES,
} from '@/src/constants/routes';
import { BusinessLayout } from '@/src/pages/business-partner/BusinessLayout';
import { DriverLayout } from '@/src/pages/driver/DriverLayout';
import { OwnerLayout } from '@/src/pages/individual-owner/OwnerLayout';
import { PublicLayout } from '@/src/pages/public/PublicLayout';
import { AdminLayout } from '@/src/pages/admin/AdminLayout';
import { RouteGuard } from './RouteGuard';

const AdminDashboard = lazy(() =>
  import('@/src/pages/admin/AdminDashboard').then((m) => ({
    default: m.AdminDashboard,
  }))
);
const AdminFeatureSettingsPage = lazy(() =>
  import('@/src/pages/admin/AdminFeatureSettingsPage').then((m) => ({
    default: m.AdminFeatureSettingsPage,
  }))
);
const AdminIamPage = lazy(() =>
  import('@/src/pages/admin/AdminIamPage').then((m) => ({
    default: m.AdminIamPage,
  }))
);
const AdminBusinessModelsPage = lazy(() =>
  import('@/src/pages/admin/AdminBusinessModelsPage').then((m) => ({
    default: m.AdminBusinessModelsPage,
  }))
);
const AdminClaimsPage = lazy(() =>
  import('@/src/pages/admin/AdminClaimsPage').then((m) => ({
    default: m.AdminClaimsPage,
  }))
);
const AdminConnectPage = lazy(() =>
  import('@/src/pages/admin/AdminConnectPage').then((m) => ({
    default: m.AdminConnectPage,
  }))
);
const AdminMonitoringPage = lazy(() =>
  import('@/src/pages/admin/AdminMonitoringPage').then((m) => ({
    default: m.AdminMonitoringPage,
  }))
);
const AdminStoragePage = lazy(() =>
  import('@/src/pages/admin/AdminStoragePage').then((m) => ({
    default: m.AdminStoragePage,
  }))
);
const PartnerIntegrationsPage = lazy(() =>
  import('@/src/pages/business-partner/PartnerIntegrationsPage').then((m) => ({
    default: m.PartnerIntegrationsPage,
  }))
);
const BusinessDashboard = lazy(() =>
  import('@/src/pages/business-partner/BusinessDashboard').then((m) => ({
    default: m.BusinessDashboard,
  }))
);
const BusinessEarningsPage = lazy(() =>
  import('@/src/pages/business-partner/BusinessEarningsPage').then((m) => ({
    default: m.BusinessEarningsPage,
  }))
);
const BusinessProfile = lazy(() =>
  import('@/src/pages/business-partner/BusinessProfile').then((m) => ({
    default: m.BusinessProfile,
  }))
);
const MultiFacilityPage = lazy(() =>
  import('@/src/pages/business-partner/MultiFacilityPage').then((m) => ({
    default: m.MultiFacilityPage,
  }))
);
const StaffManagementPage = lazy(() =>
  import('@/src/pages/business-partner/StaffManagementPage').then((m) => ({
    default: m.StaffManagementPage,
  }))
);
const SismBayGeneratorPage = lazy(() =>
  import('@/src/pages/business-partner/SismBayGeneratorPage').then((m) => ({
    default: m.SismBayGeneratorPage,
  }))
);
const PricingAndAvailabilityPage = lazy(() =>
  import('@/src/components/host/PricingAndAvailabilityPage').then((m) => ({
    default: m.PricingAndAvailabilityPage,
  }))
);
const ComplaintsManagementPage = lazy(() =>
  import('@/src/components/host/ComplaintsManagementPage').then((m) => ({
    default: m.ComplaintsManagementPage,
  }))
);
const BookingPreview = lazy(() =>
  import('@/src/pages/driver/pages/BookingPreview').then((m) => ({
    default: m.BookingPreview,
  }))
);
const PaymentSelectionPage = lazy(() =>
  import('@/src/pages/driver/pages/PaymentSelectionPage').then((m) => ({
    default: m.PaymentSelectionPage,
  }))
);
const DriverHelpPage = lazy(() =>
  import('@/src/pages/driver/pages/DriverHelpPage').then((m) => ({
    default: m.DriverHelpPage,
  }))
);
const DriverHome = lazy(() =>
  import('@/src/pages/driver/pages/DriverHome').then((m) => ({
    default: m.DriverHome,
  }))
);
const DriverProfile = lazy(() =>
  import('@/src/pages/driver/pages/DriverProfile').then((m) => ({
    default: m.DriverProfile,
  }))
);
const MyBookings = lazy(() =>
  import('@/src/pages/driver/pages/MyBookings').then((m) => ({
    default: m.MyBookings,
  }))
);
const ParkingDetails = lazy(() =>
  import('@/src/pages/driver/pages/ParkingDetails').then((m) => ({
    default: m.ParkingDetails,
  }))
);
const ParkingResults = lazy(() =>
  import('@/src/pages/driver/pages/ParkingResults').then((m) => ({
    default: m.ParkingResults,
  }))
);
const SavedParking = lazy(() =>
  import('@/src/pages/driver/pages/SavedParking').then((m) => ({
    default: m.SavedParking,
  }))
);
const VehicleManagement = lazy(() =>
  import('@/src/pages/driver/pages/VehicleManagement').then((m) => ({
    default: m.VehicleManagement,
  }))
);
const OwnerDashboard = lazy(() =>
  import('@/src/pages/individual-owner/OwnerDashboard').then((m) => ({
    default: m.OwnerDashboard,
  }))
);
const OwnerEarningsPage = lazy(() =>
  import('@/src/pages/individual-owner/OwnerEarningsPage').then((m) => ({
    default: m.OwnerEarningsPage,
  }))
);
const OwnerProfile = lazy(() =>
  import('@/src/pages/individual-owner/OwnerProfile').then((m) => ({
    default: m.OwnerProfile,
  }))
);
const AboutPage = lazy(() =>
  import('@/src/pages/public/AboutPage').then((m) => ({
    default: m.AboutPage,
  }))
);
const AccountProfilePage = lazy(() =>
  import('@/src/pages/public/AccountProfilePage').then((m) => ({
    default: m.AccountProfilePage,
  }))
);
const AuthEntryPlaceholderPage = lazy(() =>
  import('@/src/pages/public/AuthEntryPlaceholderPage').then((m) => ({
    default: m.AuthEntryPlaceholderPage,
  }))
);
const BusinessPartnersPage = lazy(() =>
  import('@/src/pages/public/BusinessPartnersPage').then((m) => ({
    default: m.BusinessPartnersPage,
  }))
);
const ComponentShowcasePage = lazy(() =>
  import('@/src/pages/public/ComponentShowcasePage').then((m) => ({
    default: m.ComponentShowcasePage,
  }))
);
const ContactPage = lazy(() =>
  import('@/src/pages/public/ContactPage').then((m) => ({
    default: m.ContactPage,
  }))
);
const FAQPage = lazy(() =>
  import('@/src/pages/public/FAQPage').then((m) => ({
    default: m.FAQPage,
  }))
);
const FindParkingPage = lazy(() =>
  import('@/src/pages/public/FindParkingPage').then((m) => ({
    default: m.FindParkingPage,
  }))
);
const HomePage = lazy(() =>
  import('@/src/pages/public/HomePage').then((m) => ({
    default: m.HomePage,
  }))
);
const HowItWorksPage = lazy(() =>
  import('@/src/pages/public/HowItWorksPage').then((m) => ({
    default: m.HowItWorksPage,
  }))
);
const ListYourSpacePage = lazy(() =>
  import('@/src/pages/public/ListYourSpacePage').then((m) => ({
    default: m.ListYourSpacePage,
  }))
);
const NotFoundPage = lazy(() =>
  import('@/src/pages/public/NotFoundPage').then((m) => ({
    default: m.NotFoundPage,
  }))
);
const NotificationsCenterPage = lazy(() =>
  import('@/src/pages/public/NotificationsCenterPage').then((m) => ({
    default: m.NotificationsCenterPage,
  }))
);
const NotificationSettingsPage = lazy(() =>
  import('@/src/pages/public/NotificationSettingsPage').then((m) => ({
    default: m.NotificationSettingsPage,
  }))
);
const PrivacyPolicyPage = lazy(() =>
  import('@/src/pages/public/PrivacyPolicyPage').then((m) => ({
    default: m.PrivacyPolicyPage,
  }))
);
const RoleSelectionPage = lazy(() =>
  import('@/src/pages/public/RoleSelectionPage').then((m) => ({
    default: m.RoleSelectionPage,
  }))
);
const TermsPage = lazy(() =>
  import('@/src/pages/public/TermsPage').then((m) => ({
    default: m.TermsPage,
  }))
);

function RouteLoadingFallback() {
  return (
    <div className="flex min-h-[60vh] items-center justify-center bg-[var(--spotza-warm-white)] px-4">
      <div className="w-full max-w-md">
        <LoadingState label="Loading SPOTZA view..." />
      </div>
    </div>
  );
}

function AuthenticatedRoleSelectionRoute() {
  const { authStatus, isAuthLoading } = useAuth();

  if (isAuthLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--spotza-warm-white)] px-4">
        <div className="w-full max-w-md">
          <LoadingState label="Restoring your SPOTZA session..." />
        </div>
      </div>
    );
  }

  if (authStatus !== 'authenticated') {
    return <Navigate to={AUTH_ROUTES.SIGN_IN} replace />;
  }

  return <RoleSelectionPage />;
}

/**
 * Shared Operator / Business Partner routes rendered under `/partner` or `/business` alias.
 */
function renderOperatorRoutes() {
  return (
    <>
      <Route index element={<BusinessDashboard initialTab="properties" />} />
      <Route
        path="facilities"
        element={<BusinessDashboard initialTab="properties" />}
      />
      <Route
        path="facilities/new"
        element={
          <BusinessDashboard initialTab="properties" openAddModalOnMount />
        }
      />
      <Route path="multi-facility" element={<MultiFacilityPage />} />
      <Route path="staff" element={<StaffManagementPage />} />
      <Route
        path="bookings"
        element={<BusinessDashboard initialTab="bookings" />}
      />
      <Route
        path="pricing"
        element={<PricingAndAvailabilityPage roleScope="operator" />}
      />
      <Route path="earnings" element={<BusinessEarningsPage />} />
      <Route
        path="complaints"
        element={<ComplaintsManagementPage roleScope="operator" />}
      />
      <Route path="integrations" element={<PartnerIntegrationsPage />} />
      <Route path="sism/bay-generator" element={<SismBayGeneratorPage />} />
      <Route path="profile" element={<BusinessProfile />} />
      <Route path="*" element={<NotFoundPage />} />
    </>
  );
}

/**
 * Modular application router with route-level code splitting.
 * Preserves all existing routes while establishing Chunk 1 role-based
 * navigation foundations and permission-gated Admin routes.
 */
export function AppRouter() {
  return (
    <BrowserRouter>
      <Suspense fallback={<RouteLoadingFallback />}>
        <Routes>
          {/* Public Website & Marketing Experience (Structure 05) */}
          <Route element={<RouteGuard accessLevel="public" namespace="public" />}>
            <Route element={<PublicLayout />}>
              <Route path={PUBLIC_ROUTES.HOME} element={<HomePage />} />
              <Route
                path={PUBLIC_ROUTES.FIND_PARKING}
                element={<FindParkingPage />}
              />
              <Route
                path={PUBLIC_ROUTES.LIST_YOUR_SPACE}
                element={<ListYourSpacePage />}
              />
              <Route
                path={PUBLIC_ROUTES.BUSINESS_PARTNERS}
                element={<BusinessPartnersPage />}
              />
              <Route
                path={PUBLIC_ROUTES.HOW_IT_WORKS}
                element={<HowItWorksPage />}
              />
              <Route path={PUBLIC_ROUTES.ABOUT} element={<AboutPage />} />
              <Route path={PUBLIC_ROUTES.CONTACT} element={<ContactPage />} />
              <Route path={PUBLIC_ROUTES.FAQ} element={<FAQPage />} />
              <Route
                path={PUBLIC_ROUTES.PRIVACY}
                element={<PrivacyPolicyPage />}
              />
              <Route path={PUBLIC_ROUTES.TERMS} element={<TermsPage />} />
            </Route>

            <Route
              path={AUTH_ROUTES.SIGN_IN}
              element={<AuthEntryPlaceholderPage />}
            />
            <Route
              path={AUTH_ROUTES.ROLE_SELECTION}
              element={<AuthenticatedRoleSelectionRoute />}
            />
            <Route
              path={DEV_ROUTES.COMPONENT_SHOWCASE}
              element={<ComponentShowcasePage />}
            />
          </Route>

          {/* Protected Account Profile Management & Notifications */}
          <Route element={<RouteGuard accessLevel="protected" namespace="public" />}>
            <Route path={AUTH_ROUTES.ACCOUNT} element={<AccountProfilePage />} />
            <Route
              path={NOTIFICATION_ROUTES.INBOX}
              element={<NotificationsCenterPage />}
            />
            <Route
              path={NOTIFICATION_ROUTES.SETTINGS}
              element={<NotificationSettingsPage />}
            />
          </Route>

          {/* 1. Driver Interface Namespace (Structure 03) */}
          <Route element={<RouteGuard accessLevel="public" namespace="driver" />}>
            <Route path={ROUTE_NAMESPACES.DRIVER} element={<DriverLayout />}>
              <Route index element={<DriverHome />} />
              <Route path="search" element={<ParkingResults />} />
              <Route path="parking/:id" element={<ParkingDetails />} />
              <Route path="parking/:id/preview" element={<BookingPreview />} />
              <Route
                path="parking/:id/payment"
                element={<PaymentSelectionPage />}
              />
              <Route path="bookings" element={<MyBookings />} />
              <Route path="saved" element={<SavedParking />} />
              <Route path="vehicles" element={<VehicleManagement />} />
              <Route path="profile" element={<DriverProfile />} />
              <Route
                path="notifications"
                element={<NotificationsCenterPage />}
              />
              <Route path="help" element={<DriverHelpPage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Route>
          </Route>

          {/* 2. Individual Owner Namespace (Structure 04) */}
          <Route
            element={
              <RouteGuard accessLevel="protected" namespace="individual-owner" />
            }
          >
            <Route
              path={ROUTE_NAMESPACES.INDIVIDUAL_OWNER}
              element={<OwnerLayout />}
            >
              <Route index element={<OwnerDashboard initialTab="listings" />} />
              <Route
                path="facilities"
                element={<OwnerDashboard initialTab="listings" />}
              />
              <Route
                path="facilities/new"
                element={
                  <OwnerDashboard initialTab="listings" openAddModalOnMount />
                }
              />
              <Route
                path="bookings"
                element={<OwnerDashboard initialTab="bookings" />}
              />
              <Route
                path="pricing"
                element={
                  <PricingAndAvailabilityPage roleScope="individual_owner" />
                }
              />
              <Route path="earnings" element={<OwnerEarningsPage />} />
              <Route
                path="complaints"
                element={
                  <ComplaintsManagementPage roleScope="individual_owner" />
                }
              />
              <Route path="profile" element={<OwnerProfile />} />
              <Route path="*" element={<NotFoundPage />} />
            </Route>
          </Route>

          {/* 3. Business Partner / Operator Namespace (/partner and /business alias) */}
          <Route
            element={
              <RouteGuard accessLevel="protected" namespace="business-partner" />
            }
          >
            <Route
              path={ROUTE_NAMESPACES.BUSINESS_PARTNER}
              element={<BusinessLayout />}
            >
              {renderOperatorRoutes()}
            </Route>
            <Route
              path={ROUTE_NAMESPACES.BUSINESS_ALIAS}
              element={<BusinessLayout />}
            >
              {renderOperatorRoutes()}
            </Route>
          </Route>

          {/* 4. Admin Command Centre Namespace (Web-only, Hierarchy Permission Guarded) */}
          <Route
            element={
              <RouteGuard
                accessLevel="protected"
                namespace="admin"
                requiredRole="admin"
              />
            }
          >
            <Route path={ROUTE_NAMESPACES.ADMIN} element={<AdminLayout />}>
              <Route
                element={
                  <RouteGuard
                    accessLevel="protected"
                    namespace="admin"
                    requiredRole="admin"
                    requiredAdminPermission="admin.overview.view"
                  />
                }
              >
                <Route
                  index
                  element={<AdminDashboard initialModule="overview" />}
                />
              </Route>
              <Route
                element={
                  <RouteGuard
                    accessLevel="protected"
                    namespace="admin"
                    requiredRole="admin"
                    requiredAdminPermission="admin.users.manage"
                  />
                }
              >
                <Route
                  path="users"
                  element={<AdminDashboard initialModule="users" />}
                />
              </Route>
              <Route
                element={
                  <RouteGuard
                    accessLevel="protected"
                    namespace="admin"
                    requiredRole="admin"
                    requiredAdminPermission="admin.facilities.manage"
                  />
                }
              >
                <Route
                  path="facilities"
                  element={<AdminDashboard initialModule="listings" />}
                />
              </Route>
              <Route
                element={
                  <RouteGuard
                    accessLevel="protected"
                    namespace="admin"
                    requiredRole="admin"
                    requiredAdminPermission="admin.bookings.manage"
                  />
                }
              >
                <Route
                  path="bookings"
                  element={<AdminDashboard initialModule="bookings" />}
                />
              </Route>
              <Route
                element={
                  <RouteGuard
                    accessLevel="protected"
                    namespace="admin"
                    requiredRole="admin"
                    requiredAdminPermission="admin.business_models.manage"
                  />
                }
              >
                <Route
                  path="business-models"
                  element={<AdminBusinessModelsPage />}
                />
              </Route>
              <Route
                element={
                  <RouteGuard
                    accessLevel="protected"
                    namespace="admin"
                    requiredRole="admin"
                    requiredAdminPermission="admin.earnings.manage"
                  />
                }
              >
                <Route
                  path="earnings"
                  element={<AdminDashboard initialModule="commission" />}
                />
              </Route>
              <Route
                element={
                  <RouteGuard
                    accessLevel="protected"
                    namespace="admin"
                    requiredRole="admin"
                    requiredAdminPermission="admin.claims.manage"
                  />
                }
              >
                <Route path="claims" element={<AdminClaimsPage />} />
              </Route>
              <Route
                element={
                  <RouteGuard
                    accessLevel="protected"
                    namespace="admin"
                    requiredRole="admin"
                    requiredAdminPermission="admin.features.manage"
                  />
                }
              >
                <Route
                  path="features"
                  element={<AdminFeatureSettingsPage />}
                />
              </Route>
              <Route
                element={
                  <RouteGuard
                    accessLevel="protected"
                    namespace="admin"
                    requiredRole="admin"
                    requiredAdminPermission="admin.connect.manage"
                  />
                }
              >
                <Route path="connect" element={<AdminConnectPage />} />
              </Route>
              <Route
                element={
                  <RouteGuard
                    accessLevel="protected"
                    namespace="admin"
                    requiredRole="admin"
                    requiredAdminPermission="admin.analytics.view"
                  />
                }
              >
                <Route
                  path="analytics"
                  element={<AdminDashboard initialModule="analytics" />}
                />
              </Route>
              <Route
                element={
                  <RouteGuard
                    accessLevel="protected"
                    namespace="admin"
                    requiredRole="admin"
                    requiredAdminPermission="admin.complaints.manage"
                  />
                }
              >
                <Route
                  path="complaints"
                  element={<AdminDashboard initialModule="disputes" />}
                />
              </Route>
              <Route
                element={
                  <RouteGuard
                    accessLevel="protected"
                    namespace="admin"
                    requiredRole="admin"
                    requiredAdminPermission="admin.iam.manage"
                  />
                }
              >
                {/* Admin Identity & Access Management (Chunk 2B) */}
                <Route
                  path="iam"
                  element={<AdminIamPage />}
                />
              </Route>
              <Route
                element={
                  <RouteGuard
                    accessLevel="protected"
                    namespace="admin"
                    requiredRole="admin"
                    requiredAdminPermission="admin.monitoring.view"
                  />
                }
              >
                <Route path="monitoring" element={<AdminMonitoringPage />} />
              </Route>
              <Route
                element={
                  <RouteGuard
                    accessLevel="protected"
                    namespace="admin"
                    requiredRole="admin"
                    requiredAdminPermission="admin.storage.manage"
                  />
                }
              >
                <Route path="storage" element={<AdminStoragePage />} />
              </Route>
              <Route path="*" element={<NotFoundPage />} />
            </Route>
          </Route>

          {/* 404 Not Found fallback */}
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
