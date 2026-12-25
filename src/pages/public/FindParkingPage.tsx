import { ArrowRight, Compass, MapPin, ShieldCheck } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import {
  Alert,
  Button,
  Card,
  Container,
  Input,
  Select,
  type SelectOption,
} from '@/src/components';
import { DRIVER_ROUTES } from '@/src/constants/routes';
import { useDocumentMeta } from '@/src/hooks/useDocumentMeta';
import { DriverLocationControl } from '@/src/pages/driver/components/DriverLocationControl';
import { useDriverState } from '@/src/pages/driver/context/DriverStateContext';
import {
  POPULAR_DEMO_LOCATIONS,
  VEHICLE_CATEGORY_LABELS,
} from '@/src/pages/driver/data/demoDriverData';
import type { VehicleCategory } from '@/src/pages/driver/types/driver.types';

const VEHICLE_OPTIONS: readonly SelectOption[] = [
  { value: 'all', label: 'All compatible vehicles' },
  { value: 'two-wheeler', label: VEHICLE_CATEGORY_LABELS['two-wheeler'] },
  { value: 'car', label: VEHICLE_CATEGORY_LABELS.car },
  { value: 'suv', label: VEHICLE_CATEGORY_LABELS.suv },
  { value: 'commercial', label: VEHICLE_CATEGORY_LABELS.commercial },
];

export function FindParkingPage() {
  useDocumentMeta({
    title: 'Find Parking — SPOTZA',
    description:
      'Search parking by area or current GPS location, pick your vehicle category, and enter the SPOTZA driver parking preview.',
  });

  const navigate = useNavigate();
  const {
    driverLocation,
    selectedOrigin,
    selectedOriginLabel,
    selectMapOrigin,
    searchCriteria,
    updateSearchCriteria,
    activateNearbySearch,
  } = useDriverState();

  const handleSearchParking = () => {
    navigate(DRIVER_ROUTES.SEARCH);
  };

  return (
    <div className="py-12 sm:py-16">
      <Container maxWidth="lg" className="space-y-10">
        <header className="space-y-3">
          <p className="text-xs font-bold tracking-wide text-[var(--spotza-secondary-green)]">
            Driver Discovery · Connected to Driver Interface
          </p>
          <h1 className="text-3xl font-extrabold tracking-tight text-[var(--spotza-deep-forest)] sm:text-4xl">
            Find Parking Near Your Destination
          </h1>
          <p className="max-w-2xl text-sm leading-relaxed text-[var(--spotza-text-secondary)] sm:text-base">
            Enter a neighborhood manually or run a one-time GPS location check,
            choose your vehicle category, and jump straight into SPOTZA&apos;s
            driver search experience.
          </p>
        </header>

        <Alert variant="info" title="Demo Search Preview">
          Submitting routes directly into the existing SPOTZA Driver Interface
          using clearly labeled demo listings. Live real-time parking
          availability will connect in upcoming backend structures.
        </Alert>

        <DriverLocationControl
          driverLocation={driverLocation}
          selectedOrigin={selectedOrigin}
          selectedOriginLabel={selectedOriginLabel}
          onSelectMapPoint={selectMapOrigin}
          onConfirmForNearby={(confirmedLabel, coords) => {
            activateNearbySearch(confirmedLabel, coords);
            navigate(DRIVER_ROUTES.SEARCH);
          }}
        />

        <Card
          padding="lg"
          header={
            <h2 className="text-base font-bold text-[var(--spotza-deep-forest)]">
              Manual Location &amp; Vehicle Selection
            </h2>
          }
        >
          <div className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <Input
                  label="Destination or Neighborhood"
                  placeholder="e.g. Midtown Core, Central Station, Harbor District"
                  value={searchCriteria.location}
                  onChange={(e) =>
                    updateSearchCriteria({
                      location: e.target.value,
                      searchMode: 'manual',
                    })
                  }
                />
              </div>

              <Select
                label="Vehicle Category"
                options={VEHICLE_OPTIONS}
                value={searchCriteria.vehicleCategory}
                onChange={(e) =>
                  updateSearchCriteria({
                    vehicleCategory: e.target.value as VehicleCategory | 'all',
                  })
                }
              />
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--spotza-text-secondary)]">
              <span className="font-semibold text-[var(--spotza-deep-forest)]">
                Quick demo areas:
              </span>
              {POPULAR_DEMO_LOCATIONS.map((loc) => (
                <button
                  key={loc.id}
                  type="button"
                  onClick={() =>
                    updateSearchCriteria({
                      location: loc.name,
                      searchMode: 'manual',
                    })
                  }
                  className="min-h-[34px] rounded-lg border border-[var(--spotza-border-subtle)] bg-[var(--spotza-warm-white)] px-3 font-semibold text-[var(--spotza-deep-forest)] transition-colors hover:border-[var(--spotza-emerald)]"
                >
                  {loc.name}
                </button>
              ))}
            </div>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <Button
                variant="primary"
                size="lg"
                rightIcon={<ArrowRight className="h-4 w-4" />}
                onClick={handleSearchParking}
              >
                Search Parking
              </Button>

              <Button
                variant="ghost"
                size="sm"
                onClick={() => navigate(DRIVER_ROUTES.HOME)}
              >
                Open Full Driver Home
              </Button>
            </div>
          </div>
        </Card>

        <section
          aria-label="How drivers find parking"
          className="grid gap-5 md:grid-cols-3"
        >
          <Card padding="md">
            <Compass className="mb-3 h-5 w-5 text-[var(--spotza-emerald)]" />
            <h3 className="text-base font-bold text-[var(--spotza-deep-forest)]">
              01. Choose Your Location
            </h3>
            <p className="mt-1.5 text-sm text-[var(--spotza-text-secondary)]">
              Type an area manually or tap Use My Current Location for one-time
              browser coordinate capture.
            </p>
          </Card>
          <Card padding="md">
            <MapPin className="mb-3 h-5 w-5 text-[var(--spotza-emerald)]" />
            <h3 className="text-base font-bold text-[var(--spotza-deep-forest)]">
              02. Match Vehicle &amp; Facilities
            </h3>
            <p className="mt-1.5 text-sm text-[var(--spotza-text-secondary)]">
              Filter by two-wheeler, car, SUV, commercial bay size, EV
              charging, covered structures, and CCTV security.
            </p>
          </Card>
          <Card padding="md">
            <ShieldCheck className="mb-3 h-5 w-5 text-[var(--spotza-emerald)]" />
            <h3 className="text-base font-bold text-[var(--spotza-deep-forest)]">
              03. Preview Transparent Rates
            </h3>
            <p className="mt-1.5 text-sm text-[var(--spotza-text-secondary)]">
              Compare hourly, daily cap, and monthly options before live
              reservations launch in future backend structures.
            </p>
          </Card>
        </section>
      </Container>
    </div>
  );
}
