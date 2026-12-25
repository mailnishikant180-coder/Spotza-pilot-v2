import type {
  BookingFinancialBreakdownRow,
  ManualBypassAuditRow,
  RefundRequestRow,
} from '../../types/database';
import {
  createValidationError,
  failResult,
  mapSupabaseError,
  okResult,
  resolveConfiguredClient,
  type ServiceResult,
} from '../supabase/serviceUtils';

export type GateActionType = 'entry' | 'exit';

export type ManualBypassReasonCategory =
  | 'phone_unavailable'
  | 'otp_not_received'
  | 'network_failure'
  | 'service_failure'
  | 'device_malfunction'
  | 'other';

export interface OvertimeCalculationResult {
  totalOverstayMinutes: number;
  gracePeriodMinutes: number;
  chargeableOvertimeMinutes: number;
  hourlyBaseRate: number;
  overtimeMultiplier: number;
  extraTimeCharge: number;
}

export interface ConfirmPayAtFacilityResult {
  bookingStatus: string;
  paymentStatus: string;
  cashPaymentStatus: string;
  entryOtp: string | null;
  exitOtp: string | null;
}

export interface VerifyGateOtpResult {
  bookingReference?: string;
  actionType?: GateActionType;
  bookingStatus: string;
  chargeableOvertimeMinutes: number;
  extraTimeCharge: number;
  verifiedAt: string;
}

export interface ManualGateBypassResult {
  auditId: string;
  automatedVerificationResult: 'verified' | 'rejected' | 'requires_review';
  bookingStatus: string;
  extraTimeCharge: number;
}

export interface FacilityOccupancySummary {
  totalCapacity: number;
  confirmedUpcomingCount: number;
  activeInsideCount: number;
  completedCount: number;
  availableNow: number;
  occupancyPercent: number;
}

export interface PrintableReceiptData {
  receiptNumber: string;
  bookingReference: string;
  facilityTitle: string;
  vehicleCategory: string;
  startDatetime: string;
  endDatetime: string;
  bookingStatus: string;
  paymentStatus: string;
  paymentMethod: string;
  baseAmount: number;
  evChargingAmount: number;
  serviceFeeAmount: number;
  taxAmount: number;
  extraTimeCharge: number;
  grandTotalAmount: number;
  currency: string;
  issuedAtIso: string;
}

export const OVERTIME_GRACE_PERIOD_MINUTES = 10;
export const OVERTIME_RATE_MULTIPLIER = 1.1;

export function validate4DigitOtpFormat(otp: string): boolean {
  return /^\d{4}$/.test(otp.trim());
}

/**
 * Computes overtime charges using SPOTZA's 10-minute grace period and 1.10x hourly overtime multiplier.
 */
export function calculateOvertimeBilling(params: {
  scheduledEndIso: string;
  actualExitIso: string;
  hourlyBaseRate: number;
}): OvertimeCalculationResult {
  const scheduledEndMs = Date.parse(params.scheduledEndIso);
  const actualExitMs = Date.parse(params.actualExitIso);
  const safeRate = Math.max(0, Number(params.hourlyBaseRate) || 0);

  if (!Number.isFinite(scheduledEndMs) || !Number.isFinite(actualExitMs)) {
    return {
      totalOverstayMinutes: 0,
      gracePeriodMinutes: OVERTIME_GRACE_PERIOD_MINUTES,
      chargeableOvertimeMinutes: 0,
      hourlyBaseRate: safeRate,
      overtimeMultiplier: OVERTIME_RATE_MULTIPLIER,
      extraTimeCharge: 0,
    };
  }

  const totalOverstayMinutes = Math.max(
    0,
    Math.floor((actualExitMs - scheduledEndMs) / 60_000)
  );
  const chargeableOvertimeMinutes =
    totalOverstayMinutes > OVERTIME_GRACE_PERIOD_MINUTES
      ? totalOverstayMinutes - OVERTIME_GRACE_PERIOD_MINUTES
      : 0;

  const rawCharge =
    chargeableOvertimeMinutes > 0
      ? ((safeRate * OVERTIME_RATE_MULTIPLIER) * chargeableOvertimeMinutes) / 60
      : 0;

  return {
    totalOverstayMinutes,
    gracePeriodMinutes: OVERTIME_GRACE_PERIOD_MINUTES,
    chargeableOvertimeMinutes,
    hourlyBaseRate: safeRate,
    overtimeMultiplier: OVERTIME_RATE_MULTIPLIER,
    extraTimeCharge: Math.round((rawCharge + Number.EPSILON) * 100) / 100,
  };
}

