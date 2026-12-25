import type {
  DbCommissionPayer,
  DbDurationMode,
  DbFacilityType,
  DbSettlementModel,
  DbVehicleType,
} from '@/src/types/database';

export interface ListingRateCard {
  hourlyRate?: number | null;
  dailyRate?: number | null;
  weeklyRate?: number | null;
  monthlyRate?: number | null;
  currency?: string;
}

export interface CommissionRuleConfig {
  id: string;
  ruleName: string;
  isActive: boolean;
  priority: number;
  city?: string | null;
  locality?: string | null;
  facilityType?: DbFacilityType | null;
  vehicleCategory?: DbVehicleType | null;
  listingId?: string | null;
  businessProfileId?: string | null;
  commissionPercent: number;
  flatFee?: number;
  commissionPayer: DbCommissionPayer;
  driverSharePercent?: number;
  ownerSharePercent?: number;
  demandMultiplier?: number;
  taxPercent?: number;
  discountPercent?: number;
  effectiveFrom?: string | null;
  effectiveUntil?: string | null;
}

export interface OperatorSettlementConfig {
  id: string;
  ownerUserId: string;
  businessProfileId?: string | null;
  settlementModel: DbSettlementModel;
  externalPaymentPartner?: string | null;
  agreedCommissionPercent?: number | null;
  commissionPayer?: DbCommissionPayer | null;
  isActive: boolean;
}

export interface QuoteCalculationInput {
  listingId: string;
  ownerUserId: string;
  city: string;
  locality: string;
  businessProfileId?: string | null;
  facilities?: readonly DbFacilityType[];
  vehicleCategory: DbVehicleType;
  durationMode: DbDurationMode;
  startDatetime: string;
  endDatetime: string;
  rates: ListingRateCard;
  evChargingAmount?: number;
  commissionRules?: readonly CommissionRuleConfig[];
  operatorAgreements?: readonly OperatorSettlementConfig[];
  evaluationTime?: Date;
}

export interface AuthoritativeQuoteResult {
  ok: boolean;
  errorCode?: string;
  errorMessage?: string;
  currency: string;
  durationHours: number;
  baseAmount: number;
  evChargingAmount: number;
  discountAmount: number;
  commissionPoolAmount: number;
  driverFeeAmount: number;
  ownerCommissionAmount: number;
  taxAmount: number;
  totalAmount: number;
  netOwnerPayoutAmount: number;
  commissionPercent: number;
  commissionPayer: DbCommissionPayer;
  settlementModel: DbSettlementModel;
  appliedRuleId: string | null;
  appliedAgreementId: string | null;
}

export const DEFAULT_PILOT_COMMISSION_RULE: CommissionRuleConfig = {
  id: 'pilot_default_8pct_configurable',
  ruleName: 'pilot_default_8pct_configurable',
  isActive: true,
  priority: 1000,
  commissionPercent: 8,
  flatFee: 0,
  commissionPayer: 'unassigned_config',
  driverSharePercent: 0,
  ownerSharePercent: 0,
  demandMultiplier: 1,
  taxPercent: 18,
  discountPercent: 0,
};

/**
 * Fixed-point rounding using minor-unit integer scaling to prevent
 * IEEE-754 floating-point drift on INR/USD currency totals.
 */
