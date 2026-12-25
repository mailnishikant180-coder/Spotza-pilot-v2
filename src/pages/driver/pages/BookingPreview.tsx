import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, MapPin, ShieldCheck } from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '@/src/app/AuthContext';
import {
  Alert,
  Badge,
  Button,
  Card,
  Container,
  EmptyState,
  Input,
  Select,
  type SelectOption,
} from '@/src/components';
import { DRIVER_ROUTES } from '@/src/constants/routes';
import { bookingService } from '@/src/services';
import type {
  CalculateBookingQuoteResultRow,
  PublicParkingDiscoveryRow,
} from '@/src/types/database';
import { BookingSummary } from '../components/BookingSummary';
import { VehicleSelector } from '../components/VehicleSelector';
import { useDriverState } from '../context/DriverStateContext';
import type {
  BookingDurationMode,
  DemoParkingSpace,
  VehicleCategory,
} from '../types/driver.types';
import { formatCurrency } from '../utils/parkingFilters';

const TIME_OPTIONS: readonly SelectOption[] = [
  { value: '08:00', label: '08:00 AM' },
  { value: '09:00', label: '09:00 AM' },
  { value: '10:00', label: '10:00 AM' },
  { value: '12:00', label: '12:00 PM' },
  { value: '14:00', label: '02:00 PM' },
  { value: '16:00', label: '04:00 PM' },
  { value: '18:00', label: '06:00 PM' },
];

const BASE_DURATION_OPTIONS: readonly SelectOption[] = [
  { value: 'hourly:1', label: '1 hour' },
  { value: 'hourly:2', label: '2 hours' },
  { value: 'hourly:3', label: '3 hours' },
  { value: 'hourly:4', label: '4 hours' },
  { value: 'hourly:6', label: '6 hours' },
  { value: 'hourly:8', label: '8 hours' },
  { value: 'daily:24', label: '24 hours (Daily cap)' },
  { value: 'weekly:168', label: '1 Week (Weekly pass)' },
  { value: 'custom:10', label: 'Custom duration (hours)' },
];

function mapLiveListingToSpace(row: PublicParkingDiscoveryRow): DemoParkingSpace {
  const hourly = Number(row.hourly_base_rate ?? 50);
  const daily = Number(row.daily_base_rate ?? hourly * 6);
  const facilities = row.facilities ?? [];

  return {
    id: row.listing_id,
    name: row.title,
    area: `${row.locality}, ${row.city}`,
    locality: row.locality,
    city: row.city,
    state: row.state,
    country: row.country || 'India',
    pincode: '',
    landmark: row.landmark ?? undefined,
    address: row.landmark
      ? `${row.locality}, ${row.city} (Near ${row.landmark})`
      : `${row.locality}, ${row.city}`,
    distanceKm: 0,
    coordinates:
      typeof row.latitude === 'number' && typeof row.longitude === 'number'
        ? { latitude: row.latitude, longitude: row.longitude }
        : { latitude: 28.5494, longitude: 77.2519 },
    hourlyRate: hourly,
    dailyCap: daily,
    parkingType: row.property_type || 'commercial_lot',
    coverage: row.covered ? 'covered' : 'uncovered',
    availabilityStatus: row.total_capacity > 0 ? 'available' : 'full',
    availabilityLabel:
      row.total_capacity > 0 ? `${row.total_capacity} Bays` : 'Full',
    mapZoneLabel: row.locality,
    compatibleVehicles: ['car', 'two-wheeler', 'suv'],
    facilities: [
      ...(row.has_ev_charging ? (['ev-charging'] as const) : []),
      ...(facilities.includes('cctv') ? (['cctv-security'] as const) : []),
      ...(facilities.includes('twenty_four_hour_access')
        ? (['24-hour-access'] as const)
        : []),
    ],
    securityInfo: facilities.includes('cctv')
      ? 'CCTV & Gate Verification'
      : 'Verified SPOTZA Partner Gate',
    operatingHours: facilities.includes('twenty_four_hour_access')
      ? '24 Hours'
      : 'Scheduled Operating Hours',
    ownerPlaceholderName: 'Verified SPOTZA Partner',
    ownerPlaceholderRole: 'Facility Operator',
    imageUrl: '',
    description: row.description || 'Verified SPOTZA parking facility.',
    isDemoData: false,
  };
}

function mapVehicleCategoryToDb(category: VehicleCategory): string {
  switch (category) {
    case 'two-wheeler':
      return 'two_wheeler';
    case 'suv':
      return 'suv';
    case 'commercial':
      return 'commercial';
    case 'car':
    default:
      return 'car';
  }
}

