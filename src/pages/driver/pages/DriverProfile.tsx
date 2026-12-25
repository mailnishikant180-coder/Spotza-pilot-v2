import { useState } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  Bookmark,
  CalendarCheck2,
  CarFront,
  HelpCircle,
  LogOut,
  Mail,
  Phone,
  Settings,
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
  Checkbox,
  Container,
  Divider,
  Modal,
} from '@/src/components';
import { AUTH_ROUTES, DRIVER_ROUTES } from '@/src/constants/routes';
import { AccountManagementSection } from '@/src/components/account/AccountManagementSection';
import { useDriverState } from '../context/DriverStateContext';

export function DriverProfile() {
  const navigate = useNavigate();
  const { authStatus, isAuthenticated, isLiveBackend, account, customerProfile, signOut } =
    useAuth();
  const { resetRoleSessionForFreshLaunch } = useRole();
  const {
    vehicles,
    defaultVehicle,
    savedParkingIds,
    demoBookings,
    notify,
  } = useDriverState();

  const [evPreferred, setEvPreferred] = useState(true);
  const [coveredPreferred, setCoveredPreferred] = useState(false);
  const [isHelpModalOpen, setIsHelpModalOpen] = useState(false);
  const [isSignOutModalOpen, setIsSignOutModalOpen] = useState(false);
  const [isRoleModalOpen, setIsRoleModalOpen] = useState(false);

  const handleSignOutToAuthEntry = async () => {
    setIsSignOutModalOpen(false);
    resetRoleSessionForFreshLaunch();
    await signOut();
    navigate(AUTH_ROUTES.SIGN_IN);
  };

  return (
    <Container maxWidth="lg" className="space-y-6 py-6 sm:py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-extrabold tracking-tight text-[var(--spotza-deep-forest)]">
              Driver Profile
            </h1>
            <Badge
              variant={authStatus === 'authenticated' ? 'success' : 'warning'}
              showIcon={false}
            >
              {authStatus === 'authenticated'
                ? isLiveBackend
                  ? 'Verified Session'
                  : 'Demo Session'
                : 'Not Signed In'}
            </Badge>
          </div>
          <p className="mt-1 text-sm text-[var(--spotza-text-secondary)]">
            Account overview, shortcuts, multi-role switching, and preferences.
          </p>
        </div>
      </div>

      {!isLiveBackend && (
        <Alert variant="info" title="Demo Mode Active">
          Configure Supabase credentials to persist driver profile edits,
          password changes, and multi-role permissions in PostgreSQL.
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-5">
          <Card
            header={
              <div className="flex items-center gap-4">
                <Avatar
                  name={customerProfile?.fullName ?? 'Guest Preview'}
                  size="xl"
                />
                <div>
                  <h2 className="text-lg font-bold text-[var(--spotza-deep-forest)]">
                    {customerProfile?.fullName ?? 'Unauthenticated Preview'}
                  </h2>
                  <p className="text-xs font-medium text-[var(--spotza-secondary-green)]">
                    {account
                      ? `Account ID: ${account.accountId}`
                      : 'SPOTZA Single-Account Preview'}
                  </p>
                </div>
              </div>
            }
          >
            <div className="space-y-3 text-sm">
              <div className="flex items-center gap-3">
                <Mail
                  className="h-4 w-4 shrink-0 text-[var(--spotza-emerald)]"
                  aria-hidden="true"
                />
                <span className="text-[var(--spotza-text-primary)]">
                  {account?.emailPlaceholder ?? 'driver.placeholder@spotza.example'}
                </span>
              </div>
              <div className="flex items-center gap-3">
                <Phone
                  className="h-4 w-4 shrink-0 text-[var(--spotza-emerald)]"
                  aria-hidden="true"
                />
                <span className="tabular-nums text-[var(--spotza-text-secondary)]">
                  {account?.mobilePlaceholder ?? '+1 (000) 000-0199'} · Contact
                  placeholder
                </span>
              </div>
            </div>
          </Card>

          <Card
            header={
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 text-base font-bold text-[var(--spotza-deep-forest)]">
                  <ArrowLeftRight
                    className="h-4 w-4 text-[var(--spotza-emerald)]"
                    aria-hidden="true"
                  />
                  Multi-Role Switching
                </span>
                <Badge variant="success" showIcon={false}>
                  Driver Active
                </Badge>
              </div>
            }
          >
            <p className="text-sm leading-relaxed text-[var(--spotza-text-secondary)]">
              Use Driver, Individual Owner, and Business Partner modes from the
              same account without signing out. Your vehicles, saved spaces, and
              bookings stay preserved.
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
                Switch Role (Owner / Partner)
              </Button>
              <Button
                variant="outline"
                size="sm"
                fullWidth
                leftIcon={<LogOut className="h-4 w-4" />}
                onClick={() => setIsSignOutModalOpen(true)}
              >
                Sign Out (Preview Auth Entry)
              </Button>
            </div>
          </Card>

          <Card
            header={
              <div className="flex items-center gap-2">
                <HelpCircle
                  className="h-4 w-4 text-[var(--spotza-emerald)]"
                  aria-hidden="true"
                />
                <h2 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                  Help &amp; Support Placeholder
                </h2>
              </div>
            }
          >
            <p className="text-sm leading-relaxed text-[var(--spotza-text-secondary)]">
              Access driver onboarding guidance and demo walkthrough notes. Live
              support ticketing is reserved for a later phase.
            </p>
            <div className="mt-4">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setIsHelpModalOpen(true)}
              >
                Open Support Placeholder
              </Button>
            </div>
          </Card>
        </div>

        <div className="space-y-6 lg:col-span-7">
          <div className="grid gap-4 sm:grid-cols-3">
            <Card
              interactive
              onClick={() => navigate(DRIVER_ROUTES.VEHICLES)}
              header={
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-2 text-sm font-bold text-[var(--spotza-deep-forest)]">
                    <CarFront className="h-4 w-4 text-[var(--spotza-emerald)]" />
                    Vehicles
                  </span>
                  <Badge variant="success" showIcon={false}>
                    {vehicles.length}
                  </Badge>
                </div>
              }
            >
              <p className="text-xs text-[var(--spotza-text-secondary)]">
                Default:{' '}
                <strong className="text-[var(--spotza-deep-forest)]">
                  {defaultVehicle ? defaultVehicle.label : 'None'}
                </strong>
              </p>
              <div className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-[var(--spotza-secondary-green)]">
                <span>Manage garage</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </div>
            </Card>

            <Card
              interactive
              onClick={() => navigate(DRIVER_ROUTES.BOOKINGS)}
              header={
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-2 text-sm font-bold text-[var(--spotza-deep-forest)]">
                    <CalendarCheck2 className="h-4 w-4 text-[var(--spotza-emerald)]" />
                    Bookings
                  </span>
                  <Badge variant="default" showIcon={false}>
                    {demoBookings.length}
                  </Badge>
                </div>
              }
            >
              <p className="text-xs text-[var(--spotza-text-secondary)]">
                Upcoming, active, completed &amp; cancelled demos.
              </p>
              <div className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-[var(--spotza-secondary-green)]">
                <span>View bookings</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </div>
            </Card>

            <Card
              interactive
              onClick={() => navigate(DRIVER_ROUTES.SAVED)}
              header={
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-2 text-sm font-bold text-[var(--spotza-deep-forest)]">
                    <Bookmark className="h-4 w-4 text-[var(--spotza-emerald)]" />
                    Saved Spots
                  </span>
                  <Badge variant="info" showIcon={false}>
                    {savedParkingIds.length}
                  </Badge>
                </div>
              }
            >
              <p className="text-xs text-[var(--spotza-text-secondary)]">
                Quick-access bookmarked parking locations.
              </p>
              <div className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-[var(--spotza-secondary-green)]">
                <span>View saved</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </div>
            </Card>
          </div>

          <Card
            header={
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 text-base font-bold text-[var(--spotza-deep-forest)]">
                  <Settings className="h-4 w-4 text-[var(--spotza-emerald)]" />
                  Settings Placeholder
                </span>
                <Badge variant="default" showIcon={false}>
                  Local Only
                </Badge>
              </div>
            }
          >
            <div className="space-y-2">
              <Checkbox
                label="Prioritize EV charging bays in preview"
                description="Session-only preference toggle placeholder."
                checked={evPreferred}
                onChange={(e) => {
                  setEvPreferred(e.target.checked);
                  notify(
                    'info',
                    'Preference Updated',
                    'Placeholder setting updated for this session only.'
                  );
                }}
              />
              <Divider spacing="none" />
              <Checkbox
                label="Prefer covered parking structures"
                description="Session-only preference toggle placeholder."
                checked={coveredPreferred}
                onChange={(e) => {
                  setCoveredPreferred(e.target.checked);
                  notify(
                    'info',
                    'Preference Updated',
                    'Placeholder setting updated for this session only.'
                  );
                }}
              />
            </div>
          </Card>
          {isAuthenticated && <AccountManagementSection />}
        </div>
      </div>

      <RoleSwitcherModal
        isOpen={isRoleModalOpen}
        onClose={() => setIsRoleModalOpen(false)}
      />

      <Modal
        isOpen={isHelpModalOpen}
        onClose={() => setIsHelpModalOpen(false)}
        title="Help &amp; Support Placeholder"
        description="Structure 03 Driver Interface Reference"
        footer={
          <Button
            variant="primary"
            size="sm"
            onClick={() => setIsHelpModalOpen(false)}
          >
            Close
          </Button>
        }
      >
        <div className="space-y-3 text-sm text-[var(--spotza-text-secondary)]">
          <p>
            This SPOTZA Driver Interface preview demonstrates auth-ready entry
            routing, multi-role switching, search filtering, vehicle garage CRUD,
            saved spaces, quick booking previews, and categorized booking
            history using local frontend state.
          </p>
          <p>
            Live customer support chat, phone callbacks, and dispute tickets will be
            connected alongside backend services in future structures.
          </p>
        </div>
      </Modal>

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
              onClick={() => void handleSignOutToAuthEntry()}
            >
              Sign Out
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => setIsSignOutModalOpen(false)}
            >
              Stay in Driver Mode
            </Button>
          </>
        }
      >
        <p className="text-sm leading-relaxed text-[var(--spotza-text-secondary)]">
          Switching between Driver, Individual Owner, and Business Partner roles
          does not sign you out. Signing out revokes your active session and
          returns you to the Sign In screen.
        </p>
      </Modal>
    </Container>
  );
}
