import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Bookmark,
  Clock,
  ExternalLink,
  MapPin,
  Navigation,
  ShieldCheck,
} from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Alert,
  Avatar,
  Badge,
  Button,
  Card,
  Container,
  Divider,
  EmptyState,
  ExternalDirectionsControl,
  Modal,
  SpotzaMapViewport,
} from '@/src/components';
import { DRIVER_ROUTES } from '@/src/constants/routes';
import {
  buildGoogleMapsDirectionsUrl,
  calculateHaversineDistanceMeters,
  formatDistance,
  isValidCoordinates,
} from '@/src/services/locationService';
import type { ParkingMapMarker } from '@/src/types/location';
import { cn } from '@/src/utils/cn';
import { VehicleSelector } from '../components/VehicleSelector';
import { useDriverState } from '../context/DriverStateContext';
import {
  FACILITY_LABELS,
  VEHICLE_CATEGORY_LABELS,
} from '../data/demoDriverData';
import type {
  BookingDurationMode,
  DemoAvailabilityStatus,
  DemoBookingItem,
} from '../types/driver.types';
import {
  calculateEstimatedBookingPrice,
  formatCurrency,
} from '../utils/parkingFilters';

interface QuickDurationPreset {
  id: string;
  label: string;
  mode: BookingDurationMode;
  hours: number;
}

const HOURLY_AND_DAILY_PRESETS: readonly QuickDurationPreset[] = [
  { id: '1h', label: '1 hr', mode: 'hourly', hours: 1 },
  { id: '2h', label: '2 hrs', mode: 'hourly', hours: 2 },
  { id: '3h', label: '3 hrs', mode: 'hourly', hours: 3 },
  { id: '6h', label: '6 hrs', mode: 'hourly', hours: 6 },
  { id: '1d', label: '1 Day', mode: 'daily', hours: 24 },
];

function getAvailabilityBadgeVariant(status: DemoAvailabilityStatus) {
  switch (status) {
    case 'available':
      return 'success' as const;
    case 'limited':
      return 'warning' as const;
    case 'full':
    default:
      return 'error' as const;
  }
}