export function buildOccupancySummary(params: {
  totalCapacity: number;
  bookings: readonly { bookingStatus: string }[];
}): FacilityOccupancySummary {
  const cap = Math.max(1, Math.floor(params.totalCapacity || 1));
  let confirmedUpcomingCount = 0;
  let activeInsideCount = 0;
  let completedCount = 0;

  for (const b of params.bookings) {
    if (b.bookingStatus === 'confirmed') confirmedUpcomingCount += 1;
    else if (b.bookingStatus === 'active') activeInsideCount += 1;
    else if (b.bookingStatus === 'completed') completedCount += 1;
  }

  const occupied = Math.min(cap, activeInsideCount);
  const availableNow = Math.max(0, cap - occupied);
  const occupancyPercent = Math.min(100, Math.round((occupied / cap) * 100));

  return {
    totalCapacity: cap,
    confirmedUpcomingCount,
    activeInsideCount,
    completedCount,
    availableNow,
    occupancyPercent,
  };
}

export function buildPrintableReceipt(params: {
  bookingReference: string;
  facilityTitle: string;
  vehicleCategory: string;
  startDatetime: string;
  endDatetime: string;
  bookingStatus: string;
  paymentStatus: string;
  paymentMethod?: string;
  baseAmount: number;
  evChargingAmount?: number;
  serviceFeeAmount: number;
  taxAmount: number;
  totalAmount: number;
  extraTimeCharge?: number;
  currency?: string;
}): PrintableReceiptData {
  const extraTimeCharge = Math.round(((params.extraTimeCharge ?? 0) + Number.EPSILON) * 100) / 100;
  const grandTotalAmount =
    Math.round((params.totalAmount + extraTimeCharge + Number.EPSILON) * 100) / 100;

  return {
    receiptNumber: `RCPT-${params.bookingReference}`,
    bookingReference: params.bookingReference,
    facilityTitle: params.facilityTitle,
    vehicleCategory: params.vehicleCategory,
    startDatetime: params.startDatetime,
    endDatetime: params.endDatetime,
    bookingStatus: params.bookingStatus,
    paymentStatus: params.paymentStatus,
    paymentMethod: params.paymentMethod || 'online',
    baseAmount: params.baseAmount,
    evChargingAmount: params.evChargingAmount ?? 0,
    serviceFeeAmount: params.serviceFeeAmount,
    taxAmount: params.taxAmount,
    extraTimeCharge,
    grandTotalAmount,
    currency: (params.currency || 'INR').toUpperCase(),
    issuedAtIso: new Date().toISOString(),
  };
}

export interface GateOperationsPort {
  confirmPayAtFacility(bookingId: string): Promise<ServiceResult<ConfirmPayAtFacilityResult>>;
  verifyGateOtp(params: {
    bookingId: string;
    actionType: GateActionType;
    otp: string;
  }): Promise<ServiceResult<VerifyGateOtpResult>>;
  performManualGateBypass(params: {
    bookingId: string;
    actionType: GateActionType;
    vehicleRegistration: string;
    couponReference: string;
    reasonCategory: ManualBypassReasonCategory;
    writtenExplanation?: string;
  }): Promise<ServiceResult<ManualGateBypassResult>>;
  markCashPaymentCollected(
    bookingId: string
  ): Promise<ServiceResult<{ paymentStatus: string; cashPaymentStatus: string }>>;
  listManualBypassAudits(
    facilityIds?: readonly string[]
  ): Promise<ServiceResult<readonly ManualBypassAuditRow[]>>;
  reviewManualBypassAudit(params: {
    auditId: string;
    investigationStatus: 'investigated' | 'resolved';
    investigationNotes?: string;
  }): Promise<ServiceResult<ManualBypassAuditRow>>;
  requestBookingRefund(params: {
    bookingId: string;
    requestedAmount: number;
    cancellationReason: string;
  }): Promise<ServiceResult<RefundRequestRow>>;
  fetchBookingFinancialBreakdown(
    bookingId: string
  ): Promise<ServiceResult<BookingFinancialBreakdownRow | null>>;
}

