import { useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Building2,
  CarFront,
  Home,
  LogOut,
  ShieldCheck,
  UserCog,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/src/app/AuthContext';
import { useRole, type SpotzaUserRole } from '@/src/app/RoleContext';
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  Container,
  Logo,
} from '@/src/components';
import { BRAND } from '@/src/constants/brand';
import {
  AUTH_ROUTES,
  BUSINESS_ROUTES,
  DEV_ROUTES,
  DRIVER_ROUTES,
  OWNER_ROUTES,
  PUBLIC_ROUTES,
  ROUTE_NAMESPACES,
} from '@/src/constants/routes';

const BASE_ROLE_CARDS: ReadonlyArray<{
  role: Exclude<SpotzaUserRole, 'admin'>;
  title: string;
  subtitle: string;
  description: string;
  targetRoute: string;
  ctaLabel: string;
  icon: typeof CarFront;
}> = [
  {
    role: 'driver',
    title: 'Find Parking (Driver)',
    subtitle: 'Driver Interface',
    description:
      'Search nearby parking spots, select your saved vehicle, compare rates, and preview parking sessions.',
    targetRoute: DRIVER_ROUTES.HOME,
    ctaLabel: 'Continue as Driver',
    icon: CarFront,
  },
  {
    role: 'individual-owner',
    title: 'Individual Owner',
    subtitle: 'OwnerDashboard',
    description:
      'List and manage personal or residential parking bays, view owner booking summaries, and inspect schedules.',
    targetRoute: OWNER_ROUTES.DASHBOARD,
    ctaLabel: 'Open Owner Dashboard',
    icon: Home,
  },
  {
    role: 'business-partner',
    title: 'Business Partner',
    subtitle: 'BusinessDashboard',
    description:
      'Manage multi-bay commercial garages, property fleets, partner schedules, and business account details.',
    targetRoute: BUSINESS_ROUTES.DASHBOARD,
    ctaLabel: 'Open Business Dashboard',
    icon: Building2,
  },
];

