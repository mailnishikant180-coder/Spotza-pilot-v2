import { useState } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  CalendarCheck2,
  DollarSign,
  Home,
  LogOut,
  Mail,
  Phone,
  UserCheck,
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
import { AUTH_ROUTES, OWNER_ROUTES } from '@/src/constants/routes';
import { AccountManagementSection } from '@/src/components/account/AccountManagementSection';
import { DEMO_OWNER_LISTINGS } from '@/src/data/hostDemoData';

export function OwnerProfile() {
  const navigate = useNavigate();
  const { account, customerProfile, ownerProfile, isLiveBackend, signOut } =
    useAuth();
  const { resetRoleSessionForFreshLaunch } = useRole();
  const [isRoleModalOpen, setIsRoleModalOpen] = useState(false);
  const [isSignOutModalOpen, setIsSignOutModalOpen] = useState(false);

  const ownerListings = DEMO_OWNER_LISTINGS.filter(
    (item) => item.ownerAccountId === account?.accountId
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
              OwnerProfile
            </h1>
            <Badge variant="warning" showIcon={false}>
              {ownerProfile?.accountStatusPlaceholder ??
                'Pending Verification (Structure 07)'}
            </Badge>
          </div>
          <p className="mt-1 text-sm text-[var(--spotza-text-secondary)]">
            Account-aware Individual Owner identity, listings, and role
            controls.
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
          Connect Supabase credentials to manage verified owner account details
          and PostgreSQL-persisted listings.
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-5">
          <Card
            header={
              <div className="flex items-center gap-3.5">
                <Avatar
                  name={customerProfile?.fullName ?? 'Owner'}
                  size="xl"
                />
                <div>
                  <h2 className="text-lg font-bold text-[var(--spotza-deep-forest)]">
                    {customerProfile?.fullName ?? 'Account Holder'}
                  </h2>
                  <p className="text-xs font-medium text-[var(--spotza-secondary-green)]">
                    Account ID: {account?.accountId}
                  </p>
                </div>
              </div>
            }
          >
            <div className="space-y-3 text-sm">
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
              <Divider spacing="sm" />
              <div className="space-y-1 text-xs text-[var(--spotza-text-secondary)]">
                <p>
                  <strong className="text-[var(--spotza-deep-forest)]">
                    Owner Profile:
                  </strong>{' '}
                  {ownerProfile?.displayLabel}
                </p>
                <p>
                  <strong className="text-[var(--spotza-deep-forest)]">
                    Primary Area:
                  </strong>{' '}
                  {ownerProfile?.defaultNeighborhood}
                </p>
                <p>
                  <strong className="text-[var(--spotza-deep-forest)]">
                    Account Status:
                  </strong>{' '}
                  {ownerProfile?.accountStatusPlaceholder}
                </p>
              </div>
            </div>
          </Card>

          <Card
            header={
              <div className="flex items-center gap-2">
                <UserCheck className="h-4 w-4 text-[var(--spotza-emerald)]" />
                <h2 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                  Account Role &amp; Session
                </h2>
              </div>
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

        <div className="space-y-6 lg:col-span-7">
          <div className="grid gap-4 sm:grid-cols-2">
            <Card
              interactive
              onClick={() => navigate(`${OWNER_ROUTES.DASHBOARD}?tab=bookings`)}
              header={
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-2 text-sm font-bold text-[var(--spotza-deep-forest)]">
                    <CalendarCheck2 className="h-4 w-4 text-[var(--spotza-emerald)]" />
                    Booking History
                  </span>
                  <ArrowRight className="h-4 w-4 text-[var(--spotza-secondary-green)]" />
                </div>
              }
            >
              <p className="text-xs text-[var(--spotza-text-secondary)]">
                Jump directly to owner-side demo booking records.
              </p>
            </Card>

            <Card
              interactive
              onClick={() => navigate(`${OWNER_ROUTES.DASHBOARD}?tab=earnings`)}
              header={
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-2 text-sm font-bold text-[var(--spotza-deep-forest)]">
                    <DollarSign className="h-4 w-4 text-[var(--spotza-emerald)]" />
                    Earnings Shortcut
                  </span>
                  <ArrowRight className="h-4 w-4 text-[var(--spotza-secondary-green)]" />
                </div>
              }
            >
              <p className="text-xs text-[var(--spotza-text-secondary)]">
                Inspect demo payout projections and schedule placeholders.
              </p>
            </Card>
          </div>

          <Card
            header={
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-2 text-base font-bold text-[var(--spotza-deep-forest)]">
                  <Home className="h-4 w-4 text-[var(--spotza-emerald)]" />
                  Listed Parking Spaces ({ownerListings.length})
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => navigate(OWNER_ROUTES.DASHBOARD)}
                >
                  Manage in Dashboard
                </Button>
              </div>
            }
          >
            <div className="space-y-3">
              {ownerListings.map((space) => (
                <div
                  key={space.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-warm-white)] px-4 py-3"
                >
                  <div>
                    <p className="text-sm font-bold text-[var(--spotza-deep-forest)]">
                      {space.title}
                    </p>
                    <p className="text-xs text-[var(--spotza-text-secondary)]">
                      {space.address}
                    </p>
                  </div>
                  <Badge variant="success">{space.listingStatusLabel}</Badge>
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
          Signing out revokes your active session and blocks protected owner
          dashboards until you authenticate again.
        </p>
      </Modal>
    </Container>
  );
}
