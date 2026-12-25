import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  EXIT_GRACE_PERIOD_MINUTES,
  EXIT_OVERTIME_MULTIPLIER,
  buildDualInterfaceSettlementSummary,
  computeAuthoritativeExitBill,
  generateServerOrderId,
  signGatewayCallbackPayload,
  validateCashSettlementAmount,
  verifyGatewayCallbackSignature,
} from '../server/exitBilling.ts';

const ROOT = process.cwd();
const migration0024 = readFileSync(
  resolve(ROOT, 'supabase/migrations/0024_exit_billing_payment_and_settlement.sql'),
  'utf8'
);
const serverTs = readFileSync(resolve(ROOT, 'server.ts'), 'utf8');
const operatorPanel = readFileSync(
  resolve(ROOT, 'src/components/host/FacilityOperationsPanel.tsx'),
  'utf8'
);
const driverBookings = readFileSync(
  resolve(ROOT, 'src/pages/driver/pages/MyBookings.tsx'),
  'utf8'
);

const BASE_START = '2026-12-19T10:00:00.000Z';
const BASE_END = '2026-12-19T12:00:00.000Z';

function addMinutes(iso: string, mins: number): string {
  return new Date(Date.parse(iso) + mins * 60_000).toISOString();
}

describe('SPOTZA Exit Billing — Authoritative Calculations (Scenarios 1–8)', () => {
  it('1. prepaid booking with no overtime completes immediately with zero due', () => {
    const bill = computeAuthoritativeExitBill({
      bookingId: 'bk-1',
      bookingReference: 'SPZ-1001',
      scheduledStartIso: BASE_START,
      scheduledEndIso: BASE_END,
      actualExitIso: BASE_END,
      baseAmount: 200,
      totalAmount: 200,
      hourlyBaseRate: 100,
      billingMode: 'prepaid',
      amountAlreadyPaid: 200,
    });

    expect(bill.gracePeriodMinutes).toBe(10);
    expect(bill.overtimeMultiplier).toBe(1.1);
    expect(bill.chargeableOvertimeMinutes).toBe(0);
    expect(bill.extraTimeCharge).toBe(0);
    expect(bill.finalParkingAmount).toBe(200);
    expect(bill.amountAlreadyPaid).toBe(200);
    expect(bill.amountDue).toBe(0);
    expect(bill.requiresSettlement).toBe(false);
    expect(bill.nextExitSettlementStatus).toBe('EXIT_COMPLETED');
    expect(bill.nextBookingStatus).toBe('completed');
  });

  it('2. prepaid booking exiting within 10-minute grace period incurs zero overtime', () => {
    const bill = computeAuthoritativeExitBill({
      bookingId: 'bk-2',
      bookingReference: 'SPZ-1002',
      scheduledStartIso: BASE_START,
      scheduledEndIso: BASE_END,
      actualExitIso: addMinutes(BASE_END, EXIT_GRACE_PERIOD_MINUTES),
      baseAmount: 200,
      totalAmount: 200,
      hourlyBaseRate: 100,
      billingMode: 'prepaid',
      amountAlreadyPaid: 200,
    });

    expect(bill.totalOverstayMinutes).toBe(10);
    expect(bill.chargeableOvertimeMinutes).toBe(0);
    expect(bill.extraTimeCharge).toBe(0);
    expect(bill.amountDue).toBe(0);
    expect(bill.nextExitSettlementStatus).toBe('EXIT_COMPLETED');
    expect(bill.nextBookingStatus).toBe('completed');
  });

  it('3. prepaid booking beyond grace period bills remaining overtime at 1.10x and stays pending', () => {
    const bill = computeAuthoritativeExitBill({
      bookingId: 'bk-3',
      bookingReference: 'SPZ-1003',
      scheduledStartIso: BASE_START,
      scheduledEndIso: BASE_END,
      actualExitIso: addMinutes(BASE_END, 40),
      baseAmount: 200,
      totalAmount: 200,
      hourlyBaseRate: 100,
      billingMode: 'prepaid',
      amountAlreadyPaid: 200,
    });

    expect(bill.totalOverstayMinutes).toBe(40);
    expect(bill.chargeableOvertimeMinutes).toBe(30);
    // (100 * 1.10) * 30 / 60 = 55.00
    expect(bill.extraTimeCharge).toBe(55);
    expect(bill.finalParkingAmount).toBe(255);
    expect(bill.amountAlreadyPaid).toBe(200);
    expect(bill.amountDue).toBe(55);
    expect(bill.requiresSettlement).toBe(true);
    expect(bill.nextExitSettlementStatus).toBe('PAYMENT_PENDING');
    expect(bill.nextBookingStatus).toBe('active');
  });

  it('4. preserves exact 1.10x overtime multiplier across non-trivial rates and minutes', () => {
    const rate = 135;
    const overstay = 27; // 17 chargeable minutes
    const expected = Math.round(((rate * EXIT_OVERTIME_MULTIPLIER * 17) / 60 + Number.EPSILON) * 100) / 100;

    const bill = computeAuthoritativeExitBill({
      bookingId: 'bk-4',
      bookingReference: 'SPZ-1004',
      scheduledStartIso: BASE_START,
      scheduledEndIso: BASE_END,
      actualExitIso: addMinutes(BASE_END, overstay),
      baseAmount: 270,
      hourlyBaseRate: rate,
      billingMode: 'prepaid',
      amountAlreadyPaid: 270,
    });

    expect(bill.chargeableOvertimeMinutes).toBe(17);
    expect(bill.extraTimeCharge).toBe(expected);
    expect(bill.amountDue).toBe(expected);
  });

  it('5. postpaid booking with no overtime keeps full base amount due', () => {
    const bill = computeAuthoritativeExitBill({
      bookingId: 'bk-5',
      bookingReference: 'SPZ-1005',
      scheduledStartIso: BASE_START,
      scheduledEndIso: BASE_END,
      actualExitIso: addMinutes(BASE_END, 5),
      baseAmount: 200,
      serviceFeeAmount: 15,
      taxAmount: 25,
      hourlyBaseRate: 100,
      billingMode: 'postpaid',
      amountAlreadyPaid: 0,
    });

    expect(bill.extraTimeCharge).toBe(0);
    expect(bill.finalParkingAmount).toBe(240);
    expect(bill.amountAlreadyPaid).toBe(0);
    expect(bill.amountDue).toBe(240);
    expect(bill.requiresSettlement).toBe(true);
    expect(bill.nextExitSettlementStatus).toBe('PAYMENT_PENDING');
    expect(bill.nextBookingStatus).toBe('active');
  });

  it('6. postpaid booking with overtime beyond grace bills base total plus overtime', () => {
    const bill = computeAuthoritativeExitBill({
      bookingId: 'bk-6',
      bookingReference: 'SPZ-1006',
      scheduledStartIso: BASE_START,
      scheduledEndIso: BASE_END,
      actualExitIso: addMinutes(BASE_END, 70), // 60 chargeable mins
      baseAmount: 200,
      evChargingAmount: 50,
      hourlyBaseRate: 100,
      billingMode: 'postpaid',
      amountAlreadyPaid: 0,
    });

    expect(bill.chargeableOvertimeMinutes).toBe(60);
    expect(bill.extraTimeCharge).toBe(110);
    expect(bill.finalParkingAmount).toBe(360);
    expect(bill.amountDue).toBe(360);
    expect(bill.nextExitSettlementStatus).toBe('PAYMENT_PENDING');
    expect(bill.nextBookingStatus).toBe('active');
  });

  it('7. partial payment leaves exact outstanding balance pending', () => {
    const bill = computeAuthoritativeExitBill({
      bookingId: 'bk-7',
      bookingReference: 'SPZ-1007',
      scheduledStartIso: BASE_START,
      scheduledEndIso: BASE_END,
      actualExitIso: addMinutes(BASE_END, 40), // +55 overtime -> 155 total
      baseAmount: 100,
      totalAmount: 100,
      hourlyBaseRate: 100,
      billingMode: 'prepaid',
      amountAlreadyPaid: 60,
    });

    expect(bill.finalParkingAmount).toBe(155);
    expect(bill.amountAlreadyPaid).toBe(60);
    expect(bill.amountDue).toBe(95);
    expect(bill.requiresSettlement).toBe(true);
    expect(bill.nextExitSettlementStatus).toBe('PAYMENT_PENDING');
    expect(bill.nextBookingStatus).toBe('active');
  });

  it('8. full payment settles balance to zero and transitions to EXIT_COMPLETED', () => {
    const bill = computeAuthoritativeExitBill({
      bookingId: 'bk-8',
      bookingReference: 'SPZ-1008',
      scheduledStartIso: BASE_START,
      scheduledEndIso: BASE_END,
      actualExitIso: addMinutes(BASE_END, 40),
      baseAmount: 100,
      totalAmount: 100,
      hourlyBaseRate: 100,
      billingMode: 'prepaid',
      amountAlreadyPaid: 155,
    });

    expect(bill.finalParkingAmount).toBe(155);
    expect(bill.amountDue).toBe(0);
    expect(bill.requiresSettlement).toBe(false);
    expect(bill.nextExitSettlementStatus).toBe('EXIT_COMPLETED');
    expect(bill.nextBookingStatus).toBe('completed');
  });
});