export function BookingPreview() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { isLiveBackend } = useAuth();
  const {
    parkingSpaces,
    liveConfirmedListings,
    vehicles,
    defaultVehicle,
    searchCriteria,
  } = useDriverState();

  const space = useMemo<DemoParkingSpace | null>(() => {
    const demoMatch = parkingSpaces.find((item) => item.id === id);
    if (demoMatch) return demoMatch;
    const liveMatch = liveConfirmedListings.find((item) => item.listing_id === id);
    return liveMatch ? mapLiveListingToSpace(liveMatch) : null;
  }, [id, liveConfirmedListings, parkingSpaces]);

  const [selectedVehicleId, setSelectedVehicleId] = useState<string | null>(
    defaultVehicle?.id ?? vehicles[0]?.id ?? null
  );
  const [entryDate, setEntryDate] = useState(searchCriteria.date);
  const [entryTime, setEntryTime] = useState(searchCriteria.arrivalTime);
  const [durationMode, setDurationMode] =
    useState<BookingDurationMode>('hourly');
  const [durationHours, setDurationHours] = useState<number>(3);
  const [serverQuote, setServerQuote] =
    useState<CalculateBookingQuoteResultRow | null>(null);
  const [quoteNotice, setQuoteNotice] = useState<string | null>(null);
  const tapGuardRef = useRef(false);
  const tapTimeoutRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (tapTimeoutRef.current !== null) {
        window.clearTimeout(tapTimeoutRef.current);
      }
    };
  }, []);

  const selectedVehicle =
    vehicles.find((vehicle) => vehicle.id === selectedVehicleId) ??
    defaultVehicle;

  useEffect(() => {
    if (!space || space.isDemoData || !isLiveBackend) {
      setServerQuote(null);
      setQuoteNotice(null);
      return;
    }

    let cancelled = false;
    const startDate = new Date(`${entryDate}T${entryTime}:00`);
    const validStart = Number.isNaN(startDate.getTime()) ? new Date() : startDate;
    const startIso = validStart.toISOString();
    const endIso = new Date(
      validStart.getTime() + durationHours * 3600 * 1000
    ).toISOString();

    void bookingService
      .calculateBookingQuote({
        listingId: space.id,
        vehicleCategory: mapVehicleCategoryToDb(selectedVehicle?.category ?? 'car'),
        durationMode,
        startDatetime: startIso,
        endDatetime: endIso,
      })
      .then((res) => {
        if (cancelled) return;
        if (res.ok) {
          setServerQuote(res.data);
          setQuoteNotice(null);
        } else {
          setServerQuote(null);
          setQuoteNotice(res.error.message);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    durationHours,
    durationMode,
    entryDate,
    entryTime,
    isLiveBackend,
    selectedVehicle?.category,
    space,
  ]);

  if (!space) {
    return (
      <Container maxWidth="md" className="py-10">
        <EmptyState
          title="Parking space not found"
          description="Select a parking space first to review booking schedule and pricing."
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

  const durationOptions: readonly SelectOption[] =
    typeof space.monthlyRate === 'number'
      ? [
          ...BASE_DURATION_OPTIONS.slice(0, -1),
          { value: 'monthly:720', label: '1 Month (Monthly pass)' },
          BASE_DURATION_OPTIONS[BASE_DURATION_OPTIONS.length - 1],
        ]
      : BASE_DURATION_OPTIONS;

  const durationValue =
    durationMode === 'custom'
      ? 'custom:10'
      : `${durationMode}:${durationHours}`;

  const handleDurationChange = (raw: string) => {
    const [mode, hoursStr] = raw.split(':') as [BookingDurationMode, string];
    setDurationMode(mode);
    setDurationHours(Number(hoursStr) || 1);
  };

  const handleContinueToPayment = () => {
    if (tapGuardRef.current || space.availabilityStatus === 'full') {
      return;
    }
    tapGuardRef.current = true;
    navigate(`/driver/parking/${space.id}/payment`, {
      state: {
        entryDate,
        entryTime,
        durationHours,
        durationMode,
        vehicleId: selectedVehicle?.id ?? null,
        vehicleLabel: selectedVehicle?.label ?? 'Default Vehicle',
        vehicleCategory: selectedVehicle?.category ?? 'car',
        serverQuote,
      },
    });
    if (tapTimeoutRef.current !== null) {
      window.clearTimeout(tapTimeoutRef.current);
    }
    tapTimeoutRef.current = window.setTimeout(() => {
      tapGuardRef.current = false;
      tapTimeoutRef.current = null;
    }, 350);
  };

  return (
    <Container maxWidth="lg" className="space-y-6 py-6 sm:py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-extrabold tracking-tight text-[var(--spotza-deep-forest)]">
              {space.isDemoData ? 'Booking Interface Preview' : 'Configure Your Reservation'}
            </h1>
            <Badge variant={space.isDemoData ? 'warning' : 'success'} showIcon={false}>
              {space.isDemoData ? 'Demo Preview' : 'Verified Live Facility'}
            </Badge>
          </div>
          <p className="mt-1 text-sm text-[var(--spotza-text-secondary)]">
            {space.isDemoData
              ? 'Customize schedule and duration to preview estimated pricing.'
              : 'Select entry schedule, vehicle, and duration. Overtime beyond the 10-minute grace period bills at 1.10x hourly rate.'}
          </p>
        </div>
      </div>

      {space.isDemoData ? (
        <Alert variant="warning" title="Demo Preview Mode">
          This listing is sample showcase data. Select a live verified facility from
          Search to place a real reservation.
        </Alert>
      ) : quoteNotice ? (
        <Alert variant="info" title="Quote Estimate Fallback">
          Using local schedule estimate ({quoteNotice}). Final pricing is validated
          atomically at reservation creation.
        </Alert>
      ) : (
        <Alert variant="info" title="Authoritative Pricing & Gate Access">
          Reservations include a single-use 4-digit Entry OTP and 4-digit Exit OTP,
          plus a 10-minute exit grace window.
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
        <div className="space-y-6 lg:col-span-7">
          <Card
            header={
              <h2 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                Selected Parking Space
              </h2>
            }
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-base font-bold text-[var(--spotza-deep-forest)]">
                  {space.name}
                </p>
                <p className="mt-1 flex items-center gap-1.5 text-xs text-[var(--spotza-text-secondary)]">
                  <MapPin
                    className="h-3.5 w-3.5 text-[var(--spotza-emerald)]"
                    aria-hidden="true"
                  />
                  <span>{space.address}</span>
                </p>
              </div>
              <Badge variant="info" showIcon={false}>
                {space.coverage === 'covered' ? 'Covered' : 'Uncovered'}
              </Badge>
            </div>
          </Card>

          <Card
            header={
              <h2 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                Schedule &amp; Vehicle Configuration
              </h2>
            }
          >
            <div className="space-y-6">
              <VehicleSelector
                label="Select Vehicle"
                vehicles={vehicles}
                selectedVehicleId={selectedVehicle?.id ?? null}
                onSelectVehicle={(vehicle) => setSelectedVehicleId(vehicle.id)}
                onManageVehicles={() => navigate(DRIVER_ROUTES.VEHICLES)}
              />

              <div className="grid gap-4 sm:grid-cols-3">
                <Input
                  label="Entry Date"
                  type="date"
                  value={entryDate}
                  onChange={(e) => setEntryDate(e.target.value)}
                />

                <Select
                  label="Entry Time"
                  options={TIME_OPTIONS}
                  value={entryTime}
                  onChange={(e) => setEntryTime(e.target.value)}
                />

                <Select
                  label="Duration"
                  options={durationOptions}
                  value={durationValue}
                  onChange={(e) => handleDurationChange(e.target.value)}
                />
              </div>

              {durationMode === 'custom' && (
                <div className="max-w-xs">
                  <Input
                    label="Custom Duration (Hours)"
                    type="number"
                    min={1}
                    max={720}
                    value={String(durationHours)}
                    onChange={(e) => {
                      const nextHours = Math.max(
                        1,
                        Math.min(720, Number(e.target.value) || 1)
                      );
                      setDurationHours(nextHours);
                    }}
                    helperText="Supports custom duration between 1 and 720 hours."
                  />
                </div>
              )}
            </div>
          </Card>
        </div>

        <div className="space-y-4 lg:col-span-5 lg:sticky lg:top-24">
          {serverQuote ? (
            <Card
              header={
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                    Authoritative Quote Summary
                  </h3>
                  <Badge variant="success" showIcon={false}>
                    <ShieldCheck className="mr-1 inline h-3.5 w-3.5" />
                    Server Verified
                  </Badge>
                </div>
              }
            >
              <div className="space-y-2.5 text-sm">
                <div className="flex justify-between">
                  <span className="text-[var(--spotza-text-secondary)]">Base Parking ({serverQuote.duration_hours}h)</span>
                  <span className="font-semibold tabular-nums">
                    {formatCurrency(Number(serverQuote.base_amount), serverQuote.currency === 'USD' ? 'USD' : 'INR')}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--spotza-text-secondary)]">Driver Platform Fee</span>
                  <span className="font-semibold tabular-nums">
                    {formatCurrency(Number(serverQuote.driver_fee_amount), serverQuote.currency === 'USD' ? 'USD' : 'INR')}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--spotza-text-secondary)]">GST / Taxes</span>
                  <span className="font-semibold tabular-nums">
                    {formatCurrency(Number(serverQuote.tax_amount), serverQuote.currency === 'USD' ? 'USD' : 'INR')}
                  </span>
                </div>
                <div className="flex justify-between border-t border-[var(--spotza-border-subtle)] pt-2 text-base font-extrabold text-[var(--spotza-deep-forest)]">
                  <span>Total Payable</span>
                  <span className="tabular-nums">
                    {formatCurrency(Number(serverQuote.total_amount), serverQuote.currency === 'USD' ? 'USD' : 'INR')}
                  </span>
                </div>
              </div>
            </Card>
          ) : (
            <BookingSummary
              space={space}
              selectedVehicle={selectedVehicle}
              entryDate={entryDate}
              entryTime={entryTime}
              durationHours={durationHours}
              durationMode={durationMode}
            />
          )}

          <Button
            variant="primary"
            size="lg"
            fullWidth
            disabled={space.availabilityStatus === 'full'}
            rightIcon={<ArrowRight className="h-4 w-4" />}
            onClick={handleContinueToPayment}
          >
            {space.availabilityStatus === 'full'
              ? 'Listing Currently Full'
              : 'Proceed to Payment Selection'}
          </Button>
        </div>
      </div>
    </Container>
  );
}
