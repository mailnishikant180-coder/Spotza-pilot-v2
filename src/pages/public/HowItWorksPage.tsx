import { ArrowRight, Building2, CarFront, Home } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/src/app/AuthContext';
import { useRole } from '@/src/app/RoleContext';
import { Alert, Badge, Button, Card, Container } from '@/src/components';
import {
  AUTH_ROUTES,
  BUSINESS_ROUTES,
  DRIVER_ROUTES,
  OWNER_ROUTES,
} from '@/src/constants/routes';
import { useDocumentMeta } from '@/src/hooks/useDocumentMeta';

interface JourneyStep {
  label: string;
  availability: 'Preview Available' | 'Structure 06/07 Planned';
}

const DRIVER_JOURNEY: readonly JourneyStep[] = [
  { label: '1. Open SPOTZA.', availability: 'Preview Available' },
  { label: '2. Select Find Parking.', availability: 'Preview Available' },
  { label: '3. Choose a location.', availability: 'Preview Available' },
  {
    label: '4. Discover available parking options.',
    availability: 'Preview Available',
  },
  { label: '5. Select a parking space.', availability: 'Preview Available' },
  { label: '6. Choose duration and vehicle.', availability: 'Preview Available' },
  {
    label: '7. Review and confirm booking when booking functionality is available.',
    availability: 'Structure 06/07 Planned',
  },
];

const OWNER_JOURNEY: readonly JourneyStep[] = [
  { label: '1. Open SPOTZA.', availability: 'Preview Available' },
  { label: '2. Select List & Manage Parking.', availability: 'Preview Available' },
  { label: '3. Enter parking information.', availability: 'Preview Available' },
  {
    label: '4. Add location manually or use GPS.',
    availability: 'Structure 06/07 Planned',
  },
  {
    label: '5. Configure pricing and availability.',
    availability: 'Preview Available',
  },
  {
    label: '6. Manage listings and bookings.',
    availability: 'Preview Available',
  },
  {
    label: '7. Monitor utilization.',
    availability: 'Structure 06/07 Planned',
  },
];

const PARTNER_JOURNEY: readonly JourneyStep[] = [
  {
    label: '1. Register or access an existing account.',
    availability: 'Structure 06/07 Planned',
  },
  { label: '2. Select Business Partner.', availability: 'Preview Available' },
  { label: '3. Add properties.', availability: 'Preview Available' },
  { label: '4. Add parking inventory.', availability: 'Preview Available' },
  {
    label: '5. Configure availability.',
    availability: 'Structure 06/07 Planned',
  },
  {
    label: '6. Monitor bookings and utilization.',
    availability: 'Preview Available',
  },
  {
    label: '7. Review performance.',
    availability: 'Structure 06/07 Planned',
  },
];

function JourneySection({
  id,
  title,
  subtitle,
  icon: Icon,
  steps,
  ctaLabel,
  onCta,
}: {
  id: string;
  title: string;
  subtitle: string;
  icon: typeof CarFront;
  steps: readonly JourneyStep[];
  ctaLabel: string;
  onCta: () => void;
}) {
  return (
    <Card
      padding="lg"
      header={
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <span
              aria-hidden="true"
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--spotza-mint)] text-[var(--spotza-deep-forest)]"
            >
              <Icon className="h-5 w-5 text-[var(--spotza-emerald)]" />
            </span>
            <div>
              <h2 id={id} className="text-lg font-extrabold text-[var(--spotza-deep-forest)]">
                {title}
              </h2>
              <p className="text-xs text-[var(--spotza-text-secondary)]">
                {subtitle}
              </p>
            </div>
          </div>

          <Button
            variant="outline"
            size="sm"
            rightIcon={<ArrowRight className="h-4 w-4" />}
            onClick={onCta}
          >
            {ctaLabel}
          </Button>
        </div>
      }
    >
      <ol className="space-y-3">
        {steps.map((step) => (
          <li
            key={step.label}
            className="flex flex-col justify-between gap-2 rounded-xl bg-[var(--spotza-warm-white)] px-4 py-3 sm:flex-row sm:items-center"
          >
            <span className="text-sm font-semibold text-[var(--spotza-deep-forest)]">
              {step.label}
            </span>
            <Badge
              variant={
                step.availability === 'Preview Available' ? 'success' : 'warning'
              }
              showIcon={false}
            >
              {step.availability}
            </Badge>
          </li>
        ))}
      </ol>
    </Card>
  );
}

export function HowItWorksPage() {
  useDocumentMeta({
    title: 'How It Works — SPOTZA',
    description:
      'Step-by-step journeys for Drivers, Individual Owners, and Business Partners using the SPOTZA smart parking platform.',
  });

  const navigate = useNavigate();
  const { isAuthenticated } = useAuth();
  const { switchRole } = useRole();

  const openProtectedRole = (
    role: 'individual-owner' | 'business-partner',
    target: string
  ) => {
    if (isAuthenticated) {
      switchRole(role);
      navigate(target);
      return;
    }
    navigate(AUTH_ROUTES.SIGN_IN);
  };

  return (
    <div className="py-12 sm:py-16">
      <Container maxWidth="lg" className="space-y-10">
        <header className="space-y-3">
          <p className="text-xs font-bold tracking-wide text-[var(--spotza-secondary-green)]">
            Three Roles · One Account
          </p>
          <h1 className="text-3xl font-extrabold tracking-tight text-[var(--spotza-deep-forest)] sm:text-4xl">
            How SPOTZA Works
          </h1>
          <p className="max-w-2xl text-sm leading-relaxed text-[var(--spotza-text-secondary)] sm:text-base">
            Follow the complete journeys for Drivers, Individual Owners, and
            Business Partners. Each step indicates whether it is active in the
            frontend preview or scheduled for upcoming backend and auth
            structures.
          </p>
        </header>

        <Alert variant="info" title="Preview vs Planned Functionality">
          Steps marked <strong>Preview Available</strong> can be explored
          interactively today using demo data. Steps marked{' '}
          <strong>Structure 06/07 Planned</strong> require live database,
          payment, or authentication services.
        </Alert>

        <div className="space-y-8">
          <JourneySection
            id="journey-drivers"
            title="A. For Drivers"
            subtitle="Discover, compare, and preview parking bookings"
            icon={CarFront}
            steps={DRIVER_JOURNEY}
            ctaLabel="Open Driver Interface"
            onCta={() => {
              switchRole('driver');
              navigate(DRIVER_ROUTES.HOME);
            }}
          />

          <JourneySection
            id="journey-owners"
            title="B. For Individual Owners"
            subtitle="Publish personal spaces and manage availability"
            icon={Home}
            steps={OWNER_JOURNEY}
            ctaLabel="Open OwnerDashboard"
            onCta={() =>
              openProtectedRole('individual-owner', OWNER_ROUTES.DASHBOARD)
            }
          />

          <JourneySection
            id="journey-partners"
            title="C. For Business Partners"
            subtitle="Coordinate commercial properties and multi-bay inventory"
            icon={Building2}
            steps={PARTNER_JOURNEY}
            ctaLabel="Open BusinessDashboard"
            onCta={() =>
              openProtectedRole('business-partner', BUSINESS_ROUTES.DASHBOARD)
            }
          />
        </div>
      </Container>
    </div>
  );
}
