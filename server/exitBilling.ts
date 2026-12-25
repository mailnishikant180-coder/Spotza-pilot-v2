import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const EXIT_GRACE_PERIOD_MINUTES = 10;
export const EXIT_OVERTIME_MULTIPLIER = 1.1;

export type ExitSettlementState =
  | 'not_started'
  | 'EXIT_OTP_VERIFIED'
  | 'EXIT_CHARGE_CALCULATED'
  | 'PAYMENT_PENDING'
  | 'PAYMENT_SUCCESSFUL'
  | 'CASH_SETTLED'
  | 'EXIT_COMPLETED';

export type ExitBillingMode = 'prepaid' | 'postpaid';

export type ExitPaymentVerificationState =
  | 'pending'
  | 'processing'
  | 'failed'
  | 'succeeded'
  | 'captured'
  | 'expired';

export interface AuthoritativeExitBillInput {
  bookingId: string;
  bookingReference: string;
  scheduledStartIso: string;
  scheduledEndIso: string;
  actualExitIso: string;
  baseAmount: number;
  evChargingAmount?: number;
  serviceFeeAmount?: number;
  taxAmount?: number;
  totalAmount?: number;
  hourlyBaseRate?: number;
  billingMode: ExitBillingMode;
  amountAlreadyPaid: number;
  currency?: string;
}

export interface AuthoritativeExitBill {
  bookingId: string;
  bookingReference: string;
  billingMode: ExitBillingMode;
  currency: string;
  baseTotal: number;
  totalOverstayMinutes: number;
  gracePeriodMinutes: number;
  chargeableOvertimeMinutes: number;
  hourlyBaseRate: number;
  overtimeMultiplier: number;
  extraTimeCharge: number;
  finalParkingAmount: number;
  amountAlreadyPaid: number;
  amountDue: number;
  requiresSettlement: boolean;
  nextExitSettlementStatus: ExitSettlementState;
  nextBookingStatus: 'active' | 'completed';
}

export interface DualInterfaceSettlementSummary {
  bookingId: string;
  bookingReference: string;
  facilityId: string;
  billingMode: ExitBillingMode;
  exitSettlementStatus: ExitSettlementState;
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

function roundMoney(value: number): number {
  const safe = Number.isFinite(value) ? value : 0;
  return Math.round((safe + Number.EPSILON) * 100) / 100;
}

/**
 * Computes the authoritative SPOTZA exit bill preserving the 10-minute grace period
 * and 1.10x hourly overtime multiplier.
 */
export function computeAuthoritativeExitBill(
  input: AuthoritativeExitBillInput
): AuthoritativeExitBill {
  const startMs = Date.parse(input.scheduledStartIso);
  const endMs = Date.parse(input.scheduledEndIso);
  const exitMs = Date.parse(input.actualExitIso);

  const safeBaseAmount = Math.max(0, Number(input.baseAmount) || 0);
  const baseTotal = roundMoney(
    input.totalAmount !== undefined && Number.isFinite(input.totalAmount)
      ? Math.max(0, input.totalAmount)
      : safeBaseAmount +
          Math.max(0, Number(input.evChargingAmount) || 0) +
          Math.max(0, Number(input.serviceFeeAmount) || 0) +
          Math.max(0, Number(input.taxAmount) || 0)
  );

  const durationHours =
    Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs
      ? Math.max(1, (endMs - startMs) / 3_600_000)
      : 1;

  const hourlyBaseRate = roundMoney(
    input.hourlyBaseRate && input.hourlyBaseRate > 0
      ? input.hourlyBaseRate
      : safeBaseAmount / durationHours
  );

  const totalOverstayMinutes =
    Number.isFinite(endMs) && Number.isFinite(exitMs)
      ? Math.max(0, Math.floor((exitMs - endMs) / 60_000))
      : 0;

  const chargeableOvertimeMinutes =
    totalOverstayMinutes > EXIT_GRACE_PERIOD_MINUTES
      ? totalOverstayMinutes - EXIT_GRACE_PERIOD_MINUTES
      : 0;

  const extraTimeCharge =
    chargeableOvertimeMinutes > 0
      ? roundMoney((hourlyBaseRate * EXIT_OVERTIME_MULTIPLIER * chargeableOvertimeMinutes) / 60)
      : 0;

  const finalParkingAmount = roundMoney(baseTotal + extraTimeCharge);
  const amountAlreadyPaid = roundMoney(Math.max(0, Number(input.amountAlreadyPaid) || 0));
  const amountDue = roundMoney(Math.max(0, finalParkingAmount - amountAlreadyPaid));
  const requiresSettlement = amountDue > 0;

  return {
    bookingId: input.bookingId,
    bookingReference: input.bookingReference,
    billingMode: input.billingMode,
    currency: (input.currency || 'INR').toUpperCase(),
    baseTotal,
    totalOverstayMinutes,
    gracePeriodMinutes: EXIT_GRACE_PERIOD_MINUTES,
    chargeableOvertimeMinutes,
    hourlyBaseRate,
    overtimeMultiplier: EXIT_OVERTIME_MULTIPLIER,
    extraTimeCharge,
    finalParkingAmount,
    amountAlreadyPaid,
    amountDue,
    requiresSettlement,
    nextExitSettlementStatus: requiresSettlement ? 'PAYMENT_PENDING' : 'EXIT_COMPLETED',
    nextBookingStatus: requiresSettlement ? 'active' : 'completed',
  };
}

/**
 * Validates operator-entered cash received against authoritative outstanding balance.
 */
export function validateCashSettlementAmount(params: {
  receivedAmount: number;
  expectedAmountDue: number;
  alreadySettled: boolean;
}):
  | { ok: true; normalizedAmount: number }
  | {
      ok: false;
      code: 'CASH_ALREADY_SETTLED' | 'NO_BALANCE_DUE' | 'INCORRECT_CASH_AMOUNT';
      message: string;
    } {
  if (params.alreadySettled) {
    return {
      ok: false,
      code: 'CASH_ALREADY_SETTLED',
      message: 'Cash settlement has already been recorded for this booking.',
    };
  }
  const expected = roundMoney(params.expectedAmountDue);
  if (!Number.isFinite(expected) || expected <= 0) {
    return {
      ok: false,
      code: 'NO_BALANCE_DUE',
      message: 'No outstanding balance remains on this booking.',
    };
  }
  const received = roundMoney(params.receivedAmount);
  if (!Number.isFinite(received) || received <= 0) {
    return {
      ok: false,
      code: 'INCORRECT_CASH_AMOUNT',
      message: 'Received cash amount must be greater than zero.',
    };
  }
  if (received !== expected) {
    return {
      ok: false,
      code: 'INCORRECT_CASH_AMOUNT',
      message: `Received amount (${received.toFixed(2)}) must match outstanding balance (${expected.toFixed(2)}).`,
    };
  }
  return { ok: true, normalizedAmount: received };
}

export function generateServerOrderId(prefix: 'exit' | 'cash', bookingRef: string): string {
  const safeRef = bookingRef.replace(/[^A-Za-z0-9]/g, '').slice(0, 12) || 'BK';
  return `${prefix}_${safeRef}_${randomBytes(6).toString('hex')}`;
}

export function signGatewayCallbackPayload(secret: string, rawPayload: string): string {
  return createHmac('sha256', secret).update(rawPayload, 'utf8').digest('hex');
}

export function verifyGatewayCallbackSignature(params: {
  secret: string;
  rawPayload: string;
  signature: string | null | undefined;
}): boolean {
  const cleanSig = (params.signature ?? '').trim().replace(/^sha256=/i, '');
  if (!params.secret.trim() || !cleanSig) return false;
  const expected = signGatewayCallbackPayload(params.secret, params.rawPayload);
  if (expected.length !== cleanSig.length) return false;
  try {
    return timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(cleanSig, 'hex'));
  } catch {
    return false;
  }
}

