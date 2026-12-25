import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  CalendarCheck2,
  CheckCircle2,
  Clock,
  DollarSign,
  Edit3,
  Home,
  MapPin,
  PauseCircle,
  PlayCircle,
  Plus,
  Send,
} from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/src/app/AuthContext';
import { RoleSwitcherModal } from '@/src/app/RoleSwitcherModal';
import {
  Alert,
  Badge,
  Button,
  Card,
  Container,
  EmptyState,
  FacilityEditorModal,
  FacilityOperationsPanel,
  FacilityStatusBadge,
  Input,
  Modal,
  OwnerLocationEditor,
  Select,
  type ConfirmedOwnerLocationValue,
} from '@/src/components';
import { OWNER_ROUTES } from '@/src/constants/routes';
import { DEMO_HOST_BOOKINGS, DEMO_OWNER_LISTINGS } from '@/src/data/hostDemoData';
import { formatCurrency as formatCurrencyStrict } from '@/src/pages/driver/utils/parkingFilters';

const formatCurrency = (amount: number, currency?: string): string =>
  formatCurrencyStrict(amount, currency === 'USD' ? 'USD' : 'INR');
import { DEMO_PRIMARY_ACCOUNT_ID } from '@/src/services/authService';
import {
  bookingService,
  getAuthorizedFacilityPortfolio,
  getHostEarningsLedger,
  pauseListing,
  resumeApprovedListing,
  submitListingForApproval,
  type AuthorizedFacilityBundle,
  type BookingRecord,
  type HostEarningsLedgerSummary,
} from '@/src/services';
import type { OwnerParkingListing } from '@/src/types/account';
import { cn } from '@/src/utils/cn';

type OwnerDashboardTab = 'listings' | 'bookings' | 'earnings';

interface OwnerListingWithCoordinates extends OwnerParkingListing {
  latitude?: number | null;
  longitude?: number | null;
  locality?: string;
  city?: string;
  state?: string;
  country?: string;
  pincode?: string;
  landmark?: string;
  streetAddress?: string;
  entranceDescription?: string;
  locationConfirmed?: boolean;
}

export interface OwnerDashboardProps {
  initialTab?: OwnerDashboardTab;
  openAddModalOnMount?: boolean;
}