export class SupabaseGateOperationsAdapter implements GateOperationsPort {
  async confirmPayAtFacility(
    bookingId: string
  ): Promise<ServiceResult<ConfirmPayAtFacilityResult>> {
    if (!bookingId.trim()) {
      return createValidationError('Booking ID is required.');
    }
    const resolved = resolveConfiguredClient<ConfirmPayAtFacilityResult>();
    if (!resolved.ready) return resolved.failure;

    const { data, error } = await resolved.client.rpc('confirm_pay_at_facility', {
      p_booking_id: bookingId,
    });

    if (error) {
      return mapSupabaseError(error, 'Failed to confirm pay-at-facility booking.');
    }

    const row = (data ?? [])[0];
    if (!row || !row.ok) {
      return failResult(
        row?.error_code === 'FORBIDDEN' ? 'PERMISSION_DENIED' : 'CONFLICT',
        row?.error_message || 'Unable to confirm pay-at-facility booking.',
        'supabase',
        row?.error_code ?? undefined
      );
    }

    return okResult({
      bookingStatus: row.booking_status ?? 'confirmed',
      paymentStatus: row.payment_status ?? 'cash_pending',
      cashPaymentStatus: row.cash_payment_status ?? 'cash_due',
      // Migrations 0021+ scrub plaintext OTPs in SQL; driver retrieves CSPRNG OTPs via /api/gate/otp/issue
      entryOtp: row.entry_otp ?? null,
      exitOtp: row.exit_otp ?? null,
    });
  }

  async verifyGateOtp(params: {
    bookingId: string;
    actionType: GateActionType;
    otp: string;
  }): Promise<ServiceResult<VerifyGateOtpResult>> {
    if (!params.bookingId.trim()) {
      return createValidationError('Booking ID is required.');
    }
    if (!validate4DigitOtpFormat(params.otp)) {
      return createValidationError('Gate OTP must be a 4-digit numeric code.');
    }

    const resolved = resolveConfiguredClient<VerifyGateOtpResult>();
    if (!resolved.ready) return resolved.failure;

    const { data, error } = await resolved.client.rpc('verify_gate_otp', {
      p_booking_id: params.bookingId,
      p_action_type: params.actionType,
      p_otp: params.otp.trim(),
    });

    if (error) {
      return mapSupabaseError(error, 'Gate OTP verification failed.');
    }

    const row = (data ?? [])[0];
    if (!row || !row.ok) {
      return failResult(
        row?.error_code === 'FORBIDDEN'
          ? 'PERMISSION_DENIED'
          : row?.error_code === 'OTP_LOCKED'
            ? 'CONFLICT'
            : 'VALIDATION_ERROR',
        row?.error_message || 'Invalid gate OTP.',
        'supabase',
        row?.error_code ?? undefined
      );
    }

    return okResult({
      bookingStatus:
        row.booking_status ?? (params.actionType === 'entry' ? 'active' : 'completed'),
      chargeableOvertimeMinutes: Number(row.chargeable_overtime_minutes ?? 0),
      extraTimeCharge: Number(row.extra_time_charge ?? 0),
      verifiedAt: row.verified_at ?? new Date().toISOString(),
    });
  }

  async performManualGateBypass(params: {
    bookingId: string;
    actionType: GateActionType;
    vehicleRegistration: string;
    couponReference: string;
    reasonCategory: ManualBypassReasonCategory;
    writtenExplanation?: string;
  }): Promise<ServiceResult<ManualGateBypassResult>> {
    if (!params.bookingId.trim()) {
      return createValidationError('Booking ID is required.');
    }
    if (!params.couponReference.trim() || !params.vehicleRegistration.trim()) {
      return createValidationError(
        'Vehicle registration and booking coupon reference are both required for manual bypass.'
      );
    }
    if (
      params.reasonCategory === 'other' &&
      (params.writtenExplanation?.trim().length ?? 0) < 5
    ) {
      return createValidationError(
        'Written explanation (minimum 5 characters) is mandatory when reason is other.'
      );
    }

    const resolved = resolveConfiguredClient<ManualGateBypassResult>();
    if (!resolved.ready) return resolved.failure;

    const { data, error } = await resolved.client.rpc('perform_manual_gate_bypass', {
      p_booking_id: params.bookingId,
      p_action_type: params.actionType,
      p_vehicle_registration: params.vehicleRegistration.trim(),
      p_coupon_reference: params.couponReference.trim(),
      p_reason_category: params.reasonCategory,
      p_written_explanation: params.writtenExplanation?.trim() || null,
    });

    if (error) {
      return mapSupabaseError(error, 'Manual gate bypass execution failed.');
    }

    const row = (data ?? [])[0];
    if (!row || !row.ok || !row.audit_id) {
      return failResult(
        row?.error_code === 'FORBIDDEN' ? 'PERMISSION_DENIED' : 'VALIDATION_ERROR',
        row?.error_message || 'Manual bypass verification rejected.',
        'supabase',
        row?.error_code ?? undefined
      );
    }

    return okResult({
      auditId: row.audit_id,
      automatedVerificationResult:
        (row.automated_verification_result as ManualGateBypassResult['automatedVerificationResult']) ||
        'verified',
      bookingStatus:
        row.booking_status ?? (params.actionType === 'entry' ? 'active' : 'completed'),
      extraTimeCharge: Number(row.extra_time_charge ?? 0),
    });
  }