export function roundCurrency(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function selectMatchingCommissionRule(
  rules: readonly CommissionRuleConfig[],
  context: {
    listingId: string;
    businessProfileId?: string | null;
    city: string;
    locality: string;
    vehicleCategory: DbVehicleType;
    facilities: readonly DbFacilityType[];
    now: Date;
  }
): CommissionRuleConfig {
  const candidates = rules
    .filter((rule) => {
      if (!rule.isActive) return false;
      if (rule.effectiveFrom && new Date(rule.effectiveFrom) > context.now) {
        return false;
      }
      if (rule.effectiveUntil && new Date(rule.effectiveUntil) <= context.now) {
        return false;
      }
      if (rule.listingId && rule.listingId !== context.listingId) return false;
      if (
        rule.businessProfileId &&
        rule.businessProfileId !== context.businessProfileId
      ) {
        return false;
      }
      if (
        rule.city &&
        rule.city.trim().toLowerCase() !== context.city.trim().toLowerCase()
      ) {
        return false;
      }
      if (
        rule.locality &&
        rule.locality.trim().toLowerCase() !==
          context.locality.trim().toLowerCase()
      ) {
        return false;
      }
      if (
        rule.vehicleCategory &&
        rule.vehicleCategory !== context.vehicleCategory
      ) {
        return false;
      }
      if (rule.facilityType && !context.facilities.includes(rule.facilityType)) {
        return false;
      }
      return true;
    })
    .sort((a, b) => a.priority - b.priority);

  return candidates[0] ?? DEFAULT_PILOT_COMMISSION_RULE;
}

export function calculateAuthoritativeBookingQuote(
  input: QuoteCalculationInput
): AuthoritativeQuoteResult {
  const currency = (input.rates.currency || 'INR').toUpperCase();
  const startMs = Date.parse(input.startDatetime);
  const endMs = Date.parse(input.endDatetime);

  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    return {
      ok: false,
      errorCode: 'INVALID_TIME_RANGE',
      errorMessage: 'Booking end time must be strictly after start time.',
      currency,
      durationHours: 0,
      baseAmount: 0,
      evChargingAmount: 0,
      discountAmount: 0,
      commissionPoolAmount: 0,
      driverFeeAmount: 0,
      ownerCommissionAmount: 0,
      taxAmount: 0,
      totalAmount: 0,
      netOwnerPayoutAmount: 0,
      commissionPercent: 0,
      commissionPayer: 'unassigned_config',
      settlementModel: 'platform_managed',
      appliedRuleId: null,
      appliedAgreementId: null,
    };
  }

  const durationHours = Math.max(1, Math.ceil((endMs - startMs) / 3_600_000));
  const { hourlyRate, dailyRate, weeklyRate, monthlyRate } = input.rates;

  let rawBase = 0;

  if (input.durationMode === 'monthly') {
    const months = Math.max(1, Math.ceil(durationHours / 720));
    if (typeof monthlyRate === 'number' && monthlyRate >= 0) {
      rawBase = monthlyRate * months;
    } else if (typeof dailyRate === 'number' && dailyRate >= 0) {
      rawBase = dailyRate * 30 * months;
    } else if (typeof hourlyRate === 'number' && hourlyRate >= 0) {
      rawBase = hourlyRate * Math.max(720, durationHours);
    } else {
      return missingRateResult(currency, durationHours);
    }
  } else if (input.durationMode === 'weekly') {
    const weeks = Math.max(1, Math.ceil(durationHours / 168));
    if (typeof weeklyRate === 'number' && weeklyRate >= 0) {
      rawBase = weeklyRate * weeks;
    } else if (typeof dailyRate === 'number' && dailyRate >= 0) {
      rawBase = dailyRate * 7 * weeks;
    } else if (typeof hourlyRate === 'number' && hourlyRate >= 0) {
      rawBase = hourlyRate * Math.max(168, durationHours);
    } else {
      return missingRateResult(currency, durationHours);
    }
  } else if (input.durationMode === 'daily') {
    const days = Math.max(1, Math.ceil(durationHours / 24));
    if (typeof dailyRate === 'number' && dailyRate >= 0) {
      rawBase = dailyRate * days;
    } else if (typeof hourlyRate === 'number' && hourlyRate >= 0) {
      rawBase = hourlyRate * Math.max(24, durationHours);
    } else {
      return missingRateResult(currency, durationHours);
    }
  } else {
    if (typeof hourlyRate !== 'number' || hourlyRate < 0) {
      return missingRateResult(currency, durationHours);
    }
    rawBase = hourlyRate * durationHours;
    if (
      input.durationMode === 'hourly' &&
      durationHours >= 6 &&
      durationHours <= 24 &&
      typeof dailyRate === 'number' &&
      rawBase > dailyRate
    ) {
      rawBase = dailyRate;
    }
  }

  const now = input.evaluationTime ?? new Date();
  const matchedRule = selectMatchingCommissionRule(
    input.commissionRules ?? [],
    {
      listingId: input.listingId,
      businessProfileId: input.businessProfileId,
      city: input.city,
      locality: input.locality,
      vehicleCategory: input.vehicleCategory,
      facilities: input.facilities ?? [],
      now,
    }
  );

  const matchedAgreement =
    (input.operatorAgreements ?? [])
      .filter(
        (agreement) =>
          agreement.isActive &&
          agreement.ownerUserId === input.ownerUserId &&
          (!agreement.businessProfileId ||
            agreement.businessProfileId === input.businessProfileId)
      )
      .sort(
        (a, b) =>
          Number(Boolean(b.businessProfileId)) -
          Number(Boolean(a.businessProfileId))
      )[0] ?? null;

  const multiplier = Math.min(5, Math.max(0.5, matchedRule.demandMultiplier ?? 1));
  const discountPct = Math.min(100, Math.max(0, matchedRule.discountPercent ?? 0));
  const taxPct = Math.min(50, Math.max(0, matchedRule.taxPercent ?? 18));

  let commissionPercent = matchedRule.commissionPercent;
  let commissionPayer = matchedRule.commissionPayer;
  let settlementModel: DbSettlementModel = 'platform_managed';

  if (matchedAgreement) {
    settlementModel = matchedAgreement.settlementModel;
    if (typeof matchedAgreement.agreedCommissionPercent === 'number') {
      commissionPercent = matchedAgreement.agreedCommissionPercent;
    }
    if (matchedAgreement.commissionPayer) {
      commissionPayer = matchedAgreement.commissionPayer;
    }
  }

  const multipliedBase = roundCurrency(rawBase * multiplier);
  const discountAmount = roundCurrency(rawBase * (discountPct / 100));
  const baseAmount = Math.max(0, roundCurrency(multipliedBase - discountAmount));
  const evChargingAmount = Math.max(
    0,
    roundCurrency(input.evChargingAmount ?? 0)
  );

  const commissionPoolAmount = roundCurrency(
    (baseAmount + evChargingAmount) * (commissionPercent / 100) +
      (matchedRule.flatFee ?? 0)
  );

  let driverFeeAmount = 0;
  let ownerCommissionAmount = 0;

  if (commissionPayer === 'driver') {
    driverFeeAmount = commissionPoolAmount;
  } else if (commissionPayer === 'owner') {
    ownerCommissionAmount = commissionPoolAmount;
  } else if (commissionPayer === 'split') {
    const driverShare = Math.min(
      100,
      Math.max(0, matchedRule.driverSharePercent ?? 50)
    );
    driverFeeAmount = roundCurrency(commissionPoolAmount * (driverShare / 100));
    ownerCommissionAmount = roundCurrency(commissionPoolAmount - driverFeeAmount);
  }

  const taxAmount = roundCurrency(
    (baseAmount + evChargingAmount + driverFeeAmount) * (taxPct / 100)
  );
  const totalAmount = roundCurrency(
    baseAmount + evChargingAmount + driverFeeAmount + taxAmount
  );
  const netOwnerPayoutAmount = Math.max(
    0,
    roundCurrency(baseAmount + evChargingAmount - ownerCommissionAmount)
  );

  return {
    ok: true,
    currency,
    durationHours,
    baseAmount,
    evChargingAmount,
    discountAmount,
    commissionPoolAmount,
    driverFeeAmount,
    ownerCommissionAmount,
    taxAmount,
    totalAmount,
    netOwnerPayoutAmount,
    commissionPercent,
    commissionPayer,
    settlementModel,
    appliedRuleId: matchedRule.id,
    appliedAgreementId: matchedAgreement?.id ?? null,
  };
}

