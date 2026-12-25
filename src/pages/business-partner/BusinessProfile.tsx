import { useState } from 'react';
import {
  ArrowLeftRight,
  Building2,
  LogOut,
  Mail,
  Phone,
  ShieldAlert,
  User,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/src/app/AuthContext';
import { useRole } from '@/src/app/RoleContext';
import { RoleSwitcherModal } from '@/src/app/RoleSwitcherModal';
import {
  Alert,
  Avatar,
  Badge,
  Button,
  Card,
  Container,
  Divider,
  Modal,
} from '@/src/components';
import { AUTH_ROUTES, BUSINESS_ROUTES } from '@/src/constants/routes';
import { AccountManagementSection } from '@/src/components/account/AccountManagementSection';
import { DEMO_BUSINESS_PROPERTIES } from '@/src/data/hostDemoData';

export function BusinessProfile() {
  const navigate = useNavigate();
  const { account, businessProfile, customerProfile, isLiveBackend, signOut } =
    useAuth();
  const { resetRoleSessionForFreshLaunch } = useRole();
  const [isRoleModalOpen, setIsRoleModalOpen] = useState(false);
  const [isSignOutModalOpen, setIsSignOutModalOpen] = useState(false);

  const managedProperties = DEMO_BUSINESS_PROPERTIES.filter(
    (prop) => prop.partnerAccountId === account?.accountId
  );

  const handleConfirmSignOut = async () => {
    setIsSignOutModalOpen(false);
    resetRoleSessionForFreshLaunch();
    await signOut();
    navigate(AUTH_ROUTES.SIGN_IN);
  };

  return (
    <Container maxWidth="lg" className="space-y-6 py-6 sm:py-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-extrabold tracking-tight text-[var(--spotza-deep-forest)]">
              BusinessProfile
            </h1>
            <Badge variant="warning" showIcon={false}>
              {businessProfile?.businessAccountStatusPlaceholder ??
                'Pending Business Verification (Structure 07)'}
            </Badge>
          </div>
          <p className="mt-1 text-sm text-[var(--spotza-text-secondary)]">
            Personal account holder identity separated from commercial business
            and property management details.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            leftIcon={
              <ArrowLeftRight className="h-4 w-4 text-[var(--spotza-emerald)]" />
            }
            onClick={() => setIsRoleModalOpen(true)}
          >
            Switch Role
          </Button>
          <Button
            variant="outline"
            size="sm"
            leftIcon={<LogOut className="h-4 w-4" />}
            onClick={() => setIsSignOutModalOpen(true)}
          >
            Sign Out
          </Button>
        </div>
      </div>

      {!isLiveBackend && (
        <Alert variant="info" title="Demo Mode Active">
          Connect Supabase credentials to link your personal user account with a
          PostgreSQL-persisted business profile.
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Personal Account Holder Section (Logically Separate) */}
        <div className="space-y-6 lg:col-span-5">
          <Card
            header={
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 text-base font-bold text-[var(--spotza-deep-forest)]">
                  <User className="h-4 w-4 text-[var(--spotza-emerald)]" />
                  Account Holder (Personal)
                </span>
                <Badge variant="default" showIcon={false}>
                  Personal Identity
                </Badge>
              </div>
            }
          >
            <div className="space-y-4">
              <div className="flex items-center gap-3.5">
                <Avatar
                  name={customerProfile?.fullName ?? 'Account Holder'}
                  size="lg"
                />
                <div>
                  <p className="text-base font-bold text-[var(--spotza-deep-forest)]">
                    {customerProfile?.fullName}
                  </p>
                  <p className="text-xs font-medium text-[var(--spotza-secondary-green)]">
                    Account ID: {account?.accountId}
                  </p>
                </div>
              </div>

              <Divider spacing="none" />

              <div className="space-y-2.5 text-sm">
                <div className="flex items-center gap-3">
                  <Mail className="h-4 w-4 shrink-0 text-[var(--spotza-emerald)]" />
                  <span>{account?.emailPlaceholder}</span>
                </div>
                <div className="flex items-center gap-3">
                  <Phone className="h-4 w-4 shrink-0 text-[var(--spotza-emerald)]" />
                  <span className="tabular-nums">
                    {account?.mobilePlaceholder}
                  </span>
                </div>
              </div>
            </div>
          </Card>

          <Card
            header={
              <h2 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                Role &amp; Session Controls
              </h2>
            }
          >
            <p className="text-sm text-[var(--spotza-text-secondary)]">
              Switch between Driver, Individual Owner, and Business Partner
              using the same customer account without signing out.
            </p>
            <div className="mt-4 flex flex-col gap-2.5">
              <Button
                variant="secondary"
                size="sm"
                fullWidth
                leftIcon={
                  <ArrowLeftRight className="h-4 w-4 text-[var(--spotza-emerald)]" />
                }
                onClick={() => setIsRoleModalOpen(true)}
              >
                Switch Role
              </Button>
              <Button
                variant="outline"
                size="sm"
                fullWidth
                leftIcon={<LogOut className="h-4 w-4" />}
                onClick={() => setIsSignOutModalOpen(true)}
              >
                Sign Out (Placeholder)
              </Button>
            </div>
          </Card>
        </div>

        {/* Business Details & Managed Properties Section (Logically Separate) */}
        <div className="space-y-6 lg:col-span-7">
          <Card
            header={
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 text-base font-bold text-[var(--spotza-deep-forest)]">
                  <Building2 className="h-4 w-4 text-[var(--spotza-emerald)]" />
                  Business &amp; Property Management Details
                </span>
                <Badge variant="info" showIcon={false}>
                  {managedProperties.length} Properties
                </Badge>
              </div>
            }
          >
            <div className="space-y-4 text-sm">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <p className="text-xs font-bold text-[var(--spotza-text-secondary)]">
                    Business Name
                  </p>
                  <p className="mt-0.5 font-bold text-[var(--spotza-deep-forest)]">
                    {businessProfile?.businessName}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-bold text-[var(--spotza-text-secondary)]">
                    Business Account Status
                  </p>
                  <p className="mt-0.5 font-semibold text-[var(--spotza-secondary-green)]">
                    {businessProfile?.businessAccountStatusPlaceholder}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-bold text-[var(--spotza-text-secondary)]">
                    Business Contact Email (Placeholder)
                  </p>
                  <p className="mt-0.5 text-[var(--spotza-text-primary)]">
                    {businessProfile?.businessContactEmailPlaceholder}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-bold text-[var(--spotza-text-secondary)]">
                    Business Contact Number (Placeholder)
                  </p>
                  <p className="mt-0.5 tabular-nums text-[var(--spotza-text-primary)]">
                    {businessProfile?.businessContactPhonePlaceholder}
                  </p>
                </div>
              </div>

              <Divider spacing="none" />

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <p className="text-xs font-bold text-[var(--spotza-text-secondary)]">
                    Property Management Scope
                  </p>
                  <p className="mt-0.5 text-[var(--spotza-text-primary)]">
                    {businessProfile?.managementScope}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-bold text-[var(--spotza-text-secondary)]">
                    Number of Managed Properties
                  </p>
                  <p className="mt-0.5 font-extrabold tabular-nums text-[var(--spotza-deep-forest)]">
                    {managedProperties.length} demo properties
                  </p>
                </div>
              </div>

              <p className="inline-flex items-center gap-1.5 text-xs text-[var(--spotza-text-secondary)]">
                <ShieldAlert className="h-3.5 w-3.5 text-[var(--spotza-emerald)]" />
                {businessProfile?.registrationPlaceholder}
              </p>
            </div>
          </Card>

          <Card
            header={
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                  Managed Properties ({managedProperties.length})
                </h2>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => navigate(BUSINESS_ROUTES.DASHBOARD)}
                >
                  Open BusinessDashboard
                </Button>
              </div>
            }
          >
            <div className="space-y-3">
              {managedProperties.map((prop) => (
                <div
                  key={prop.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-warm-white)] px-4 py-3"
                >
                  <div>
                    <p className="text-sm font-bold text-[var(--spotza-deep-forest)]">
                      {prop.propertyName}
                    </p>
                    <p className="text-xs text-[var(--spotza-text-secondary)]">
                      {prop.district} · {prop.totalBaysDemo} demo bays
                    </p>
                  </div>
                  <Badge
                    variant={
                      prop.propertyStatusLabel === 'Demo Operational'
                        ? 'success'
                        : 'warning'
                    }
                  >
                    {prop.propertyStatusLabel}
                  </Badge>
                </div>
              ))}
            </div>
          </Card>
          <AccountManagementSection />
        </div>
      </div>

      <RoleSwitcherModal
        isOpen={isRoleModalOpen}
        onClose={() => setIsRoleModalOpen(false)}
      />

      <Modal
        isOpen={isSignOutModalOpen}
        onClose={() => setIsSignOutModalOpen(false)}
        title="Sign Out of SPOTZA"
        description={
          isLiveBackend
            ? 'Ends your active Supabase Auth session.'
            : 'Switches Demo Mode to signed-out preview.'
        }
        footer={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void handleConfirmSignOut()}
            >
              Sign Out
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => setIsSignOutModalOpen(false)}
            >
              Stay Signed In
            </Button>
          </>
        }
      >
        <p className="text-sm leading-relaxed text-[var(--spotza-text-secondary)]">
          Signing out revokes your active session and blocks protected business
          dashboards until you authenticate again.
        </p>
      </Modal>
    </Container>
  );
}
