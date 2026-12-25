import { useMemo, useRef } from 'react';
import {
  ArrowRight,
  Bookmark,
  CalendarCheck2,
  Clock,
  Compass,
  MapPin,
  Navigation,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import {
  Alert,
  Badge,
  Button,
  Card,
  Container,
  Logo,
} from '@/src/components';
import { DRIVER_ROUTES } from '@/src/constants/routes';
import { cn } from '@/src/utils/cn';
import { DriverLocationControl } from '../components/DriverLocationControl';
import { ParkingCard } from '../components/ParkingCard';
import { ParkingSearchBar } from '../components/ParkingSearchBar';
import { VehicleSelector } from '../components/VehicleSelector';
import { useDriverState } from '../context/DriverStateContext';
import { POPULAR_DEMO_LOCATIONS } from '../data/demoDriverData';
import { formatCurrency } from '../utils/parkingFilters';

export function DriverHome() {
  const navigate = useNavigate();
  const locationInputRef = useRef<HTMLInputElement | null>(null);
  const {
    parkingSpaces,
    driverLocation,
    selectedOrigin,
    selectedOriginLabel,
    selectMapOrigin,
    selectNcrPreset,
    activateNearbySearch,
    searchCriteria,
    updateSearchCriteria,
    savedParkingIds,
    isParkingSaved,
    toggleSavedParking,
    recentlyViewedIds,
    vehicles,
    defaultVehicle,
    setDefaultVehicle,
    demoBookings,
  } = useDriverState();

  const recentlyViewedSpaces = recentlyViewedIds
    .map((id) => parkingSpaces.find((space) => space.id === id))
    .filter((space): space is NonNullable<typeof space> => Boolean(space));

  const upcomingOrActiveBooking = useMemo(
    () =>
      demoBookings.find((item) => item.status === 'active') ??
      demoBookings.find((item) => item.status === 'upcoming') ??
      null,
    [demoBookings]
  );

  const handleSearchSubmit = () => {
    navigate(DRIVER_ROUTES.SEARCH);
  };

  const handleQuickLocationSelect = (locationName: string) => {
    updateSearchCriteria({ location: locationName, searchMode: 'manual' });
    navigate(DRIVER_ROUTES.SEARCH);
  };

  const handleNearbyConfirm = (
    confirmedLabel: string,
    coords?: { latitude: number; longitude: number } | null
  ) => {
    activateNearbySearch(confirmedLabel, coords);
    navigate(DRIVER_ROUTES.SEARCH);
  };

  const handleNearbyQuickOption = () => {
    activateNearbySearch(selectedOriginLabel, selectedOrigin);
    navigate(DRIVER_ROUTES.SEARCH);
  };

  return (
    <Container maxWidth="xl" className="space-y-8 py-6 sm:py-8">
      {/* Greeting & Search Hero */}
      <section className="space-y-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-2">
            <div className="flex items-center gap-2.5">
              <Logo size="sm" variant="mark" />
              <Badge variant="info" showIcon={false}>
                Driver Interface · Demo Mode
              </Badge>
            </div>
            <h1 className="text-2xl font-extrabold tracking-tight text-[var(--spotza-deep-forest)] sm:text-3xl">
              Good morning, Driver
            </h1>
            <p className="max-w-xl text-sm text-[var(--spotza-text-secondary)] sm:text-base">
              Explore sample parking locations, filter by vehicle compatibility, and
              preview instant parking rates across SPOTZA demo listings.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<Navigation className="h-4 w-4 text-[var(--spotza-emerald)]" />}
              onClick={handleNearbyQuickOption}
            >
              Nearby Parking (Demo)
            </Button>
            <Button
              variant="outline"
              size="sm"
              leftIcon={<Bookmark className="h-4 w-4 text-[var(--spotza-emerald)]" />}
              rightIcon={<ArrowRight className="h-4 w-4" />}
              onClick={() => navigate(DRIVER_ROUTES.SAVED)}
            >
              Saved Parking ({savedParkingIds.length})
            </Button>
          </div>
        </div>

        <Alert variant="info" title="Demo Environment Notice">
          All parking spaces, distances, and availability statuses below are
          simulated demo data for interface verification. Live availability is not
          connected.
        </Alert>

        <DriverLocationControl
          driverLocation={driverLocation}
          selectedOrigin={selectedOrigin}
          selectedOriginLabel={selectedOriginLabel}
          onSelectMapPoint={selectMapOrigin}
          onConfirmForNearby={handleNearbyConfirm}
          onManualOverrideFocus={() => locationInputRef.current?.focus()}
        />

        <Card
          padding="lg"
          header={
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                  Find Demo Parking
                </h2>
                <p className="text-xs text-[var(--spotza-text-secondary)]">
                  Choose a quick location or search manually by area, schedule, and vehicle.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {POPULAR_DEMO_LOCATIONS.map((loc) => {
                  const selected =
                    searchCriteria.location.toLowerCase() ===
                    loc.name.toLowerCase();
                  return (
                    <button
                      key={loc.id}
                      type="button"
                      onClick={() =>
                        updateSearchCriteria({
                          location: loc.name,
                          searchMode: 'manual',
                        })
                      }
                      className={cn(
                        'min-h-[36px] rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors',
                        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--spotza-emerald)]',
                        selected
                          ? 'border-[var(--spotza-emerald)] bg-[var(--spotza-mint)] text-[var(--spotza-deep-forest)]'
                          : 'border-[var(--spotza-deep-forest)]/12 bg-[var(--spotza-warm-white)] text-[var(--spotza-text-secondary)] hover:text-[var(--spotza-deep-forest)]'
                      )}
                    >
                      {loc.name}
                    </button>
                  );
                })}
              </div>
            </div>
          }
        >
          <div className="space-y-6">
            <ParkingSearchBar
              criteria={searchCriteria}
              onChange={updateSearchCriteria}
              onSelectLocalityPreset={selectNcrPreset}
              onSelectGeocodeResult={(res) => {
                selectMapOrigin(res.coordinates, res.formattedAddress);
              }}
              onSubmit={handleSearchSubmit}
              locationInputRef={locationInputRef}
            />

            <VehicleSelector
              label="Active Demo Vehicle"
              vehicles={vehicles}
              selectedVehicleId={defaultVehicle?.id ?? null}
              onSelectVehicle={(vehicle) => setDefaultVehicle(vehicle.id)}
              onManageVehicles={() => navigate(DRIVER_ROUTES.VEHICLES)}
            />
          </div>
        </Card>
      </section>

      {/* Upcoming Booking Summary */}
      <section aria-labelledby="upcoming-summary-heading" className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CalendarCheck2
              className="h-5 w-5 text-[var(--spotza-emerald)]"
              aria-hidden="true"
            />
            <h2
              id="upcoming-summary-heading"
              className="text-lg font-bold text-[var(--spotza-deep-forest)] sm:text-xl"
            >
              Upcoming Booking Summary (Demo)
            </h2>
          </div>
          <Button
            variant="ghost"
            size="sm"
            rightIcon={<ArrowRight className="h-4 w-4" />}
            onClick={() => navigate(DRIVER_ROUTES.BOOKINGS)}
          >
            All Bookings ({demoBookings.length})
          </Button>
        </div>

        {upcomingOrActiveBooking ? (
          <Card padding="md" className="border-[var(--spotza-emerald)]/25">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge
                    variant={
                      upcomingOrActiveBooking.status === 'active'
                        ? 'success'
                        : 'info'
                    }
                  >
                    {upcomingOrActiveBooking.statusLabel}
                  </Badge>
                  <span className="text-xs font-medium text-[var(--spotza-text-secondary)]">
                    {upcomingOrActiveBooking.area}
                  </span>
                </div>
                <h3 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                  {upcomingOrActiveBooking.parkingName}
                </h3>
                <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--spotza-text-secondary)] sm:text-sm">
                  <span className="inline-flex items-center gap-1.5">
                    <Clock
                      className="h-3.5 w-3.5 text-[var(--spotza-emerald)]"
                      aria-hidden="true"
                    />
                    <span className="tabular-nums">
                      {upcomingOrActiveBooking.dateLabel} ·{' '}
                      {upcomingOrActiveBooking.timeRangeLabel}
                    </span>
                  </span>
                  <span>·</span>
                  <span>{upcomingOrActiveBooking.vehicleLabel}</span>
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3 sm:justify-end">
                <div className="text-left sm:text-right">
                  <p className="text-[11px] font-semibold text-[var(--spotza-text-secondary)]">
                    Estimated Total
                  </p>
                  <p className="text-lg font-extrabold tabular-nums text-[var(--spotza-deep-forest)]">
                    {formatCurrency(upcomingOrActiveBooking.estimatedTotal)}
                  </p>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  rightIcon={<ArrowRight className="h-4 w-4" />}
                  onClick={() => navigate(DRIVER_ROUTES.BOOKINGS)}
                >
                  Open My Bookings
                </Button>
              </div>
            </div>
          </Card>
        ) : (
          <Card padding="md">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-[var(--spotza-text-secondary)]">
                No upcoming or active demo bookings right now. Select any parking
                listing to preview a quick booking.
              </p>
              <Button
                variant="outline"
                size="sm"
                onClick={() => navigate(DRIVER_ROUTES.SEARCH)}
              >
                Explore Demo Parking
              </Button>
            </div>
          </Card>
        )}
      </section>

      {/* Popular Demo Locations */}
      <section aria-labelledby="popular-locations-heading" className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2
              id="popular-locations-heading"
              className="text-lg font-bold text-[var(--spotza-deep-forest)] sm:text-xl"
            >
              Popular Demo Locations
            </h2>
            <p className="text-xs text-[var(--spotza-text-secondary)] sm:text-sm">
              Tap a district to view filtered demo parking options.
            </p>
          </div>
          <Button
            variant="ghost"
            size="sm"
            rightIcon={<ArrowRight className="h-4 w-4" />}
            onClick={() => navigate(DRIVER_ROUTES.SEARCH)}
          >
            View All
          </Button>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {POPULAR_DEMO_LOCATIONS.map((loc) => (
            <Card
              key={loc.id}
              interactive
              padding="sm"
              onClick={() => handleQuickLocationSelect(loc.name)}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <span
                    aria-hidden="true"
                    className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--spotza-mint)] text-[var(--spotza-deep-forest)]"
                  >
                    <MapPin className="h-5 w-5 text-[var(--spotza-emerald)]" />
                  </span>
                  <div>
                    <h3 className="text-sm font-bold text-[var(--spotza-deep-forest)]">
                      {loc.name}
                    </h3>
                    <p className="text-xs text-[var(--spotza-text-secondary)]">
                      {loc.district}
                    </p>
                  </div>
                </div>
                <Badge variant="default" showIcon={false}>
                  {loc.demoCountLabel}
                </Badge>
              </div>
            </Card>
          ))}
        </div>
      </section>

      {/* Recently Viewed Demo Spaces */}
      <section aria-labelledby="recently-viewed-heading" className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Compass
              className="h-5 w-5 text-[var(--spotza-emerald)]"
              aria-hidden="true"
            />
            <h2
              id="recently-viewed-heading"
              className="text-lg font-bold text-[var(--spotza-deep-forest)] sm:text-xl"
            >
              Recently Viewed (Demo)
            </h2>
          </div>
        </div>

        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {recentlyViewedSpaces.map((space) => (
            <ParkingCard
              key={space.id}
              space={space}
              isSaved={isParkingSaved(space.id)}
              onToggleSave={toggleSavedParking}
              onSelect={(id) => navigate(`/driver/parking/${id}`)}
            />
          ))}
        </div>
      </section>
    </Container>
  );
}
