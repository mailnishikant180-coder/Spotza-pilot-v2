import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  CalendarOff,
  Clock,
  DollarSign,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { useAuth } from '@/src/app/AuthContext';
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  Container,
  EmptyState,
  Input,
  Modal,
  Select,
} from '@/src/components';
import {
  createBlockedDate,
  deleteBlockedDate,
  getAuthorizedFacilityPortfolio,
  getListingAvailability,
  getListingBlockedDates,
  getListingPricingHistory,
  saveWeeklyAvailabilityBatch,
  upsertListingPricingRate,
  type AuthorizedFacilityBundle,
} from '@/src/services';
import type {
  DbFacilityPermission,
  DbPricingUnit,
  DbVehicleType,
  ParkingAvailabilityRow,
  ParkingBlockedDateRow,
  ParkingPricingRow,
} from '@/src/types/database';
import { cn } from '@/src/utils/cn';
import { FacilityStatusBadge } from './FacilityStatusBadge';
import { useOperatorFacilityContext } from './OperatorFacilityContext';

const WEEKDAY_NAMES = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

const VEHICLE_OPTIONS: Array<{ value: DbVehicleType; label: string }> = [
  { value: 'two_wheeler', label: 'Two-Wheeler' },
  { value: 'car', label: 'Car' },
  { value: 'suv', label: 'SUV' },
  { value: 'commercial', label: 'Commercial' },
];

const UNIT_OPTIONS: Array<{ value: DbPricingUnit; label: string }> = [
  { value: 'hourly', label: 'Hourly Rate' },
  { value: 'daily', label: 'Daily Rate' },
  { value: 'overnight', label: 'Overnight Package' },
  { value: 'weekly', label: 'Weekly Pass' },
  { value: 'monthly', label: 'Monthly Pass' },
];

interface DayScheduleDraft {
  day_of_week: number;
  is_available: boolean;
  opening_time: string;
  closing_time: string;
  available_capacity: string;
}

function buildDefaultSchedule(totalCapacity: number): DayScheduleDraft[] {
  return WEEKDAY_NAMES.map((_, dow) => ({
    day_of_week: dow,
    is_available: true,
    opening_time: '06:00',
    closing_time: '23:00',
    available_capacity: String(totalCapacity),
  }));
}

function hasPerm(
  bundle: AuthorizedFacilityBundle | null,
  perm: DbFacilityPermission
): boolean {
  if (!bundle) return false;
  if (bundle.effectivePermissions === 'full_owner') return true;
  return bundle.effectivePermissions.includes(perm);
}

export interface PricingAndAvailabilityPageProps {
  roleScope: 'individual_owner' | 'operator';
}

