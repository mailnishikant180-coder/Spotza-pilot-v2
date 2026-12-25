import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarCheck2,
  CarFront,
  Clock,
  KeyRound,
  MapPin,
  Printer,
  RefreshCcw,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/src/app/AuthContext';
import {
  Alert,
  Badge,
  Button,
  Card,
  Container,
  Divider,
  EmptyState,
  Input,
  Modal,
} from '@/src/components';
import { DRIVER_ROUTES } from '@/src/constants/routes';
import {
  computeDisplayExitAmounts,
  ExitSettlementSummaryBlock,
} from '@/src/components/shared/ExitSettlementSummaryBlock';
import {
  bookingService,
  buildPrintableReceipt,
  createExitPaymentOrderViaServer,
  gateOperationsService,
  getSupabaseClient,
  type BookingRecord,
  type PrintableReceiptData,
} from '@/src/services';
import { cn } from '@/src/utils/cn';
import { useDriverState } from '../context/DriverStateContext';
import type {
  DemoBookingItem,
  DemoBookingStatus,
} from '../types/driver.types';
import { formatCurrency } from '../utils/parkingFilters';

type BookingFilterTab = 'all' | DemoBookingStatus;

function getBookingBadgeVariant(status: DemoBookingStatus) {
  switch (status) {
    case 'active':
      return 'success' as const;
    case 'upcoming':
      return 'info' as const;
    case 'cancelled':
      return 'error' as const;
    case 'completed':
    default:
      return 'default' as const;
  }
}

function mapLiveBookingStatusToGroup(status: string): DemoBookingStatus {
  if (status === 'active') return 'active';
  if (status === 'completed') return 'completed';
  if (status === 'cancelled' || status === 'expired' || status === 'payment_failed') {
    return 'cancelled';
  }
  return 'upcoming';
}

function BookingSummaryCard({
  booking,
  onInspectDetails,
  onInspectSpace,
}: {
  booking: DemoBookingItem;
  onInspectDetails: (booking: DemoBookingItem) => void;
  onInspectSpace: (parkingId: string) => void;
}) {
  return (
    <Card
      header={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="truncate text-base font-bold text-[var(--spotza-deep-forest)]">
              {booking.parkingName}
            </h3>
            <p className="mt-0.5 flex items-center gap-1.5 text-xs text-[var(--spotza-text-secondary)]">
              <MapPin
                className="h-3.5 w-3.5 shrink-0 text-[var(--spotza-emerald)]"
                aria-hidden="true"
              />
              <span>{booking.area}</span>
            </p>
          </div>
          <Badge variant={getBookingBadgeVariant(booking.status)}>
            {booking.statusLabel}
          </Badge>
        </div>
      }
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-extrabold tabular-nums text-[var(--spotza-deep-forest)]">
            {formatCurrency(booking.estimatedTotal)}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onInspectSpace(booking.parkingId)}
            >
              View Space
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => onInspectDetails(booking)}
            >
              Booking Details
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-2 text-xs text-[var(--spotza-text-secondary)] sm:text-sm">
        <div className="flex items-center gap-2">
          <CalendarCheck2
            className="h-4 w-4 shrink-0 text-[var(--spotza-emerald)]"
            aria-hidden="true"
          />
          <span className="font-medium text-[var(--spotza-text-primary)]">
            {booking.dateLabel}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <Clock
            className="h-4 w-4 shrink-0 text-[var(--spotza-emerald)]"
            aria-hidden="true"
          />
          <span className="tabular-nums">
            {booking.timeRangeLabel} ({booking.durationLabel}) ·{' '}
            {booking.vehicleLabel}
          </span>
        </div>
      </div>
    </Card>
  );
}