  async markCashPaymentCollected(
    bookingId: string
  ): Promise<ServiceResult<{ paymentStatus: string; cashPaymentStatus: string }>> {
    if (!bookingId.trim()) {
      return createValidationError('Booking ID is required.');
    }
    const resolved = resolveConfiguredClient<{
      paymentStatus: string;
      cashPaymentStatus: string;
    }>();
    if (!resolved.ready) return resolved.failure;

    const { data, error } = await resolved.client.rpc('mark_cash_payment_collected', {
      p_booking_id: bookingId,
    });

    if (error) {
      return mapSupabaseError(error, 'Failed to record cash payment collection.');
    }

    const row = (data ?? [])[0];
    if (!row || !row.ok) {
      return failResult(
        row?.error_code === 'FORBIDDEN' ? 'PERMISSION_DENIED' : 'CONFLICT',
        row?.error_message || 'Unable to settle cash ledger.',
        'supabase',
        row?.error_code ?? undefined
      );
    }

    return okResult({
      paymentStatus: row.payment_status ?? 'cash_collected',
      cashPaymentStatus: row.cash_payment_status ?? 'paid_cash',
    });
  }

  async listManualBypassAudits(
    facilityIds?: readonly string[]
  ): Promise<ServiceResult<readonly ManualBypassAuditRow[]>> {
    const resolved = resolveConfiguredClient<readonly ManualBypassAuditRow[]>();
    if (!resolved.ready) return resolved.failure;

    let query = resolved.client
      .from('manual_bypass_audits')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(100);

    if (facilityIds && facilityIds.length > 0) {
      query = query.in('facility_id', [...facilityIds]);
    }

    const { data, error } = await query;
    if (error) {
      return mapSupabaseError(error, 'Failed to fetch manual bypass audit log.');
    }

    return okResult(data ?? []);
  }

  async reviewManualBypassAudit(params: {
    auditId: string;
    investigationStatus: 'investigated' | 'resolved';
    investigationNotes?: string;
  }): Promise<ServiceResult<ManualBypassAuditRow>> {
    const resolved = resolveConfiguredClient<ManualBypassAuditRow>();
    if (!resolved.ready) return resolved.failure;

    const { data, error } = await resolved.client
      .from('manual_bypass_audits')
      .update({
        investigation_status: params.investigationStatus,
        investigation_notes: params.investigationNotes?.trim() || null,
      })
      .eq('audit_id', params.auditId)
      .select('*')
      .single();

    if (error) {
      return mapSupabaseError(error, 'Failed to update bypass investigation status.');
    }

    return okResult(data);
  }

  async requestBookingRefund(params: {
    bookingId: string;
    requestedAmount: number;
    cancellationReason: string;
  }): Promise<ServiceResult<RefundRequestRow>> {
    if (!params.bookingId.trim()) {
      return createValidationError('Booking ID is required.');
    }
    if (params.requestedAmount <= 0) {
      return createValidationError('Refund amount must be positive.');
    }
    if (params.cancellationReason.trim().length < 5) {
      return createValidationError('Please provide a brief reason for your refund request.');
    }

    const resolved = resolveConfiguredClient<RefundRequestRow>();
    if (!resolved.ready) return resolved.failure;

    const {
      data: { user },
      error: authError,
    } = await resolved.client.auth.getUser();

    if (authError || !user) {
      return failResult('AUTHENTICATION_REQUIRED', 'Sign in required.', 'supabase');
    }

    const { data, error } = await resolved.client
      .from('refund_requests')
      .insert({
        booking_id: params.bookingId,
        user_id: user.id,
        requested_amount: Math.round((params.requestedAmount + Number.EPSILON) * 100) / 100,
        cancellation_reason: params.cancellationReason.trim(),
        refund_status: 'refund_requested',
      })
      .select('*')
      .single();

    if (error) {
      return mapSupabaseError(error, 'Failed to submit refund request.');
    }

    return okResult(data);
  }