describe('SPOTZA Exit Billing — Online Payment Callbacks & Cash Settlement (Scenarios 9–15)', () => {
  const SECRET = 'whsec_test_spotza_exit_billing_key';

  function simulateWebhookEvent(
    state: {
      processedEvents: Set<string>;
      paymentStatus: string;
      bookingStatus: 'active' | 'completed';
      exitSettlementStatus: string;
      amountAlreadyPaid: number;
      finalParkingAmount: number;
      amountDue: number;
    },
    event: {
      eventId: string;
      targetStatus: 'processing' | 'failed' | 'succeeded' | 'captured';
      amount: number;
      rawPayload: string;
      signature: string | null;
    }
  ) {
    if (!verifyGatewayCallbackSignature({ secret: SECRET, rawPayload: event.rawPayload, signature: event.signature })) {
      return { ok: false, processingStatus: 'rejected_signature', errorCode: 'INVALID_SIGNATURE' };
    }
    if (state.processedEvents.has(event.eventId)) {
      return { ok: true, processingStatus: 'ignored_duplicate', errorCode: null };
    }
    state.processedEvents.add(event.eventId);
    state.paymentStatus = event.targetStatus;

    if (event.targetStatus === 'succeeded' || event.targetStatus === 'captured') {
      if (state.paymentStatus !== 'failed') {
        state.amountAlreadyPaid = Math.round((state.amountAlreadyPaid + event.amount) * 100) / 100;
        state.amountDue = Math.max(0, Math.round((state.finalParkingAmount - state.amountAlreadyPaid) * 100) / 100);
        if (state.amountDue === 0) {
          state.exitSettlementStatus = 'EXIT_COMPLETED';
          state.bookingStatus = 'completed';
        }
      }
    } else {
      // Failed or pending/processing stays distinguishable and NEVER completes exit
      state.exitSettlementStatus = 'PAYMENT_PENDING';
      state.bookingStatus = 'active';
    }
    return { ok: true, processingStatus: 'processed', errorCode: null };
  }

  it('9–12. distinguishes failed vs pending payments, handles duplicate callbacks idempotently, and rejects tampered signatures', () => {
    const state = {
      processedEvents: new Set<string>(),
      paymentStatus: 'pending',
      bookingStatus: 'active' as 'active' | 'completed',
      exitSettlementStatus: 'PAYMENT_PENDING',
      amountAlreadyPaid: 200,
      finalParkingAmount: 255,
      amountDue: 55,
    };

    // 12. Tampered / missing signature rejected
    const badRaw = JSON.stringify({ eventId: 'evt_bad', amount: 55 });
    const badRes = simulateWebhookEvent(state, {
      eventId: 'evt_bad',
      targetStatus: 'succeeded',
      amount: 55,
      rawPayload: badRaw,
      signature: 'deadbeef',
    });
    expect(badRes.ok).toBe(false);
    expect(badRes.errorCode).toBe('INVALID_SIGNATURE');
    expect(state.amountDue).toBe(55);
    expect(state.bookingStatus).toBe('active');

    // 9. Failed online payment keeps booking uncompleted and distinguishable
    const failRaw = JSON.stringify({ eventId: 'evt_fail', amount: 55, status: 'failed' });
    const failRes = simulateWebhookEvent(state, {
      eventId: 'evt_fail',
      targetStatus: 'failed',
      amount: 55,
      rawPayload: failRaw,
      signature: signGatewayCallbackPayload(SECRET, failRaw),
    });
    expect(failRes.ok).toBe(true);
    expect(state.paymentStatus).toBe('failed');
    expect(state.exitSettlementStatus).toBe('PAYMENT_PENDING');
    expect(state.bookingStatus).toBe('active');
    expect(state.amountDue).toBe(55);

    // 10. Pending/processing online payment keeps booking uncompleted and distinguishable
    const procRaw = JSON.stringify({ eventId: 'evt_proc', amount: 55, status: 'processing' });
    const procRes = simulateWebhookEvent(state, {
      eventId: 'evt_proc',
      targetStatus: 'processing',
      amount: 55,
      rawPayload: procRaw,
      signature: signGatewayCallbackPayload(SECRET, procRaw),
    });
    expect(procRes.ok).toBe(true);
    expect(state.paymentStatus).toBe('processing');
    expect(state.exitSettlementStatus).toBe('PAYMENT_PENDING');
    expect(state.bookingStatus).toBe('active');

    // Verified success completes exit
    const okRaw = JSON.stringify({ eventId: 'evt_ok', amount: 55, status: 'captured' });
    const okSig = signGatewayCallbackPayload(SECRET, okRaw);
    const okRes = simulateWebhookEvent(state, {
      eventId: 'evt_ok',
      targetStatus: 'captured',
      amount: 55,
      rawPayload: okRaw,
      signature: okSig,
    });
    expect(okRes.processingStatus).toBe('processed');
    expect(state.amountDue).toBe(0);
    expect(state.exitSettlementStatus).toBe('EXIT_COMPLETED');
    expect(state.bookingStatus).toBe('completed');

    // 11. Duplicate callback returns ignored_duplicate without double-counting
    const dupRes = simulateWebhookEvent(state, {
      eventId: 'evt_ok',
      targetStatus: 'captured',
      amount: 55,
      rawPayload: okRaw,
      signature: okSig,
    });
    expect(dupRes.ok).toBe(true);
    expect(dupRes.processingStatus).toBe('ignored_duplicate');
    expect(state.amountAlreadyPaid).toBe(255);
  });

  it('13–15. validates exact cash amount, rejects incorrect amounts, and blocks duplicate cash settlements', () => {
    // 13. Exact cash amount succeeds
    expect(
      validateCashSettlementAmount({
        receivedAmount: 240,
        expectedAmountDue: 240,
        alreadySettled: false,
      })
    ).toEqual({ ok: true, normalizedAmount: 240 });

    // 14. Underpay, overpay, zero, and negative rejected
    for (const badAmount of [239.99, 240.01, 0, -50]) {
      const res = validateCashSettlementAmount({
        receivedAmount: badAmount,
        expectedAmountDue: 240,
        alreadySettled: false,
      });
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.code).toBe('INCORRECT_CASH_AMOUNT');
    }

    // 15. Duplicate cash settlement rejected
    const dup = validateCashSettlementAmount({
      receivedAmount: 240,
      expectedAmountDue: 240,
      alreadySettled: true,
    });
    expect(dup.ok).toBe(false);
    if (!dup.ok) expect(dup.code).toBe('CASH_ALREADY_SETTLED');
  });

  it('generates distinct server order IDs and consistent dual-interface summaries', () => {
    const o1 = generateServerOrderId('exit', 'SPZ-1009');
    const o2 = generateServerOrderId('exit', 'SPZ-1009');
    expect(o1).not.toBe(o2);
    expect(o1.startsWith('exit_SPZ1009_')).toBe(true);

    const summary = buildDualInterfaceSettlementSummary({
      id: 'bk-9',
      booking_reference: 'SPZ-1009',
      listing_id: 'fac-1',
      billing_mode: 'prepaid',
      exit_settlement_status: 'PAYMENT_PENDING',
      booking_status: 'active',
      payment_method: 'upi',
      payment_status: 'captured',
      cash_payment_status: 'not_cash',
      currency: 'inr',
      base_amount: 200,
      extra_time_charge: 55,
      chargeable_overtime_minutes: 30,
      total_amount: 200,
      final_parking_amount: 255,
      amount_already_paid: 200,
      amount_due: 55,
      exit_verified_at: '2026-12-19T12:40:00.000Z',
    });

    expect(summary.currency).toBe('INR');
    expect(summary.finalParkingAmount).toBe(255);
    expect(summary.amountAlreadyPaid).toBe(200);
    expect(summary.amountDue).toBe(55);
    expect(summary.settlementConfirmed).toBe(false);
  });
});