export function PricingAndAvailabilityPage({
  roleScope,
}: PricingAndAvailabilityPageProps) {
  const { authUser, isLiveBackend } = useAuth();
  const operatorCtx = useOperatorFacilityContext();

  const [ownerFacilities, setOwnerFacilities] = useState<
    readonly AuthorizedFacilityBundle[]
  >([]);
  const [ownerSelectedId, setOwnerSelectedId] = useState<string | null>(null);
  const [isLoadingPortfolio, setIsLoadingPortfolio] = useState(false);

  const facilities =
    roleScope === 'operator' && operatorCtx
      ? operatorCtx.facilities
      : ownerFacilities;
  const selectedId =
    roleScope === 'operator' && operatorCtx
      ? operatorCtx.selectedFacilityId
      : ownerSelectedId;

  const setSelectedId = useCallback(
    (id: string) => {
      if (roleScope === 'operator' && operatorCtx) {
        operatorCtx.selectFacility(id);
      } else {
        setOwnerSelectedId(id);
      }
    },
    [operatorCtx, roleScope]
  );

  const selectedFacility = useMemo(
    () => facilities.find((f) => f.listing.id === selectedId) ?? facilities[0] ?? null,
    [facilities, selectedId]
  );

  const [activeTab, setActiveTab] = useState<'pricing' | 'availability'>(
    'pricing'
  );
  const [pricingRows, setPricingRows] = useState<readonly ParkingPricingRow[]>(
    []
  );
  const [blockedDates, setBlockedDates] = useState<
    readonly ParkingBlockedDateRow[]
  >([]);
  const [scheduleDraft, setScheduleDraft] = useState<DayScheduleDraft[]>(() =>
    buildDefaultSchedule(10)
  );
  const [isLoadingDetails, setIsLoadingDetails] = useState(false);
  const [feedback, setFeedback] = useState<{
    variant: 'success' | 'error';
    message: string;
  } | null>(null);

  // Pricing editor inputs
  const [vehicleCategory, setVehicleCategory] = useState<DbVehicleType>('car');
  const [pricingUnit, setPricingUnit] = useState<DbPricingUnit>('hourly');
  const [amountInput, setAmountInput] = useState('50');
  const [minDurationInput, setMinDurationInput] = useState('1');
  const [maxDurationInput, setMaxDurationInput] = useState('');
  const [effectiveUntilInput, setEffectiveUntilInput] = useState('');
  const [isSavingRate, setIsSavingRate] = useState(false);

  // Availability / blocked dates inputs
  const [isSavingSchedule, setIsSavingSchedule] = useState(false);
  const [blockStartInput, setBlockStartInput] = useState('');
  const [blockEndInput, setBlockEndInput] = useState('');
  const [blockReasonInput, setBlockReasonInput] = useState('');
  const [isAddingBlock, setIsAddingBlock] = useState(false);
  const [confirmDeleteBlock, setConfirmDeleteBlock] =
    useState<ParkingBlockedDateRow | null>(null);

  const loadOwnerFacilities = useCallback(async () => {
    if (roleScope !== 'individual_owner' || !isLiveBackend || !authUser) {
      return;
    }
    setIsLoadingPortfolio(true);
    const res = await getAuthorizedFacilityPortfolio({
      userId: authUser.id,
      scope: 'individual_owner',
    });
    setIsLoadingPortfolio(false);
    if (res.ok) {
      setOwnerFacilities(res.data);
      setOwnerSelectedId((prev) =>
        prev && res.data.some((f) => f.listing.id === prev)
          ? prev
          : res.data[0]?.listing.id ?? null
      );
    }
  }, [authUser, isLiveBackend, roleScope]);

  useEffect(() => {
    void loadOwnerFacilities();
  }, [loadOwnerFacilities]);

  const loadFacilityOperationalData = useCallback(async () => {
    if (!isLiveBackend || !selectedFacility) {
      setPricingRows([]);
      setBlockedDates([]);
      setScheduleDraft(buildDefaultSchedule(1));
      return;
    }

    const listingId = selectedFacility.listing.id;
    const totalCap = selectedFacility.listing.total_capacity;

    setIsLoadingDetails(true);
    setFeedback(null);

    const [priceRes, availRes, blockRes] = await Promise.all([
      getListingPricingHistory(listingId),
      getListingAvailability(listingId),
      getListingBlockedDates(listingId),
    ]);

    setIsLoadingDetails(false);

    if (priceRes.ok) {
      setPricingRows(priceRes.data);
    }

    if (availRes.ok) {
      const byDow = new Map<number, ParkingAvailabilityRow>();
      for (const row of availRes.data) {
        byDow.set(row.day_of_week, row);
      }
      setScheduleDraft(
        WEEKDAY_NAMES.map((_, dow) => {
          const existing = byDow.get(dow);
          if (!existing) {
            return {
              day_of_week: dow,
              is_available: true,
              opening_time: '06:00',
              closing_time: '23:00',
              available_capacity: String(totalCap),
            };
          }
          return {
            day_of_week: dow,
            is_available: existing.is_available,
            opening_time: existing.opening_time.slice(0, 5),
            closing_time: existing.closing_time.slice(0, 5),
            available_capacity: String(existing.available_capacity),
          };
        })
      );
    }

    if (blockRes.ok) {
      setBlockedDates(blockRes.data);
    }
  }, [isLiveBackend, selectedFacility]);

  useEffect(() => {
    void loadFacilityOperationalData();
  }, [loadFacilityOperationalData]);

  // Pre-fill active rate when category/unit or facility changes cleanly
  useEffect(() => {
    if (!selectedFacility) return;
    const activeMatch = pricingRows.find(
      (r) =>
        r.is_active &&
        r.vehicle_category === vehicleCategory &&
        r.pricing_unit === pricingUnit
    );
    if (activeMatch) {
      setAmountInput(String(activeMatch.amount));
      setMinDurationInput(String(activeMatch.minimum_duration));
      setMaxDurationInput(
        activeMatch.maximum_duration !== null
          ? String(activeMatch.maximum_duration)
          : ''
      );
      setEffectiveUntilInput(
        activeMatch.effective_until
          ? activeMatch.effective_until.slice(0, 16)
          : ''
      );
    } else {
      setAmountInput('');
      setMinDurationInput('1');
      setMaxDurationInput('');
      setEffectiveUntilInput('');
    }
  }, [pricingRows, pricingUnit, selectedFacility, vehicleCategory]);

  const canEditPricing = hasPerm(selectedFacility, 'edit_pricing');
  const canManageAvailability = hasPerm(
    selectedFacility,
    'manage_availability'
  );

  const handleSaveRate = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedFacility) return;
    setFeedback(null);

    const parsedAmount = Number(amountInput);
    const parsedMin = Number.parseInt(minDurationInput, 10) || 1;
    const parsedMax = maxDurationInput.trim()
      ? Number.parseInt(maxDurationInput, 10)
      : null;

    setIsSavingRate(true);
    const res = await upsertListingPricingRate({
      listingId: selectedFacility.listing.id,
      vehicleCategory,
      pricingUnit,
      amount: parsedAmount,
      currency: 'INR',
      minimumDuration: parsedMin,
      maximumDuration: parsedMax,
      effectiveUntil: effectiveUntilInput
        ? new Date(effectiveUntilInput).toISOString()
        : null,
    });
    setIsSavingRate(false);

    if (!res.ok) {
      setFeedback({ variant: 'error', message: res.error.message });
      return;
    }

    setFeedback({
      variant: 'success',
      message: `Saved ${pricingUnit} rate for ${vehicleCategory}. Existing confirmed bookings remain unchanged.`,
    });
    await loadFacilityOperationalData();
  };

  const handleSaveSchedule = async () => {
    if (!selectedFacility) return;
    setFeedback(null);
    setIsSavingSchedule(true);

    const payload = scheduleDraft.map((day) => ({
      listing_id: selectedFacility.listing.id,
      day_of_week: day.day_of_week,
      is_available: day.is_available,
      opening_time: day.opening_time,
      closing_time: day.closing_time,
      available_capacity: Number.parseInt(day.available_capacity, 10) || 0,
    }));

    const res = await saveWeeklyAvailabilityBatch(
      selectedFacility.listing.id,
      selectedFacility.listing.total_capacity,
      payload
    );
    setIsSavingSchedule(false);

    if (!res.ok) {
      setFeedback({ variant: 'error', message: res.error.message });
      return;
    }

    setFeedback({
      variant: 'success',
      message:
        'Weekly operating hours and capacity updated and validated against active bookings.',
    });
  };

  const handleAddBlockedRange = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedFacility) return;
    setFeedback(null);

    if (!blockStartInput || !blockEndInput) {
      setFeedback({
        variant: 'error',
        message: 'Select both start and end date/time for maintenance blocking.',
      });
      return;
    }

    setIsAddingBlock(true);
    const res = await createBlockedDate({
      listing_id: selectedFacility.listing.id,
      start_datetime: new Date(blockStartInput).toISOString(),
      end_datetime: new Date(blockEndInput).toISOString(),
      reason: blockReasonInput.trim() || null,
    });
    setIsAddingBlock(false);

    if (!res.ok) {
      setFeedback({ variant: 'error', message: res.error.message });
      return;
    }

    setBlockStartInput('');
    setBlockEndInput('');
    setBlockReasonInput('');
    setFeedback({
      variant: 'success',
      message: 'Blocked maintenance window saved.',
    });
    await loadFacilityOperationalData();
  };

  const handleDeleteBlockedRange = async () => {
    if (!confirmDeleteBlock) return;
    const res = await deleteBlockedDate(confirmDeleteBlock.id);
    setConfirmDeleteBlock(null);
    if (!res.ok) {
      setFeedback({ variant: 'error', message: res.error.message });
      return;
    }
    setFeedback({ variant: 'success', message: 'Blocked date range removed.' });
    await loadFacilityOperationalData();
  };

  if (!isLiveBackend) {
    return (
      <Container maxWidth="xl" className="space-y-6 py-6 sm:py-8">
        <Alert variant="info" title="Supabase Connection Required for Live Pricing & Availability">
          Connect authenticated Supabase credentials to persist per-vehicle pricing rules,
          weekly operating hours, and booking-safe blocked date ranges.
        </Alert>
      </Container>
    );
  }

  return (
    <Container maxWidth="xl" className="space-y-6 py-6 sm:py-8">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--spotza-border-subtle)] pb-5">
        <div className="space-y-1">
          <Badge variant="success" showIcon={false}>
            {roleScope === 'operator'
              ? 'Operator · Pricing & Availability'
              : 'Owner · Pricing & Availability'}
          </Badge>
          <h1 className="text-2xl font-extrabold tracking-tight text-[var(--spotza-deep-forest)] sm:text-3xl">
            Pricing &amp; Slot Availability Controls
          </h1>
          <p className="text-xs text-[var(--spotza-text-secondary)] sm:text-sm">
            Configure vehicle-specific parking rates, operating hours, daily
            capacities, and blackout periods per facility.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
            onClick={() => void loadFacilityOperationalData()}
            isLoading={isLoadingPortfolio || isLoadingDetails}
          >
            Refresh
          </Button>
        </div>
      </header>

      {facilities.length === 0 ? (
        <EmptyState
          title="No facilities configured yet"
          description="Create a parking facility first before configuring pricing rules and operating schedules."
        />
      ) : (
        <>
          <Card padding="md">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="min-w-[260px] flex-1">
                <Select
                  label="Select Authorized Facility *"
                  value={selectedFacility?.listing.id ?? ''}
                  onChange={(e) => setSelectedId(e.target.value)}
                  options={facilities.map((bundle) => ({
                    value: bundle.listing.id,
                    label: `${bundle.listing.title} (${bundle.property.locality}, ${bundle.property.city}) — ${bundle.listing.total_capacity} bays`,
                  }))}
                />
              </div>
              {selectedFacility && (
                <div className="flex flex-wrap items-center gap-3">
                  <FacilityStatusBadge status={selectedFacility.listing.status} />
                  <span className="text-xs font-semibold tabular-nums text-[var(--spotza-text-secondary)]">
                    Total Bays: {selectedFacility.listing.total_capacity}
                  </span>
                </div>
              )}
            </div>
          </Card>

          {feedback && (
            <Alert
              variant={feedback.variant}
              title={
                feedback.variant === 'success' ? 'Configuration Saved' : 'Action Blocked'
              }
            >
              {feedback.message}
            </Alert>
          )}

          <div
            role="tablist"
            aria-label="Pricing and availability panels"
            className="inline-flex flex-wrap gap-1 rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-white)] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'pricing'}
              onClick={() => setActiveTab('pricing')}
              className={cn(
                'min-h-[40px] rounded-lg px-4 text-xs font-semibold transition-colors sm:text-sm',
                activeTab === 'pricing'
                  ? 'bg-[var(--spotza-deep-forest)] text-[var(--spotza-white)]'
                  : 'text-[var(--spotza-text-secondary)] hover:text-[var(--spotza-deep-forest)]'
              )}
            >
              Pricing Rules &amp; History
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'availability'}
              onClick={() => setActiveTab('availability')}
              className={cn(
                'min-h-[40px] rounded-lg px-4 text-xs font-semibold transition-colors sm:text-sm',
                activeTab === 'availability'
                  ? 'bg-[var(--spotza-deep-forest)] text-[var(--spotza-white)]'
                  : 'text-[var(--spotza-text-secondary)] hover:text-[var(--spotza-deep-forest)]'
              )}
            >
              Weekly Schedule &amp; Blocked Dates
            </button>
          </div>

          {activeTab === 'pricing' && selectedFacility && (
            <div className="space-y-6">
              <Alert variant="info" title="Booking Rate Immutability">
                Updated pricing rates apply only to future booking quotes. Existing
                confirmed bookings and recorded commission breakdowns remain
                untouched.
              </Alert>

              {!canEditPricing && (
                <Alert variant="warning" title="Read-Only Pricing Access">
                  Your staff assignment includes view access only (edit_pricing is
                  required to modify facility pricing rates).
                </Alert>
              )}

              <div className="grid gap-6 lg:grid-cols-2">
                <Card
                  header={
                    <div className="flex items-center gap-2">
                      <DollarSign className="h-4 w-4 text-[var(--spotza-emerald)]" />
                      <h2 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                        Configure Active Rate
                      </h2>
                    </div>
                  }
                >
                  <form onSubmit={(e) => void handleSaveRate(e)} className="space-y-4">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Select
                        label="Vehicle Category"
                        options={VEHICLE_OPTIONS}
                        value={vehicleCategory}
                        onChange={(e) =>
                          setVehicleCategory(e.target.value as DbVehicleType)
                        }
                      />
                      <Select
                        label="Duration Unit"
                        options={UNIT_OPTIONS}
                        value={pricingUnit}
                        onChange={(e) =>
                          setPricingUnit(e.target.value as DbPricingUnit)
                        }
                      />
                    </div>

                    <div className="grid gap-3 sm:grid-cols-3">
                      <Input
                        label="Base Rate (INR) *"
                        type="number"
                        min={0}
                        step="0.5"
                        value={amountInput}
                        disabled={!canEditPricing}
                        onChange={(e) => setAmountInput(e.target.value)}
                        required
                      />
                      <Input
                        label="Min Units"
                        type="number"
                        min={1}
                        value={minDurationInput}
                        disabled={!canEditPricing}
                        onChange={(e) => setMinDurationInput(e.target.value)}
                      />
                      <Input
                        label="Max Units (Optional)"
                        type="number"
                        min={1}
                        value={maxDurationInput}
                        disabled={!canEditPricing}
                        onChange={(e) => setMaxDurationInput(e.target.value)}
                      />
                    </div>

                    <Input
                      label="Rate Expiry (Optional)"
                      type="datetime-local"
                      value={effectiveUntilInput}
                      disabled={!canEditPricing}
                      onChange={(e) => setEffectiveUntilInput(e.target.value)}
                    />

                    <Button
                      type="submit"
                      variant="primary"
                      size="sm"
                      disabled={!canEditPricing}
                      isLoading={isSavingRate}
                    >
                      Save Active Rate
                    </Button>
                  </form>
                </Card>

                <Card
                  header={
                    <h2 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                      Active &amp; Historical Rate Card
                    </h2>
                  }
                >
                  {pricingRows.length === 0 ? (
                    <p className="text-xs text-[var(--spotza-text-secondary)]">
                      No pricing rules configured yet for this facility.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {pricingRows.map((row) => (
                        <div
                          key={row.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-warm-white)]/60 px-3.5 py-2.5 text-xs"
                        >
                          <div>
                            <p className="font-bold capitalize text-[var(--spotza-deep-forest)]">
                              {row.vehicle_category.replace('_', ' ')} ·{' '}
                              {row.pricing_unit}
                            </p>
                            <p className="text-[11px] text-[var(--spotza-text-secondary)]">
                              Min {row.minimum_duration}
                              {row.maximum_duration
                                ? ` · Max ${row.maximum_duration}`
                                : ''}{' '}
                              · Updated{' '}
                              {new Date(row.updated_at).toLocaleDateString()}
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="font-extrabold tabular-nums text-[var(--spotza-deep-forest)]">
                              INR {Number(row.amount).toFixed(2)}
                            </span>
                            <Badge
                              variant={row.is_active ? 'success' : 'default'}
                              showIcon={false}
                            >
                              {row.is_active ? 'Active' : 'Archived'}
                            </Badge>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              </div>
            </div>
          )}

          {activeTab === 'availability' && selectedFacility && (
            <div className="space-y-6">
              {!canManageAvailability && (
                <Alert variant="warning" title="Read-Only Availability Access">
                  Your staff assignment does not include manage_availability
                  permission.
                </Alert>
              )}

              <Card
                header={
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Clock className="h-4 w-4 text-[var(--spotza-emerald)]" />
                      <h2 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                        Weekly Operating Hours &amp; Bay Capacity (Max{' '}
                        {selectedFacility.listing.total_capacity})
                      </h2>
                    </div>
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={!canManageAvailability}
                      isLoading={isSavingSchedule}
                      onClick={() => void handleSaveSchedule()}
                    >
                      Save Weekly Schedule
                    </Button>
                  </div>
                }
              >
                <div className="space-y-2.5">
                  {scheduleDraft.map((day, idx) => (
                    <div
                      key={day.day_of_week}
                      className="grid items-center gap-3 rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-white)] p-3 sm:grid-cols-12"
                    >
                      <div className="sm:col-span-3">
                        <Checkbox
                          checked={day.is_available}
                          disabled={!canManageAvailability}
                          onChange={(e) =>
                            setScheduleDraft((prev) =>
                              prev.map((d, i) =>
                                i === idx
                                  ? { ...d, is_available: e.target.checked }
                                  : d
                              )
                            )
                          }
                          label={WEEKDAY_NAMES[day.day_of_week]}
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <Input
                          label="Opens"
                          type="time"
                          disabled={!canManageAvailability || !day.is_available}
                          value={day.opening_time}
                          onChange={(e) =>
                            setScheduleDraft((prev) =>
                              prev.map((d, i) =>
                                i === idx
                                  ? { ...d, opening_time: e.target.value }
                                  : d
                              )
                            )
                          }
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <Input
                          label="Closes"
                          type="time"
                          disabled={!canManageAvailability || !day.is_available}
                          value={day.closing_time}
                          onChange={(e) =>
                            setScheduleDraft((prev) =>
                              prev.map((d, i) =>
                                i === idx
                                  ? { ...d, closing_time: e.target.value }
                                  : d
                              )
                            )
                          }
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <Input
                          label="Open Bays"
                          type="number"
                          min={0}
                          max={selectedFacility.listing.total_capacity}
                          disabled={!canManageAvailability || !day.is_available}
                          value={day.available_capacity}
                          onChange={(e) =>
                            setScheduleDraft((prev) =>
                              prev.map((d, i) =>
                                i === idx
                                  ? { ...d, available_capacity: e.target.value }
                                  : d
                              )
                            )
                          }
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </Card>

              <Card
                header={
                  <div className="flex items-center gap-2">
                    <CalendarOff className="h-4 w-4 text-[var(--spotza-emerald)]" />
                    <h2 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                      Blocked Maintenance / Blackout Periods
                    </h2>
                  </div>
                }
              >
                <div className="space-y-4">
                  <form
                    onSubmit={(e) => void handleAddBlockedRange(e)}
                    className="grid gap-3 rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-warm-white)]/60 p-3.5 sm:grid-cols-4"
                  >
                    <Input
                      label="Start Date & Time *"
                      type="datetime-local"
                      disabled={!canManageAvailability}
                      value={blockStartInput}
                      onChange={(e) => setBlockStartInput(e.target.value)}
                      required
                    />
                    <Input
                      label="End Date & Time *"
                      type="datetime-local"
                      disabled={!canManageAvailability}
                      value={blockEndInput}
                      onChange={(e) => setBlockEndInput(e.target.value)}
                      required
                    />
                    <Input
                      label="Reason"
                      placeholder="e.g. Gate resurfacing"
                      disabled={!canManageAvailability}
                      value={blockReasonInput}
                      onChange={(e) => setBlockReasonInput(e.target.value)}
                    />
                    <div className="flex items-end">
                      <Button
                        type="submit"
                        variant="primary"
                        size="sm"
                        leftIcon={<Plus className="h-3.5 w-3.5" />}
                        disabled={!canManageAvailability}
                        isLoading={isAddingBlock}
                        className="w-full"
                      >
                        Block Dates
                      </Button>
                    </div>
                  </form>

                  {blockedDates.length === 0 ? (
                    <p className="text-xs text-[var(--spotza-text-secondary)]">
                      No upcoming blocked periods scheduled for this facility.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {blockedDates.map((bd) => (
                        <div
                          key={bd.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--spotza-border-subtle)] px-3.5 py-2.5 text-xs"
                        >
                          <div>
                            <p className="font-bold text-[var(--spotza-deep-forest)]">
                              {new Date(bd.start_datetime).toLocaleString()} →{' '}
                              {new Date(bd.end_datetime).toLocaleString()}
                            </p>
                            {bd.reason && (
                              <p className="text-[var(--spotza-text-secondary)]">
                                {bd.reason}
                              </p>
                            )}
                          </div>
                          {canManageAvailability && (
                            <Button
                              variant="outline"
                              size="sm"
                              leftIcon={<Trash2 className="h-3.5 w-3.5 text-rose-600" />}
                              onClick={() => setConfirmDeleteBlock(bd)}
                            >
                              Remove
                            </Button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </Card>
            </div>
          )}
        </>
      )}

      <Modal
        isOpen={Boolean(confirmDeleteBlock)}
        onClose={() => setConfirmDeleteBlock(null)}
        title="Remove Blocked Date Range?"
        description="Drivers will be able to reserve bays during this interval again if weekday operating hours are open."
        footer={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setConfirmDeleteBlock(null)}
            >
              Keep Blocked
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => void handleDeleteBlockedRange()}
            >
              Confirm Removal
            </Button>
          </>
        }
      >
        <div className="flex items-start gap-2.5 text-xs text-[var(--spotza-text-secondary)]">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <p>
            Removing block:{' '}
            {confirmDeleteBlock
              ? `${new Date(confirmDeleteBlock.start_datetime).toLocaleString()} to ${new Date(confirmDeleteBlock.end_datetime).toLocaleString()}`
              : ''}
          </p>
        </div>
      </Modal>
    </Container>
  );
}