  async fetchBookingFinancialBreakdown(
    bookingId: string
  ): Promise<ServiceResult<BookingFinancialBreakdownRow | null>> {
    if (!bookingId.trim()) {
      return createValidationError('Booking ID is required.');
    }
    const resolved = resolveConfiguredClient<BookingFinancialBreakdownRow | null>();
    if (!resolved.ready) return resolved.failure;

    const { data, error } = await resolved.client
      .from('booking_financial_breakdowns')
      .select('*')
      .eq('booking_id', bookingId)
      .maybeSingle();

    if (error) {
      return mapSupabaseError(error, 'Failed to fetch booking financial breakdown.');
    }

    return okResult(data ?? null);
  }
}

export const gateOperationsService: GateOperationsPort =
  new SupabaseGateOperationsAdapter();

export async function issueDriverGateOtpsViaServer(params: {
  bookingId: string;
  accessToken: string;
  reissue?: boolean;
}): Promise<
  ServiceResult<{
    bookingId: string;
    entryOtp: string | null;
    exitOtp: string;
    entryExpiresAt: string;
    exitExpiresAt: string;
    qrEntryToken: string | null;
    qrExitToken: string;
  }>
> {
  if (!params.bookingId.trim() || !params.accessToken.trim()) {
    return createValidationError('Booking ID and authenticated session token are required.');
  }
  const endpoint = params.reissue ? '/api/gate/otp/reissue' : '/api/gate/otp/issue';
  try {
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.accessToken}`,
      },
      body: JSON.stringify({ bookingId: params.bookingId }),
    });
    const json = (await resp.json()) as {
      ok: boolean;
      data?: {
        bookingId: string;
        entryOtp: string | null;
        exitOtp: string;
        entryExpiresAt: string;
        exitExpiresAt: string;
        qrEntryToken: string | null;
        qrExitToken: string;
      };
      error?: { code?: string; message?: string };
    };
    if (!resp.ok || !json.ok || !json.data) {
      return failResult(
        resp.status === 403 ? 'PERMISSION_DENIED' : 'CONFLICT',
        json.error?.message || 'Unable to issue gate OTPs.',
        'supabase',
        json.error?.code
      );
    }
    return okResult(json.data);
  } catch {
    return failResult('UNKNOWN_ERROR', 'Unable to reach gate OTP service.', 'supabase');
  }
}

export async function verifyGateOtpViaServer(params: {
  bookingId: string;
  facilityId?: string;
  actionType: GateActionType;
  otp: string;
  accessToken: string;
}): Promise<ServiceResult<VerifyGateOtpResult>> {
  if (!validate4DigitOtpFormat(params.otp)) {
    return createValidationError('Gate OTP must be a 4-digit numeric code.');
  }
  try {
    const resp = await fetch('/api/gate/otp/verify', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.accessToken}`,
      },
      body: JSON.stringify({
        bookingId: params.bookingId,
        actionType: params.actionType,
        otp: params.otp.trim(),
        ...(params.facilityId ? { facilityId: params.facilityId } : {}),
      }),
    });
    const json = (await resp.json().catch(() => null)) as {
      ok: boolean;
      data?: VerifyGateOtpResult;
      error?: { code?: string; message?: string };
    } | null;
    if (!resp.ok || !json || !json.ok || !json.data) {
      return failResult(
        resp.status === 403 ? 'PERMISSION_DENIED' : resp.status === 423 || resp.status === 409 ? 'CONFLICT' : 'VALIDATION_ERROR',
        json?.error?.message || 'Gate OTP verification failed.',
        'supabase',
        json?.error?.code
      );
    }
    return okResult(json.data);
  } catch {
    return failResult('UNKNOWN_ERROR', 'Unable to reach gate verification service.', 'supabase');
  }
}

export interface GateVerificationChallengeSummary {
  challengeId: string;
  bookingId: string;
  facilityId: string;
  actionType: GateActionType;
  status: 'pending' | 'verified' | 'rejected' | 'locked' | 'expired' | 'cancelled';
  failureReason?: string | null;
  chargeableOvertimeMinutes?: number;
  extraTimeCharge?: number;
  expiresAt: string;
  resolvedAt?: string | null;
}

