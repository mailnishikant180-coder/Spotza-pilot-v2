import { ArrowRight, Building2, CarFront, Home } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Alert, Button, Card, Container } from '@/src/components';
import { BRAND } from '@/src/constants/brand';
import { PUBLIC_ROUTES } from '@/src/constants/routes';
import { useDocumentMeta } from '@/src/hooks/useDocumentMeta';

export function AboutPage() {
  useDocumentMeta({
    title: 'About Us — SPOTZA',
    description:
      'Learn about SPOTZA, our mission to simplify urban parking, and our unified ecosystem for drivers, owners, and commercial partners.',
  });

  const navigate = useNavigate();

  return (
    <div className="py-12 sm:py-16">
      <Container maxWidth="lg" className="space-y-10">
        <header className="space-y-3">
          <p className="text-xs font-bold tracking-wide text-[var(--spotza-secondary-green)]">
            Developing Platform · Smart Mobility
          </p>
          <h1 className="text-3xl font-extrabold tracking-tight text-[var(--spotza-deep-forest)] sm:text-4xl">
            About {BRAND.name}
          </h1>
          <p className="max-w-2xl text-sm leading-relaxed text-[var(--spotza-text-secondary)] sm:text-base">
            SPOTZA is a developing smart parking marketplace built to connect
            urban drivers looking for reliable parking with individual space
            owners and commercial property operators.
          </p>
        </header>

        <Alert variant="info" title="Pre-Launch Platform Status">
          SPOTZA is currently in staged development and frontend verification.
          No live marketplace launch, company registration claims, awards, or
          commercial partnerships are represented on this site.
        </Alert>

        <div className="grid gap-6 md:grid-cols-2">
          <Card
            padding="lg"
            header={
              <h2 className="text-lg font-extrabold text-[var(--spotza-deep-forest)]">
                The Parking Problem We Aim to Solve
              </h2>
            }
          >
            <p className="text-sm leading-relaxed text-[var(--spotza-text-secondary)]">
              Drivers spend unnecessary time circling busy streets while private
              driveways, residential bays, and off-peak commercial lots remain
              underutilized nearby. Fragmented tools make discovering, comparing,
              and coordinating space usage harder than it needs to be.
            </p>
          </Card>

          <Card
            padding="lg"
            header={
              <h2 className="text-lg font-extrabold text-[var(--spotza-deep-forest)]">
                Our Product Approach
              </h2>
            }
          >
            <p className="text-sm leading-relaxed text-[var(--spotza-text-secondary)]">
              We are building SPOTZA incrementally with clean mobile-first
              workflows, transparent pricing previews, privacy-respecting
              one-time GPS location checks, and a unified account architecture
              supporting multiple roles without separate logins.
            </p>
          </Card>

          <Card
            padding="lg"
            header={
              <h2 className="text-lg font-extrabold text-[var(--spotza-deep-forest)]">
                Mission
              </h2>
            }
          >
            <p className="text-sm leading-relaxed text-[var(--spotza-text-secondary)]">
              Make everyday parking discovery calmer and more predictable for
              drivers while giving space owners straightforward tools to share
              and organize available bays.
            </p>
          </Card>

          <Card
            padding="lg"
            header={
              <h2 className="text-lg font-extrabold text-[var(--spotza-deep-forest)]">
                Vision
              </h2>
            }
          >
            <p className="text-sm leading-relaxed text-[var(--spotza-text-secondary)]">
              An accessible, well-structured parking ecosystem where drivers,
              neighborhood owners, and commercial property operators coordinate
              seamlessly through one trustworthy platform.
            </p>
          </Card>
        </div>

        <section className="space-y-5">
          <h2 className="text-2xl font-extrabold tracking-tight text-[var(--spotza-deep-forest)]">
            The SPOTZA Ecosystem
          </h2>
          <div className="grid gap-5 md:grid-cols-3">
            <Card padding="md">
              <CarFront className="mb-3 h-5 w-5 text-[var(--spotza-emerald)]" />
              <h3 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                Drivers
              </h3>
              <p className="mt-1.5 text-sm text-[var(--spotza-text-secondary)]">
                Search by neighborhood or GPS location, match compatible
                vehicles, save favorite spots, and preview booking totals.
              </p>
            </Card>
            <Card padding="md">
              <Home className="mb-3 h-5 w-5 text-[var(--spotza-emerald)]" />
              <h3 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                Individual Owners
              </h3>
              <p className="mt-1.5 text-sm text-[var(--spotza-text-secondary)]">
                List private bays or driveways, manage availability schedules,
                and review bookings from the same account.
              </p>
            </Card>
            <Card padding="md">
              <Building2 className="mb-3 h-5 w-5 text-[var(--spotza-emerald)]" />
              <h3 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                Business Partners
              </h3>
              <p className="mt-1.5 text-sm text-[var(--spotza-text-secondary)]">
                Oversee multi-property inventory, bay capacity, and commercial
                booking records in a dedicated business workspace.
              </p>
            </Card>
          </div>
        </section>

        <div className="flex flex-wrap gap-3">
          <Button
            variant="primary"
            size="md"
            rightIcon={<ArrowRight className="h-4 w-4" />}
            onClick={() => navigate(PUBLIC_ROUTES.HOW_IT_WORKS)}
          >
            See How SPOTZA Works
          </Button>
          <Button
            variant="outline"
            size="md"
            onClick={() => navigate(PUBLIC_ROUTES.CONTACT)}
          >
            Contact Us
          </Button>
        </div>
      </Container>
    </div>
  );
}