function missingRateResult(
  currency: string,
  durationHours: number
): AuthoritativeQuoteResult {
  return {
    ok: false,
    errorCode: 'PRICING_NOT_CONFIGURED',
    errorMessage:
      'No active pricing rate configured for the selected vehicle category and duration mode.',
    currency,
    durationHours,
    baseAmount: 0,
    evChargingAmount: 0,
    discountAmount: 0,
    commissionPoolAmount: 0,
    driverFeeAmount: 0,
    ownerCommissionAmount: 0,
    taxAmount: 0,
    totalAmount: 0,
    netOwnerPayoutAmount: 0,
    commissionPercent: 0,
    commissionPayer: 'unassigned_config',
    settlementModel: 'platform_managed',
    appliedRuleId: null,
    appliedAgreementId: null,
  };
}

export interface OccupancyInterval {
  startDatetime: string;
  endDatetime: string;
  parkingSpaceId?: string | null;
}

/**
 * Sweep-line peak simultaneous occupancy calculator matching PostgreSQL
 * `public.get_peak_simultaneous_occupancy(...)`.
 * Processes departures (-1) before arrivals (+1) at identical timestamps so
 * adjacent back-to-back bookings do not artificially double-count capacity.
 */
export function computePeakSimultaneousOccupancy(
  intervals: readonly OccupancyInterval[],
  windowStart: string,
  windowEnd: string
): number {
  const reqStart = Date.parse(windowStart);
  const reqEnd = Date.parse(windowEnd);
  if (!Number.isFinite(reqStart) || !Number.isFinite(reqEnd) || reqEnd <= reqStart) {
    return 0;
  }

  const events: Array<{ time: number; delta: -1 | 1 }> = [];

  for (const iv of intervals) {
    const s = Math.max(Date.parse(iv.startDatetime), reqStart);
    const e = Math.min(Date.parse(iv.endDatetime), reqEnd);
    if (Number.isFinite(s) && Number.isFinite(e) && e > s) {
      events.push({ time: s, delta: 1 });
      events.push({ time: e, delta: -1 });
    }
  }

  events.sort((a, b) => (a.time !== b.time ? a.time - b.time : a.delta - b.delta));

  let active = 0;
  let peak = 0;
  for (const ev of events) {
    active += ev.delta;
    if (active > peak) peak = active;
  }
  return peak;
}