export async function verifyGateQrViaServer(params: {
  token: string;
  actionType: GateActionType;
  facilityId?: string;
  accessToken?: string;
  machineId?: string;
  machineSecret?: string;
}): Promise<
  ServiceResult<{
    bookingId: string;
    facilityId: string;
    purpose: GateActionType;
    bookingStatus: string;
    chargeableOvertimeMinutes: number;
    extraTimeCharge: number;
    verifiedAt: string;
    expiresAt: string;
  }>
> {
  if (!params.token.trim()) {
    return createValidationError('Signed QR token is required.');
  }
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (params.machineId && params.machineSecret) {
    headers['X-Spotza-Machine-Id'] = params.machineId;
    headers['X-Spotza-Machine-Secret'] = params.machineSecret;
  } else if (params.accessToken) {
    headers.Authorization = `Bearer ${params.accessToken}`;
  } else {
    return createValidationError('Authentication token or machine credential is required.');
  }

  try {
    const resp = await fetch('/api/gate/qr/verify', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        token: params.token.trim(),
        actionType: params.actionType,
        ...(params.facilityId ? { facilityId: params.facilityId } : {}),
      }),
    });
    const json = (await resp.json().catch(() => null)) as {
      ok: boolean;
      data?: {
        bookingId: string;
        facilityId: string;
        purpose: GateActionType;
        bookingStatus: string;
        chargeableOvertimeMinutes: number;
        extraTimeCharge: number;
        verifiedAt: string;
        expiresAt: string;
      };
      error?: { code?: string; message?: string };
    } | null;
    if (!resp.ok || !json || !json.ok || !json.data) {
      return failResult(
        resp.status === 403 ? 'PERMISSION_DENIED' : resp.status === 409 ? 'CONFLICT' : 'VALIDATION_ERROR',
        json?.error?.message || 'Signed QR verification failed.',
        'supabase',
        json?.error?.code
      );
    }
    return okResult(json.data);
  } catch {
    return failResult('UNKNOWN_ERROR', 'Unable to reach gate QR verification service.', 'supabase');
  }
}

