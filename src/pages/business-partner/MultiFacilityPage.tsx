import { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  CalendarCheck2,
  CheckCircle2,
  Clock,
  DollarSign,
  Layers,
  MapPin,
  PauseCircle,
} from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '@/src/app/AuthContext';
import {
  Alert,
  Badge,
  Button,
  Card,
  Container,
  EmptyState,
  FacilityStatusBadge,
  useOperatorFacilityContext,
} from '@/src/components';
import { BUSINESS_ROUTES, ROUTE_NAMESPACES } from '@/src/constants/routes';
import { formatCurrency } from '@/src/pages/driver/utils/parkingFilters';
import {
  bookingService,
  getHostEarningsLedger,
  type BookingRecord,
  type HostEarningsLedgerSummary,
} from '@/src/services';
import { cn } from '@/src/utils/cn';

export function MultiFacilityPage() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const baseRoute = pathname.startsWith(ROUTE_NAMESPACES.BUSINESS_ALIAS)
    ? BUSINESS_ROUTES.ALIAS_DASHBOARD
    : BUSINESS_ROUTES.DASHBOARD;

  const { authUser, isLiveBackend } = useAuth();
  const operatorCtx = useOperatorFacilityContext();

  const facilities = operatorCtx?.facilities ?? [];
  const selectedFacilityId = operatorCtx?.selectedFacilityId ?? null;

  const [bookings, setBookings] = useState<readonly BookingRecord[]>([]);
  const [ledger, setLedger] = useState<HostEarningsLedgerSummary | null>(null);
  const [isLoadingMetrics, setIsLoadingMetrics] = useState(false);

  const listingIds = useMemo(
    () => facilities.map((f) => f.listing.id),
    [facilities]
  );

  useEffect(() => {
    if (!isLiveBackend || !authUser || listingIds.length === 0) {
      setBookings([]);
      setLedger(null);
      return;
    }

    let cancelled = false;
    setIsLoadingMetrics(true);
    void Promise.all([
      bookingService.fetchHostBookingsForListings(listingIds),
      getHostEarningsLedger(listingIds, authUser.id),
    ]).then(([bkRes, ldRes]) => {
      if (cancelled) return;
      setIsLoadingMetrics(false);
      if (bkRes.ok) setBookings(bkRes.data);
      if (ldRes.ok) setLedger(ldRes.data);
    });

    return () => {
      cancelled = true;
    };
  }, [authUser, isLiveBackend, listingIds]);

  const portfolioStats = useMemo(() => {
    const active = facilities.filter(
      (f) => f.listing.status === 'active'
    ).length;
    const pending = facilities.filter(
      (f) => f.listing.status === 'pending_approval'
    ).length;
    const paused = facilities.filter(
      (f) => f.listing.status === 'paused'
    ).length;
    const totalBays = facilities.reduce(
      (sum, f) => sum + f.listing.total_capacity,
      0
    );
    return {
      total: facilities.length,
      active,
      pending,
      paused,
      totalBays,
    };
  }, [facilities]);

  const metricsByListing = useMemo(() => {
    const map = new Map<
      string,
      { bookings: number; activeBookings: number; netRevenue: number }
    >();
    for (const id of listingIds) {
      map.set(id, { bookings: 0, activeBookings: 0, netRevenue: 0 });
    }
    for (const b of bookings) {
      const entry = map.get(b.listingId);
      if (!entry) continue;
      entry.bookings += 1;
      if (b.bookingStatus === 'confirmed' || b.bookingStatus === 'active') {
        entry.activeBookings += 1;
      }
    }
    for (const e of ledger?.entries ?? []) {
      const entry = map.get(e.listingId);
      if (!entry) continue;
      if (e.paymentStatus === 'succeeded' || e.paymentStatus === 'captured') {
        entry.netRevenue += e.netOwnerPayout;
      }
    }
    return map;
  }, [bookings, ledger, listingIds]);

  if (!isLiveBackend) {
    return (
      <Container maxWidth="xl" className="space-y-6 py-6 sm:py-8">
        <Alert variant="info" title="Supabase Connection Required for Live Portfolio Analytics">
          Connect authenticated Supabase credentials to compare per-facility vs
          consolidated booking and revenue performance across your operator
          locations.
        </Alert>
      </Container>
    );
  }

  return (
    <Container maxWidth="xl" className="space-y-6 py-6 sm:py-8">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--spotza-border-subtle)] pb-5">
        <div className="space-y-1">
          <Badge variant="success" showIcon={false}>
            Operator · Multi-Facility Portfolio
          </Badge>
          <h1 className="text-2xl font-extrabold tracking-tight text-[var(--spotza-deep-forest)] sm:text-3xl">
            Multi-Facility Portfolio Switcher &amp; Comparison
          </h1>
          <p className="text-xs text-[var(--spotza-text-secondary)] sm:text-sm">
            Inspect combined portfolio capacity or switch the active facility
            context across pricing, bookings, and complaints.
          </p>
        </div>

        <Button
          variant="primary"
          size="sm"
          onClick={() => navigate(`${baseRoute}/facilities/new`)}
        >
          Add New Commercial Facility
        </Button>
      </header>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Card padding="md">
          <div className="flex items-center justify-between text-xs text-[var(--spotza-text-secondary)]">
            <span>Total Facilities</span>
            <Layers className="h-4 w-4 text-[var(--spotza-emerald)]" />
          </div>
          <p className="mt-2 text-2xl font-extrabold tabular-nums text-[var(--spotza-deep-forest)]">
            {portfolioStats.total}
          </p>
          <p className="text-[11px] text-[var(--spotza-text-secondary)]">
            {portfolioStats.totalBays} combined bays
          </p>
        </Card>

        <Card padding="md">
          <div className="flex items-center justify-between text-xs text-[var(--spotza-text-secondary)]">
            <span>Live Approved</span>
            <CheckCircle2 className="h-4 w-4 text-[var(--spotza-emerald)]" />
          </div>
          <p className="mt-2 text-2xl font-extrabold tabular-nums text-[var(--spotza-deep-forest)]">
            {portfolioStats.active}
          </p>
        </Card>

        <Card padding="md">
          <div className="flex items-center justify-between text-xs text-[var(--spotza-text-secondary)]">
            <span>Pending Approval</span>
            <Clock className="h-4 w-4 text-amber-600" />
          </div>
          <p className="mt-2 text-2xl font-extrabold tabular-nums text-[var(--spotza-deep-forest)]">
            {portfolioStats.pending}
          </p>
        </Card>

        <Card padding="md">
          <div className="flex items-center justify-between text-xs text-[var(--spotza-text-secondary)]">
            <span>Paused</span>
            <PauseCircle className="h-4 w-4 text-[var(--spotza-text-secondary)]" />
          </div>
          <p className="mt-2 text-2xl font-extrabold tabular-nums text-[var(--spotza-deep-forest)]">
            {portfolioStats.paused}
          </p>
        </Card>

        <Card padding="md">
          <div className="flex items-center justify-between text-xs text-[var(--spotza-text-secondary)]">
            <span>Net Settled Earnings</span>
            <DollarSign className="h-4 w-4 text-[var(--spotza-emerald)]" />
          </div>
          <p className="mt-2 text-2xl font-extrabold tabular-nums text-[var(--spotza-deep-forest)]">
            {isLoadingMetrics
              ? '...'
              : formatCurrency(ledger?.netOwnerEarnings ?? 0, 'INR')}
          </p>
          <p className="text-[11px] text-[var(--spotza-text-secondary)]">
            {bookings.length} total bookings
          </p>
        </Card>
      </div>

      {facilities.length === 0 ? (
        <EmptyState
          title="No commercial facilities in portfolio yet"
          description="Create your first multi-bay parking property to start tracking site-level performance and staff assignments."
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {facilities.map((bundle) => {
            const stats = metricsByListing.get(bundle.listing.id) ?? {
              bookings: 0,
              activeBookings: 0,
              netRevenue: 0,
            };
            const isSelected = selectedFacilityId === bundle.listing.id;
            return (
              <Card
                key={bundle.listing.id}
                className={cn(
                  isSelected && 'border-[var(--spotza-emerald)] bg-[var(--spotza-mint)]/20'
                )}
                header={
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex items-start gap-2">
                      <Building2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--spotza-emerald)]" />
                      <div>
                        <h2 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                          {bundle.listing.title}
                        </h2>
                        <p className="mt-0.5 flex items-center gap-1 text-xs text-[var(--spotza-text-secondary)]">
                          <MapPin className="h-3.5 w-3.5" />
                          {bundle.property.locality}, {bundle.property.city}
                        </p>
                      </div>
                    </div>
                    <FacilityStatusBadge status={bundle.listing.status} />
                  </div>
                }
              >
                <div className="space-y-4 text-xs">
                  <div className="grid grid-cols-3 gap-2 rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-white)] p-3">
                    <div>
                      <p className="text-[11px] text-[var(--spotza-text-secondary)]">
                        Bays
                      </p>
                      <p className="font-extrabold tabular-nums text-[var(--spotza-deep-forest)]">
                        {bundle.listing.total_capacity}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-[var(--spotza-text-secondary)]">
                        Bookings
                      </p>
                      <p className="inline-flex items-center gap-1 font-extrabold tabular-nums text-[var(--spotza-deep-forest)]">
                        <CalendarCheck2 className="h-3.5 w-3.5 text-[var(--spotza-emerald)]" />
                        {stats.bookings}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-[var(--spotza-text-secondary)]">
                        Net Earnings
                      </p>
                      <p className="font-extrabold tabular-nums text-[var(--spotza-deep-forest)]">
                        {formatCurrency(stats.netRevenue, 'INR')}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant={isSelected ? 'secondary' : 'primary'}
                      size="sm"
                      onClick={() => operatorCtx?.selectFacility(bundle.listing.id)}
                    >
                      {isSelected ? 'Selected Facility' : 'Switch to Facility'}
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        operatorCtx?.selectFacility(bundle.listing.id);
                        navigate(`${baseRoute}/pricing`);
                      }}
                    >
                      Pricing &amp; Hours
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        operatorCtx?.selectFacility(bundle.listing.id);
                        navigate(`${baseRoute}/bookings`);
                      }}
                    >
                      Bookings
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        operatorCtx?.selectFacility(bundle.listing.id);
                        navigate(`${baseRoute}/complaints`);
                      }}
                    >
                      Complaints
                    </Button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </Container>
  );
}