export function OwnerDashboard({
  initialTab: propInitialTab,
  openAddModalOnMount = false,
}: OwnerDashboardProps = {}) {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { account, authUser, isLiveBackend, customerProfile, ownerProfile } =
    useAuth();

  const queryTab = searchParams.get('tab');
  const resolvedInitialTab: OwnerDashboardTab =
    propInitialTab ??
    (queryTab === 'bookings' || queryTab === 'earnings' ? queryTab : 'listings');

  const [activeTab, setActiveTab] =
    useState<OwnerDashboardTab>(resolvedInitialTab);
  const [isRoleModalOpen, setIsRoleModalOpen] = useState(false);

  // Live mode facility modal state
  const [isLiveEditorOpen, setIsLiveEditorOpen] = useState(false);
  const [editingBundle, setEditingBundle] =
    useState<AuthorizedFacilityBundle | null>(null);
  const [confirmPauseBundle, setConfirmPauseBundle] =
    useState<AuthorizedFacilityBundle | null>(null);
  const [isMutatingStatus, setIsMutatingStatus] = useState(false);

  // Demo mode modal state
  const [isDemoModalOpen, setIsDemoModalOpen] = useState(false);
  const [editingDemoId, setEditingDemoId] = useState<string | null>(null);

  useEffect(() => {
    if (propInitialTab) {
      setActiveTab(propInitialTab);
    } else if (
      queryTab === 'listings' ||
      queryTab === 'bookings' ||
      queryTab === 'earnings'
    ) {
      setActiveTab(queryTab);
    }
  }, [propInitialTab, queryTab]);

  useEffect(() => {
    if (!openAddModalOnMount) return;
    if (isLiveBackend && authUser) {
      setEditingBundle(null);
      setIsLiveEditorOpen(true);
    } else {
      setIsDemoModalOpen(true);
    }
  }, [authUser, isLiveBackend, openAddModalOnMount]);

  // Live Supabase data
  const [liveBundles, setLiveBundles] = useState<
    readonly AuthorizedFacilityBundle[]
  >([]);
  const [liveBookings, setLiveBookings] = useState<readonly BookingRecord[]>(
    []
  );
  const [liveLedger, setLiveLedger] =
    useState<HostEarningsLedgerSummary | null>(null);
  const [liveLoadError, setLiveLoadError] = useState<string | null>(null);
  const [isLoadingLive, setIsLoadingLive] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<{
    variant: 'success' | 'error';
    message: string;
  } | null>(null);

  // Demo mode local state
  const [listings, setListings] = useState<OwnerListingWithCoordinates[]>(() =>
    DEMO_OWNER_LISTINGS.filter(
      (item) => item.ownerAccountId === account?.accountId
    )
  );
  const [newTitle, setNewTitle] = useState('');
  const [newRate, setNewRate] = useState('3.50');
  const [newCoverage, setNewCoverage] = useState<'covered' | 'uncovered'>(
    'covered'
  );
  const [locationDraft, setLocationDraft] =
    useState<ConfirmedOwnerLocationValue | null>(null);

  const loadOwnerLiveData = useCallback(async () => {
    if (!isLiveBackend || !authUser) {
      setLiveBundles([]);
      setLiveBookings([]);
      setLiveLedger(null);
      setLiveLoadError(null);
      return;
    }

    setIsLoadingLive(true);
    setLiveLoadError(null);

    const portfolioRes = await getAuthorizedFacilityPortfolio({
      userId: authUser.id,
      scope: 'individual_owner',
    });

    if (!portfolioRes.ok) {
      setIsLoadingLive(false);
      setLiveBundles([]);
      setLiveBookings([]);
      setLiveLedger(null);
      setLiveLoadError(portfolioRes.error.message);
      return;
    }

    setLiveBundles(portfolioRes.data);
    const listingIds = portfolioRes.data.map((b) => b.listing.id);

    const [bookingsRes, ledgerRes] = await Promise.all([
      bookingService.fetchHostBookingsForListings(listingIds),
      getHostEarningsLedger(listingIds, authUser.id),
    ]);

    setIsLoadingLive(false);

    if (bookingsRes.ok) {
      setLiveBookings(bookingsRes.data);
    } else {
      setLiveLoadError(bookingsRes.error.message);
    }

    if (ledgerRes.ok) {
      setLiveLedger(ledgerRes.data);
    }
  }, [authUser, isLiveBackend]);

  useEffect(() => {
    void loadOwnerLiveData();
  }, [loadOwnerLiveData]);

  const ownerListings = useMemo(
    () =>
      listings.filter((item) => item.ownerAccountId === account?.accountId),
    [listings, account?.accountId]
  );

  const demoOwnerBookings = useMemo(() => {
    const targetAccountId = account?.accountId ?? DEMO_PRIMARY_ACCOUNT_ID;
    return DEMO_HOST_BOOKINGS.filter(
      (item) =>
        item.accountId === targetAccountId &&
        item.roleScope === 'individual-owner'
    );
  }, [account?.accountId]);

  const estimatedMonthlyTotal = useMemo(
    () => ownerListings.reduce((sum, item) => sum + item.monthlyEstimate, 0),
    [ownerListings]
  );

  const handleTabChange = (tab: OwnerDashboardTab) => {
    setActiveTab(tab);
    setSearchParams({ tab }, { replace: true });
  };

  const handleLocationChange = useCallback(
    (value: ConfirmedOwnerLocationValue) => {
      setLocationDraft(value);
    },
    []
  );

  const openCreateModal = () => {
    setSaveFeedback(null);
    if (isLiveBackend && authUser) {
      setEditingBundle(null);
      setIsLiveEditorOpen(true);
      return;
    }

    setEditingDemoId(null);
    setNewTitle('');
    setNewRate('3.50');
    setNewCoverage('covered');
    setLocationDraft(null);
    setIsDemoModalOpen(true);
  };

  const openEditDemoListing = (listing: OwnerListingWithCoordinates) => {
    setEditingDemoId(listing.id);
    setNewTitle(listing.title);
    setNewRate(String(listing.hourlyRate));
    setNewCoverage(listing.coverage);
    setLocationDraft({
      address: {
        country: listing.country ?? 'India',
        state: listing.state ?? 'Delhi',
        city: listing.city ?? 'Delhi',
        locality: listing.locality ?? listing.area,
        streetAddress: listing.streetAddress ?? listing.address,
        landmark: listing.landmark ?? '',
        pincode: listing.pincode ?? '110019',
        entranceDescription: listing.entranceDescription ?? '',
      },
      coordinates:
        typeof listing.latitude === 'number' &&
        typeof listing.longitude === 'number'
          ? { latitude: listing.latitude, longitude: listing.longitude }
          : null,
      accuracyMeters: null,
      locationSource: 'manual',
      locationConfirmed: listing.locationConfirmed ?? false,
    });
    setSaveFeedback(null);
    setIsDemoModalOpen(true);
  };

  const handleSaveDemoListing = () => {
    setSaveFeedback(null);
    if (!account || !newTitle.trim() || !locationDraft) return;
    if (!locationDraft.locationConfirmed) {
      setSaveFeedback({
        variant: 'error',
        message: 'Confirm the parking entrance location before saving.',
      });
      return;
    }

    const { address, coordinates } = locationDraft;
    const hourly = Math.max(1, Number(newRate) || 3);
    const updatedItem: OwnerListingWithCoordinates = {
      id: editingDemoId ?? `own-list-${Date.now()}`,
      ownerAccountId: account.accountId,
      title: newTitle.trim(),
      area: `${address.locality.trim()}, ${address.city.trim()}`,
      address: `${address.locality.trim()}, ${address.city.trim()} (Demo Mode)`,
      hourlyRate: hourly,
      dailyCap: Number((hourly * 6).toFixed(2)),
      coverage: newCoverage,
      listingStatusLabel: 'Demo Active',
      monthlyEstimate: Math.round(hourly * 60),
      latitude: coordinates?.latitude ?? null,
      longitude: coordinates?.longitude ?? null,
      locality: address.locality.trim(),
      city: address.city.trim(),
      state: address.state.trim(),
      country: address.country.trim(),
      pincode: (address.pincode ?? '').trim(),
      landmark: address.landmark?.trim(),
      streetAddress: (address.streetAddress ?? '').trim(),
      entranceDescription: address.entranceDescription?.trim(),
      locationConfirmed: true,
    };

    setListings((prev) =>
      editingDemoId
        ? prev.map((item) => (item.id === editingDemoId ? updatedItem : item))
        : [updatedItem, ...prev]
    );
    setIsDemoModalOpen(false);
  };

  const handleSubmitForApproval = async (bundle: AuthorizedFacilityBundle) => {
    setSaveFeedback(null);
    setIsMutatingStatus(true);
    const res = await submitListingForApproval(bundle.listing.id);
    setIsMutatingStatus(false);

    if (!res.ok) {
      setSaveFeedback({ variant: 'error', message: res.error.message });
      return;
    }
    setSaveFeedback({
      variant: 'success',
      message: `"${bundle.listing.title}" submitted for Admin approval.`,
    });
    await loadOwnerLiveData();
  };

  const handleConfirmPause = async () => {
    if (!confirmPauseBundle) return;
    setIsMutatingStatus(true);
    const res = await pauseListing(confirmPauseBundle.listing.id);
    setIsMutatingStatus(false);

    if (!res.ok) {
      setSaveFeedback({ variant: 'error', message: res.error.message });
      setConfirmPauseBundle(null);
      return;
    }

    setSaveFeedback({
      variant: 'success',
      message: `"${confirmPauseBundle.listing.title}" has been paused from public discovery.`,
    });
    setConfirmPauseBundle(null);
    await loadOwnerLiveData();
  };

  const handleResumeListing = async (bundle: AuthorizedFacilityBundle) => {
    setSaveFeedback(null);
    setIsMutatingStatus(true);
    const res = await resumeApprovedListing(bundle.listing);
    setIsMutatingStatus(false);

    if (!res.ok) {
      setSaveFeedback({ variant: 'error', message: res.error.message });
      return;
    }
    setSaveFeedback({
      variant: 'success',
      message: `"${bundle.listing.title}" is now live again.`,
    });
    await loadOwnerLiveData();
  };

  const activeLiveCount = liveBundles.filter(
    (b) => b.listing.status === 'active'
  ).length;
  const pendingApprovalCount = liveBundles.filter(
    (b) => b.listing.status === 'pending_approval'
  ).length;

  return (
    <Container maxWidth="xl" className="space-y-6 py-6 sm:py-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="success">Individual Owner</Badge>
            <Badge variant="info" showIcon={false}>
              Account: {account?.accountId}
            </Badge>
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[var(--spotza-deep-forest)] sm:text-3xl">
            Owner Dashboard
          </h1>
          <p className="text-sm text-[var(--spotza-text-secondary)]">
            {customerProfile?.fullName} · {ownerProfile?.displayLabel}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            variant="outline"
            size="sm"
            leftIcon={
              <ArrowLeftRight className="h-4 w-4 text-[var(--spotza-emerald)]" />
            }
            onClick={() => setIsRoleModalOpen(true)}
          >
            Switch Role
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate(OWNER_ROUTES.PRICING)}
          >
            Pricing &amp; Availability
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate(OWNER_ROUTES.EARNINGS)}
          >
            Earnings Ledger
          </Button>
          <Button
            variant="outline"
            size="sm"
            rightIcon={<ArrowRight className="h-4 w-4" />}
            onClick={() => navigate(OWNER_ROUTES.PROFILE)}
          >
            Owner Profile
          </Button>
          <Button
            variant="primary"
            size="sm"
            leftIcon={<Plus className="h-4 w-4" />}
            onClick={openCreateModal}
          >
            {isLiveBackend ? 'Add Parking Space' : 'Add Demo Space'}
          </Button>
        </div>
      </div>

      <Alert variant="info" title="Account-Scoped Location & Approval Governance">
        {isLiveBackend
          ? 'New spaces save as Draft or Pending Admin Approval until verified by SPOTZA operations. Approved spaces can be paused or resumed anytime; sensitive location or capacity edits require re-approval.'
          : `Demo Mode active for ${account?.accountId}. Entrance pin selection works interactively locally; connect Supabase to persist real owner properties.`}
      </Alert>

      {isLiveBackend && liveLoadError && (
        <Alert variant="warning" title="Supabase Facility Query Warning">
          {liveLoadError}
        </Alert>
      )}

      {saveFeedback && (
        <Alert
          variant={saveFeedback.variant}
          title={saveFeedback.variant === 'success' ? 'Updated' : 'Action Required'}
        >
          {saveFeedback.message}
        </Alert>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        <Card padding="md">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--spotza-text-secondary)]">
              My Parking Facilities
            </span>
            <Home className="h-4 w-4 text-[var(--spotza-emerald)]" />
          </div>
          <p className="mt-2 text-2xl font-extrabold tabular-nums text-[var(--spotza-deep-forest)]">
            {isLiveBackend ? liveBundles.length : ownerListings.length}
          </p>
          <p className="mt-0.5 text-xs text-[var(--spotza-text-secondary)]">
            {isLiveBackend
              ? `${activeLiveCount} live · ${pendingApprovalCount} pending review`
              : `Scoped to ${account?.accountId}`}
          </p>
        </Card>

        <Card padding="md">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--spotza-text-secondary)]">
              {isLiveBackend ? 'Facility Bookings' : 'Owner Demo Bookings'}
            </span>
            <CalendarCheck2 className="h-4 w-4 text-[var(--spotza-emerald)]" />
          </div>
          <p className="mt-2 text-2xl font-extrabold tabular-nums text-[var(--spotza-deep-forest)]">
            {isLiveBackend ? liveBookings.length : demoOwnerBookings.length}
          </p>
          <p className="mt-0.5 text-xs text-[var(--spotza-text-secondary)]">
            {isLiveBackend
              ? 'Total facility reservations'
              : 'Active, upcoming & completed demos'}
          </p>
        </Card>

        <Card padding="md">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--spotza-text-secondary)]">
              {isLiveBackend ? 'Net Owner Earnings' : 'Estimated Monthly Preview'}
            </span>
            <DollarSign className="h-4 w-4 text-[var(--spotza-emerald)]" />
          </div>
          <p className="mt-2 text-2xl font-extrabold tabular-nums text-[var(--spotza-deep-forest)]">
            {isLiveBackend
              ? formatCurrency(
                  liveLedger?.netOwnerEarnings ?? 0,
                  liveLedger?.currency ?? 'INR'
                )
              : `$${estimatedMonthlyTotal.toFixed(2)}`}
          </p>
          <p className="mt-0.5 text-xs text-[var(--spotza-text-secondary)]">
            {isLiveBackend
              ? `Available for payout: ${formatCurrency(liveLedger?.availableBalance ?? 0, liveLedger?.currency ?? 'INR')}`
              : 'Demo estimate only'}
          </p>
        </Card>
      </div>

      <div
        role="tablist"
        aria-label="Owner dashboard sections"
        className="inline-flex flex-wrap gap-1 rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-white)] p-1"
      >
        {(
          [
            {
              id: 'listings',
              label: isLiveBackend
                ? `My Facilities (${liveBundles.length})`
                : `Listings (${ownerListings.length})`,
            },
            {
              id: 'bookings',
              label: `Bookings (${isLiveBackend ? liveBookings.length : demoOwnerBookings.length})`,
            },
            { id: 'earnings', label: 'Earnings Overview' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            onClick={() => handleTabChange(tab.id)}
            className={cn(
              'min-h-[40px] rounded-lg px-4 text-xs font-semibold transition-colors sm:text-sm',
              activeTab === tab.id
                ? 'bg-[var(--spotza-deep-forest)] text-[var(--spotza-white)]'
                : 'text-[var(--spotza-text-secondary)] hover:text-[var(--spotza-deep-forest)]'
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === 'listings' && (
        <section aria-label="Owner parking listings" className="space-y-6">
          {isLiveBackend ? (
            <div className="grid gap-4 md:grid-cols-2">
              {isLoadingLive ? (
                <Card padding="md">
                  <p className="text-sm text-[var(--spotza-text-secondary)]">
                    Loading your parking facilities from Supabase...
                  </p>
                </Card>
              ) : liveBundles.length === 0 ? (
                <div className="md:col-span-2">
                  <EmptyState
                    title="No parking facilities created yet"
                    description="Click Add Parking Space to configure your property, entrance pin, amenities, photos, and starting hourly rate."
                    action={
                      <Button variant="primary" size="sm" onClick={openCreateModal}>
                        Add Parking Space
                      </Button>
                    }
                  />
                </div>
              ) : (
                liveBundles.map((bundle) => {
                  const { listing, property, activePricing, facilities, images } =
                    bundle;
                  const hourly = activePricing.find(
                    (p) => p.pricing_unit === 'hourly'
                  );

                  return (
                    <Card
                      key={listing.id}
                      header={
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h2 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                              {listing.title}
                            </h2>
                            <p className="mt-0.5 flex items-center gap-1 text-xs text-[var(--spotza-text-secondary)]">
                              <MapPin className="h-3.5 w-3.5 text-[var(--spotza-emerald)]" />
                              {property.locality}, {property.city} {property.pincode}
                            </p>
                          </div>
                          <FacilityStatusBadge status={listing.status} />
                        </div>
                      }
                    >
                      <div className="space-y-3 text-xs text-[var(--spotza-text-secondary)]">
                        {listing.status === 'rejected' &&
                          listing.rejected_reason && (
                            <Alert variant="error" title="Admin Review Note">
                              {listing.rejected_reason}
                            </Alert>
                          )}

                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant="default" showIcon={false}>
                            {listing.total_capacity}{' '}
                            {listing.total_capacity === 1 ? 'Bay' : 'Bays'}
                          </Badge>
                          <Badge variant="default" showIcon={false}>
                            {listing.covered ? 'Covered' : 'Uncovered'}
                          </Badge>
                          {listing.self_parking_available && (
                            <Badge variant="default" showIcon={false}>
                              Self-Parking
                            </Badge>
                          )}
                          {listing.valet_available && (
                            <Badge variant="info" showIcon={false}>
                              Valet
                            </Badge>
                          )}
                          {hourly && (
                            <Badge variant="success" showIcon={false}>
                              {formatCurrency(Number(hourly.amount), hourly.currency)}/hr
                            </Badge>
                          )}
                        </div>

                        <p>
                          Vehicles:{' '}
                          <span className="font-semibold text-[var(--spotza-deep-forest)]">
                            {(listing.supported_vehicle_categories ?? ['car']).join(
                              ', '
                            )}
                          </span>{' '}
                          · {facilities.length} amenities · {images.length} photos
                        </p>

                        {property.parking_entrance_description && (
                          <p>Entrance: {property.parking_entrance_description}</p>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--spotza-border-subtle)] pt-3">
                          <div className="flex flex-wrap gap-2">
                            <Button
                              variant="outline"
                              size="sm"
                              leftIcon={<Edit3 className="h-3.5 w-3.5" />}
                              onClick={() => {
                                setEditingBundle(bundle);
                                setIsLiveEditorOpen(true);
                              }}
                            >
                              Edit Facility
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              leftIcon={<Clock className="h-3.5 w-3.5" />}
                              onClick={() => navigate(OWNER_ROUTES.PRICING)}
                            >
                              Pricing &amp; Hours
                            </Button>
                          </div>

                          <div className="flex flex-wrap gap-2">
                            {(listing.status === 'draft' ||
                              listing.status === 'rejected') && (
                              <Button
                                variant="primary"
                                size="sm"
                                isLoading={isMutatingStatus}
                                leftIcon={<Send className="h-3.5 w-3.5" />}
                                onClick={() =>
                                  void handleSubmitForApproval(bundle)
                                }
                              >
                                Submit for Approval
                              </Button>
                            )}

                            {listing.status === 'active' && (
                              <Button
                                variant="outline"
                                size="sm"
                                isLoading={isMutatingStatus}
                                leftIcon={
                                  <PauseCircle className="h-3.5 w-3.5" />
                                }
                                onClick={() => setConfirmPauseBundle(bundle)}
                              >
                                Pause
                              </Button>
                            )}

                            {listing.status === 'paused' &&
                              listing.approved_at && (
                                <Button
                                  variant="primary"
                                  size="sm"
                                  isLoading={isMutatingStatus}
                                  leftIcon={
                                    <PlayCircle className="h-3.5 w-3.5" />
                                  }
                                  onClick={() =>
                                    void handleResumeListing(bundle)
                                  }
                                >
                                  Resume
                                </Button>
                              )}
                          </div>
                        </div>
                      </div>
                    </Card>
                  );
                })
              )}
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {ownerListings.length === 0 ? (
                <div className="md:col-span-2">
                  <EmptyState
                    title="No owner spaces listed yet"
                    description="Add a demo residential or private bay to preview listing management and map pin selection."
                  />
                </div>
              ) : (
                ownerListings.map((listing) => (
                  <Card
                    key={listing.id}
                    header={
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h2 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                            {listing.title}
                          </h2>
                          <p className="mt-0.5 flex items-center gap-1 text-xs text-[var(--spotza-text-secondary)]">
                            <MapPin className="h-3.5 w-3.5 text-[var(--spotza-emerald)]" />
                            {listing.address}
                          </p>
                        </div>
                        <Badge variant="success">
                          {listing.listingStatusLabel}
                        </Badge>
                      </div>
                    }
                  >
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--spotza-text-secondary)]">
                        <span>
                          {listing.coverage === 'covered' ? 'Covered' : 'Uncovered'}{' '}
                          · Owner ID: {listing.ownerAccountId}
                        </span>
                        <span className="text-sm font-extrabold tabular-nums text-[var(--spotza-deep-forest)]">
                          ${listing.hourlyRate.toFixed(2)}/hr · Cap $
                          {listing.dailyCap.toFixed(2)}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--spotza-border-subtle)] pt-2.5 text-xs">
                        <span className="inline-flex items-center gap-1 font-mono text-[var(--spotza-text-secondary)]">
                          <CheckCircle2 className="h-3.5 w-3.5 text-[var(--spotza-emerald)]" />
                          {typeof listing.latitude === 'number' &&
                          typeof listing.longitude === 'number'
                            ? `${listing.latitude.toFixed(5)}, ${listing.longitude.toFixed(5)}`
                            : 'Manual address'}
                        </span>
                        <Button
                          variant="outline"
                          size="sm"
                          leftIcon={<Edit3 className="h-3.5 w-3.5" />}
                          onClick={() => openEditDemoListing(listing)}
                        >
                          Edit Location
                        </Button>
                      </div>
                    </div>
                  </Card>
                ))
              )}
            </div>
          )}
        </section>
      )}

      {activeTab === 'bookings' && (
        <section
          aria-label="Owner booking records"
          className="space-y-4"
        >
          {isLiveBackend ? (
            <FacilityOperationsPanel
              bundles={liveBundles}
              bookings={liveBookings}
              onBookingUpdated={loadOwnerLiveData}
            />
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {demoOwnerBookings.map((booking) => (
                <Card
                  key={booking.id}
                  header={
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                        {booking.spaceName}
                      </h2>
                      <Badge
                        variant={
                          booking.status === 'active'
                            ? 'success'
                            : booking.status === 'upcoming'
                              ? 'info'
                              : 'default'
                        }
                      >
                        {booking.statusLabel}
                      </Badge>
                    </div>
                  }
                >
                  <div className="flex items-center justify-between text-xs text-[var(--spotza-text-secondary)]">
                    <span>
                      {booking.dateLabel} · {booking.timeRangeLabel} (
                      {booking.vehicleCategoryLabel})
                    </span>
                    <span className="text-sm font-extrabold tabular-nums text-[var(--spotza-deep-forest)]">
                      Est. ${booking.estimatedPayout.toFixed(2)}
                    </span>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </section>
      )}

      {activeTab === 'earnings' && (
        <Card
          header={
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                {isLiveBackend
                  ? 'Owner Earnings Summary'
                  : 'Owner Earnings Preview (Sample Data)'}
              </h2>
              <Button
                variant="primary"
                size="sm"
                onClick={() => navigate(OWNER_ROUTES.EARNINGS)}
              >
                Open Full Earnings Ledger
              </Button>
            </div>
          }
        >
          {isLiveBackend ? (
            <div className="grid gap-4 sm:grid-cols-4 text-sm">
              <div>
                <p className="text-xs text-[var(--spotza-text-secondary)]">
                  Gross Bookings Revenue
                </p>
                <p className="mt-1 text-lg font-extrabold tabular-nums text-[var(--spotza-deep-forest)]">
                  {formatCurrency(
                    liveLedger?.grossRevenue ?? 0,
                    liveLedger?.currency ?? 'INR'
                  )}
                </p>
              </div>
              <div>
                <p className="text-xs text-[var(--spotza-text-secondary)]">
                  Platform Commission Deducted
                </p>
                <p className="mt-1 text-lg font-extrabold tabular-nums text-[var(--spotza-deep-forest)]">
                  {formatCurrency(
                    liveLedger?.ownerCommissionTotal ?? 0,
                    liveLedger?.currency ?? 'INR'
                  )}
                </p>
              </div>
              <div>
                <p className="text-xs text-[var(--spotza-text-secondary)]">
                  Net Owner Earnings
                </p>
                <p className="mt-1 text-lg font-extrabold tabular-nums text-[var(--spotza-emerald)]">
                  {formatCurrency(
                    liveLedger?.netOwnerEarnings ?? 0,
                    liveLedger?.currency ?? 'INR'
                  )}
                </p>
              </div>
              <div>
                <p className="text-xs text-[var(--spotza-text-secondary)]">
                  Available Payout Balance
                </p>
                <p className="mt-1 text-lg font-extrabold tabular-nums text-[var(--spotza-deep-forest)]">
                  {formatCurrency(
                    liveLedger?.availableBalance ?? 0,
                    liveLedger?.currency ?? 'INR'
                  )}
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-2 text-sm text-[var(--spotza-text-secondary)]">
              <p>
                Sample monthly demo benchmark across owner spaces:{' '}
                <strong className="text-[var(--spotza-deep-forest)]">
                  ${estimatedMonthlyTotal.toFixed(2)}
                </strong>{' '}
                (placeholder preview)
              </p>
              <p className="text-xs">{ownerProfile?.payoutSchedulePlaceholder}</p>
            </div>
          )}
        </Card>
      )}

      {isLiveBackend && authUser && (
        <FacilityEditorModal
          isOpen={isLiveEditorOpen}
          onClose={() => setIsLiveEditorOpen(false)}
          scope="individual_owner"
          userId={authUser.id}
          editingBundle={editingBundle}
          onSaved={(message) => {
            setSaveFeedback({ variant: 'success', message });
            void loadOwnerLiveData();
          }}
        />
      )}

      <Modal
        isOpen={Boolean(confirmPauseBundle)}
        onClose={() => setConfirmPauseBundle(null)}
        title="Pause Live Parking Facility?"
        description={
          confirmPauseBundle
            ? `Pausing "${confirmPauseBundle.listing.title}" hides it from new driver discovery while keeping existing confirmed bookings intact.`
            : undefined
        }
        footer={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setConfirmPauseBundle(null)}
            >
              Keep Live
            </Button>
            <Button
              variant="danger"
              size="sm"
              isLoading={isMutatingStatus}
              onClick={() => void handleConfirmPause()}
            >
              Pause Facility
            </Button>
          </>
        }
      >
        <p className="text-sm text-[var(--spotza-text-secondary)]">
          Because this facility was previously approved, you can resume it back to
          live status at any time without waiting for re-approval unless you
          modify sensitive fields.
        </p>
      </Modal>

      <Modal
        isOpen={isDemoModalOpen}
        onClose={() => setIsDemoModalOpen(false)}
        title={
          editingDemoId
            ? 'Edit Demo Parking Space Location'
            : 'Add Demo Owner Parking Space'
        }
        description={`Associated with account ${account?.accountId ?? ''}`}
        size="lg"
        footer={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsDemoModalOpen(false)}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={!newTitle.trim() || !locationDraft?.locationConfirmed}
              onClick={handleSaveDemoListing}
            >
              {editingDemoId ? 'Save Updated Location' : 'Save Demo Space'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {saveFeedback && saveFeedback.variant === 'error' && (
            <Alert variant="error" title="Location Verification Required">
              {saveFeedback.message}
            </Alert>
          )}

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <Input
                label="Space Title *"
                placeholder="e.g. Nehru Place Private Driveway"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
              />
            </div>
            <Select
              label="Coverage"
              options={[
                { value: 'covered', label: 'Covered' },
                { value: 'uncovered', label: 'Uncovered' },
              ]}
              value={newCoverage}
              onChange={(e) =>
                setNewCoverage(e.target.value as 'covered' | 'uncovered')
              }
            />
          </div>

          <Input
            label="Hourly Rate Preview ($)"
            type="number"
            value={newRate}
            onChange={(e) => setNewRate(e.target.value)}
          />

          <OwnerLocationEditor
            key={editingDemoId ?? 'new-demo-owner-space'}
            initialValue={
              editingDemoId && locationDraft ? locationDraft : undefined
            }
            onChange={handleLocationChange}
          />
        </div>
      </Modal>

      <RoleSwitcherModal
        isOpen={isRoleModalOpen}
        onClose={() => setIsRoleModalOpen(false)}
      />
    </Container>
  );
}