export function RoleSelectionPage() {
  const navigate = useNavigate();
  const {
    account,
    customerProfile,
    enabledRoles,
    pendingRoleRequests,
    isLiveBackend,
    isInternalAdmin,
    adminIamContext,
    enableAccountRole,
    signOut,
    requestRoleActivation,
    toggleRoleEnabledPreview,
  } = useAuth();
  const { selectInitialRole, resetRoleSessionForFreshLaunch } = useRole();

  const [activatingRole, setActivatingRole] = useState<SpotzaUserRole | null>(
    null
  );
  const [roleError, setRoleError] = useState<string | null>(null);

  const adminCard = {
    role: 'admin' as const,
    title: adminIamContext.tierLabel
      ? `Admin Command Centre (${adminIamContext.tierLabel})`
      : 'Admin',
    subtitle: 'Internal Platform Governance',
    description:
      'Operate inside the isolated Admin Command Centre according to your verified permissions and audit boundaries.',
    targetRoute: ROUTE_NAMESPACES.ADMIN,
    ctaLabel: 'Open Admin Command Centre',
    icon: ShieldCheck,
  };

  const visibleCards = isInternalAdmin
    ? [adminCard]
    : enabledRoles.includes('admin')
      ? [...BASE_ROLE_CARDS, adminCard]
      : BASE_ROLE_CARDS;

  const handleChooseRole = async (
    role: SpotzaUserRole,
    targetRoute: string
  ) => {
    setRoleError(null);
    if (isInternalAdmin && role !== 'admin') {
      setRoleError(
        'Internal Admin identities cannot open external Driver, Owner, or Partner roles.'
      );
      return;
    }

    if (role !== 'driver' && !enabledRoles.includes(role)) {
      if (role === 'admin') {
        setRoleError(
          'Admin privileges can only be assigned through an authorized administrator.'
        );
        return;
      }
      if (isLiveBackend) {
        setActivatingRole(role);
        const res = await enableAccountRole(role);
        setActivatingRole(null);
        if (!res.ok) {
          setRoleError(res.error.message);
          return;
        }
      } else {
        requestRoleActivation(role);
        return;
      }
    }

    selectInitialRole(role);
    navigate(targetRoute);
  };

  const handleSignOut = async () => {
    resetRoleSessionForFreshLaunch();
    await signOut();
    navigate(AUTH_ROUTES.SIGN_IN);
  };

  return (
    <main className="flex min-h-screen w-full items-center bg-[var(--spotza-warm-white)] py-10 text-[var(--spotza-text-primary)]">
      <Container maxWidth="xl" className="space-y-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => navigate(PUBLIC_ROUTES.HOME)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--spotza-secondary-green)] hover:text-[var(--spotza-deep-forest)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            SPOTZA Public Site
          </button>

          <Button
            variant="outline"
            size="sm"
            leftIcon={<UserCog className="h-4 w-4 text-[var(--spotza-emerald)]" />}
            onClick={() => navigate(AUTH_ROUTES.ACCOUNT)}
          >
            Account &amp; Profile Settings
          </Button>
        </div>

        <header className="space-y-3 text-center">
          <div className="flex justify-center">
            <Logo size="lg" variant="full" />
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            <Badge variant="success">
              {customerProfile?.fullName ?? 'Account'} · Session Active
            </Badge>
            <Badge variant="info" showIcon={false}>
              {isLiveBackend ? 'Supabase Verified Session' : 'Demo Preview Mode'}
            </Badge>
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[var(--spotza-deep-forest)] sm:text-3xl">
            {isInternalAdmin
              ? `${BRAND.name} Internal Admin Session`
              : `Choose your ${BRAND.name} role`}
          </h1>
          <p className="mx-auto max-w-2xl text-sm leading-relaxed text-[var(--spotza-text-secondary)] sm:text-base">
            {isInternalAdmin
              ? 'This authenticated account is an isolated internal Admin identity and operates exclusively inside the Admin Command Centre.'
              : 'One account across Driver, Individual Owner, and Business Partner roles — switching workspaces preserves your data and never signs you out.'}
          </p>
        </header>

        {roleError && (
          <Alert variant="error" title="Role Access Notice">
            {roleError}
          </Alert>
        )}

        {isInternalAdmin && (
          <Alert variant="info" title="Internal Admin Identity Isolation">
            External Driver, Individual Owner, and Business Partner roles are
            strictly disabled for internal SPOTZA Admin accounts.
          </Alert>
        )}

        {!isLiveBackend && pendingRoleRequests.length > 0 && (
          <Alert
            variant="info"
            title="Demo Mode Role Request"
          >
            Activation request prepared in Demo Mode for{' '}
            <strong>{pendingRoleRequests.join(', ')}</strong>. Toggle the demo
            checkbox below or connect Supabase credentials to persist roles in{' '}
            <code>user_roles</code>.
          </Alert>
        )}

        <section
          aria-label="Choose SPOTZA role"
          className={
            isInternalAdmin ? 'mx-auto max-w-lg' : 'grid gap-5 md:grid-cols-3'
          }
        >
          {visibleCards.map((card) => {
            const Icon = card.icon;
            const isEnabled =
              card.role === 'driver' || enabledRoles.includes(card.role);
            const isPending = pendingRoleRequests.includes(card.role);

            return (
              <Card
                key={card.role}
                padding="lg"
                className="flex flex-col justify-between border-[var(--spotza-border-subtle)] shadow-[0_10px_28px_rgba(16,45,37,0.05)]"
              >
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      aria-hidden="true"
                      className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--spotza-mint)] text-[var(--spotza-deep-forest)]"
                    >
                      <Icon className="h-6 w-6 text-[var(--spotza-emerald)]" />
                    </span>
                    {isEnabled ? (
                      <Badge variant="success">Role Enabled</Badge>
                    ) : isPending ? (
                      <Badge variant="warning">Activation Requested</Badge>
                    ) : (
                      <Badge variant="default" showIcon={false}>
                        Not Enabled Yet
                      </Badge>
                    )}
                  </div>

                  <div>
                    <h2 className="text-lg font-extrabold text-[var(--spotza-deep-forest)]">
                      {card.title}
                    </h2>
                    <p className="mt-0.5 text-xs font-semibold text-[var(--spotza-secondary-green)]">
                      {card.subtitle}
                    </p>
                    <p className="mt-2 text-sm leading-relaxed text-[var(--spotza-text-secondary)]">
                      {card.description}
                    </p>
                  </div>
                </div>

                <div className="mt-6 space-y-2.5">
                  <Button
                    variant={card.role === 'driver' ? 'primary' : 'secondary'}
                    size="lg"
                    fullWidth
                    isLoading={activatingRole === card.role}
                    rightIcon={<ArrowRight className="h-4 w-4" />}
                    onClick={() => void handleChooseRole(card.role, card.targetRoute)}
                  >
                    {isEnabled
                      ? card.ctaLabel
                      : isLiveBackend
                        ? `Enable & Open ${card.title}`
                        : isPending
                          ? 'Activation Request Recorded'
                          : 'Request Role Activation'}
                  </Button>

                  {!isLiveBackend &&
                    card.role !== 'driver' &&
                    card.role !== 'admin' && (
                      <div className="pt-1">
                        <Checkbox
                          label="Demo: Role enabled on account"
                          checked={isEnabled}
                          onChange={(e) =>
                            toggleRoleEnabledPreview(card.role, e.target.checked)
                          }
                        />
                      </div>
                    )}
                </div>
              </Card>
            );
          })}
        </section>

        <footer className="flex flex-col items-center justify-between gap-3 border-t border-[var(--spotza-border-subtle)] pt-5 text-xs text-[var(--spotza-text-secondary)] sm:flex-row">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck
              className="h-4 w-4 text-[var(--spotza-emerald)]"
              aria-hidden="true"
            />
            Account ID: {account?.accountId ?? 'Pending'} ·{' '}
            {account?.accountStatusLabel ?? 'Demo Session'}
          </span>
          <div className="flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="inline-flex items-center gap-1 font-semibold text-[var(--spotza-deep-forest)] underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--spotza-emerald)] rounded px-1"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              {isLiveBackend ? 'Sign Out' : 'Preview Sign Out (/auth)'}
            </button>
            <button
              type="button"
              onClick={() => navigate(DEV_ROUTES.COMPONENT_SHOWCASE)}
              className="inline-flex items-center gap-1 font-semibold text-[var(--spotza-secondary-green)] underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--spotza-emerald)] rounded px-1"
            >
              <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
              UI Component Showcase
            </button>
          </div>
        </footer>
      </Container>
    </main>
  );
}
