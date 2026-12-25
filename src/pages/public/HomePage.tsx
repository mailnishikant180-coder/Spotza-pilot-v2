import { useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Building2,
  CalendarCheck2,
  CarFront,
  Compass,
  Layers,
  MapPin,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/src/app/AuthContext';
import { useRole } from '@/src/app/RoleContext';
import { Badge, Button, Card, Container, Divider } from '@/src/components';
import { useDocumentMeta } from '@/src/hooks/useDocumentMeta';
import {
  AUTH_ROUTES,
  DRIVER_ROUTES,
  OWNER_ROUTES,
  PUBLIC_ROUTES,
} from '@/src/constants/routes';
import { cn } from '@/src/utils/cn';

type HowItWorksAudience = 'drivers' | 'owners' | 'partners';

const HOW_IT_WORKS_TRACKS: Record<
  HowItWorksAudience,
  {
    label: string;
    summary: string;
    steps: readonly string[];
  }
> = {
  drivers: {
    label: 'For Drivers',
    summary:
      'Find nearby spaces by area or device location and preview your parking total in seconds.',
    steps: [
      'Discover nearby parking',
      'Compare parking options',
      'Choose duration',
      'Book parking',
    ],
  },
  owners: {
    label: 'For Owners',
    summary:
      'Publish unused residential driveways or private bays and adjust availability anytime.',
    steps: [
      'List unused parking spaces',
      'Set availability and pricing',
      'Manage bookings',
      'Monitor utilization',
    ],
  },
  partners: {
    label: 'For Business Partners',
    summary:
      'Coordinate multi-bay garages, commercial lots, and fleet properties from one account.',
    steps: [
      'Manage multiple properties',
      'Monitor parking inventory',
      'Track utilization',
      'Review booking performance',
    ],
  },
};

const FEATURE_HIGHLIGHTS = [
  {
    title: 'Smart parking discovery',
    description:
      'Filter parking listings by coverage, facilities, vehicle compatibility, and demo availability.',
    status: 'Available in Preview',
    variant: 'success' as const,
    icon: Compass,
  },
  {
    title: 'Location-based search',
    description:
      'One-time device GPS capture with accuracy display and manual area override.',
    status: 'Available in Preview',
    variant: 'success' as const,
    icon: MapPin,
  },
  {
    title: 'Parking inventory management',
    description:
      'Organize individual spaces and multi-bay commercial properties under one account.',
    status: 'Preview · Live Sync Coming Soon',
    variant: 'info' as const,
    icon: Layers,
  },
  {
    title: 'Utilization analytics',
    description:
      'Track estimated occupancy and booking performance across properties.',
    status: 'Coming Soon',
    variant: 'warning' as const,
    icon: BarChart3,
  },
  {
    title: 'Multi-role account system',
    description:
      'Switch between Driver, Individual Owner, and Business Partner without signing out.',
    status: 'Available · Auth in Structure 07',
    variant: 'info' as const,
    icon: UserCheck,
  },
  {
    title: 'Simple booking experience',
    description:
      'Select saved vehicles, duration presets, and inspect live price previews.',
    status: 'Preview · Live Checkout Coming Soon',
    variant: 'warning' as const,
    icon: CalendarCheck2,
  },
] as const;

export function HomePage() {
  useDocumentMeta({
    title: 'SPOTZA — Find Your Spot. | Smart Parking Marketplace',
    description:
      'Discover convenient parking spaces near you, list unused bays, and manage commercial parking properties with SPOTZA.',
  });

  const navigate = useNavigate();
  const { isAuthenticated } = useAuth();
  const { switchRole } = useRole();
  const [heroImageError, setHeroImageError] = useState(false);
  const [selectedTrack, setSelectedTrack] =
    useState<HowItWorksAudience>('drivers');

  const handleFindParking = () => {
    switchRole('driver');
    navigate(DRIVER_ROUTES.HOME);
  };

  const handleListYourSpace = () => {
    navigate(PUBLIC_ROUTES.LIST_YOUR_SPACE);
  };

  const handleOwnerShortcut = () => {
    if (isAuthenticated) {
      switchRole('individual-owner');
      navigate(OWNER_ROUTES.DASHBOARD);
      return;
    }
    navigate(AUTH_ROUTES.SIGN_IN);
  };

  const currentTrack = HOW_IT_WORKS_TRACKS[selectedTrack];

  return (
    <div>
      {/* Hero Section */}
      <section className="border-b border-[var(--spotza-border-subtle)] bg-[var(--spotza-white)] py-12 sm:py-16 lg:py-20">
        <Container maxWidth="xl">
          <div className="grid items-center gap-10 lg:grid-cols-12 lg:gap-12">
            <div className="space-y-6 lg:col-span-6">
              <p className="text-xs font-bold tracking-wide text-[var(--spotza-secondary-green)]">
                Smart Parking Marketplace · Drivers, Owners &amp; Partners
              </p>

              <h1 className="max-w-xl text-4xl font-extrabold tracking-tight text-[var(--spotza-deep-forest)] sm:text-5xl lg:text-[3.5rem] lg:leading-[1.08] [text-wrap:balance]">
                Find Your Spot.
              </h1>

              <p className="max-w-xl text-base leading-relaxed text-[var(--spotza-text-secondary)] sm:text-lg">
                Discover convenient parking spaces near you. Book with
                confidence. Make every journey easier.
              </p>

              <div className="flex flex-col gap-3 pt-1 sm:flex-row sm:items-center">
                <Button
                  variant="primary"
                  size="lg"
                  rightIcon={<ArrowRight className="h-4 w-4" />}
                  onClick={handleFindParking}
                >
                  Find Parking
                </Button>
                <Button
                  variant="outline"
                  size="lg"
                  onClick={handleListYourSpace}
                >
                  List Your Space
                </Button>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-2 text-xs font-medium text-[var(--spotza-text-secondary)]">
                <span>One account for Drivers, Owners &amp; Partners</span>
                <span aria-hidden="true">·</span>
                <span>Pre-launch interface preview</span>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="relative aspect-[16/9] w-full overflow-hidden rounded-2xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-deep-forest)] shadow-[0_16px_40px_rgba(16,45,37,0.1)]">
                {!heroImageError ? (
                  <img
                    src="/src/assets/images/hero_spotza_parking_1797364628487.jpg"
                    alt="Modern SPOTZA smart urban parking plaza with covered timber canopy and EV bays"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    onError={() => setHeroImageError(true)}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-[var(--spotza-deep-forest)] to-[var(--spotza-secondary-green)] p-8 text-center text-[var(--spotza-mint)]">
                    <CarFront className="mb-3 h-10 w-10 text-[var(--spotza-emerald)]" />
                    <p className="text-lg font-bold">SPOTZA Smart Parking</p>
                    <p className="mt-1 text-xs opacity-85">
                      Convenient discovery for urban drivers and space owners
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </Container>
      </section>

      {/* A. How SPOTZA Works */}
      <section className="py-14 sm:py-18">
        <Container maxWidth="xl" className="space-y-8">
          <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
            <div className="space-y-2">
              <h2 className="text-2xl font-extrabold tracking-tight text-[var(--spotza-deep-forest)] sm:text-3xl">
                How SPOTZA Works
              </h2>
              <p className="max-w-2xl text-sm text-[var(--spotza-text-secondary)] sm:text-base">
                Designed around one unified platform serving drivers, individual
                parking owners, and commercial property partners.
              </p>
            </div>

            <div
              role="tablist"
              aria-label="Choose SPOTZA audience workflow"
              className="inline-flex flex-wrap gap-1 rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-white)] p-1"
            >
              {(['drivers', 'owners', 'partners'] as const).map((trackKey) => (
                <button
                  key={trackKey}
                  type="button"
                  role="tab"
                  aria-selected={selectedTrack === trackKey}
                  onClick={() => setSelectedTrack(trackKey)}
                  className={cn(
                    'min-h-[40px] whitespace-nowrap rounded-lg px-4 text-xs font-semibold transition-colors sm:text-sm',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--spotza-emerald)]',
                    selectedTrack === trackKey
                      ? 'bg-[var(--spotza-deep-forest)] text-[var(--spotza-white)]'
                      : 'text-[var(--spotza-text-secondary)] hover:text-[var(--spotza-deep-forest)]'
                  )}
                >
                  {HOW_IT_WORKS_TRACKS[trackKey].label}
                </button>
              ))}
            </div>
          </div>

          <Card padding="lg">
            <div className="space-y-6">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="text-lg font-bold text-[var(--spotza-deep-forest)]">
                    {currentTrack.label}
                  </h3>
                  <p className="text-sm text-[var(--spotza-text-secondary)]">
                    {currentTrack.summary}
                  </p>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  rightIcon={<ArrowRight className="h-4 w-4" />}
                  onClick={() => navigate(PUBLIC_ROUTES.HOW_IT_WORKS)}
                >
                  Full Journey Details
                </Button>
              </div>

              <Divider spacing="none" />

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {currentTrack.steps.map((step, index) => (
                  <div
                    key={step}
                    className="rounded-xl bg-[var(--spotza-warm-white)] p-4"
                  >
                    <p className="text-xs font-bold tabular-nums text-[var(--spotza-secondary-green)]">
                      0{index + 1}.
                    </p>
                    <p className="mt-1.5 text-sm font-bold text-[var(--spotza-deep-forest)]">
                      {step}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </Card>
        </Container>
      </section>

      {/* B. Benefits */}
      <section className="border-y border-[var(--spotza-border-subtle)] bg-[var(--spotza-white)] py-14 sm:py-18">
        <Container maxWidth="xl" className="space-y-8">
          <div className="space-y-2">
            <h2 className="text-2xl font-extrabold tracking-tight text-[var(--spotza-deep-forest)] sm:text-3xl">
              Built for Every Side of Urban Parking
            </h2>
            <p className="max-w-2xl text-sm text-[var(--spotza-text-secondary)] sm:text-base">
              Clear workflows tailored to daily commuters, neighborhood hosts,
              and multi-site commercial operators.
            </p>
          </div>

          <div className="grid gap-6 lg:grid-cols-3">
            <Card
              padding="lg"
              header={
                <div className="flex items-center gap-3">
                  <span
                    aria-hidden="true"
                    className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--spotza-mint)] text-[var(--spotza-deep-forest)]"
                  >
                    <CarFront className="h-5 w-5 text-[var(--spotza-emerald)]" />
                  </span>
                  <h3 className="text-lg font-bold text-[var(--spotza-deep-forest)]">
                    Driver Benefits
                  </h3>
                </div>
              }
              footer={
                <Button
                  variant="ghost"
                  size="sm"
                  rightIcon={<ArrowRight className="h-4 w-4" />}
                  onClick={handleFindParking}
                >
                  Explore Driver Preview
                </Button>
              }
            >
              <ul className="space-y-2.5 text-sm text-[var(--spotza-text-secondary)]">
                <li>Convenient parking discovery</li>
                <li>Transparent pricing</li>
                <li>Easy booking experience</li>
                <li>Saved parking spaces</li>
              </ul>
            </Card>

            <Card
              padding="lg"
              header={
                <div className="flex items-center gap-3">
                  <span
                    aria-hidden="true"
                    className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--spotza-mint)] text-[var(--spotza-deep-forest)]"
                  >
                    <ShieldCheck className="h-5 w-5 text-[var(--spotza-emerald)]" />
                  </span>
                  <h3 className="text-lg font-bold text-[var(--spotza-deep-forest)]">
                    Owner Benefits
                  </h3>
                </div>
              }
              footer={
                <Button
                  variant="ghost"
                  size="sm"
                  rightIcon={<ArrowRight className="h-4 w-4" />}
                  onClick={handleOwnerShortcut}
                >
                  Open Owner Workspace
                </Button>
              }
            >
              <ul className="space-y-2.5 text-sm text-[var(--spotza-text-secondary)]">
                <li>Monetize unused parking</li>
                <li>Manage availability</li>
                <li>Monitor parking utilization</li>
                <li>View estimated earnings</li>
              </ul>
            </Card>

            <Card
              padding="lg"
              header={
                <div className="flex items-center gap-3">
                  <span
                    aria-hidden="true"
                    className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--spotza-mint)] text-[var(--spotza-deep-forest)]"
                  >
                    <Building2 className="h-5 w-5 text-[var(--spotza-emerald)]" />
                  </span>
                  <h3 className="text-lg font-bold text-[var(--spotza-deep-forest)]">
                    Business Benefits
                  </h3>
                </div>
              }
              footer={
                <Button
                  variant="ghost"
                  size="sm"
                  rightIcon={<ArrowRight className="h-4 w-4" />}
                  onClick={() => navigate(PUBLIC_ROUTES.BUSINESS_PARTNERS)}
                >
                  Explore Partner Tools
                </Button>
              }
            >
              <ul className="space-y-2.5 text-sm text-[var(--spotza-text-secondary)]">
                <li>Manage multiple parking properties</li>
                <li>Monitor inventory</li>
                <li>Improve parking utilization</li>
                <li>Access centralized management</li>
              </ul>
            </Card>
          </div>
        </Container>
      </section>

      {/* C. Feature Highlights */}
      <section className="py-14 sm:py-18">
        <Container maxWidth="xl" className="space-y-8">
          <div className="space-y-2">
            <h2 className="text-2xl font-extrabold tracking-tight text-[var(--spotza-deep-forest)] sm:text-3xl">
              Platform Feature Highlights
            </h2>
            <p className="max-w-2xl text-sm text-[var(--spotza-text-secondary)] sm:text-base">
              An honest overview of interactive features currently available in
              preview versus capabilities arriving with backend structures.
            </p>
          </div>

          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURE_HIGHLIGHTS.map((item) => {
              const Icon = item.icon;
              return (
                <Card key={item.title} padding="md">
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        aria-hidden="true"
                        className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--spotza-mint)] text-[var(--spotza-deep-forest)]"
                      >
                        <Icon className="h-4 w-4 text-[var(--spotza-emerald)]" />
                      </span>
                      <Badge variant={item.variant} showIcon={false}>
                        {item.status}
                      </Badge>
                    </div>
                    <h3 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                      {item.title}
                    </h3>
                    <p className="text-sm leading-relaxed text-[var(--spotza-text-secondary)]">
                      {item.description}
                    </p>
                  </div>
                </Card>
              );
            })}
          </div>
        </Container>
      </section>

      {/* D. Final Call to Action */}
      <section className="pb-16">
        <Container maxWidth="xl">
          <div className="rounded-2xl bg-[var(--spotza-deep-forest)] px-6 py-12 text-center text-[var(--spotza-white)] sm:px-12 sm:py-16">
            <h2 className="mx-auto max-w-xl text-3xl font-extrabold tracking-tight sm:text-4xl [text-wrap:balance]">
              Your parking space is waiting.
            </h2>
            <p className="mx-auto mt-3 max-w-lg text-sm leading-relaxed text-[var(--spotza-mint)]/85 sm:text-base">
              Explore the SPOTZA driver preview or learn how parking owners and
              commercial partners manage inventory on one unified platform.
            </p>
            <div className="mt-7 flex flex-col justify-center gap-3 sm:flex-row">
              <Button
                variant="primary"
                size="lg"
                rightIcon={<ArrowRight className="h-4 w-4" />}
                onClick={handleFindParking}
              >
                Find Parking
              </Button>
              <Button
                variant="outline"
                size="lg"
                className="border-white/30 bg-transparent text-white hover:bg-white/10"
                onClick={() => navigate(PUBLIC_ROUTES.BUSINESS_PARTNERS)}
              >
                Become a Parking Partner
              </Button>
            </div>
          </div>
        </Container>
      </section>
    </div>
  );
}
