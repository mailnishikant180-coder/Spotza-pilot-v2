import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  Building2,
  CalendarCheck2,
  Clock,
  DollarSign,
  Edit3,
  MapPin,
  MessageSquare,
  PauseCircle,
  PlayCircle,
  Plus,
  Send,
  Users,
} from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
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
  SpotzaMapViewport,
  useOperatorFacilityContext,
  type ConfirmedOwnerLocationValue,
} from '@/src/components';
import { BUSINESS_ROUTES } from '@/src/constants/routes';
import {
  DEMO_BUSINESS_PROPERTIES,
  DEMO_HOST_BOOKINGS,
} from '@/src/data/hostDemoData';
import { NEHRU_PLACE_CENTER } from '@/src/data/ncrLocations';
import { formatCurrency as formatCurrencyStrict } from '@/src/pages/driver/utils/parkingFilters';

const formatCurrency = (amount: number, currency?: string): string =>
  formatCurrencyStrict(amount, currency === 'USD' ? 'USD' : 'INR');
import { DEMO_PRIMARY_ACCOUNT_ID } from '@/src/services/authService';
import {
  bookingService,
  getHostEarningsLedger,
  pauseListing,
  resumeApprovedListing,
  submitListingForApproval,
  type AuthorizedFacilityBundle,
  type BookingRecord,
  type HostEarningsLedgerSummary,
} from '@/src/services';
import type { BusinessProperty } from '@/src/types/account';
import type { DbFacilityPermission } from '@/src/types/database';
import type { ParkingMapMarker } from '@/src/types/location';
import { cn } from '@/src/utils/cn';

type BusinessTab = 'properties' | 'bookings' | 'revenue';

interface DemoBusinessPropertyWithCoords extends BusinessProperty {
  latitude?: number | null;
  longitude?: number | null;
  locality?: string;
  city?: string;
  pincode?: string;
  landmark?: string;
  entranceDescription?: string;
}

export interface BusinessDashboardProps {
  initialTab?: BusinessTab;
  openAddModalOnMount?: boolean;
}

function hasFacilityPerm(
  bundle: AuthorizedFacilityBundle,
  perm: DbFacilityPermission
): boolean {
  if (bundle.effectivePermissions === 'full_owner') return true;
  return bundle.effectivePermissions.includes(perm);
}