export function buildDualInterfaceSettlementSummary(row: Record<string, unknown>): DualInterfaceSettlementSummary {
  const baseAmount = roundMoney(Number(row.base_amount ?? 0));
  const evChargingAmount = roundMoney(Number(row.ev_charging_amount ?? 0));
  const serviceFeeAmount = roundMoney(Number(row.service_fee_amount ?? 0));
  const taxAmount = roundMoney(Number(row.tax_amount ?? 0));
  const totalAmount = roundMoney(Number(row.total_amount ?? baseAmount + evChargingAmount + serviceFeeAmount + taxAmount));
  const extraTimeCharge = roundMoney(Number(row.extra_time_charge ?? 0));
  const finalParkingAmount = roundMoney(
    Number(row.final_parking_amount ?? 0) > 0
      ? Number(row.final_parking_amount)
      : totalAmount + extraTimeCharge
  );
  const amountAlreadyPaid = roundMoney(
    Math.max(
      0,
      Number(row.amount_already_paid ?? 0) ||
        (row.payment_status === 'succeeded' || row.payment_status === 'captured' || row.payment_status === 'cash_collected'
          ? totalAmount
          : 0)
    )
  );
  const amountDue = roundMoney(
    row.amount_due !== undefined && row.amount_due !== null && row.exit_verified_at
      ? Math.max(0, Number(row.amount_due))
      : Math.max(0, finalParkingAmount - amountAlreadyPaid)
  );
  const exitSettlementStatus = (String(row.exit_settlement_status ?? 'not_started') as ExitSettlementState);
  const settlementConfirmed =
    exitSettlementStatus === 'EXIT_COMPLETED' ||
    exitSettlementStatus === 'CASH_SETTLED' ||
    exitSettlementStatus === 'PAYMENT_SUCCESSFUL' ||
    (amountDue === 0 && Boolean(row.exit_verified_at));

  return {
    bookingId: String(row.id ?? ''),
    bookingReference: String(row.booking_reference ?? ''),
    facilityId: String(row.listing_id ?? ''),
    billingMode: row.billing_mode === 'prepaid' ? 'prepaid' : 'postpaid',
    exitSettlementStatus,
    bookingStatus: String(row.booking_status ?? 'pending'),
    paymentMethod: String(row.payment_method ?? 'cash'),
    paymentStatus: String(row.payment_status ?? 'pending'),
    cashPaymentStatus: String(row.cash_payment_status ?? 'not_cash'),
    currency: String(row.currency ?? 'INR').toUpperCase(),
    baseAmount,
    evChargingAmount,
    serviceFeeAmount,
    taxAmount,
    extraTimeCharge,
    chargeableOvertimeMinutes: Number(row.chargeable_overtime_minutes ?? 0),
    finalParkingAmount,
    amountAlreadyPaid,
    amountDue,
    settlementConfirmed,
    settlementReference: row.exit_settlement_reference ? String(row.exit_settlement_reference) : null,
    settlementMethod: row.exit_settlement_method ? String(row.exit_settlement_method) : null,
    exitVerifiedAt: row.exit_verified_at ? String(row.exit_verified_at) : null,
    exitSettledAt: row.exit_settled_at ? String(row.exit_settled_at) : null,
  };
}