export async function createGateChallengeViaServer(params: {
  bookingId: string;
  actionType: GateActionType;
  accessToken: string;
}): Promise<ServiceResult<GateVerificationChallengeSummary>> {
  if (!params.bookingId.trim() || !params.accessToken.trim()) {
    return createValidationError('Booking ID and staff session token are required.');
  }
  try {
    const resp = await fetch('/api/gate/challenges', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.accessToken}`,
      },
      body: JSON.stringify({ bookingId: params.bookingId, actionType: params.actionType }),
    });
    const json = (await resp.json().catch(() => null)) as {
      ok: boolean;
      data?: GateVerificationChallengeSummary;
      error?: { code?: string; message?: string };
    } | null;
    if (!resp.ok || !json || !json.ok || !json.data) {
      return failResult(
        resp.status === 403 ? 'PERMISSION_DENIED' : 'CONFLICT',
        json?.error?.message || 'Unable to initiate gate verification challenge.',
        'supabase',
        json?.error?.code
      );
    }
    return okResult(json.data);
  } catch {
    return failResult('UNKNOWN_ERROR', 'Unable to reach gate challenge service.', 'supabase');
  }
}

export async function getGateChallengeStatusViaServer(params: {
  challengeId: string;
  accessToken: string;
}): Promise<ServiceResult<GateVerificationChallengeSummary>> {
  try {
    const resp = await fetch(`/api/gate/challenges/${encodeURIComponent(params.challengeId)}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${params.accessToken}` },
    });
    const json = (await resp.json().catch(() => null)) as {
      ok: boolean;
      data?: GateVerificationChallengeSummary;
      error?: { code?: string; message?: string };
    } | null;
    if (!resp.ok || !json || !json.ok || !json.data) {
      return failResult(
        resp.status === 403 ? 'PERMISSION_DENIED' : 'NOT_FOUND',
        json?.error?.message || 'Unable to load gate challenge status.',
        'supabase',
        json?.error?.code
      );
    }
    return okResult(json.data);
  } catch {
    return failResult('UNKNOWN_ERROR', 'Unable to reach gate challenge service.', 'supabase');
  }
}

export async function submitDriverChallengeOtpViaServer(params: {
  challengeId: string;
  otp: string;
  accessToken: string;
}): Promise<ServiceResult<VerifyGateOtpResult & { challengeId: string; status: 'verified' }>> {
  if (!validate4DigitOtpFormat(params.otp)) {
    return createValidationError('Gate OTP must be a 4-digit numeric code.');
  }
  try {
    const resp = await fetch(`/api/gate/challenges/${encodeURIComponent(params.challengeId)}/verify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.accessToken}`,
      },
      body: JSON.stringify({ otp: params.otp.trim() }),
    });
    const json = (await resp.json().catch(() => null)) as {
      ok: boolean;
      data?: VerifyGateOtpResult & { challengeId: string; status: 'verified' };
      error?: { code?: string; message?: string };
    } | null;
    if (!resp.ok || !json || !json.ok || !json.data) {
      return failResult(
        resp.status === 403 ? 'PERMISSION_DENIED' : resp.status === 423 ? 'CONFLICT' : 'VALIDATION_ERROR',
        json?.error?.message || 'Challenge OTP verification failed.',
        'supabase',
        json?.error?.code
      );
    }
    return okResult(json.data);
  } catch {
    return failResult('UNKNOWN_ERROR', 'Unable to reach gate challenge service.', 'supabase');
  }
}

export interface ExitSettlementSummaryDTO {
  bookingId: string;
  bookingReference: string;
  facilityId: string;
  billingMode: 'prepaid' | 'postpaid';
  exitSettlementStatus:
    | 'not_started'
    | 'EXIT_OTP_VERIFIED'
    | 'EXIT_CHARGE_CALCULATED'
    | 'PAYMENT_PENDING'
    | 'PAYMENT_SUCCESSFUL'
    | 'CASH_SETTLED'
    | 'EXIT_COMPLETED';
  bookingStatus: string;
  paymentMethod: string;
  paymentStatus: string;
  cashPaymentStatus: string;
  currency: string;
  baseAmount: number;
  evChargingAmount: number;
  serviceFeeAmount: number;
  taxAmount: number;
  extraTimeCharge: number;
  chargeableOvertimeMinutes: number;
  finalParkingAmount: number;
  amountAlreadyPaid: number;
  amountDue: number;
  settlementConfirmed: boolean;
  settlementReference: string | null;
  settlementMethod: string | null;
  exitVerifiedAt: string | null;
  exitSettledAt: string | null;
}

export async function fetchExitSettlementViaServer(params: {
  bookingId: string;
  accessToken: string;
}): Promise<
  ServiceResult<{
    summary: ExitSettlementSummaryDTO;
    events: ReadonlyArray<Record<string, unknown>>;
    payments: ReadonlyArray<Record<string, unknown>>;
    cashLedger: Record<string, unknown> | null;
    adjustments: ReadonlyArray<Record<string, unknown>>;
  }>
> {
  try {
    const resp = await fetch(
      `/api/bookings/${encodeURIComponent(params.bookingId)}/exit-settlement`,
      {
        method: 'GET',
        headers: { Authorization: `Bearer ${params.accessToken}` },
      }
    );
    const json = (await resp.json().catch(() => null)) as {
      ok: boolean;
      data?: {
        summary: ExitSettlementSummaryDTO;
        events: ReadonlyArray<Record<string, unknown>>;
        payments: ReadonlyArray<Record<string, unknown>>;
        cashLedger: Record<string, unknown> | null;
        adjustments: ReadonlyArray<Record<string, unknown>>;
      };
      error?: { code?: string; message?: string };
    } | null;
    if (!resp.ok || !json || !json.ok || !json.data) {
      return failResult(
        resp.status === 403 ? 'PERMISSION_DENIED' : 'NOT_FOUND',
        json?.error?.message || 'Unable to load exit settlement.',
        'supabase',
        json?.error?.code
      );
    }
    return okResult(json.data);
  } catch {
    return failResult('UNKNOWN_ERROR', 'Unable to reach exit settlement service.', 'supabase');
  }
}

export async function createExitPaymentOrderViaServer(params: {
  bookingId: string;
  accessToken: string;
  provider?: 'razorpay' | 'stripe' | 'custom_partner';
  idempotencyKey?: string;
}): Promise<
  ServiceResult<{
    paymentId: string;
    orderId: string;
    provider: string;
    amount: number;
    currency: string;
    status: string;
  }>
> {
  try {
    const resp = await fetch(
      `/api/bookings/${encodeURIComponent(params.bookingId)}/exit-payment/order`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${params.accessToken}`,
        },
        body: JSON.stringify({
          ...(params.provider ? { provider: params.provider } : {}),
          ...(params.idempotencyKey ? { idempotencyKey: params.idempotencyKey } : {}),
        }),
      }
    );
    const json = (await resp.json().catch(() => null)) as {
      ok: boolean;
      data?: {
        paymentId: string;
        orderId: string;
        provider: string;
        amount: number;
        currency: string;
        status: string;
      };
      error?: { code?: string; message?: string };
    } | null;
    if (!resp.ok || !json || !json.ok || !json.data) {
      return failResult(
        resp.status === 403 ? 'PERMISSION_DENIED' : resp.status === 409 ? 'CONFLICT' : 'UNKNOWN_ERROR',
        json?.error?.message || 'Unable to create exit balance payment order.',
        'supabase',
        json?.error?.code
      );
    }
    return okResult(json.data);
  } catch {
    return failResult('UNKNOWN_ERROR', 'Unable to reach payment order service.', 'supabase');
  }
}