export function BusinessDashboard({
  initialTab = 'properties',
  openAddModalOnMount = false,
}: BusinessDashboardProps = {}) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const baseRoute = pathname.startsWith(BUSINESS_ROUTES.ALIAS_DASHBOARD)
    ? BUSINESS_ROUTES.ALIAS_DASHBOARD
    : BUSINESS_ROUTES.DASHBOARD;

  const { account, authUser, isLiveBackend, businessProfile, customerProfile } =
    useAuth();
  const operatorCtx = useOperatorFacilityContext();

  const [activeTab, setActiveTab] = useState<BusinessTab>(initialTab);
  const [isRoleModalOpen, setIsRoleModalOpen] = useState(false);

  // Live facility editor & governance state
  const [isLiveEditorOpen, setIsLiveEditorOpen] = useState(false);
  const [editingBundle, setEditingBundle] =
    useState<AuthorizedFacilityBundle | null>(null);
  const [confirmPauseBundle, setConfirmPauseBundle] =
    useState<AuthorizedFacilityBundle | null>(null);
  const [isMutatingStatus, setIsMutatingStatus] = useState(false);

  // Active facility filter: 'all' or specific listingId
  const [facilityFilter, setFacilityFilter] = useState<string>('all');

  // Demo mode modal & local state
  const [isDemoModalOpen, setIsDemoModalOpen] = useState(false);
  const [editingDemoId, setEditingDemoId] = useState<string | null>(null);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (!openAddModalOnMount) return;
    if (isLiveBackend && authUser) {
      setEditingBundle(null);
      setIsLiveEditorOpen(true);
    } else {
      setIsDemoModalOpen(true);
    }
  }, [authUser, isLiveBackend, openAddModalOnMount]);

  const liveFacilities = operatorCtx?.facilities ?? [];
  const activeBusinessProfileId = operatorCtx?.activeBusinessProfileId ?? null;
  const isLoadingLive = operatorCtx?.isLoading ?? false;
  const liveLoadError = operatorCtx?.errorMessage ?? null;

  const [liveBookings, setLiveBookings] = useState<readonly BookingRecord[]>(
    []
  );
  const [liveLedger, setLiveLedger] =
    useState<HostEarningsLedgerSummary | null>(null);
  const [isLoadingOps, setIsLoadingOps] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<{
    variant: 'success' | 'error';
    message: string;
  } | null>(null);

  const [properties, setProperties] = useState<DemoBusinessPropertyWithCoords[]>(
    () =>
      DEMO_BUSINESS_PROPERTIES.filter(
        (prop) => prop.partnerAccountId === account?.accountId
      )
  );
  const [newPropName, setNewPropName] = useState('');
  const [newBays, setNewBays] = useState('30');
  const [newRate, setNewRate] = useState('4.50');
  const [locationDraft, setLocationDraft] =
    useState<ConfirmedOwnerLocationValue | null>(null);

  const visibleLiveBundles = useMemo(() => {
    if (facilityFilter === 'all') return liveFacilities;
    return liveFacilities.filter((b) => b.listing.id === facilityFilter);
  }, [facilityFilter, liveFacilities]);

  const loadBookingsAndLedger = useCallback(async () => {
    if (!isLiveBackend || !authUser) {
      setLiveBookings([]);
      setLiveLedger(null);
      return;
    }

    const targetIds = visibleLiveBundles
      .filter((b) => hasFacilityPerm(b, 'view_bookings') || hasFacilityPerm(b, 'view_performance'))
      .map((b) => b.listing.id);

    setIsLoadingOps(true);
    const [bookingsRes, ledgerRes] = await Promise.all([
      bookingService.fetchHostBookingsForListings(targetIds),
      getHostEarningsLedger(targetIds, authUser.id),
    ]);
    setIsLoadingOps(false);

    if (bookingsRes.ok) {
      setLiveBookings(bookingsRes.data);
    }
    if (ledgerRes.ok) {
      setLiveLedger(ledgerRes.data);
    }
  }, [authUser, isLiveBackend, visibleLiveBundles]);

  useEffect(() => {
    void loadBookingsAndLedger();
  }, [loadBookingsAndLedger]);

  const handleFacilitySwitcherChange = (nextVal: string) => {
    setFacilityFilter(nextVal);
    if (nextVal !== 'all') {
      operatorCtx?.selectFacility(nextVal);
    }
  };

  const partnerProperties = useMemo(
    () =>
      properties.filter((prop) => prop.partnerAccountId === account?.accountId),
    [properties, account?.accountId]
  );

  const demoPartnerBookings = useMemo(() => {
    const targetAccountId = account?.accountId ?? DEMO_PRIMARY_ACCOUNT_ID;
    return DEMO_HOST_BOOKINGS.filter(
      (item) =>
        item.accountId === targetAccountId &&
        item.roleScope === 'business-partner'
    );
  }, [account?.accountId]);

  const totalBays = useMemo(
    () =>
      isLiveBackend
        ? visibleLiveBundles.reduce(
            (sum, b) => sum + b.listing.total_capacity,
            0
          )
        : partnerProperties.reduce((sum, prop) => sum + prop.totalBaysDemo, 0),
    [isLiveBackend, partnerProperties, visibleLiveBundles]
  );

  const monthlyRevenueEstimate = useMemo(
    () =>
      partnerProperties.reduce(
        (sum, prop) => sum + prop.monthlyRevenueEstimate,
        0
      ),
    [partnerProperties]
  );

  const propertyMapMarkers = useMemo<readonly ParkingMapMarker[]>(() => {
    if (isLiveBackend) {
      return visibleLiveBundles
        .filter(
          (b) =>
            typeof b.property.latitude === 'number' &&
            typeof b.property.longitude === 'number'
        )
        .map((b) => {
          const hourly = b.activePricing.find(
            (p) => p.pricing_unit === 'hourly'
          );
          return {
            id: b.listing.id,
            propertyId: b.property.id,
            title: b.listing.title,
            locality: b.property.locality,
            city: b.property.city,
            landmark: b.property.landmark,
            entranceDescription: b.property.parking_entrance_description,
            coordinates: {
              latitude: b.property.latitude!,
              longitude: b.property.longitude!,
            },
            hourlyRate: hourly ? Number(hourly.amount) : undefined,
            currency: hourly?.currency ?? 'INR',
            isConfirmedLocation: b.property.location_confirmed,
            isDemoData: false,
          };
        });
    }

    return partnerProperties
      .filter(
        (p) => typeof p.latitude === 'number' && typeof p.longitude === 'number'
      )
      .map((p) => ({
        id: p.id,
        title: p.propertyName,
        locality: p.locality ?? p.district,
        city: p.city ?? 'Delhi',
        landmark: p.landmark,
        entranceDescription: p.entranceDescription,
        coordinates: { latitude: p.latitude!, longitude: p.longitude! },
        hourlyRate: p.hourlyBaseRate,
        currency: 'USD',
        isConfirmedLocation: true,
        isDemoData: true,
      }));
  }, [isLiveBackend, partnerProperties, visibleLiveBundles]);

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
    setNewPropName('');
    setNewBays('30');
    setNewRate('4.50');
    setLocationDraft(null);
    setIsDemoModalOpen(true);
  };

  const handleSaveDemoProperty = () => {
    setSaveFeedback(null);
    if (!account || !newPropName.trim() || !locationDraft) return;
    if (!locationDraft.locationConfirmed) {
      setSaveFeedback({
        variant: 'error',
        message: 'Confirm the parking entrance location before saving.',
      });
      return;
    }

    const { address, coordinates } = locationDraft;
    const bays = Math.max(1, Number(newBays) || 20);
    const rate = Math.max(1, Number(newRate) || 4);
    const created: DemoBusinessPropertyWithCoords = {
      id: editingDemoId ?? `biz-prop-${Date.now()}`,
      partnerAccountId: account.accountId,
      propertyName: newPropName.trim(),
      district: `${address.locality.trim()}, ${address.city.trim()}`,
      totalBaysDemo: bays,
      hourlyBaseRate: rate,
      propertyStatusLabel: 'Demo Operational',
      monthlyRevenueEstimate: Math.round(bays * rate * 18),
      latitude: coordinates?.latitude ?? null,
      longitude: coordinates?.longitude ?? null,
      locality: address.locality.trim(),
      city: address.city.trim(),
      pincode: (address.pincode ?? '').trim(),
      landmark: address.landmark?.trim(),
      entranceDescription: address.entranceDescription?.trim(),
    };
    setProperties((prev) =>
      editingDemoId
        ? prev.map((item) => (item.id === editingDemoId ? created : item))
        : [created, ...prev]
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
    await operatorCtx?.refreshPortfolio();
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
      message: `"${confirmPauseBundle.listing.title}" paused from public discovery.`,
    });
    setConfirmPauseBundle(null);
    await operatorCtx?.refreshPortfolio();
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
      message: `"${bundle.listing.title}" resumed to active discovery.`,
    });
    await operatorCtx?.refreshPortfolio();
  };

  const activeLiveCount = visibleLiveBundles.filter(
    (b) => b.listing.status === 'active'
  ).length;
  const pendingApprovalCount = visibleLiveBundles.filter(
    (b) => b.listing.status === 'pending_approval'
  ).length;

  return (
    <Container maxWidth="xl" className="space-y-6 py-6 sm:py-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="success">Business Partner / Operator</Badge>
            <Badge variant="info" showIcon={false}>
              Account: {account?.accountId}
            </Badge>
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[var(--spotza-deep-forest)] sm:text-3xl">
            Operator Dashboard
          </h1>
          <p className="text-sm text-[var(--spotza-text-secondary)]">
            {businessProfile?.businessName} · Managed by{' '}
            {customerProfile?.fullName}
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
            leftIcon={<Users className="h-4 w-4" />}
            onClick={() => navigate(`${baseRoute}/staff`)}
          >
            Staff Permissions
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate(`${baseRoute}/multi-facility`)}
          >
            Portfolio Overview
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate(`${baseRoute}/earnings`)}
          >
            Earnings Ledger
          </Button>
          <Button
            variant="outline"
            size="sm"
            rightIcon={<ArrowRight className="h-4 w-4" />}
            onClick={() => navigate(`${baseRoute}/profile`)}
          >
            Business Profile
          </Button>
          <Button
            variant="primary"
            size="sm"
            leftIcon={<Plus className="h-4 w-4" />}
            onClick={openCreateModal}
          >
            {isLiveBackend ? 'Add Commercial Facility' : 'Add Demo Property'}
          </Button>
        </div>
      </div>

      {isLiveBackend && liveFacilities.length > 0 && (
        <Card padding="md">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div className="w-full max-w-md">
              <Select
                label="Active Facility Scope Switcher"
                options={[
                  {
                    value: 'all',
                    label: `All Authorized Facilities (${liveFacilities.length})`,
                  },
                  ...liveFacilities.map((b) => ({
                    value: b.listing.id,
                    label: `${b.listing.title} — ${b.property.locality}, ${b.property.city}`,
                  })),
                ]}
                value={facilityFilter}
                onChange={(e) => handleFacilitySwitcherChange(e.target.value)}
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => navigate(`${baseRoute}/pricing`)}
              >
                Pricing &amp; Availability
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => navigate(`${baseRoute}/complaints`)}
              >
                Complaints &amp; Disputes
              </Button>
            </div>
          </div>
        </Card>
      )}

      <Alert variant="info" title="Commercial Facility Governance & Staff Scoping">
        {isLiveBackend
          ? 'Manage commercial hubs, facility approval submissions, rate schedules, and staff permissions scoped strictly to your business organization.'
          : `Commercial properties are scoped to ${account?.accountId} in Demo Mode.`}
      </Alert>

      {isLiveBackend && liveLoadError && (
        <Alert variant="warning" title="Supabase Commercial Query Warning">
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

      <div className="grid gap-4 sm:grid-cols-4">
        <Card padding="md">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--spotza-text-secondary)]">
              Authorized Facilities
            </span>
            <Building2 className="h-4 w-4 text-[var(--spotza-emerald)]" />
          </div>
          <p className="mt-2 text-2xl font-extrabold tabular-nums text-[var(--spotza-deep-forest)]">
            {isLiveBackend ? visibleLiveBundles.length : partnerProperties.length}
          </p>
          <p className="mt-0.5 text-xs text-[var(--spotza-text-secondary)]">
            {totalBays} total capacity bays
          </p>
        </Card>

        <Card padding="md">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--spotza-text-secondary)]">
              Approval Status
            </span>
            <Building2 className="h-4 w-4 text-[var(--spotza-emerald)]" />
          </div>
          <p className="mt-2 text-2xl font-extrabold tabular-nums text-[var(--spotza-deep-forest)]">
            {isLiveBackend ? activeLiveCount : partnerProperties.length} Live
          </p>
          <p className="mt-0.5 text-xs text-[var(--spotza-text-secondary)]">
            {isLiveBackend
              ? `${pendingApprovalCount} pending Admin review`
              : 'Demo preview'}
          </p>
        </Card>

        <Card padding="md">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--spotza-text-secondary)]">
              {isLiveBackend ? 'Scoped Bookings' : 'Partner Demo Bookings'}
            </span>
            <CalendarCheck2 className="h-4 w-4 text-[var(--spotza-emerald)]" />
          </div>
          <p className="mt-2 text-2xl font-extrabold tabular-nums text-[var(--spotza-deep-forest)]">
            {isLiveBackend ? liveBookings.length : demoPartnerBookings.length}
          </p>
          <p className="mt-0.5 text-xs text-[var(--spotza-text-secondary)]">
            {isLiveBackend
              ? isLoadingOps
                ? 'Refreshing...'
                : 'Confirmed & pending reservations'
              : 'Sample commercial reservations'}
          </p>
        </Card>

        <Card padding="md">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--spotza-text-secondary)]">
              {isLiveBackend ? 'Net Operator Earnings' : 'Estimated Projection'}
            </span>
            <DollarSign className="h-4 w-4 text-[var(--spotza-emerald)]" />
          </div>
          <p className="mt-2 text-2xl font-extrabold tabular-nums text-[var(--spotza-deep-forest)]">
            {isLiveBackend
              ? formatCurrency(
                  liveLedger?.netOwnerEarnings ?? 0,
                  liveLedger?.currency ?? 'INR'
                )
              : `$${monthlyRevenueEstimate.toLocaleString()}`}
          </p>
          <p className="mt-0.5 text-xs text-[var(--spotza-text-secondary)]">
            {isLiveBackend
              ? `Available: ${formatCurrency(liveLedger?.availableBalance ?? 0, liveLedger?.currency ?? 'INR')}`
              : 'Demo estimate only'}
          </p>
        </Card>
      </div>

      <div
        role="tablist"
        aria-label="Business dashboard sections"
        className="inline-flex flex-wrap gap-1 rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-white)] p-1"
      >
        {(
          [
            {
              id: 'properties',
              label: isLiveBackend
                ? `Managed Facilities (${visibleLiveBundles.length})`
                : `Managed Properties (${partnerProperties.length})`,
            },
            {
              id: 'bookings',
              label: `Partner Bookings (${isLiveBackend ? liveBookings.length : demoPartnerBookings.length})`,
            },
            { id: 'revenue', label: 'Operations Summary' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            onClick={() => setActiveTab(tab.id)}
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

      {activeTab === 'properties' && (
        <section aria-label="Managed commercial properties" className="space-y-6">
          {propertyMapMarkers.length > 0 && (
            <Card
              header={
                <h2 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                  Partner Property Portfolio Map
                </h2>
              }
            >
              <SpotzaMapViewport
                mode="discovery"
                center={propertyMapMarkers[0]?.coordinates ?? NEHRU_PLACE_CENTER}
                markers={propertyMapMarkers}
                heightClassName="h-[260px]"
              />
            </Card>
          )}

          {isLiveBackend ? (
            <div className="grid gap-4 md:grid-cols-2">
              {isLoadingLive ? (
                <Card padding="md">
                  <p className="text-sm text-[var(--spotza-text-secondary)]">
                    Loading commercial facilities from Supabase...
                  </p>
                </Card>
              ) : visibleLiveBundles.length === 0 ? (
                <div className="md:col-span-2">
                  <EmptyState
                    title="No commercial facilities found"
                    description="Add a commercial facility to confirm entrance coordinates, upload photos, set capacity, and submit for approval."
                    action={
                      <Button variant="primary" size="sm" onClick={openCreateModal}>
                        Add Commercial Facility
                      </Button>
                    }
                  />
                </div>
              ) : (
                visibleLiveBundles.map((bundle) => {
                  const { listing, property, activePricing, facilities, images } =
                    bundle;
                  const hourly = activePricing.find(
                    (p) => p.pricing_unit === 'hourly'
                  );
                  const canEditFacility = hasFacilityPerm(bundle, 'edit_facility');
                  const canPricing =
                    hasFacilityPerm(bundle, 'view_pricing') ||
                    hasFacilityPerm(bundle, 'edit_pricing') ||
                    hasFacilityPerm(bundle, 'manage_availability');
                  const canComplaints = hasFacilityPerm(
                    bundle,
                    'view_complaints'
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
                          <div className="flex flex-col items-end gap-1">
                            <FacilityStatusBadge status={listing.status} />
                            <Badge variant="default" showIcon={false}>
                              {bundle.effectivePermissions === 'full_owner'
                                ? 'Operator Owner'
                                : `Staff (${bundle.effectivePermissions.length} perms)`}
                            </Badge>
                          </div>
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
                            {listing.total_capacity} Bays
                          </Badge>
                          <Badge variant="default" showIcon={false}>
                            {listing.covered ? 'Covered' : 'Uncovered'}
                          </Badge>
                          {listing.valet_available && (
                            <Badge variant="info" showIcon={false}>
                              Valet
                            </Badge>
                          )}
                          {hourly && (
                            <Badge variant="success" showIcon={false}>
                              {formatCurrency(
                                Number(hourly.amount),
                                hourly.currency
                              )}
                              /hr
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

                        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--spotza-border-subtle)] pt-3">
                          <div className="flex flex-wrap gap-2">
                            {canEditFacility && (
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
                            )}
                            {canPricing && (
                              <Button
                                variant="outline"
                                size="sm"
                                leftIcon={<Clock className="h-3.5 w-3.5" />}
                                onClick={() => {
                                  operatorCtx?.selectFacility(listing.id);
                                  navigate(`${baseRoute}/pricing`);
                                }}
                              >
                                Pricing &amp; Hours
                              </Button>
                            )}
                            {canComplaints && (
                              <Button
                                variant="outline"
                                size="sm"
                                leftIcon={
                                  <MessageSquare className="h-3.5 w-3.5" />
                                }
                                onClick={() => {
                                  operatorCtx?.selectFacility(listing.id);
                                  navigate(`${baseRoute}/complaints`);
                                }}
                              >
                                Complaints
                              </Button>
                            )}
                          </div>

                          {canEditFacility && (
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
                          )}
                        </div>
                      </div>
                    </Card>
                  );
                })
              )}
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {partnerProperties.length === 0 ? (
                <div className="md:col-span-2">
                  <EmptyState
                    title="No commercial properties yet"
                    description="Add a demo parking property to inspect commercial bay management and pin placement."
                  />
                </div>
              ) : (
                partnerProperties.map((prop) => (
                  <Card
                    key={prop.id}
                    header={
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h2 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                            {prop.propertyName}
                          </h2>
                          <p className="mt-0.5 text-xs text-[var(--spotza-text-secondary)]">
                            {prop.district} · Partner ID: {prop.partnerAccountId}
                          </p>
                        </div>
                        <Badge
                          variant={
                            prop.propertyStatusLabel.includes('Operational')
                              ? 'success'
                              : 'warning'
                          }
                        >
                          {prop.propertyStatusLabel}
                        </Badge>
                      </div>
                    }
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--spotza-text-secondary)]">
                      <span className="tabular-nums">
                        {prop.totalBaysDemo} demo bays · Base $
                        {prop.hourlyBaseRate.toFixed(2)}/hr
                      </span>
                      <span className="text-sm font-extrabold tabular-nums text-[var(--spotza-deep-forest)]">
                        Est. ${prop.monthlyRevenueEstimate.toLocaleString()}/mo
                      </span>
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
          aria-label="Business partner bookings"
          className="space-y-4"
        >
          {isLiveBackend ? (
            <FacilityOperationsPanel
              bundles={visibleLiveBundles}
              bookings={liveBookings}
              onBookingUpdated={loadBookingsAndLedger}
              canManageBooking={(listingId) => {
                const match = liveFacilities.find((b) => b.listing.id === listingId);
                return match ? hasFacilityPerm(match, 'manage_bookings') : false;
              }}
            />
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {demoPartnerBookings.map((booking) => (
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

      {activeTab === 'revenue' && (
        <Card
          header={
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                Commercial Earnings &amp; Operations Summary
              </h2>
              <Button
                variant="primary"
                size="sm"
                onClick={() => navigate(`${baseRoute}/earnings`)}
              >
                Open Earnings Ledger
              </Button>
            </div>
          }
        >
          {isLiveBackend ? (
            <div className="grid gap-4 sm:grid-cols-4 text-sm">
              <div>
                <p className="text-xs text-[var(--spotza-text-secondary)]">
                  Gross Revenue (Scope)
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
                  Platform Commission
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
                  Net Operator Earnings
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
                  Available Corporate Payout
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
                <strong className="text-[var(--spotza-deep-forest)]">
                  Management Scope:
                </strong>{' '}
                {businessProfile?.managementScope}
              </p>
              <p>
                <strong className="text-[var(--spotza-deep-forest)]">
                  Business Status:
                </strong>{' '}
                {businessProfile?.businessAccountStatusPlaceholder}
              </p>
              <p className="text-xs">{businessProfile?.registrationPlaceholder}</p>
            </div>
          )}
        </Card>
      )}

      {isLiveBackend && authUser && (
        <FacilityEditorModal
          isOpen={isLiveEditorOpen}
          onClose={() => setIsLiveEditorOpen(false)}
          scope="operator"
          userId={authUser.id}
          businessProfileId={activeBusinessProfileId}
          editingBundle={editingBundle}
          onSaved={(message) => {
            setSaveFeedback({ variant: 'success', message });
            void operatorCtx?.refreshPortfolio();
          }}
        />
      )}

      <Modal
        isOpen={Boolean(confirmPauseBundle)}
        onClose={() => setConfirmPauseBundle(null)}
        title="Pause Commercial Facility?"
        description={
          confirmPauseBundle
            ? `Pausing "${confirmPauseBundle.listing.title}" removes it from new driver search results while keeping existing reservations valid.`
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
          active discovery at any time without Admin re-approval unless you
          edit location or capacity fields.
        </p>
      </Modal>

      <Modal
        isOpen={isDemoModalOpen}
        onClose={() => setIsDemoModalOpen(false)}
        title="Add Demo Commercial Property"
        description={`Associated with partner account ${account?.accountId ?? ''}`}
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
              disabled={!newPropName.trim() || !locationDraft?.locationConfirmed}
              onClick={handleSaveDemoProperty}
            >
              Save Demo Property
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

          <Input
            label="Property Name *"
            placeholder="e.g. Nehru Place Multi-Level Garage"
            value={newPropName}
            onChange={(e) => setNewPropName(e.target.value)}
          />

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input
              label="Total Bays"
              type="number"
              value={newBays}
              onChange={(e) => setNewBays(e.target.value)}
            />
            <Input
              label="Base Hourly Rate Preview ($)"
              type="number"
              value={newRate}
              onChange={(e) => setNewRate(e.target.value)}
            />
          </div>

          <OwnerLocationEditor
            key={editingDemoId ?? 'new-demo-business-property'}
            onChange={handleLocationChange}
            title="Commercial Property Address & Entrance Pin"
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
