import { useMemo, useState } from 'react';
import {
  ArrowRight,
  Clock,
  CreditCard,
  Lock,
  MapPin,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '@/src/app/AuthContext';
import {
  Alert,
  Badge,
  Button,
  Card,
  Container,
  Divider,
} from '@/src/components';
import { AUTH_ROUTES, DRIVER_ROUTES } from '@/src/constants/routes';
import {
  bookingService,
  paymentGatewayAdapter,
  type CheckoutPaymentChannel,
  type GatewayCheckoutSession,
} from '@/src/services';
import { useDriverState } from '@/src/pages/driver/context/DriverStateContext';
import type {
  BookingDurationMode,
  DemoParkingSpace,
  VehicleCategory,
} from '@/src/pages/driver/types/driver.types';
import {
  calculateEstimatedBookingPrice,
  formatCurrency,
} from '@/src/pages/driver/utils/parkingFilters';
import type {
  CalculateBookingQuoteResultRow,
  PublicParkingDiscoveryRow,
} from '@/src/types/database';
import { cn } from '@/src/utils/cn';

export type PaymentMethodId =
  | 'upi'
  | 'credit_card'
  | 'debit_card'
  | 'net_banking'
  | 'wallet'
  | 'cash';

interface PaymentMethodOption {
  id: PaymentMethodId;
  channel: CheckoutPaymentChannel;
  title: string;
  subtitle: string;
  isOnline: boolean;
  icon: typeof CreditCard;
}

interface PaymentNavigationState {
  entryDate?: string;
  entryTime?: string;
  durationHours?: number;
  durationMode?: BookingDurationMode;
  vehicleId?: string | null;
  vehicleLabel?: string;
  vehicleCategory?: VehicleCategory;
  serverQuote?: CalculateBookingQuoteResultRow | null;
}

const PAYMENT_OPTIONS: readonly PaymentMethodOption[] = [
  {
    id: 'upi',
    channel: 'upi',
    title: 'UPI (GPay, PhonePe, Paytm)',
    subtitle: 'Instant UPI transfer via server-verified payment gateway',
    isOnline: true,
    icon: Wallet,
  },
  {
    id: 'credit_card',
    channel: 'card',
    title: 'Credit Card',
    subtitle: 'Visa, Mastercard, RuPay & Amex supported',
    isOnline: true,
    icon: CreditCard,
  },
  {
    id: 'debit_card',
    channel: 'card',
    title: 'Debit Card',
    subtitle: 'Major domestic and international debit cards',
    isOnline: true,
    icon: CreditCard,
  },
  {
    id: 'net_banking',
    channel: 'netbanking',
    title: 'Net Banking',
    subtitle: 'Verified bank transfer gateway checkout',
    isOnline: true,
    icon: ShieldCheck,
  },
  {
    id: 'cash',
    channel: 'cash',
    title: 'Cash on Arrival / Pay at Parking',
    subtitle:
      'Reserve bay now with instant 4-digit Entry/Exit OTPs and pay cash to gate attendant',
    isOnline: false,
    icon: Clock,
  },
];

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

function mapDurationModeToDb(
  mode: BookingDurationMode
): 'hourly' | 'daily' | 'weekly' | 'monthly' | 'custom' {
  return mode;
}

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

export function PaymentSelectionPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const navState = (location.state as PaymentNavigationState | null) ?? null;

  const { authUser, isLiveBackend } = useAuth();
  const {
    parkingSpaces,
    liveConfirmedListings,
    defaultVehicle,
    searchCriteria,
    addDemoPreviewBooking,
    notify,
  } = useDriverState();

  const [selectedMethod, setSelectedMethod] = useState<PaymentMethodId>('cash');
  const [upiIdInput, setUpiIdInput] = useState('');
  const [isProcessingPayment, setIsProcessingPayment] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [checkoutSession, setCheckoutSession] =
    useState<GatewayCheckoutSession | null>(null);

  const space = useMemo<DemoParkingSpace | null>(() => {
    const demoMatch = parkingSpaces.find((item) => item.id === id);
    if (demoMatch) return demoMatch;
    const liveMatch = liveConfirmedListings.find((item) => item.listing_id === id);
    return liveMatch ? mapLiveListingToSpace(liveMatch) : null;
  }, [id, liveConfirmedListings, parkingSpaces]);

  if (!space) {
    return (
      <Container maxWidth="md" className="py-12">
        <Alert variant="warning" title="Parking Space Not Found">
          Unable to load booking details for this parking space. Return to
          search.
        </Alert>
        <div className="mt-4">
          <Button
            variant="primary"
            size="sm"
            onClick={() => navigate(DRIVER_ROUTES.SEARCH)}
          >
            Return to Search
          </Button>
        </div>
      </Container>
    );
  }

  const gatewayReadiness = paymentGatewayAdapter.resolveReadiness();
  const entryDate = navState?.entryDate ?? searchCriteria.date;
  const entryTime = navState?.entryTime ?? searchCriteria.arrivalTime;
  const durationMode: BookingDurationMode = navState?.durationMode ?? 'hourly';
  const durationHours =
    typeof navState?.durationHours === 'number' && navState.durationHours > 0
      ? navState.durationHours
      : 2;
  const vehicleLabel =
    navState?.vehicleLabel ?? defaultVehicle?.label ?? 'Default Vehicle';
  const vehicleCategory =
    navState?.vehicleCategory ?? defaultVehicle?.category ?? 'car';

  const priceEstimate = calculateEstimatedBookingPrice(
    space.hourlyRate,
    space.dailyCap,
    durationHours,
    durationMode,
    space.monthlyRate
  );
  const serverQuote = navState?.serverQuote ?? null;
  const baseAmount = serverQuote
    ? Number(serverQuote.base_amount)
    : priceEstimate.subtotal;
  const serviceFee = serverQuote
    ? Number(serverQuote.driver_fee_amount)
    : priceEstimate.serviceEstimate;
  const taxAmount = serverQuote
    ? Number(serverQuote.tax_amount)
    : Number(((baseAmount + serviceFee) * 0.18).toFixed(2));
  const totalPayable = serverQuote
    ? Number(serverQuote.total_amount)
    : Number((baseAmount + serviceFee + taxAmount).toFixed(2));

  const durationSummaryLabel =
    durationMode === 'monthly'
      ? '1 Month'
      : durationMode === 'weekly'
        ? '1 Week'
        : durationMode === 'daily'
          ? '24 hours (Daily Cap)'
          : durationMode === 'custom'
            ? `Custom (${durationHours} ${durationHours === 1 ? 'hour' : 'hours'})`
            : `${durationHours} ${durationHours === 1 ? 'hour' : 'hours'} (Hourly)`;

  const selectedOption =
    PAYMENT_OPTIONS.find((item) => item.id === selectedMethod) ?? PAYMENT_OPTIONS[0];

  const handleConfirmPayment = async () => {
    if (selectedMethod === 'upi' && !upiIdInput.trim()) {
      setPaymentError(
        'Please enter a valid UPI ID / VPA (e.g., driver@okaxis) before continuing.'
      );
      return;
    }

    setPaymentError(null);

    if (!space.isDemoData) {
      if (!isLiveBackend || !authUser) {
        setPaymentError('Please sign in to place a live facility reservation.');
        return;
      }

      setIsProcessingPayment(true);
      try {
        const bookingRef = `SPT-${Math.floor(100000 + Math.random() * 900000)}`;
        const startDate = new Date(`${entryDate}T${entryTime}:00`);
        const validStart = Number.isNaN(startDate.getTime()) ? new Date() : startDate;
        const startIso = validStart.toISOString();
        const endIso = new Date(
          validStart.getTime() + durationHours * 3600 * 1000
        ).toISOString();

        const atomicRes = await bookingService.createAtomicBooking({
          listingId: space.id,
          parkingSpaceId: null,
          vehicleId: navState?.vehicleId ?? null,
          startDatetime: startIso,
          endDatetime: endIso,
          vehicleCategory: mapVehicleCategoryToDb(vehicleCategory),
          durationMode: mapDurationModeToDb(durationMode),
          bookingReference: bookingRef,
          configuredProvider: gatewayReadiness.provider,
        });

        if (!atomicRes.ok) {
          setPaymentError(atomicRes.error.message);
          setIsProcessingPayment(false);
          return;
        }

        const gatewaySession = await paymentGatewayAdapter.initiateBookingPayment({
          bookingId: atomicRes.data.bookingId,
          bookingReference: atomicRes.data.bookingReference,
          amount: atomicRes.data.checkout.amount,
          currency: atomicRes.data.checkout.currency,
          channel: selectedOption.channel,
          configuredProvider: gatewayReadiness.provider,
        });

        setIsProcessingPayment(false);

        if (!gatewaySession.ok) {
          setPaymentError(gatewaySession.error.message);
          return;
        }

        if (gatewaySession.data.mode === 'pay_at_facility_confirmed') {
          notify(
            'success',
            'Pay-at-Facility Confirmed',
            `Booking ${atomicRes.data.bookingReference} confirmed. Your 4-digit gate Entry & Exit OTPs are ready in My Bookings.`
          );
          navigate(DRIVER_ROUTES.BOOKINGS);
          return;
        }

        setCheckoutSession(gatewaySession.data);
      } catch (err: unknown) {
        setPaymentError(
          err instanceof Error ? err.message : 'Unable to initialize checkout.'
        );
        setIsProcessingPayment(false);
      }
      return;
    }

    setIsProcessingPayment(true);
    addDemoPreviewBooking({
      parkingId: space.id,
      parkingName: space.name,
      area: space.area,
      address: space.address,
      dateLabel: `${entryDate} (Demo Preview)`,
      timeRangeLabel:
        durationMode === 'monthly'
          ? 'Monthly Demo Pass'
          : `From ${entryTime} · ${durationHours}h`,
      durationLabel: durationSummaryLabel,
      durationHours,
      vehicleLabel,
      hourlyRate: space.hourlyRate,
      estimatedTotal: totalPayable,
    });
    setIsProcessingPayment(false);
    navigate(DRIVER_ROUTES.BOOKINGS);
  };

  return (
    <Container maxWidth="lg" className="space-y-6 py-6 sm:py-8">
      <header className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={space.isDemoData ? 'warning' : 'success'} showIcon={false}>
            {space.isDemoData ? 'Demo Checkout Preview' : 'Live Atomic Checkout'}
          </Badge>
          <Badge
            variant={gatewayReadiness.canInitiateLiveCharge ? 'success' : 'info'}
            showIcon={false}
          >
            {gatewayReadiness.canInitiateLiveCharge
              ? `Gateway: ${gatewayReadiness.provider}`
              : 'Online Gateway: Provider Pending (Pay at Facility Live)'}
          </Badge>
        </div>
        <h1 className="text-2xl font-extrabold tracking-tight text-[var(--spotza-deep-forest)] sm:text-3xl">
          Choose Your Mode of Payment
        </h1>
        <p className="text-xs text-[var(--spotza-text-secondary)] sm:text-sm">
          {space.isDemoData
            ? `Preview payment selection for ${space.name}.`
            : `Complete reservation checkout for ${space.name}. Authoritative server pricing is enforced atomically.`}
        </p>
      </header>

      {!space.isDemoData && !authUser && (
        <Alert variant="warning" title="Sign In Required for Live Reservation">
          Sign in with your driver account before locking a live parking spot.{' '}
          <button
            type="button"
            className="font-bold underline"
            onClick={() => navigate(AUTH_ROUTES.SIGN_IN)}
          >
            Sign In
          </button>
        </Alert>
      )}

      {checkoutSession && (
        <Alert
          variant={
            checkoutSession.mode === 'online_gateway_ready' ? 'success' : 'info'
          }
          title={`Booking Hold ${checkoutSession.checkoutDescriptor.bookingReference} Created (${checkoutSession.checkoutDescriptor.bookingStatus})`}
        >
          <div className="space-y-2 text-xs">
            <p>{checkoutSession.userGuidance}</p>
            <p className="font-mono">
              Order ID: {checkoutSession.checkoutDescriptor.orderId} · Server Total:{' '}
              {formatCurrency(
                checkoutSession.checkoutDescriptor.amount,
                checkoutSession.checkoutDescriptor.currency === 'USD' ? 'USD' : 'INR'
              )}
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              <Button
                variant="primary"
                size="sm"
                onClick={() => navigate(DRIVER_ROUTES.BOOKINGS)}
              >
                Open My Bookings
              </Button>
            </div>
          </div>
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
        <div className="space-y-4 lg:col-span-7">
          <Card
            header={
              <h2 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                Select Payment Option
              </h2>
            }
          >
            <div className="space-y-3">
              {PAYMENT_OPTIONS.map((option) => {
                const IconComponent = option.icon;
                const isSelected = selectedMethod === option.id;

                return (
                  <button
                    key={option.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => {
                      setSelectedMethod(option.id);
                      setPaymentError(null);
                    }}
                    className={cn(
                      'flex w-full items-start gap-3.5 rounded-2xl border p-4 text-left transition-all',
                      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--spotza-emerald)]',
                      isSelected
                        ? 'border-[var(--spotza-emerald)] bg-[var(--spotza-mint)]/40 shadow-xs'
                        : 'border-[var(--spotza-border-subtle)] bg-[var(--spotza-white)] hover:border-[var(--spotza-emerald)]/50'
                    )}
                  >
                    <div
                      className={cn(
                        'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl',
                        isSelected
                          ? 'bg-[var(--spotza-emerald)] text-[var(--spotza-deep-forest)]'
                          : 'bg-[var(--spotza-warm-white)] text-[var(--spotza-text-secondary)]'
                      )}
                    >
                      <IconComponent className="h-5 w-5" aria-hidden="true" />
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-bold text-[var(--spotza-deep-forest)]">
                          {option.title}
                        </p>
                        <Badge
                          variant={option.isOnline ? 'info' : 'success'}
                          showIcon={false}
                        >
                          {option.isOnline ? 'Online' : 'Instant Gate OTP'}
                        </Badge>
                      </div>
                      <p className="mt-0.5 text-xs text-[var(--spotza-text-secondary)]">
                        {option.subtitle}
                      </p>

                      {isSelected && option.id === 'upi' && (
                        <div
                          className="mt-3 space-y-1.5"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <label
                            htmlFor="upi-id-input"
                            className="block text-[11px] font-bold text-[var(--spotza-deep-forest)]"
                          >
                            Enter UPI ID / VPA
                          </label>
                          <input
                            id="upi-id-input"
                            type="text"
                            placeholder="e.g. driver@okaxis"
                            value={upiIdInput}
                            onChange={(e) => setUpiIdInput(e.target.value)}
                            className="w-full rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-white)] px-3 py-2 text-xs font-medium text-[var(--spotza-text-primary)] focus:border-[var(--spotza-emerald)] focus:outline-none"
                          />
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </Card>

          {paymentError && (
            <Alert variant="error" title="Checkout Action Required">
              {paymentError}
            </Alert>
          )}

          <div className="flex items-center gap-2 text-xs text-[var(--spotza-text-secondary)]">
            <Lock
              className="h-4 w-4 shrink-0 text-[var(--spotza-emerald)]"
              aria-hidden="true"
            />
            <span>
              {gatewayReadiness.canInitiateLiveCharge
                ? 'Online confirmations require verified HMAC-SHA256 webhooks before issuing gate OTPs.'
                : 'Pay at Facility immediately confirms your bay and issues single-use 4-digit Entry & Exit OTPs. Online payments require server-side webhook secret configuration.'}
            </span>
          </div>
        </div>

        <div className="lg:sticky lg:top-24 lg:col-span-5">
          <Card
            header={
              <h2 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                Booking Summary {serverQuote ? '(Server Quoted)' : ''}
              </h2>
            }
          >
            <div className="space-y-4">
              <div className="space-y-1.5">
                <h3 className="text-sm font-bold text-[var(--spotza-deep-forest)]">
                  {space.name}
                </h3>
                <p className="flex items-center gap-1.5 text-xs text-[var(--spotza-text-secondary)]">
                  <MapPin
                    className="h-3.5 w-3.5 shrink-0 text-[var(--spotza-emerald)]"
                    aria-hidden="true"
                  />
                  <span>{space.address}</span>
                </p>
              </div>

              <div className="space-y-1.5 rounded-xl bg-[var(--spotza-warm-white)] p-3 text-xs">
                <div className="flex justify-between gap-2 text-[var(--spotza-text-secondary)]">
                  <span>Vehicle</span>
                  <span className="font-semibold text-[var(--spotza-text-primary)]">
                    {vehicleLabel}
                  </span>
                </div>
                <div className="flex justify-between gap-2 text-[var(--spotza-text-secondary)]">
                  <span>Date &amp; Arrival</span>
                  <span className="font-semibold text-[var(--spotza-text-primary)]">
                    {entryDate} at {entryTime}
                  </span>
                </div>
                <div className="flex justify-between gap-2 text-[var(--spotza-text-secondary)]">
                  <span>Duration</span>
                  <span className="font-semibold text-[var(--spotza-text-primary)]">
                    {durationSummaryLabel}
                  </span>
                </div>
              </div>

              <Divider spacing="none" />

              <div className="space-y-2 text-xs">
                <div className="flex justify-between text-[var(--spotza-text-secondary)]">
                  <span>Parking Base</span>
                  <span className="font-semibold tabular-nums text-[var(--spotza-text-primary)]">
                    {formatCurrency(baseAmount)}
                  </span>
                </div>
                <div className="flex justify-between text-[var(--spotza-text-secondary)]">
                  <span>Platform Fee</span>
                  <span className="font-semibold tabular-nums text-[var(--spotza-text-primary)]">
                    {formatCurrency(serviceFee)}
                  </span>
                </div>
                <div className="flex justify-between text-[var(--spotza-text-secondary)]">
                  <span>GST / Taxes</span>
                  <span className="font-semibold tabular-nums text-[var(--spotza-text-primary)]">
                    {formatCurrency(taxAmount)}
                  </span>
                </div>
                <Divider spacing="sm" />
                <div className="flex justify-between text-sm font-extrabold text-[var(--spotza-deep-forest)]">
                  <span>Total Payable</span>
                  <span className="tabular-nums">
                    {formatCurrency(totalPayable)}
                  </span>
                </div>
              </div>

              <div className="flex flex-col gap-2.5 pt-2">
                <Button
                  variant="primary"
                  size="lg"
                  fullWidth
                  isLoading={isProcessingPayment}
                  loadingText={space.isDemoData ? 'Recording Preview...' : 'Locking Bay...'}
                  rightIcon={<ArrowRight className="h-4 w-4" />}
                  onClick={() => void handleConfirmPayment()}
                >
                  {space.isDemoData
                    ? selectedMethod === 'cash'
                      ? 'Confirm Cash Booking Preview'
                      : `Preview Checkout (${formatCurrency(totalPayable)})`
                    : selectedMethod === 'cash'
                      ? `Confirm Pay at Facility (${formatCurrency(totalPayable)})`
                      : `Lock Reservation & Proceed (${formatCurrency(totalPayable)})`}
                </Button>

                <Button
                  variant="outline"
                  size="sm"
                  fullWidth
                  onClick={() => navigate(-1)}
                >
                  Modify Booking Details
                </Button>
              </div>
            </div>
          </Card>
        </div>
      </div>
    </Container>
  );
}