export async function recordExitCashSettlementViaServer(params: {
  bookingId: string;
  receivedAmount: number;
  notes?: string;
  accessToken: string;
}): Promise<
  ServiceResult<{
    bookingId: string;
    bookingReference: string;
    exitSettlementStatus: string;
    collectedAmount: number;
    transactionReference: string;
    settledAt: string;
    recordedByUserId: string;
    summary: ExitSettlementSummaryDTO | null;
  }>
> {
  if (!Number.isFinite(params.receivedAmount) || params.receivedAmount <= 0) {
    return createValidationError('Enter the exact positive cash amount received.');
  }
  try {
    const resp = await fetch(
      `/api/bookings/${encodeURIComponent(params.bookingId)}/exit-cash-settlement`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${params.accessToken}`,
        },
        body: JSON.stringify({
          receivedAmount: params.receivedAmount,
          ...(params.notes?.trim() ? { notes: params.notes.trim() } : {}),
        }),
      }
    );
    const json = (await resp.json().catch(() => null)) as {
      ok: boolean;
      data?: {
        bookingId: string;
        bookingReference: string;
        exitSettlementStatus: string;
        collectedAmount: number;
        transactionReference: string;
        settledAt: string;
        recordedByUserId: string;
        summary: ExitSettlementSummaryDTO | null;
      };
      error?: { code?: string; message?: string };
    } | null;
    if (!resp.ok || !json || !json.ok || !json.data) {
      return failResult(
        resp.status === 403 ? 'PERMISSION_DENIED' : resp.status === 409 ? 'CONFLICT' : 'VALIDATION_ERROR',
        json?.error?.message || 'Cash settlement recording failed.',
        'supabase',
        json?.error?.code
      );
    }
    return okResult(json.data);
  } catch {
    return failResult('UNKNOWN_ERROR', 'Unable to reach cash settlement service.', 'supabase');
  }
}

export async function recordCashLedgerAdjustmentViaServer(params: {
  bookingId: string;
  adjustmentType: 'correction' | 'partial_refund' | 'refund' | 'dispute';
  adjustedAmount: number;
  reason: string;
  accessToken: string;
}): Promise<
  ServiceResult<{
    adjustmentId: string;
    deltaAmount: number;
    transactionReference: string;
  }>
> {
  if (params.reason.trim().length < 5) {
    return createValidationError('Please enter a written reason (minimum 5 characters).');
  }
  try {
    const resp = await fetch(
      `/api/bookings/${encodeURIComponent(params.bookingId)}/cash-adjustment`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${params.accessToken}`,
        },
        body: JSON.stringify({
          adjustmentType: params.adjustmentType,
          adjustedAmount: params.adjustedAmount,
          reason: params.reason.trim(),
        }),
      }
    );
    const json = (await resp.json().catch(() => null)) as {
      ok: boolean;
      data?: {
        adjustmentId: string;
        deltaAmount: number;
        transactionReference: string;
      };
      error?: { code?: string; message?: string };
    } | null;
    if (!resp.ok || !json || !json.ok || !json.data) {
      return failResult(
        resp.status === 403 ? 'PERMISSION_DENIED' : 'VALIDATION_ERROR',
        json?.error?.message || 'Cash adjustment failed.',
        'supabase',
        json?.error?.code
      );
    }
    return okResult(json.data);
  } catch {
    return failResult('UNKNOWN_ERROR', 'Unable to reach cash adjustment service.', 'supabase');
  }
}
