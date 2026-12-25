import { describe, expect, it } from 'bun:test';
import {
  buildPayoutRequestInsertPayload,
  calculateAuthoritativeBookingQuote,
  roundCurrency,
  type CommissionRuleConfig,
  type OperatorSettlementConfig,
} from '../src/services';

describe('SPOTZA Authoritative Pricing & Commission Engine', () => {
  const baseInput = {
    listingId: 'lst-1',
    ownerUserId: 'owner-1',
    city: 'New Delhi',
    locality: 'Nehru Place',
    vehicleCategory: 'car' as const,
    startDatetime: '2026-12-21T09:00:00Z',
    endDatetime: '2026-12-21T12:00:00Z',
    rates: {
      hourlyRate: 60,
      dailyRate: 300,
      weeklyRate: 1800,
      monthlyRate: 5500,
      currency: 'INR',
    },
  };

  it('computes fixed-point hourly quote with unassigned_config default payer (8% provisional pool)', () => {
    const quote = calculateAuthoritativeBookingQuote({
      ...baseInput,
      durationMode: 'hourly',
    });

    expect(quote.ok).toBe(true);
    expect(quote.durationHours).toBe(3);
    expect(quote.baseAmount).toBe(180);
    expect(quote.commissionPercent).toBe(8);
    expect(quote.commissionPayer).toBe('unassigned_config');
    expect(quote.commissionPoolAmount).toBe(14.4);
    expect(quote.driverFeeAmount).toBe(0);
    expect(quote.ownerCommissionAmount).toBe(0);
    expect(quote.taxAmount).toBe(32.4);
    expect(quote.totalAmount).toBe(212.4);
    expect(quote.netOwnerPayoutAmount).toBe(180);
  });

  it('applies daily cap for >=6h hourly bookings, plus daily/weekly/monthly/custom modes', () => {
    const hourlyCapped = calculateAuthoritativeBookingQuote({
      ...baseInput,
      durationMode: 'hourly',
      startDatetime: '2026-12-21T08:00:00Z',
      endDatetime: '2026-12-21T16:00:00Z', // 8h * 60 = 480 -> capped at 300
    });
    expect(hourlyCapped.baseAmount).toBe(300);

    const customUncapped = calculateAuthoritativeBookingQuote({
      ...baseInput,
      durationMode: 'custom',
      startDatetime: '2026-12-21T08:00:00Z',
      endDatetime: '2026-12-21T16:00:00Z', // 8h * 60 = 480
    });
    expect(customUncapped.baseAmount).toBe(480);

    const dailyQuote = calculateAuthoritativeBookingQuote({
      ...baseInput,
      durationMode: 'daily',
      startDatetime: '2026-12-21T08:00:00Z',
      endDatetime: '2026-12-23T08:00:00Z', // 2 days * 300
    });
    expect(dailyQuote.baseAmount).toBe(600);

    const weeklyQuote = calculateAuthoritativeBookingQuote({
      ...baseInput,
      durationMode: 'weekly',
      startDatetime: '2026-12-21T08:00:00Z',
      endDatetime: '2026-12-28T08:00:00Z', // 1 week * 1800
    });
    expect(weeklyQuote.baseAmount).toBe(1800);

    const monthlyQuote = calculateAuthoritativeBookingQuote({
      ...baseInput,
      durationMode: 'monthly',
      startDatetime: '2026-12-21T08:00:00Z',
      endDatetime: '2027-01-20T08:00:00Z', // 30 days = 5500
    });
    expect(monthlyQuote.baseAmount).toBe(5500);
  });

  it('supports admin-configurable 8-10% rules and explicit driver, owner, and split commission payers', () => {
    const driverPaysRule: CommissionRuleConfig = {
      id: 'rule-driver',
      ruleName: 'delhi_10pct_driver',
      isActive: true,
      priority: 10,
      city: 'New Delhi',
      commissionPercent: 10,
      commissionPayer: 'driver',
      taxPercent: 18,
    };

    const driverPaid = calculateAuthoritativeBookingQuote({
      ...baseInput,
      durationMode: 'hourly',
      commissionRules: [driverPaysRule],
    });
    expect(driverPaid.commissionPayer).toBe('driver');
    expect(driverPaid.driverFeeAmount).toBe(18);
    expect(driverPaid.ownerCommissionAmount).toBe(0);
    expect(driverPaid.taxAmount).toBe(35.64); // 18% of (180 + 18)
    expect(driverPaid.totalAmount).toBe(233.64);
    expect(driverPaid.netOwnerPayoutAmount).toBe(180);

    const ownerPaysRule: CommissionRuleConfig = {
      ...driverPaysRule,
      id: 'rule-owner',
      commissionPayer: 'owner',
    };
    const ownerPaid = calculateAuthoritativeBookingQuote({
      ...baseInput,
      durationMode: 'hourly',
      commissionRules: [ownerPaysRule],
    });
    expect(ownerPaid.driverFeeAmount).toBe(0);
    expect(ownerPaid.ownerCommissionAmount).toBe(18);
    expect(ownerPaid.netOwnerPayoutAmount).toBe(162);

    const splitRule: CommissionRuleConfig = {
      ...driverPaysRule,
      id: 'rule-split',
      commissionPayer: 'split',
      driverSharePercent: 60,
      ownerSharePercent: 40,
    };
    const splitPaid = calculateAuthoritativeBookingQuote({
      ...baseInput,
      durationMode: 'hourly',
      commissionRules: [splitRule],
    });
    expect(splitPaid.driverFeeAmount).toBe(10.8);
    expect(splitPaid.ownerCommissionAmount).toBe(7.2);
  });

  it('applies demand multiplier, discount, EV charging amount, and institutional operator agreement overrides', () => {
    const promoRule: CommissionRuleConfig = {
      id: 'rule-ev-peak',
      ruleName: 'ev_peak_multiplier',
      isActive: true,
      priority: 5,
      facilityType: 'ev_charging',
      commissionPercent: 9,
      commissionPayer: 'driver',
      demandMultiplier: 1.25,
      discountPercent: 10,
      taxPercent: 18,
    };

    const agreement: OperatorSettlementConfig = {
      id: 'agr-hospital',
      ownerUserId: 'owner-1',
      businessProfileId: 'biz-1',
      settlementModel: 'partner_gateway_direct',
      externalPaymentPartner: 'hospital_his_gateway',
      agreedCommissionPercent: 8.5,
      commissionPayer: 'owner',
      isActive: true,
    };

    const quote = calculateAuthoritativeBookingQuote({
      ...baseInput,
      businessProfileId: 'biz-1',
      facilities: ['ev_charging'],
      durationMode: 'hourly',
      evChargingAmount: 100,
      commissionRules: [promoRule],
      operatorAgreements: [agreement],
    });

    // 180 * 1.25 - 10% of 180 = 225 - 18 = 207 parking + 100 EV = 307
    expect(quote.baseAmount).toBe(207);
    expect(quote.evChargingAmount).toBe(100);
    expect(quote.settlementModel).toBe('partner_gateway_direct');
    expect(quote.commissionPercent).toBe(8.5);
    expect(quote.commissionPayer).toBe('owner');
    expect(quote.ownerCommissionAmount).toBe(roundCurrency(307 * 0.085));
  });

  it('prevents IEEE-754 floating point drift on minor-unit currency rounding', () => {
    expect(roundCurrency(0.1 + 0.2)).toBe(0.3);
    expect(roundCurrency(19.995)).toBe(20);
  });

  it('builds payout_requests payloads matching exact 0007/0010 database schema columns', () => {
    const payload = buildPayoutRequestInsertPayload('owner-uuid-1', {
      payoutAccountId: 'acct-uuid-1',
      businessProfileId: 'biz-uuid-1',
      requestedAmount: 1450.256,
      currency: 'inr',
      referenceId: 'PAYOUT-TEST-001',
    });

    expect(payload).toEqual({
      user_id: 'owner-uuid-1',
      business_profile_id: 'biz-uuid-1',
      payout_account_id: 'acct-uuid-1',
      reference_id: 'PAYOUT-TEST-001',
      amount: 1450.26,
      currency: 'INR',
      payout_status: 'requested',
      failure_reason: null,
      completed_at: null,
    });
  });
});
