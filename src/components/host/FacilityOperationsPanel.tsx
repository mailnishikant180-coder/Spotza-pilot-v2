import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  KeyRound,
  ShieldAlert,
} from 'lucide-react';
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Modal,
  Select,
} from '@/src/components';
import {
  computeDisplayExitAmounts,
  ExitSettlementSummaryBlock,
} from '@/src/components/shared/ExitSettlementSummaryBlock';
import { formatCurrency as formatCurrencyStrict } from '@/src/pages/driver/utils/parkingFilters';
import {
  buildOccupancySummary,
  gateOperationsService,
  getSupabaseClient,
  recordCashLedgerAdjustmentViaServer,
  recordExitCashSettlementViaServer,
  verifyGateOtpViaServer,
  type AuthorizedFacilityBundle,
  type BookingRecord,
  type GateActionType,
  type ManualBypassReasonCategory,
} from '@/src/services';
import type { ManualBypassAuditRow } from '@/src/types/database';

const formatCurrency = (amount: number, currency?: string): string =>
  formatCurrencyStrict(amount, currency === 'USD' ? 'USD' : 'INR');

const BYPASS_REASON_OPTIONS: ReadonlyArray<{
  value: ManualBypassReasonCategory;
  label: string;
}> = [
  { value: 'otp_not_received', label: 'OTP Not Received by Driver' },
  { value: 'phone_unavailable', label: 'Driver Phone Switched Off / Unavailable' },
  { value: 'network_failure', label: 'Gate Cellular / Wi-Fi Outage' },
  { value: 'service_failure', label: 'OTP Gateway Delay' },
  { value: 'device_malfunction', label: 'Gate Scanner / Device Malfunction' },
  { value: 'other', label: 'Other (Written Explanation Required)' },
];

export interface FacilityOperationsPanelProps {
  bundles: readonly AuthorizedFacilityBundle[];
  bookings: readonly BookingRecord[];
  onBookingUpdated: () => Promise<void> | void;
  canManageBooking?: (listingId: string) => boolean;
}