export function ParkingDetails() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const {
    parkingSpaces,
    liveConfirmedListings,
    selectedOrigin,
    isParkingSaved,
    toggleSavedParking,
    recordViewedParking,
    vehicles,
    defaultVehicle,
    searchCriteria,
    addDemoPreviewBooking,
  } = useDriverState();

  const [imageError, setImageError] = useState(false);
  const [selectedVehicleId, setSelectedVehicleId] = useState<string | null>(
    defaultVehicle?.id ?? vehicles[0]?.id ?? null
  );
  const [selectedPresetId, setSelectedPresetId] = useState<string>('2h');
  const [createdPreviewBooking, setCreatedPreviewBooking] =
    useState<DemoBookingItem | null>(null);
  const [isSummaryModalOpen, setIsSummaryModalOpen] = useState(false);
  const [isSubmittingPreview, setIsSubmittingPreview] = useState(false);
  const tapGuardRef = useRef(false);
  const tapTimeoutRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (tapTimeoutRef.current !== null) {
        window.clearTimeout(tapTimeoutRef.current);
      }
    };
  }, []);

  const space = parkingSpaces.find((item) => item.id === id);
  const liveListing = !space
    ? liveConfirmedListings.find((item) => item.listing_id === id) ?? null
    : null;

  useEffect(() => {
    if (space) {
      recordViewedParking(space.id);
    }
  }, [space, recordViewedParking]);

  useEffect(() => {
    if (!selectedVehicleId && defaultVehicle) {
      setSelectedVehicleId(defaultVehicle.id);
    }
  }, [defaultVehicle, selectedVehicleId]);

  const durationPresets = useMemo<readonly QuickDurationPreset[]>(() => {
    if (space && typeof space.monthlyRate === 'number') {
      return [
        ...HOURLY_AND_DAILY_PRESETS,
        { id: '1m', label: '1 Month', mode: 'monthly', hours: 720 },
      ];
    }
    return HOURLY_AND_DAILY_PRESETS;
  }, [space]);

  const activePreset =
    durationPresets.find((preset) => preset.id === selectedPresetId) ??
    durationPresets[1];

  if (!space && liveListing) {
    const liveCoords =
      typeof liveListing.latitude === 'number' &&
      typeof liveListing.longitude === 'number' &&
      isValidCoordinates({
        latitude: liveListing.latitude,
        longitude: liveListing.longitude,
      })
        ? { latitude: liveListing.latitude, longitude: liveListing.longitude }
        : null;

    const straightLineMeters =
      liveCoords && selectedOrigin
        ? calculateHaversineDistanceMeters(selectedOrigin, liveCoords)
        : null;

    return (
      <Container maxWidth="lg" className="space-y-6 py-6 sm:py-8">
        <Alert variant="success" title="Confirmed SPOTZA Listing">
          Location details below come from Supabase `public_parking_discovery`.
          Private owner street details are withheld for privacy; only discovery
          and entrance information is shown.
        </Alert>

        <Card padding="lg">
          <div className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <Badge variant="success">
                    {liveListing.location_confirmed
                      ? 'Entrance Pin Confirmed'
                      : 'Location Pending'}
                  </Badge>
                  <Badge variant="info" showIcon={false}>
                    {liveListing.covered ? 'Covered' : 'Uncovered'} ·{' '}
                    {liveListing.total_capacity} bays
                  </Badge>
                </div>
                <h1 className="text-2xl font-extrabold tracking-tight text-[var(--spotza-deep-forest)]">
                  {liveListing.title}
                </h1>
                <p className="mt-1 flex items-center gap-1.5 text-sm font-medium text-[var(--spotza-text-secondary)]">
                  <MapPin
                    className="h-4 w-4 shrink-0 text-[var(--spotza-emerald)]"
                    aria-hidden="true"
                  />
                  <span>
                    {liveListing.locality}, {liveListing.city}
                    {liveListing.landmark ? ` · Near ${liveListing.landmark}` : ''}
                  </span>
                </p>
              </div>

              {straightLineMeters !== null && (
                <Badge variant="default" showIcon={false}>
                  {formatDistance(straightLineMeters)} straight-line
                </Badge>
              )}
            </div>

            {liveListing.description && (
              <p className="text-sm leading-relaxed text-[var(--spotza-text-secondary)]">
                {liveListing.description}
              </p>
            )}

            {liveCoords ? (
              <div className="space-y-4">
                <SpotzaMapViewport
                  mode="detail"
                  center={liveCoords}
                  driverCoordinates={selectedOrigin}
                  markers={[
                    {
                      id: `live-${liveListing.listing_id}`,
                      listingId: liveListing.listing_id,
                      propertyId: liveListing.property_id,
                      title: liveListing.title,
                      locality: liveListing.locality,
                      city: liveListing.city,
                      landmark: liveListing.landmark,
                      entranceDescription:
                        liveListing.parking_entrance_description,
                      coordinates: liveCoords,
                      covered: liveListing.covered,
                      distanceMeters: straightLineMeters,
                      isConfirmedLocation: liveListing.location_confirmed,
                      isDemoData: false,
                      categoryLabel: liveListing.parking_category,
                    } satisfies ParkingMapMarker,
                  ]}
                  selectedMarkerId={`live-${liveListing.listing_id}`}
                  heightClassName="h-[280px]"
                />

                <ExternalDirectionsControl
                  destination={liveCoords}
                  origin={selectedOrigin}
                  destinationLabel={liveListing.title}
                  entranceDescription={liveListing.parking_entrance_description}
                />
              </div>
            ) : (
              <Alert variant="warning" title="Coordinates Unavailable">
                This listing does not have saved entrance coordinates yet, so
                external directions cannot be launched.
              </Alert>
            )}

            {typeof liveListing.hourly_base_rate === 'number' && (
              <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-warm-white)] px-4 py-3 text-sm">
                <div>
                  <span className="text-xs text-[var(--spotza-text-secondary)]">Hourly Rate: </span>
                  <strong className="text-[var(--spotza-deep-forest)]">
                    {formatCurrency(Number(liveListing.hourly_base_rate), liveListing.currency === 'USD' ? 'USD' : 'INR')}/hr
                  </strong>
                </div>
                {typeof liveListing.daily_base_rate === 'number' && (
                  <div>
                    <span className="text-xs text-[var(--spotza-text-secondary)]">Daily Cap: </span>
                    <strong className="text-[var(--spotza-deep-forest)]">
                      {formatCurrency(Number(liveListing.daily_base_rate), liveListing.currency === 'USD' ? 'USD' : 'INR')}/day
                    </strong>
                  </div>
                )}
                {liveListing.has_ev_charging && (
                  <Badge variant="success" showIcon={false}>
                    EV Charging ({liveListing.available_ev_charger_count}/{liveListing.ev_charger_count} ready)
                  </Badge>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Button
                variant="primary"
                size="sm"
                rightIcon={<ArrowRight className="h-4 w-4" />}
                onClick={() => navigate(`/driver/parking/${liveListing.listing_id}/preview`)}
              >
                Book Parking Space
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => navigate(DRIVER_ROUTES.SEARCH)}
              >
                Back to Search Results
              </Button>
            </div>
          </div>
        </Card>
      </Container>
    );
  }

  if (!space) {
    return (
      <Container maxWidth="md" className="py-10">
        <EmptyState
          title="Parking space not found"
          description="This listing ID is unavailable. Return to the search page to browse available spaces."
          action={
            <Button
              variant="primary"
              size="sm"
              onClick={() => navigate(DRIVER_ROUTES.SEARCH)}
            >
              Browse Parking
            </Button>
          }
        />
      </Container>
    );
  }

  const saved = isParkingSaved(space.id);
  const selectedVehicle =
    vehicles.find((vehicle) => vehicle.id === selectedVehicleId) ??
    defaultVehicle;

  const estimate = calculateEstimatedBookingPrice(
    space.hourlyRate,
    space.dailyCap,
    activePreset.hours,
    activePreset.mode,
    space.monthlyRate
  );

  const isSpaceFull = space.availabilityStatus === 'full';
  const hasValidCoordinates = isValidCoordinates(space.coordinates);
  const googleDirectionsUrl = buildGoogleMapsDirectionsUrl({
    destination: space.coordinates,
    origin: selectedOrigin,
    destinationLabel: space.name,
  });

  const handleQuickBook = () => {
    if (tapGuardRef.current || isSubmittingPreview || isSpaceFull) {
      return;
    }
    tapGuardRef.current = true;
    setIsSubmittingPreview(true);

    const previewItem = addDemoPreviewBooking({
      parkingId: space.id,
      parkingName: space.name,
      area: space.area,
      address: space.address,
      dateLabel: `${searchCriteria.date} (Demo Preview)`,
      timeRangeLabel:
        activePreset.mode === 'monthly'
          ? 'Monthly Demo Pass'
          : activePreset.mode === 'daily'
            ? `From ${searchCriteria.arrivalTime} · 24h`
            : `From ${searchCriteria.arrivalTime} · ${activePreset.label}`,
      durationLabel:
        activePreset.mode === 'monthly'
          ? '1 Month'
          : activePreset.mode === 'daily'
            ? '24 hours (Daily Cap)'
            : activePreset.label,
      durationHours: activePreset.hours,
      vehicleLabel: selectedVehicle
        ? selectedVehicle.label
        : 'Default Demo Vehicle',
      hourlyRate: space.hourlyRate,
      estimatedTotal: estimate.total,
    });

    setCreatedPreviewBooking(previewItem);
    setIsSummaryModalOpen(true);

    if (tapTimeoutRef.current !== null) {
      window.clearTimeout(tapTimeoutRef.current);
    }
    tapTimeoutRef.current = window.setTimeout(() => {
      tapGuardRef.current = false;
      setIsSubmittingPreview(false);
      tapTimeoutRef.current = null;
    }, 350);
  };

  return (
    <Container maxWidth="lg" className="space-y-6 py-6 sm:py-8">
      <Alert variant="info" title="Demo Parking Information">
        This page presents sample SPOTZA listing details and a minimum-tap
        booking preview. Live availability, real reservations, and payments are
        not active.
      </Alert>

      <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
        <div className="space-y-6 lg:col-span-7">
          <Card padding="none">
            <div className="relative aspect-[4/3] w-full overflow-hidden bg-[var(--spotza-deep-forest)]/10">
              {!imageError ? (
                <img
                  src={space.imageUrl}
                  alt={`${space.name} demo photo`}
                  decoding="async"
                  referrerPolicy="no-referrer"
                  onError={() => setImageError(true)}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-[var(--spotza-deep-forest)] to-[var(--spotza-secondary-green)] p-8 text-center text-[var(--spotza-mint)]">
                  <MapPin className="mb-2 h-8 w-8 text-[var(--spotza-emerald)]" />
                  <p className="text-base font-bold">{space.name}</p>
                  <p className="mt-1 text-xs opacity-80">{space.parkingType}</p>
                </div>
              )}

              <div className="absolute top-4 left-4 flex flex-wrap gap-2">
                <Badge
                  variant={getAvailabilityBadgeVariant(space.availabilityStatus)}
                  className="shadow-sm"
                >
                  {space.availabilityLabel}
                </Badge>
              </div>
            </div>

            <div className="space-y-4 p-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h1 className="text-2xl font-extrabold tracking-tight text-[var(--spotza-deep-forest)]">
                    {space.name}
                  </h1>
                  <p className="mt-1 flex items-center gap-1.5 text-sm font-medium text-[var(--spotza-text-secondary)]">
                    <MapPin
                      className="h-4 w-4 shrink-0 text-[var(--spotza-emerald)]"
                      aria-hidden="true"
                    />
                    <span>{space.address}</span>
                  </p>
                </div>

                <Badge variant={space.coverage === 'covered' ? 'success' : 'info'}>
                  {space.coverage === 'covered' ? 'Covered' : 'Uncovered'} ·{' '}
                  {space.parkingType}
                </Badge>
              </div>

              <div className="grid grid-cols-2 gap-3 rounded-xl bg-[var(--spotza-warm-white)] p-3.5 sm:grid-cols-3">
                <div>
                  <p className="text-[11px] font-semibold text-[var(--spotza-text-secondary)]">
                    Hourly (Demo)
                  </p>
                  <p className="text-base font-extrabold tabular-nums text-[var(--spotza-deep-forest)]">
                    {formatCurrency(space.hourlyRate)}/hr
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-semibold text-[var(--spotza-text-secondary)]">
                    Daily Cap (Demo)
                  </p>
                  <p className="text-base font-extrabold tabular-nums text-[var(--spotza-deep-forest)]">
                    {formatCurrency(space.dailyCap)}/day
                  </p>
                </div>
                {typeof space.monthlyRate === 'number' && (
                  <div>
                    <p className="text-[11px] font-semibold text-[var(--spotza-text-secondary)]">
                      Monthly (Demo)
                    </p>
                    <p className="text-base font-extrabold tabular-nums text-[var(--spotza-secondary-green)]">
                      {formatCurrency(space.monthlyRate)}/mo
                    </p>
                  </div>
                )}
              </div>

              <p className="text-sm leading-relaxed text-[var(--spotza-text-secondary)]">
                {space.description}
              </p>
            </div>
          </Card>

          <Card
            header={
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                  Parking Area &amp; Entrance Map
                </h2>
                <Badge variant="default" showIcon={false}>
                  {space.locality}, {space.city}
                </Badge>
              </div>
            }
          >
            <div className="space-y-3">
              {space.entranceDescription && (
                <p className="text-xs text-[var(--spotza-text-secondary)]">
                  <strong className="text-[var(--spotza-deep-forest)]">
                    Entrance Guidance:
                  </strong>{' '}
                  {space.entranceDescription}
                  {space.landmark ? ` (Landmark: ${space.landmark})` : ''}
                </p>
              )}
              <SpotzaMapViewport
                mode="detail"
                center={space.coordinates}
                driverCoordinates={selectedOrigin}
                markers={[
                  {
                    id: space.id,
                    title: space.name,
                    locality: space.locality,
                    city: space.city,
                    landmark: space.landmark,
                    entranceDescription: space.entranceDescription,
                    coordinates: space.coordinates,
                    hourlyRate: space.hourlyRate,
                    currency: 'USD',
                    covered: space.coverage === 'covered',
                    availabilityStatus: space.availabilityStatus,
                    availabilityLabel: space.availabilityLabel,
                    distanceMeters: selectedOrigin
                      ? calculateHaversineDistanceMeters(
                          selectedOrigin,
                          space.coordinates
                        )
                      : Math.round(space.distanceKm * 1000),
                    isConfirmedLocation: true,
                    isDemoData: true,
                  } satisfies ParkingMapMarker,
                ]}
                selectedMarkerId={space.id}
                heightClassName="h-[260px]"
              />

              <ExternalDirectionsControl
                destination={space.coordinates}
                origin={selectedOrigin}
                destinationLabel={space.name}
                entranceDescription={space.entranceDescription}
              />
            </div>
          </Card>

          <Card
            header={
              <h2 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                Vehicle Compatibility &amp; Facilities
              </h2>
            }
          >
            <div className="space-y-5">
              <div>
                <p className="mb-2 text-xs font-bold text-[var(--spotza-text-secondary)]">
                  Compatible Vehicles
                </p>
                <div className="flex flex-wrap gap-2">
                  {space.compatibleVehicles.map((category) => (
                    <Badge key={category} variant="default" showIcon={false}>
                      {VEHICLE_CATEGORY_LABELS[category]}
                    </Badge>
                  ))}
                </div>
              </div>

              <Divider spacing="none" />

              <div>
                <p className="mb-2 text-xs font-bold text-[var(--spotza-text-secondary)]">
                  Available Facilities (Demo)
                </p>
                <div className="flex flex-wrap gap-2">
                  {space.facilities.map((facility) => (
                    <Badge key={facility} variant="success">
                      {FACILITY_LABELS[facility]}
                    </Badge>
                  ))}
                </div>
              </div>

              <Divider spacing="none" />

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="flex items-start gap-3">
                  <ShieldCheck
                    className="mt-0.5 h-5 w-5 shrink-0 text-[var(--spotza-emerald)]"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="text-sm font-bold text-[var(--spotza-deep-forest)]">
                      Security Information
                    </p>
                    <p className="mt-0.5 text-xs leading-relaxed text-[var(--spotza-text-secondary)]">
                      {space.securityInfo}
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <Clock
                    className="mt-0.5 h-5 w-5 shrink-0 text-[var(--spotza-emerald)]"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="text-sm font-bold text-[var(--spotza-deep-forest)]">
                      Operating Hours
                    </p>
                    <p className="mt-0.5 text-xs leading-relaxed text-[var(--spotza-text-secondary)]">
                      {space.operatingHours}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </Card>

          <Card
            header={
              <h2 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                Owner Information Placeholder
              </h2>
            }
          >
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-3.5">
                <Avatar name={space.ownerPlaceholderName} size="md" />
                <div>
                  <p className="text-sm font-bold text-[var(--spotza-deep-forest)]">
                    {space.ownerPlaceholderName}
                  </p>
                  <p className="text-xs text-[var(--spotza-text-secondary)]">
                    {space.ownerPlaceholderRole}
                  </p>
                </div>
              </div>
              <Badge variant="default" showIcon={false}>
                Placeholder
              </Badge>
            </div>
          </Card>
        </div>

        {/* Minimum-Tap Quick Booking Card */}
        <div className="lg:col-span-5 lg:sticky lg:top-24">
          <Card
            header={
              <div className="flex items-baseline justify-between gap-3">
                <div>
                  <span className="text-xs font-semibold text-[var(--spotza-text-secondary)]">
                    Quick Booking Preview
                  </span>
                  <p className="text-2xl font-extrabold tabular-nums text-[var(--spotza-deep-forest)]">
                    {formatCurrency(estimate.total)}
                    <span className="text-xs font-semibold text-[var(--spotza-text-secondary)]">
                      {' '}
                      est. total
                    </span>
                  </p>
                </div>
                <Badge
                  variant={getAvailabilityBadgeVariant(space.availabilityStatus)}
                >
                  {space.availabilityLabel}
                </Badge>
              </div>
            }
          >
            <div className="space-y-5">
              <div>
                <p className="mb-2 text-xs font-bold text-[var(--spotza-text-secondary)]">
                  Select Duration
                </p>
                <div className="grid grid-cols-2 gap-2 min-[360px]:grid-cols-3">
                  {durationPresets.map((preset) => {
                    const selected = preset.id === activePreset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => setSelectedPresetId(preset.id)}
                        aria-pressed={selected}
                        className={cn(
                          'min-h-[44px] rounded-xl border px-2.5 py-2 text-xs font-bold transition-colors',
                          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--spotza-emerald)]',
                          selected
                            ? 'border-[var(--spotza-emerald)] bg-[var(--spotza-mint)] text-[var(--spotza-deep-forest)]'
                            : 'border-[var(--spotza-deep-forest)]/15 bg-[var(--spotza-white)] text-[var(--spotza-text-secondary)] hover:text-[var(--spotza-deep-forest)]'
                        )}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <VehicleSelector
                label="Saved Vehicle (Auto-Selected)"
                vehicles={vehicles}
                selectedVehicleId={selectedVehicle?.id ?? null}
                onSelectVehicle={(vehicle) => setSelectedVehicleId(vehicle.id)}
                onManageVehicles={() => navigate(DRIVER_ROUTES.VEHICLES)}
              />

              <div className="space-y-1.5 rounded-xl bg-[var(--spotza-warm-white)] p-3.5 text-xs">
                <div className="flex items-center justify-between text-[var(--spotza-text-secondary)]">
                  <span>{estimate.rateLabel}</span>
                  <span className="font-semibold tabular-nums text-[var(--spotza-text-primary)]">
                    {formatCurrency(estimate.subtotal)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[var(--spotza-text-secondary)]">
                  <span>Demo Service Fee</span>
                  <span className="font-semibold tabular-nums text-[var(--spotza-text-primary)]">
                    {formatCurrency(estimate.serviceEstimate)}
                  </span>
                </div>
                <Divider spacing="sm" />
                <div className="flex items-center justify-between text-sm font-extrabold text-[var(--spotza-deep-forest)]">
                  <span>Estimated Total</span>
                  <span className="tabular-nums">{formatCurrency(estimate.total)}</span>
                </div>
                <p className="pt-1 text-[11px] text-[var(--spotza-text-secondary)]">
                  Distance:{' '}
                  {selectedOrigin
                    ? `${formatDistance(
                        calculateHaversineDistanceMeters(
                          selectedOrigin,
                          space.coordinates
                        )
                      )} straight-line`
                    : `${space.distanceKm.toFixed(1)} km (demo)`}{' '}
                  · Entry: {searchCriteria.date} at {searchCriteria.arrivalTime}
                </p>
              </div>

              {isSpaceFull && (
                <Alert variant="warning" title="Demo Listing Marked Full">
                  This sample listing is set to Demo Full to illustrate
                  unavailable capacity. Choose another space or preview custom
                  dates below.
                </Alert>
              )}

              <div className="flex flex-col gap-2.5">
                <Button
                  variant="primary"
                  size="lg"
                  fullWidth
                  disabled={isSpaceFull || isSubmittingPreview}
                  isLoading={isSubmittingPreview}
                  loadingText="Preparing Preview..."
                  rightIcon={<ArrowRight className="h-4 w-4" />}
                  onClick={handleQuickBook}
                >
                  Book Parking
                </Button>

                <Button
                  variant="outline"
                  size="sm"
                  fullWidth
                  onClick={() => navigate(`/driver/parking/${space.id}/preview`)}
                >
                  Customize Date &amp; Entry Time
                </Button>

                {hasValidCoordinates && googleDirectionsUrl && (
                  <a
                    href={googleDirectionsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl border border-[var(--spotza-emerald)] bg-[var(--spotza-mint)]/55 px-4 py-2 text-xs font-bold text-[var(--spotza-deep-forest)] transition-colors hover:bg-[var(--spotza-mint)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--spotza-emerald)]"
                  >
                    <Navigation className="h-4 w-4 text-[var(--spotza-emerald)]" aria-hidden="true" />
                    Get Directions in Google Maps
                    <ExternalLink className="h-3.5 w-3.5 opacity-75" aria-hidden="true" />
                  </a>
                )}

                <Button
                  variant={saved ? 'secondary' : 'ghost'}
                  size="sm"
                  fullWidth
                  leftIcon={
                    <Bookmark
                      className={
                        saved
                          ? 'h-4 w-4 fill-[var(--spotza-emerald)] text-[var(--spotza-emerald)]'
                          : 'h-4 w-4'
                      }
                    />
                  }
                  onClick={() => toggleSavedParking(space.id)}
                >
                  {saved ? 'Saved in Local List' : 'Save Parking'}
                </Button>
              </div>
            </div>
          </Card>
        </div>
      </div>

      <Modal
        isOpen={isSummaryModalOpen}
        onClose={() => setIsSummaryModalOpen(false)}
        title="Booking Preview Summary"
        description="Frontend booking preview only — no live reservation or payment."
        footer={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsSummaryModalOpen(false)}
            >
              Back to Space
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                setIsSummaryModalOpen(false);
                navigate(DRIVER_ROUTES.BOOKINGS);
              }}
            >
              View in My Bookings
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Alert variant="warning" title="Booking & Payment Not Connected">
            This demo summary previews the SPOTZA quick-booking experience. No
            real parking bay was reserved and no payment was charged.
          </Alert>

          {createdPreviewBooking && (
            <div className="space-y-2.5 rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-warm-white)] p-4 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--spotza-text-secondary)]">Space</span>
                <span className="font-bold text-[var(--spotza-deep-forest)]">
                  {createdPreviewBooking.parkingName}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--spotza-text-secondary)]">Vehicle</span>
                <span className="font-semibold text-[var(--spotza-deep-forest)]">
                  {createdPreviewBooking.vehicleLabel}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--spotza-text-secondary)]">Duration</span>
                <span className="font-semibold text-[var(--spotza-deep-forest)]">
                  {createdPreviewBooking.durationLabel}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--spotza-text-secondary)]">Schedule</span>
                <span className="font-semibold tabular-nums text-[var(--spotza-deep-forest)]">
                  {createdPreviewBooking.dateLabel} ·{' '}
                  {createdPreviewBooking.timeRangeLabel}
                </span>
              </div>
              <Divider spacing="sm" />
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-[var(--spotza-deep-forest)]">
                  Estimated Total
                </span>
                <span className="text-lg font-extrabold tabular-nums text-[var(--spotza-deep-forest)]">
                  {formatCurrency(createdPreviewBooking.estimatedTotal)}
                </span>
              </div>
            </div>
          )}
        </div>
      </Modal>
    </Container>
  );
}