const BOOKING_SECTIONS: ReadonlyArray<{
  status: DemoBookingStatus;
  title: string;
  emptyTitle: string;
  emptyDescription: string;
}> = [
  {
    status: 'active',
    title: 'Active Sessions',
    emptyTitle: 'No active parking sessions',
    emptyDescription: 'Bookings checked into a facility appear here.',
  },
  {
    status: 'upcoming',
    title: 'Upcoming & Awaiting Payment',
    emptyTitle: 'No upcoming bookings',
    emptyDescription: 'Search and reserve a parking space to manage check-in OTPs here.',
  },
  {
    status: 'completed',
    title: 'Completed Bookings',
    emptyTitle: 'No completed bookings yet',
    emptyDescription: 'Completed parking sessions and receipts appear here.',
  },
  {
    status: 'cancelled',
    title: 'Cancelled / Expired Bookings',
    emptyTitle: 'No cancelled bookings',
    emptyDescription: 'Cancelled or expired reservation records appear here.',
  },
];

export function MyBookings() {
  const navigate = useNavigate();
  const { authUser, isLiveBackend } = useAuth();
  const {
    demoBookings,
    liveConfirmedListings,
    clearDemoBookings,
    restoreDemoBookings,
    notify,
  } = useDriverState();

  const [activeTab, setActiveTab] = useState<BookingFilterTab>('all');
  const [selectedDemoBooking, setSelectedDemoBooking] =
    useState<DemoBookingItem | null>(null);

  const [liveBookings, setLiveBookings] = useState<readonly BookingRecord[]>([]);
  const [isLoadingLive, setIsLoadingLive] = useState(false);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [selectedLiveBooking, setSelectedLiveBooking] =
    useState<BookingRecord | null>(null);
  const [isMutatingLive, setIsMutatingLive] = useState(false);
  const [refundReason, setRefundReason] = useState('');
  const [showRefundForm, setShowRefundForm] = useState(false);
  const [printableReceipt, setPrintableReceipt] =
    useState<PrintableReceiptData | null>(null);

  const showLiveView = Boolean(isLiveBackend && authUser);

  const listingTitleById = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of liveConfirmedListings) {
      map.set(item.listing_id, `${item.title} (${item.locality})`);
    }
    return map;
  }, [liveConfirmedListings]);

  const loadLiveBookings = useCallback(async () => {
    if (!showLiveView) {
      setLiveBookings([]);
      return;
    }
    setIsLoadingLive(true);
    setLiveError(null);
    const res = await bookingService.fetchBookingsForUser(authUser?.id);
    setIsLoadingLive(false);
    if (!res.ok) {
      setLiveError(res.error.message);
      return;
    }
    setLiveBookings(res.data);
  }, [authUser?.id, showLiveView]);

  useEffect(() => {
    void loadLiveBookings();
  }, [loadLiveBookings]);

  // Dual-interface sync: listen for authoritative server-side booking/exit settlement changes
  useEffect(() => {
    if (!showLiveView || !authUser?.id) return;
    const supabase = getSupabaseClient();
    if (!supabase) return;
    const channel = supabase
      .channel(`driver-exit-settlement-${authUser.id}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'bookings',
          filter: `driver_user_id=eq.${authUser.id}`,
        },
        () => {
          void loadLiveBookings();
        }
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [authUser?.id, loadLiveBookings, showLiveView]);

  const groupedDemo = useMemo(() => {
    const map: Record<DemoBookingStatus, DemoBookingItem[]> = {
      active: [],
      upcoming: [],
      completed: [],
      cancelled: [],
    };
    for (const item of demoBookings) {
      map[item.status].push(item);
    }
    return map;
  }, [demoBookings]);

  const groupedLive = useMemo(() => {
    const map: Record<DemoBookingStatus, BookingRecord[]> = {
      active: [],
      upcoming: [],
      completed: [],
      cancelled: [],
    };
    for (const item of liveBookings) {
      map[mapLiveBookingStatusToGroup(item.bookingStatus)].push(item);
    }
    return map;
  }, [liveBookings]);

  const activeTotalCount = showLiveView ? liveBookings.length : demoBookings.length;

  const tabs: ReadonlyArray<{ id: BookingFilterTab; label: string }> = showLiveView
    ? [
        { id: 'all', label: `All (${liveBookings.length})` },
        { id: 'active', label: `Active (${groupedLive.active.length})` },
        { id: 'upcoming', label: `Upcoming (${groupedLive.upcoming.length})` },
        { id: 'completed', label: `Completed (${groupedLive.completed.length})` },
        { id: 'cancelled', label: `Cancelled (${groupedLive.cancelled.length})` },
      ]
    : [
        { id: 'all', label: `All (${demoBookings.length})` },
        { id: 'active', label: `Active (${groupedDemo.active.length})` },
        { id: 'upcoming', label: `Upcoming (${groupedDemo.upcoming.length})` },
        { id: 'completed', label: `Completed (${groupedDemo.completed.length})` },
        { id: 'cancelled', label: `Cancelled (${groupedDemo.cancelled.length})` },
      ];

  const visibleSections =
    activeTab === 'all'
      ? BOOKING_SECTIONS
      : BOOKING_SECTIONS.filter((section) => section.status === activeTab);

  const handleConfirmPayAtFacility = async (booking: BookingRecord) => {
    setIsMutatingLive(true);
    const res = await gateOperationsService.confirmPayAtFacility(booking.id);
    setIsMutatingLive(false);
    if (!res.ok) {
      notify('error', 'Pay at Facility Failed', res.error.message);
      return;
    }
    notify(
      'success',
      'Confirmed — Pay at Facility',
      res.data.entryOtp && res.data.exitOtp
        ? `Entry OTP: ${res.data.entryOtp} · Exit OTP: ${res.data.exitOtp}`
        : 'Booking confirmed. Open your pass to generate your secure entry & exit OTP / QR codes.'
    );
    await loadLiveBookings();
    setSelectedLiveBooking(null);
  };

  const handleCancelLiveBooking = async (booking: BookingRecord) => {
    setIsMutatingLive(true);
    const res = await bookingService.cancelBooking(
      booking.id,
      'Cancelled by driver from My Bookings'
    );
    setIsMutatingLive(false);
    if (!res.ok) {
      notify('error', 'Cancellation Blocked', res.error.message);
      return;
    }
    notify('info', 'Booking Cancelled', `Reference ${booking.bookingReference} cancelled.`);
    await loadLiveBookings();
    setSelectedLiveBooking(null);
  };

  const handleRequestRefund = async (booking: BookingRecord) => {
    setIsMutatingLive(true);
    const res = await gateOperationsService.requestBookingRefund({
      bookingId: booking.id,
      requestedAmount: booking.totalAmount,
      cancellationReason: refundReason,
    });
    setIsMutatingLive(false);
    if (!res.ok) {
      notify('error', 'Refund Request Error', res.error.message);
      return;
    }
    notify(
      'success',
      'Refund Request Submitted',
      'Your refund request is queued for admin review.'
    );
    setShowRefundForm(false);
    setRefundReason('');
    await loadLiveBookings();
    setSelectedLiveBooking(null);
  };

  const handlePayExitBalanceOnline = async (booking: BookingRecord) => {
    const supabase = getSupabaseClient();
    const accessToken = supabase
      ? (await supabase.auth.getSession()).data.session?.access_token ?? ''
      : '';
    if (!accessToken) {
      notify('error', 'Authentication Required', 'Please sign in again to pay your exit balance.');
      return;
    }

    setIsMutatingLive(true);
    const orderRes = await createExitPaymentOrderViaServer({
      bookingId: booking.id,
      accessToken,
      idempotencyKey: `exit-order-${booking.id}-${computeDisplayExitAmounts(booking).amountDue.toFixed(2)}`,
    });
    setIsMutatingLive(false);

    if (!orderRes.ok) {
      notify('error', 'Online Payment Order Unavailable', orderRes.error.message);
      return;
    }

    // Never display payment success until the gateway callback is verified server-side.
    notify(
      'info',
      'Payment Pending Confirmation',
      `Order ${orderRes.data.orderId} created for ${formatCurrency(
        orderRes.data.amount,
        orderRes.data.currency === 'USD' ? 'USD' : 'INR'
      )}. Exit completes automatically once server-side gateway verification succeeds.`
    );
    await loadLiveBookings();
  };

  const openReceipt = (booking: BookingRecord) => {
    const title = listingTitleById.get(booking.listingId) ?? 'SPOTZA Parking Facility';
    setPrintableReceipt(
      buildPrintableReceipt({
        bookingReference: booking.bookingReference,
        facilityTitle: title,
        vehicleCategory: booking.vehicleCategory,
        startDatetime: booking.startDatetime,
        endDatetime: booking.endDatetime,
        bookingStatus: booking.bookingStatus,
        paymentStatus: booking.paymentStatus,
        paymentMethod: booking.paymentMethod,
        baseAmount: booking.baseAmount,
        evChargingAmount: booking.evChargingAmount,
        serviceFeeAmount: booking.serviceFeeAmount,
        taxAmount: booking.taxAmount,
        totalAmount: booking.totalAmount,
        extraTimeCharge: booking.extraTimeCharge,
        currency: booking.currency,
      })
    );
  };

  return (
    <Container maxWidth="xl" className="space-y-6 py-6 sm:py-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-extrabold tracking-tight text-[var(--spotza-deep-forest)]">
              My Bookings
            </h1>
            <Badge variant={showLiveView ? 'success' : 'info'} showIcon={false}>
              {showLiveView ? 'Live Reservations' : 'Demo Data'}
            </Badge>
          </div>
          <p className="mt-1 text-sm text-[var(--spotza-text-secondary)]">
            {showLiveView
              ? 'Manage active reservations, single-use 4-digit gate Entry/Exit OTPs, cancellations, refunds, and receipts.'
              : 'Upcoming, active, completed, and cancelled parking summaries using clearly labeled demo records.'}
          </p>
        </div>

        {showLiveView ? (
          <Button
            variant="outline"
            size="sm"
            isLoading={isLoadingLive}
            leftIcon={<RefreshCcw className="h-4 w-4" />}
            onClick={() => void loadLiveBookings()}
          >
            Refresh Bookings
          </Button>
        ) : demoBookings.length > 0 ? (
          <Button variant="outline" size="sm" onClick={clearDemoBookings}>
            Preview Empty State
          </Button>
        ) : (
          <Button variant="primary" size="sm" onClick={restoreDemoBookings}>
            Restore Demo Bookings
          </Button>
        )}
      </div>

      {!showLiveView && (
        <Alert variant="info" title="Demo Booking Records">
          Items shown here are frontend demo records. Sign in with Supabase enabled
          to create and manage live parking reservations.
        </Alert>
      )}

      {liveError && (
        <Alert variant="error" title="Failed to Load Bookings">
          {liveError}
        </Alert>
      )}

      <div
        role="tablist"
        aria-label="Filter bookings"
        className="flex flex-wrap gap-1 rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-white)] p-1"
      >
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={cn(
              'min-h-[40px] rounded-lg px-3.5 text-xs font-semibold transition-colors sm:text-sm',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--spotza-emerald)]',
              activeTab === tab.id
                ? 'bg-[var(--spotza-deep-forest)] text-[var(--spotza-white)]'
                : 'text-[var(--spotza-text-secondary)] hover:text-[var(--spotza-deep-forest)]'
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTotalCount === 0 ? (
        <EmptyState
          icon={<CalendarCheck2 className="h-5 w-5" />}
          title={showLiveView ? 'No bookings yet' : 'No demo bookings to display'}
          description={
            showLiveView
              ? 'Search nearby parking facilities to book your first space.'
              : 'Explore sample parking spaces or restore the demo booking list.'
          }
          action={
            <div className="flex flex-wrap justify-center gap-3">
              <Button
                variant="primary"
                size="sm"
                onClick={() => navigate(DRIVER_ROUTES.SEARCH)}
              >
                Explore Parking
              </Button>
              {!showLiveView && (
                <Button variant="outline" size="sm" onClick={restoreDemoBookings}>
                  Restore Demo Bookings
                </Button>
              )}
            </div>
          }
        />
      ) : showLiveView ? (
        <div className="space-y-8">
          {visibleSections.map((section) => {
            const items = groupedLive[section.status];
            return (
              <section key={section.status} className="space-y-4">
                <h2 className="text-lg font-bold text-[var(--spotza-deep-forest)]">
                  {section.title}
                </h2>
                {items.length === 0 ? (
                  <EmptyState
                    compact
                    title={section.emptyTitle}
                    description={section.emptyDescription}
                  />
                ) : (
                  <div className="grid gap-5 md:grid-cols-2">
                    {items.map((booking) => (
                      <Card
                        key={booking.id}
                        header={
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <p className="font-mono text-xs text-[var(--spotza-text-secondary)]">
                                {booking.bookingReference}
                              </p>
                              <h3 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                                {listingTitleById.get(booking.listingId) ?? 'SPOTZA Facility'}
                              </h3>
                            </div>
                            <Badge variant={getBookingBadgeVariant(mapLiveBookingStatusToGroup(booking.bookingStatus))}>
                              {booking.bookingStatus}
                            </Badge>
                          </div>
                        }
                        footer={
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-sm font-extrabold tabular-nums text-[var(--spotza-deep-forest)]">
                              {formatCurrency(
                                booking.totalAmount + (booking.extraTimeCharge ?? 0),
                                booking.currency === 'USD' ? 'USD' : 'INR'
                              )}
                            </span>
                            <div className="flex flex-wrap gap-2">
                              <Button
                                variant="ghost"
                                size="sm"
                                leftIcon={<Printer className="h-3.5 w-3.5" />}
                                onClick={() => openReceipt(booking)}
                              >
                                Receipt
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                  setShowRefundForm(false);
                                  setSelectedLiveBooking(booking);
                                }}
                              >
                                Gate OTPs &amp; Actions
                              </Button>
                            </div>
                          </div>
                        }
                      >
                        <div className="space-y-2 text-xs text-[var(--spotza-text-secondary)]">
                          <p>
                            {new Date(booking.startDatetime).toLocaleString()} –{' '}
                            {new Date(booking.endDatetime).toLocaleString()}
                          </p>
                          <p>
                            Vehicle: <strong>{booking.vehicleCategory}</strong> · Payment:{' '}
                            <strong>{booking.paymentStatus}</strong>
                            {booking.extraTimeCharge && booking.extraTimeCharge > 0
                              ? ` · Overtime fee: ${formatCurrency(booking.extraTimeCharge)}`
                              : ''}
                          </p>
                          {(booking.exitVerifiedAt ||
                            (booking.exitSettlementStatus && booking.exitSettlementStatus !== 'not_started') ||
                            (booking.extraTimeCharge ?? 0) > 0) && (
                            <ExitSettlementSummaryBlock booking={booking} compact />
                          )}
                          {(booking.entryOtp || booking.exitOtp) && (
                            <div className="flex flex-wrap gap-2 pt-1">
                              {booking.entryOtp && (
                                <Badge variant={booking.entryVerifiedAt ? 'default' : 'success'} showIcon={false}>
                                  Entry OTP: {booking.entryVerifiedAt ? 'USED' : booking.entryOtp}
                                </Badge>
                              )}
                              {booking.exitOtp && (
                                <Badge variant={booking.exitVerifiedAt ? 'default' : 'info'} showIcon={false}>
                                  Exit OTP: {booking.exitVerifiedAt ? 'USED' : booking.exitOtp}
                                </Badge>
                              )}
                            </div>
                          )}
                        </div>
                      </Card>
                    ))}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      ) : (
        <div className="space-y-8">
          {visibleSections.map((section) => {
            const items = groupedDemo[section.status];
            return (
              <section
                key={section.status}
                aria-labelledby={`${section.status}-bookings-heading`}
                className="space-y-4"
              >
                <h2
                  id={`${section.status}-bookings-heading`}
                  className="text-lg font-bold text-[var(--spotza-deep-forest)]"
                >
                  {section.title}
                </h2>
                {items.length === 0 ? (
                  <EmptyState
                    compact
                    title={section.emptyTitle}
                    description={section.emptyDescription}
                  />
                ) : (
                  <div className="grid gap-5 md:grid-cols-2">
                    {items.map((booking) => (
                      <BookingSummaryCard
                        key={booking.id}
                        booking={booking}
                        onInspectDetails={setSelectedDemoBooking}
                        onInspectSpace={(parkingId) =>
                          navigate(`/driver/parking/${parkingId}`)
                        }
                      />
                    ))}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      {/* Live Booking Gate OTPs & Lifecycle Modal */}
      <Modal
        isOpen={Boolean(selectedLiveBooking)}
        onClose={() => setSelectedLiveBooking(null)}
        title={`Booking ${selectedLiveBooking?.bookingReference ?? ''}`}
        description="Gate OTPs, overtime notice, cancellation & refund actions"
      >
        {selectedLiveBooking && (
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-2 gap-3 rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-warm-white)] p-4">
              <div>
                <p className="flex items-center gap-1 text-xs font-semibold text-[var(--spotza-text-secondary)]">
                  <KeyRound className="h-3.5 w-3.5 text-[var(--spotza-emerald)]" />
                  Entry Gate OTP (4-digit)
                </p>
                <p className="mt-1 font-mono text-2xl font-extrabold tracking-widest text-[var(--spotza-deep-forest)]">
                  {selectedLiveBooking.entryVerifiedAt
                    ? 'USED'
                    : selectedLiveBooking.entryOtp ?? 'Pending'}
                </p>
              </div>
              <div>
                <p className="flex items-center gap-1 text-xs font-semibold text-[var(--spotza-text-secondary)]">
                  <KeyRound className="h-3.5 w-3.5 text-[var(--spotza-emerald)]" />
                  Exit Gate OTP (4-digit)
                </p>
                <p className="mt-1 font-mono text-2xl font-extrabold tracking-widest text-[var(--spotza-deep-forest)]">
                  {selectedLiveBooking.exitVerifiedAt
                    ? 'USED'
                    : selectedLiveBooking.exitOtp ?? 'Pending'}
                </p>
              </div>
            </div>

            {selectedLiveBooking.bookingStatus === 'awaiting_payment' && (
              <Alert variant="info" title="Awaiting Payment Confirmation">
                Switch this reservation to Pay at Facility to receive your 4-digit gate
                OTPs immediately, or complete online payment once configured.
                <div className="mt-3">
                  <Button
                    variant="primary"
                    size="sm"
                    isLoading={isMutatingLive}
                    onClick={() => void handleConfirmPayAtFacility(selectedLiveBooking)}
                  >
                    Confirm Pay at Facility Now
                  </Button>
                </div>
              </Alert>
            )}

            {selectedLiveBooking.chargeableOvertimeMinutes &&
              selectedLiveBooking.chargeableOvertimeMinutes > 0 && (
                <Alert variant="warning" title="Overtime Billing Applied">
                  Exceeded the 10-minute grace period by{' '}
                  <strong>{selectedLiveBooking.chargeableOvertimeMinutes} min</strong>{' '}
                  at 1.10x hourly rate. Extra charge:{' '}
                  <strong>{formatCurrency(selectedLiveBooking.extraTimeCharge ?? 0)}</strong>.
                </Alert>
              )}

            <ExitSettlementSummaryBlock booking={selectedLiveBooking} />

            {selectedLiveBooking.exitVerifiedAt &&
              computeDisplayExitAmounts(selectedLiveBooking).amountDue > 0 && (
                <Alert variant="warning" title="Outstanding Exit Balance Due">
                  Remaining balance of{' '}
                  <strong>
                    {formatCurrency(
                      computeDisplayExitAmounts(selectedLiveBooking).amountDue,
                      selectedLiveBooking.currency === 'USD' ? 'USD' : 'INR'
                    )}
                  </strong>{' '}
                  must be settled before exit completion. Pay online or hand cash to the
                  authorized parking operator for confirmation.
                  <div className="mt-3">
                    <Button
                      variant="primary"
                      size="sm"
                      isLoading={isMutatingLive}
                      onClick={() => void handlePayExitBalanceOnline(selectedLiveBooking)}
                    >
                      Pay Balance Online
                    </Button>
                  </div>
                </Alert>
              )}

            {showRefundForm && (
              <div className="space-y-3 rounded-xl border border-[var(--spotza-border-subtle)] p-3">
                <Input
                  label="Refund Request Reason *"
                  placeholder="e.g. Gate inaccessible / booking cancelled prior to arrival"
                  value={refundReason}
                  onChange={(e) => setRefundReason(e.target.value)}
                />
                <div className="flex gap-2">
                  <Button
                    variant="primary"
                    size="sm"
                    isLoading={isMutatingLive}
                    onClick={() => void handleRequestRefund(selectedLiveBooking)}
                  >
                    Submit Refund Request
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setShowRefundForm(false)}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            )}

            <div className="flex flex-wrap gap-2 pt-2">
              <Button
                variant="outline"
                size="sm"
                leftIcon={<Printer className="h-3.5 w-3.5" />}
                onClick={() => openReceipt(selectedLiveBooking)}
              >
                View Printable Receipt
              </Button>
              {(selectedLiveBooking.bookingStatus === 'awaiting_payment' ||
                selectedLiveBooking.bookingStatus === 'confirmed') && (
                <Button
                  variant="danger"
                  size="sm"
                  isLoading={isMutatingLive}
                  onClick={() => void handleCancelLiveBooking(selectedLiveBooking)}
                >
                  Cancel Booking
                </Button>
              )}
              {(selectedLiveBooking.paymentStatus === 'captured' ||
                selectedLiveBooking.paymentStatus === 'succeeded' ||
                selectedLiveBooking.paymentStatus === 'cash_collected') &&
                !showRefundForm && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setShowRefundForm(true)}
                  >
                    Request Refund
                  </Button>
                )}
            </div>
          </div>
        )}
      </Modal>

      {/* Printable Receipt Modal */}
      <Modal
        isOpen={Boolean(printableReceipt)}
        onClose={() => setPrintableReceipt(null)}
        title={`Parking Receipt ${printableReceipt?.receiptNumber ?? ''}`}
        footer={
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              leftIcon={<Printer className="h-3.5 w-3.5" />}
              onClick={() => window.print()}
            >
              Print / Save PDF
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => setPrintableReceipt(null)}
            >
              Close
            </Button>
          </div>
        }
      >
        {printableReceipt && (
          <div className="space-y-3 rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-warm-white)] p-4 text-xs">
            <div className="flex justify-between">
              <span className="text-[var(--spotza-text-secondary)]">Reference</span>
              <span className="font-mono font-bold">{printableReceipt.bookingReference}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--spotza-text-secondary)]">Facility</span>
              <span className="font-semibold">{printableReceipt.facilityTitle}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--spotza-text-secondary)]">Payment Method</span>
              <span className="font-semibold uppercase">{printableReceipt.paymentMethod}</span>
            </div>
            <Divider spacing="sm" />
            <div className="flex justify-between">
              <span>Base Parking</span>
              <span className="tabular-nums">{formatCurrency(printableReceipt.baseAmount)}</span>
            </div>
            <div className="flex justify-between">
              <span>Platform Fee</span>
              <span className="tabular-nums">{formatCurrency(printableReceipt.serviceFeeAmount)}</span>
            </div>
            <div className="flex justify-between">
              <span>GST / Tax</span>
              <span className="tabular-nums">{formatCurrency(printableReceipt.taxAmount)}</span>
            </div>
            {printableReceipt.extraTimeCharge > 0 && (
              <div className="flex justify-between text-amber-700">
                <span>Overtime Charge (1.10x post-grace)</span>
                <span className="tabular-nums">{formatCurrency(printableReceipt.extraTimeCharge)}</span>
              </div>
            )}
            <Divider spacing="sm" />
            <div className="flex justify-between text-sm font-extrabold text-[var(--spotza-deep-forest)]">
              <span>Grand Total</span>
              <span className="tabular-nums">{formatCurrency(printableReceipt.grandTotalAmount)}</span>
            </div>
          </div>
        )}
      </Modal>

      {/* Demo Booking Details Modal */}
      <Modal
        isOpen={Boolean(selectedDemoBooking)}
        onClose={() => setSelectedDemoBooking(null)}
        title="Demo Booking Details"
        description="Frontend booking record preview only."
        footer={
          selectedDemoBooking ? (
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  const targetId = selectedDemoBooking.parkingId;
                  setSelectedDemoBooking(null);
                  navigate(`/driver/parking/${targetId}`);
                }}
              >
                Open Parking Space
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => setSelectedDemoBooking(null)}
              >
                Close
              </Button>
            </>
          ) : null
        }
      >
        {selectedDemoBooking && (
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-extrabold text-[var(--spotza-deep-forest)]">
                  {selectedDemoBooking.parkingName}
                </h3>
                <p className="mt-0.5 text-xs text-[var(--spotza-text-secondary)]">
                  {selectedDemoBooking.address}
                </p>
              </div>
              <Badge variant={getBookingBadgeVariant(selectedDemoBooking.status)}>
                {selectedDemoBooking.statusLabel}
              </Badge>
            </div>

            <div className="space-y-2.5 rounded-xl bg-[var(--spotza-warm-white)] p-4 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--spotza-text-secondary)]">Demo Date</span>
                <span className="font-semibold text-[var(--spotza-deep-forest)]">
                  {selectedDemoBooking.dateLabel}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--spotza-text-secondary)]">Time Window</span>
                <span className="font-semibold tabular-nums text-[var(--spotza-deep-forest)]">
                  {selectedDemoBooking.timeRangeLabel}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--spotza-text-secondary)]">Duration</span>
                <span className="font-semibold tabular-nums text-[var(--spotza-deep-forest)]">
                  {selectedDemoBooking.durationLabel}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[var(--spotza-text-secondary)]">
                  <CarFront className="h-3.5 w-3.5 text-[var(--spotza-emerald)]" />
                  Vehicle
                </span>
                <span className="font-semibold text-[var(--spotza-deep-forest)]">
                  {selectedDemoBooking.vehicleLabel}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--spotza-text-secondary)]">Demo Rate</span>
                <span className="font-semibold tabular-nums text-[var(--spotza-deep-forest)]">
                  {formatCurrency(selectedDemoBooking.hourlyRate)}/hr
                </span>
              </div>
              <Divider spacing="sm" />
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-[var(--spotza-deep-forest)]">
                  Estimated Total
                </span>
                <span className="text-lg font-extrabold tabular-nums text-[var(--spotza-deep-forest)]">
                  {formatCurrency(selectedDemoBooking.estimatedTotal)}
                </span>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </Container>
  );
}