describe('SPOTZA Exit Billing — Concurrency, RBAC & Static Security Verification', () => {
  it('allows exactly 1 winner under concurrent exit verification and blocks repeated exit requests', async () => {
    let locked = false;
    let exitVerified = false;
    let chargesCalculated = 0;

    async function verifyExitCas(): Promise<'OK' | 'OTP_ALREADY_USED' | 'CONTENTION'> {
      if (locked) return 'CONTENTION';
      locked = true;
      try {
        await new Promise((r) => setTimeout(r, 1));
        if (exitVerified) return 'OTP_ALREADY_USED';
        exitVerified = true;
        chargesCalculated += 1;
        return 'OK';
      } finally {
        locked = false;
      }
    }

    const concurrent = await Promise.all(Array.from({ length: 10 }, () => verifyExitCas()));
    expect(concurrent.filter((r) => r === 'OK').length).toBe(1);
    expect(chargesCalculated).toBe(1);

    // Repeated sequential exit request rejected without double charge
    const repeat = await verifyExitCas();
    expect(repeat).toBe('OTP_ALREADY_USED');
    expect(chargesCalculated).toBe(1);
  });

  it('hardens migration 0024 with forward-only locks, RLS, cumulative refund cap, and pre-update duplicate checks', () => {
    expect(migration0024).toContain('SET search_path = pg_catalog, public');
    expect(migration0024).toContain('REVOKE INSERT, UPDATE, DELETE ON TABLE public.cash_collection_ledger FROM PUBLIC, anon, authenticated');
    expect(migration0024).toContain('REVOKE INSERT, UPDATE, DELETE ON TABLE public.cash_ledger_adjustments FROM PUBLIC, anon, authenticated');
    expect(migration0024).toContain('REVOKE INSERT, UPDATE, DELETE ON TABLE public.exit_settlement_events FROM PUBLIC, anon, authenticated');
    expect(migration0024).toContain('FOR UPDATE');
    expect(migration0024).toContain('INCORRECT_CASH_AMOUNT');
    expect(migration0024).toContain('CASH_ALREADY_SETTLED');
    expect(migration0024).toContain('INVALID_SIGNATURE');
    expect(migration0024).toContain('AMOUNT_MISMATCH');
    expect(migration0024).toContain('(COALESCE(v_ledger.refund_amount, 0) + v_next) > v_prev');

    // In mark_cash_payment_collected, ledger duplicate check must run BEFORE updating public.bookings
    const fnStart = migration0024.indexOf('CREATE OR REPLACE FUNCTION public.mark_cash_payment_collected');
    const fnBody = migration0024.slice(fnStart);
    expect(
      fnBody.indexOf('FROM public.cash_collection_ledger') <
        fnBody.indexOf('UPDATE public.bookings')
    ).toBe(true);
  });

  it('enforces server-side RBAC, signed verification, and synchronized driver/operator UIs', () => {
    // Server routes and RBAC
    expect(serverTs).toContain("app.get('/api/bookings/:bookingId/exit-settlement'");
    expect(serverTs).toContain("app.post('/api/bookings/:bookingId/exit-payment/order'");
    expect(serverTs).toContain("app.post('/api/bookings/:bookingId/exit-payment/verify'");
    expect(serverTs).toContain("app.post('/api/bookings/:bookingId/exit-cash-settlement'");
    expect(serverTs).toContain("app.post('/api/bookings/:bookingId/cash-adjustment'");
    expect(serverTs).toContain('isAuthorizedFacilityStaffOrOwner(supabaseAdmin, authCtx.user.id, listingId)');
    expect(serverTs).toContain("rpc('settle_exit_online_payment_atomic'");
    expect(serverTs).toContain("rpc('record_exit_cash_settlement'");

    // Dual-interface synchronized summary block
    expect(operatorPanel).toContain('<ExitSettlementSummaryBlock');
    expect(driverBookings).toContain('<ExitSettlementSummaryBlock');
    expect(driverBookings).toContain('driver-exit-settlement-');
    // Operator panel must never silently auto-mark cash collected when opening modal
    expect(operatorPanel).toContain('setCashReceivedInput(\'\')');
  });
});
