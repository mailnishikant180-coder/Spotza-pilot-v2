import { useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  CalendarCheck2,
  Clock,
  Home,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/src/app/AuthContext';
import { useRole } from '@/src/app/RoleContext';
import { Alert, Button, Card, Container } from '@/src/components';
import { AUTH_ROUTES, OWNER_ROUTES } from '@/src/constants/routes';
import { FAQ_CATEGORIES } from '@/src/data/publicSiteConfig';
import { useDocumentMeta } from '@/src/hooks/useDocumentMeta';

export function ListYourSpacePage() {
  useDocumentMeta({
    title: 'List Your Space — Individual Owners | SPOTZA',
    description:
      'Turn unused driveways or private parking bays into an opportunity with SPOTZA owner availability and listing tools.',
  });

  const navigate = useNavigate();
  const { isAuthenticated } = useAuth();
  const { switchRole } = useRole();
  const [imageError, setImageError] = useState(false);

  const ownerFaqs =
    FAQ_CATEGORIES.find((category) => category.id === 'owners')?.items ?? [];

  const handleEnterOwnerJourney = () => {
    if (isAuthenticated) {
      switchRole('individual-owner');
      navigate(OWNER_ROUTES.DASHBOARD);
      return;
    }
    navigate(AUTH_ROUTES.SIGN_IN);
  };

  return (
    <div className="py-12 sm:py-16">
      <Container maxWidth="xl" className="space-y-14">
        <section className="grid items-center gap-10 lg:grid-cols-12">
          <div className="space-y-5 lg:col-span-6">
            <p className="text-xs font-bold tracking-wide text-[var(--spotza-secondary-green)]">
              For Individual Parking Owners
            </p>
            <h1 className="text-3xl font-extrabold tracking-tight text-[var(--spotza-deep-forest)] sm:text-4xl lg:text-5xl [text-wrap:balance]">
              Turn Your Empty Parking Space Into an Opportunity.
            </h1>
            <p className="text-sm leading-relaxed text-[var(--spotza-text-secondary)] sm:text-base">
              Share an unused residential driveway, covered carport, or private
              urban bay using the same SPOTZA account you use as a driver. You
              stay in control of schedule, pricing, and availability.
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <Button
                variant="primary"
                size="lg"
                rightIcon={<ArrowRight className="h-4 w-4" />}
                onClick={handleEnterOwnerJourney}
              >
                List Your Space
              </Button>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="aspect-[4/3] w-full overflow-hidden rounded-2xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-deep-forest)] shadow-[0_14px_34px_rgba(16,45,37,0.08)]">
              {!imageError ? (
                <img
                  src="/src/assets/images/parking_private_driveway_1797360387654.jpg"
                  alt="Clean residential paved parking space prepared for individual owner listing"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  onError={() => setImageError(true)}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-[var(--spotza-deep-forest)] to-[var(--spotza-secondary-green)] p-8 text-center text-[var(--spotza-mint)]">
                  <Home className="mb-3 h-9 w-9 text-[var(--spotza-emerald)]" />
                  <p className="text-base font-bold">Individual Owner Spaces</p>
                </div>
              )}
            </div>
          </div>
        </section>

        <Alert variant="info" title="Transparent Pre-Launch Disclosure">
          SPOTZA does not guarantee bookings, demand volume, or specific earnings.
          Commission models and payout verification will be published alongside
          Structure 06/07 backend launch.
        </Alert>

        <section id="owner-benefits" className="space-y-6">
          <div className="space-y-2">
            <h2 className="text-2xl font-extrabold tracking-tight text-[var(--spotza-deep-forest)]">
              How Owner Listing &amp; Management Works
            </h2>
            <p className="max-w-2xl text-sm text-[var(--spotza-text-secondary)]">
              Designed for homeowners and individual bay holders who want
              straightforward control without complex setup.
            </p>
          </div>

          <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-4">
            <Card padding="md">
              <Home className="mb-3 h-5 w-5 text-[var(--spotza-emerald)]" />
              <h3 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                Add Space Details
              </h3>
              <p className="mt-1.5 text-sm text-[var(--spotza-text-secondary)]">
                Describe location, coverage (covered or uncovered), and supported
                vehicle sizes.
              </p>
            </Card>
            <Card padding="md">
              <Clock className="mb-3 h-5 w-5 text-[var(--spotza-emerald)]" />
              <h3 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                Availability Control
              </h3>
              <p className="mt-1.5 text-sm text-[var(--spotza-text-secondary)]">
                Keep your space open during work hours or pause it whenever your
                household needs the spot.
              </p>
            </Card>
            <Card padding="md">
              <CalendarCheck2 className="mb-3 h-5 w-5 text-[var(--spotza-emerald)]" />
              <h3 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                Owner Dashboard
              </h3>
              <p className="mt-1.5 text-sm text-[var(--spotza-text-secondary)]">
                Review active listings, upcoming bookings, and account-scoped
                activity in one place.
              </p>
            </Card>
            <Card padding="md">
              <BarChart3 className="mb-3 h-5 w-5 text-[var(--spotza-emerald)]" />
              <h3 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                Utilization Tracking
              </h3>
              <p className="mt-1.5 text-sm text-[var(--spotza-text-secondary)]">
                Monitor how often bays are requested and inspect estimated
                monthly projections as telemetry connects.
              </p>
            </Card>
          </div>
        </section>

        <section className="space-y-6">
          <h2 className="text-2xl font-extrabold tracking-tight text-[var(--spotza-deep-forest)]">
            Individual Owner FAQs
          </h2>
          <div className="grid gap-4 md:grid-cols-2">
            {ownerFaqs.map((faq) => (
              <Card key={faq.id} padding="md">
                <h3 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                  {faq.question}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-[var(--spotza-text-secondary)]">
                  {faq.answer}
                </p>
              </Card>
            ))}
          </div>
        </section>

        <div className="flex flex-col items-start justify-between gap-4 rounded-2xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-white)] p-8 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-xl font-extrabold text-[var(--spotza-deep-forest)]">
              Ready to explore the owner workspace?
            </h2>
            <p className="mt-1 text-sm text-[var(--spotza-text-secondary)]">
              Enter Owner Dashboard directly with your SPOTZA preview account.
            </p>
          </div>
          <Button
            variant="primary"
            size="lg"
            rightIcon={<ArrowRight className="h-4 w-4" />}
            onClick={handleEnterOwnerJourney}
          >
            List Your Space
          </Button>
        </div>
      </Container>
    </div>
  );
}