export function FacilityOperationsPanel({
  bundles,
  bookings,
  onBookingUpdated,
  canManageBooking = () => true,
}: FacilityOperationsPanelProps) {
  const [otpInputs, setOtpInputs] = useState<Record<string, string>>({});
  const [busyBookingId, setBusyBookingId] = useState<string | null>(null);
  const [opFeedback, setOpFeedback] = useState<{
    variant: 'success' | 'error' | 'info';
    message: string;
  } | null>(null);

  const [bypassBooking, setBypassBooking] = useState<BookingRecord | null>(null);
  const [bypassVehicleReg, setBypassVehicleReg] = useState('');
  const [bypassCouponRef, setBypassCouponRef] = useState('');
  const [bypassReason, setBypassReason] =
    useState<ManualBypassReasonCategory>('otp_not_received');
  const [bypassNotes, setBypassNotes] = useState('');
  const [isSubmittingBypass, setIsSubmittingBypass] = useState(false);

  const [bypassAudits, setBypassAudits] = useState<
    readonly ManualBypassAuditRow[]
  >([]);

  const [cashBooking, setCashBooking] = useState<BookingRecord | null>(null);
  const [cashReceivedInput, setCashReceivedInput] = useState('');
  const [cashNotesInput, setCashNotesInput] = useState('');
  const [isSubmittingCash, setIsSubmittingCash] = useState(false);

  const [adjustBooking, setAdjustBooking] = useState<BookingRecord | null>(null);
  const [adjustType, setAdjustType] = useState<'correction' | 'partial_refund' | 'refund' | 'dispute'>('correction');
  const [adjustAmountInput, setAdjustAmountInput] = useState('');
  const [adjustReasonInput, setAdjustReasonInput] = useState('');
  const [isSubmittingAdjust, setIsSubmittingAdjust] = useState(false);

  const listingIds = useMemo(() => bundles.map((b) => b.listing.id), [bundles]);
  const titleByListingId = useMemo(() => {
    const map = new Map<string, string>();
    for (const b of bundles) map.set(b.listing.id, b.listing.title);
    return map;
  }, [bundles]);

  const totalCapacity = useMemo(
    () => bundles.reduce((sum, b) => sum + b.listing.total_capacity, 0),
    [bundles]
  );

  const occupancy = useMemo(
    () =>
      buildOccupancySummary({
        totalCapacity: Math.max(1, totalCapacity),
        bookings,
      }),
    [bookings, totalCapacity]
  );

  const loadAudits = useCallback(async () => {
    if (listingIds.length === 0) {
      setBypassAudits([]);
      return;
    }
    const res = await gateOperationsService.listManualBypassAudits(listingIds);
    if (res.ok) {
      setBypassAudits(res.data);
    }
  }, [listingIds]);

  useEffect(() => {
    void loadAudits();
  }, [loadAudits]);

  const handleVerifyOtp = async (
    booking: BookingRecord,
    actionType: GateActionType
  ) => {
    const code = (otpInputs[booking.id] ?? '').trim();
    setBusyBookingId(booking.id);
    setOpFeedback(null);

    const supabase = getSupabaseClient();
    const accessToken = supabase
      ? (await supabase.auth.getSession()).data.session?.access_token ?? ''
      : '';

    if (!accessToken) {
      setBusyBookingId(null);
      setOpFeedback({
        variant: 'error',
        message: 'Active authenticated session required to verify gate OTP.',
      });
      return;
    }

    // Official Driver-to-Operator workflow: operator submits driver-shared OTP to /api/gate/otp/verify.
    const res = await verifyGateOtpViaServer({
      bookingId: booking.id,
      facilityId: booking.listingId,
      actionType,
      otp: code,
      accessToken,
    });

    setBusyBookingId(null);

    if (!res.ok) {
      setOpFeedback({ variant: 'error', message: res.error.message });
      return;
    }

    const extraInfo =
      actionType === 'exit' && res.data.extraTimeCharge > 0
        ? ` Overtime: ${res.data.chargeableOvertimeMinutes} min (${formatCurrency(
            res.data.extraTimeCharge,
            booking.currency
          )} at 1.10x post-grace).`
        : '';

    setOpFeedback({
      variant: 'success',
      message: `${
        actionType === 'entry' ? 'Entry verified (Active inside facility)' : 'Exit verified (Session completed)'
      } for ${booking.bookingReference}.${extraInfo}`,
    });
    setOtpInputs((prev) => ({ ...prev, [booking.id]: '' }));
    await onBookingUpdated();
  };

  const openCashSettlementModal = (booking: BookingRecord) => {
    // Never mark cash as received on open; operator must explicitly enter & confirm amount.
    setCashBooking(booking);
    setCashReceivedInput('');
    setCashNotesInput('');
  };

  const handleSubmitCashSettlement = async () => {
    if (!cashBooking) return;
    const numericAmount = Number(cashReceivedInput);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      setOpFeedback({
        variant: 'error',
        message: 'Enter the exact positive cash amount received from the driver.',
      });
      return;
    }

    const supabase = getSupabaseClient();
    const accessToken = supabase
      ? (await supabase.auth.getSession()).data.session?.access_token ?? ''
      : '';
    if (!accessToken) {
      setOpFeedback({
        variant: 'error',
        message: 'Active authenticated operator session required to record cash settlement.',
      });
      return;
    }

    setIsSubmittingCash(true);
    setOpFeedback(null);
    const res = await recordExitCashSettlementViaServer({
      bookingId: cashBooking.id,
      receivedAmount: numericAmount,
      notes: cashNotesInput,
      accessToken,
    });
    setIsSubmittingCash(false);

    if (!res.ok) {
      setOpFeedback({ variant: 'error', message: res.error.message });
      return;
    }

    setCashBooking(null);
    setOpFeedback({
      variant: 'success',
      message: `Cash settlement confirmed (${formatCurrency(
        res.data.collectedAmount,
        cashBooking.currency
      )}) · Ref ${res.data.transactionReference} · Status ${res.data.exitSettlementStatus}.`,
    });
    await onBookingUpdated();
  };

  const openAdjustModal = (booking: BookingRecord) => {
    setAdjustBooking(booking);
    setAdjustType('correction');
    setAdjustAmountInput('');
    setAdjustReasonInput('');
  };

  const handleSubmitCashAdjustment = async () => {
    if (!adjustBooking) return;
    const numericAmount = Number(adjustAmountInput);
    const supabase = getSupabaseClient();
    const accessToken = supabase
      ? (await supabase.auth.getSession()).data.session?.access_token ?? ''
      : '';
    if (!accessToken) {
      setOpFeedback({
        variant: 'error',
        message: 'Active authenticated owner session required to record cash adjustments.',
      });
      return;
    }
    setIsSubmittingAdjust(true);
    const res = await recordCashLedgerAdjustmentViaServer({
      bookingId: adjustBooking.id,
      adjustmentType: adjustType,
      adjustedAmount: numericAmount,
      reason: adjustReasonInput,
      accessToken,
    });
    setIsSubmittingAdjust(false);
    if (!res.ok) {
      setOpFeedback({ variant: 'error', message: res.error.message });
      return;
    }
    setAdjustBooking(null);
    setOpFeedback({
      variant: 'info',
      message: `Auditable cash adjustment recorded (${res.data.transactionReference}).`,
    });
    await onBookingUpdated();
  };

  const openBypassModal = (booking: BookingRecord) => {
    setBypassBooking(booking);
    setBypassCouponRef(booking.bookingReference);
    setBypassVehicleReg('');
    setBypassReason('otp_not_received');
    setBypassNotes('');
  };

  const handleSubmitBypass = async () => {
    if (!bypassBooking) return;
    const actionType: GateActionType =
      bypassBooking.bookingStatus === 'active' ? 'exit' : 'entry';

    setIsSubmittingBypass(true);
    setOpFeedback(null);

    const res = await gateOperationsService.performManualGateBypass({
      bookingId: bypassBooking.id,
      actionType,
      vehicleRegistration: bypassVehicleReg,
      couponReference: bypassCouponRef,
      reasonCategory: bypassReason,
      writtenExplanation: bypassNotes,
    });

    setIsSubmittingBypass(false);

    if (!res.ok) {
      setOpFeedback({ variant: 'error', message: res.error.message });
      return;
    }

    setBypassBooking(null);
    setOpFeedback({
      variant: 'info',
      message: `Audited manual ${actionType} bypass recorded (${res.data.auditId.slice(
        0,
        8
      )}). Flagged for partner & admin audit review.`,
    });
    await Promise.all([onBookingUpdated(), loadAudits()]);
  };

  const handleResolveAudit = async (auditId: string) => {
    const res = await gateOperationsService.reviewManualBypassAudit({
      auditId,
      investigationStatus: 'resolved',
      investigationNotes: 'Reviewed and cleared by facility operator.',
    });
    if (res.ok) {
      await loadAudits();
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-4">
        <Card padding="md">
          <p className="text-xs font-semibold text-[var(--spotza-text-secondary)]">
            Active Inside Facility
          </p>
          <p className="mt-1 text-xl font-extrabold tabular-nums text-[var(--spotza-deep-forest)]">
            {occupancy.activeInsideCount} / {occupancy.totalCapacity}
          </p>
        </Card>
        <Card padding="md">
          <p className="text-xs font-semibold text-[var(--spotza-text-secondary)]">
            Confirmed Arrivals
          </p>
          <p className="mt-1 text-xl font-extrabold tabular-nums text-[var(--spotza-deep-forest)]">
            {occupancy.confirmedUpcomingCount}
          </p>
        </Card>
        <Card padding="md">
          <p className="text-xs font-semibold text-[var(--spotza-text-secondary)]">
            Available Bays Now
          </p>
          <p className="mt-1 text-xl font-extrabold tabular-nums text-[var(--spotza-emerald)]">
            {occupancy.availableNow} ({occupancy.occupancyPercent}% full)
          </p>
        </Card>
        <Card padding="md">
          <p className="text-xs font-semibold text-[var(--spotza-text-secondary)]">
            Flagged Bypass Audits
          </p>
          <p className="mt-1 text-xl font-extrabold tabular-nums text-amber-700">
            {bypassAudits.filter((a) => a.investigation_status === 'pending').length}
          </p>
        </Card>
      </div>

      {opFeedback && (
        <Alert
          variant={opFeedback.variant}
          title={
            opFeedback.variant === 'error'
              ? 'Gate Verification Notice'
              : 'Gate Operations Updated'
          }
        >
          {opFeedback.message}
        </Alert>
      )}

      {bookings.length === 0 ? (
        <EmptyState
          title="No bookings match the selected facility scope"
          description="Driver reservations will appear here for 4-digit gate OTP entry/exit verification and cash collection."
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {bookings.map((booking) => {
            const allowManage = canManageBooking(booking.listingId);
            const canVerifyEntry =
              allowManage && booking.bookingStatus === 'confirmed';
            const canVerifyExit =
              allowManage && booking.bookingStatus === 'active';
            const displayAmounts = computeDisplayExitAmounts(booking);
            const needsCashCollection =
              allowManage &&
              (booking.cashPaymentStatus === 'cash_due' ||
                booking.paymentStatus === 'cash_pending' ||
                (Boolean(booking.exitVerifiedAt) && displayAmounts.amountDue > 0));
            const canRecordCashAdjustment =
              allowManage && booking.cashPaymentStatus === 'paid_cash';
            const isBusy = busyBookingId === booking.id;

            return (
              <Card
                key={booking.id}
                header={
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="font-mono text-xs text-[var(--spotza-text-secondary)]">
                        {booking.bookingReference}
                      </p>
                      <h3 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                        {titleByListingId.get(booking.listingId) ?? 'Facility'}
                      </h3>
                    </div>
                    <Badge
                      variant={
                        booking.bookingStatus === 'confirmed' ||
                        booking.bookingStatus === 'active' ||
                        booking.bookingStatus === 'completed'
                          ? 'success'
                          : booking.bookingStatus === 'cancelled' ||
                              booking.bookingStatus === 'expired'
                            ? 'error'
                            : 'warning'
                      }
                    >
                      {booking.bookingStatus}
                    </Badge>
                  </div>
                }
              >
                <div className="space-y-3 text-xs text-[var(--spotza-text-secondary)]">
                  <p>
                    {new Date(booking.startDatetime).toLocaleString()} –{' '}
                    {new Date(booking.endDatetime).toLocaleString()}
                  </p>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      Vehicle: <strong>{booking.vehicleCategory}</strong> · Payment:{' '}
                      <strong className="text-[var(--spotza-deep-forest)]">
                        {booking.paymentStatus}
                      </strong>
                    </span>
                    <span className="text-sm font-extrabold tabular-nums text-[var(--spotza-deep-forest)]">
                      {formatCurrency(
                        booking.totalAmount + (booking.extraTimeCharge ?? 0),
                        booking.currency
                      )}
                    </span>
                  </div>

                  {(booking.extraTimeCharge ?? 0) > 0 && (
                    <p className="font-semibold text-amber-700">
                      Overtime ({booking.chargeableOvertimeMinutes}m post-grace at 1.10x):{' '}
                      {formatCurrency(booking.extraTimeCharge ?? 0, booking.currency)}
                    </p>
                  )}

                  {(canVerifyEntry || canVerifyExit) && (
                    <div className="space-y-2 rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-warm-white)] p-3">
                      <div className="flex flex-wrap items-end gap-2">
                        <div className="min-w-[140px] flex-1">
                          <Input
                            label={
                              canVerifyEntry
                                ? '4-Digit Entry OTP (shared by driver)'
                                : '4-Digit Exit OTP (shared by driver)'
                            }
                            placeholder="1234"
                            maxLength={4}
                            value={otpInputs[booking.id] ?? ''}
                            onChange={(e) =>
                              setOtpInputs((prev) => ({
                                ...prev,
                                [booking.id]: e.target.value.replace(/\D/g, '').slice(0, 4),
                              }))
                            }
                          />
                        </div>
                        <Button
                          variant="primary"
                          size="sm"
                          isLoading={isBusy}
                          leftIcon={<KeyRound className="h-3.5 w-3.5" />}
                          onClick={() =>
                            void handleVerifyOtp(
                              booking,
                              canVerifyEntry ? 'entry' : 'exit'
                            )
                          }
                        >
                          {canVerifyEntry ? 'Verify Entry' : 'Verify Exit'}
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          leftIcon={<ShieldAlert className="h-3.5 w-3.5" />}
                          onClick={() => openBypassModal(booking)}
                        >
                          Manual Bypass
                        </Button>
                      </div>
                      {booking.otpLockedUntil &&
                        Date.parse(booking.otpLockedUntil) > Date.now() && (
                          <p className="font-semibold text-red-700">
                            OTP verification locked after 5 failed attempts. Use audited
                            Manual Bypass if driver identity is verified.
                          </p>
                        )}
                    </div>
                  )}

                  {(booking.exitVerifiedAt ||
                    (booking.exitSettlementStatus && booking.exitSettlementStatus !== 'not_started') ||
                    (booking.extraTimeCharge ?? 0) > 0) && (
                    <ExitSettlementSummaryBlock booking={booking} compact />
                  )}

                  {needsCashCollection && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2">
                      <span className="font-semibold text-amber-900">
                        Balance Due: {formatCurrency(displayAmounts.amountDue, booking.currency)}
                      </span>
                      <Button
                        variant="outline"
                        size="sm"
                        isLoading={isBusy}
                        leftIcon={<Banknote className="h-3.5 w-3.5" />}
                        onClick={() => openCashSettlementModal(booking)}
                      >
                        Record Cash Received
                      </Button>
                    </div>
                  )}

                  {canRecordCashAdjustment && (
                    <div className="flex justify-end">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => openAdjustModal(booking)}
                      >
                        Cash Adjustment / Refund
                      </Button>
                    </div>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {bypassAudits.length > 0 && (
        <Card
          header={
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-amber-600" />
                <h3 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                  Manual Gate Bypass Audit Trail
                </h3>
              </div>
              <Badge variant="warning" showIcon={false}>
                Partner &amp; Admin Flagged
              </Badge>
            </div>
          }
        >
          <div className="space-y-2.5 text-xs">
            {bypassAudits.map((audit) => (
              <div
                key={audit.audit_id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-warm-white)] p-3"
              >
                <div>
                  <p className="font-bold text-[var(--spotza-deep-forest)]">
                    {audit.coupon_reference} · {audit.vehicle_registration} ({audit.action_type.toUpperCase()})
                  </p>
                  <p className="text-[var(--spotza-text-secondary)]">
                    Reason: {audit.reason_category.replace(/_/g, ' ')} · Verification:{' '}
                    {audit.automated_verification_result}
                    {audit.written_explanation ? ` · "${audit.written_explanation}"` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge
                    variant={
                      audit.investigation_status === 'resolved'
                        ? 'success'
                        : 'warning'
                    }
                    showIcon={false}
                  >
                    {audit.investigation_status}
                  </Badge>
                  {audit.investigation_status === 'pending' && (
                    <Button
                      variant="outline"
                      size="sm"
                      leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
                      onClick={() => void handleResolveAudit(audit.audit_id)}
                    >
                      Mark Resolved
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      <Modal
        isOpen={Boolean(bypassBooking)}
        onClose={() => setBypassBooking(null)}
        title="Audited Staff Manual Gate Bypass"
        description={
          bypassBooking
            ? `Manual ${
                bypassBooking.bookingStatus === 'active' ? 'Exit' : 'Entry'
              } override for ${bypassBooking.bookingReference}. Automatically flags Business Partner & Central Admin.`
            : undefined
        }
        footer={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setBypassBooking(null)}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              isLoading={isSubmittingBypass}
              onClick={() => void handleSubmitBypass()}
            >
              Record Audited Bypass
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Input
            label="Booking Coupon / Reference *"
            value={bypassCouponRef}
            onChange={(e) => setBypassCouponRef(e.target.value)}
          />
          <Input
            label="Observed Vehicle Registration Plate *"
            placeholder="e.g. DL3CAF4812"
            value={bypassVehicleReg}
            onChange={(e) => setBypassVehicleReg(e.target.value)}
          />
          <Select
            label="Bypass Reason Category *"
            options={[...BYPASS_REASON_OPTIONS]}
            value={bypassReason}
            onChange={(e) =>
              setBypassReason(e.target.value as ManualBypassReasonCategory)
            }
          />
          <Input
            label={
              bypassReason === 'other'
                ? 'Written Explanation (Mandatory) *'
                : 'Operator Notes (Optional)'
            }
            placeholder="Describe gate condition or verification evidence"
            value={bypassNotes}
            onChange={(e) => setBypassNotes(e.target.value)}
          />
        </div>
      </Modal>

      <Modal
        isOpen={Boolean(cashBooking)}
        onClose={() => setCashBooking(null)}
        title="Record Cash Payment Received"
        description={
          cashBooking
            ? `Enter the exact cash amount handed over by the driver for ${cashBooking.bookingReference}. Opening this dialog never records payment automatically.`
            : undefined
        }
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setCashBooking(null)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              isLoading={isSubmittingCash}
              onClick={() => void handleSubmitCashSettlement()}
            >
              Confirm Cash Settlement
            </Button>
          </>
        }
      >
        {cashBooking && (
          <div className="space-y-3">
            <ExitSettlementSummaryBlock booking={cashBooking} compact />
            <Input
              label={`Exact Cash Amount Received (${cashBooking.currency}) *`}
              type="number"
              step="0.01"
              min="0.01"
              placeholder={String(computeDisplayExitAmounts(cashBooking).amountDue.toFixed(2))}
              value={cashReceivedInput}
              onChange={(e) => setCashReceivedInput(e.target.value)}
            />
            <Input
              label="Operator Cash Receipt Notes (Optional)"
              placeholder="e.g. Verified currency note count at gate 2"
              value={cashNotesInput}
              onChange={(e) => setCashNotesInput(e.target.value)}
            />
          </div>
        )}
      </Modal>

      <Modal
        isOpen={Boolean(adjustBooking)}
        onClose={() => setAdjustBooking(null)}
        title="Auditable Cash Adjustment / Refund"
        description={
          adjustBooking
            ? `Facility owner ledger adjustment for ${adjustBooking.bookingReference}. All changes are permanently logged.`
            : undefined
        }
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setAdjustBooking(null)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              isLoading={isSubmittingAdjust}
              onClick={() => void handleSubmitCashAdjustment()}
            >
              Record Adjustment
            </Button>
          </>
        }
      >
        {adjustBooking && (
          <div className="space-y-3">
            <Select
              label="Adjustment Type *"
              options={[
                { value: 'correction', label: 'Ledger Correction' },
                { value: 'partial_refund', label: 'Partial Cash Refund' },
                { value: 'refund', label: 'Full Cash Refund' },
                { value: 'dispute', label: 'Flag Disputed Collection' },
              ]}
              value={adjustType}
              onChange={(e) =>
                setAdjustType(
                  e.target.value as 'correction' | 'partial_refund' | 'refund' | 'dispute'
                )
              }
            />
            <Input
              label={`Amount (${adjustBooking.currency}) *`}
              type="number"
              step="0.01"
              min="0"
              value={adjustAmountInput}
              onChange={(e) => setAdjustAmountInput(e.target.value)}
            />
            <Input
              label="Written Audit Reason (min 5 chars) *"
              placeholder="Explain the correction or refund justification"
              value={adjustReasonInput}
              onChange={(e) => setAdjustReasonInput(e.target.value)}
            />
          </div>
        )}
      </Modal>
    </div>
  );
}
