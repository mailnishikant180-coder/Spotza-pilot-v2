import { describe, expect, it } from 'bun:test';

// 1. 4-Digit OTP Generation & Security Validation
function generateFourDigitOtp(): string {
  const num = Math.floor(1000 + Math.random() * 9000);
  return String(num);
}

interface OtpState {
  otp: string;
  attempts: number;
  lockedUntil: number | null;
  isUsed: boolean;
}

function validateOtp(
  inputOtp: string,
  state: OtpState,
  nowMs: number
): { ok: boolean; error?: string } {
  if (state.isUsed) {
    return { ok: false, error: 'OTP_ALREADY_USED' };
  }
  if (state.lockedUntil && nowMs < state.lockedUntil) {
    return { ok: false, error: 'OTP_LOCKED_OUT' };
  }
  if (state.attempts >= 5) {
    return { ok: false, error: 'MAX_ATTEMPTS_EXCEEDED' };
  }
  if (inputOtp !== state.otp) {
    state.attempts += 1;
    if (state.attempts >= 5) {
      state.lockedUntil = nowMs + 15 * 60_000;
    }
    return { ok: false, error: 'INVALID_OTP' };
  }
  state.isUsed = true;
  return { ok: true };
}

// 2. Overtime & Grace Period Billing Calculation
function calculateOvertimeCharge(params: {
  hourlyRate: number;
  scheduledExitIso: string;
  actualExitIso: string;
}): { chargeableMinutes: number; extraCharge: number } {
  const scheduledMs = Date.parse(params.scheduledExitIso);
  const actualMs = Date.parse(params.actualExitIso);
  const diffMinutes = Math.max(0, Math.floor((actualMs - scheduledMs) / 60_000));
  const graceMinutes = 10;
  const chargeableMinutes = Math.max(0, diffMinutes - graceMinutes);

  // Formula: Extra charge = Original hourly rate * 1.10 * Chargeable minutes / 60
  const revisedHourlyRate = params.hourlyRate * 1.10;
  const extraCharge = Number(
    ((revisedHourlyRate * chargeableMinutes) / 60).toFixed(2)
  );

  return { chargeableMinutes, extraCharge };
}

// 3. Manual Bypass Automated Verification
function verifyManualBypass(params: {
  hasBooking: boolean;
  couponMatches: boolean;
  vehicleMatches: boolean;
  facilityMatches: boolean;
  isConfirmed: boolean;
  reasonCategory: string;
  writtenExplanation: string;
  gatekeeperAuthorized: boolean;
}): { result: 'verified' | 'rejected' | 'requires_review'; flags: { partner: boolean; admin: boolean } } {
  if (
    !params.hasBooking ||
    !params.couponMatches ||
    !params.vehicleMatches ||
    !params.facilityMatches ||
    !params.isConfirmed ||
    !params.gatekeeperAuthorized ||
    !params.reasonCategory
  ) {
    return {
      result: 'rejected',
      flags: { partner: true, admin: true },
    };
  }

  if (params.reasonCategory === 'other' && !params.writtenExplanation.trim()) {
    return {
      result: 'requires_review',
      flags: { partner: true, admin: true },
    };
  }

  return {
    result: 'verified',
    flags: { partner: true, admin: true },
  };
}

describe('SPOTZA Finalized Requirements (OTP, Overtime, Bypass & Refunds)', () => {
  it('generates valid 4-digit numeric OTPs and enforces single-use and max 5 attempts lockout', () => {
    const otp = generateFourDigitOtp();
    expect(otp.length).toBe(4);
    expect(Number(otp) >= 1000).toBe(true);
    expect(Number(otp) <= 9999).toBe(true);

    const state: OtpState = {
      otp,
      attempts: 0,
      lockedUntil: null,
      isUsed: false,
    };

    const now = Date.now();
    const wrong = validateOtp('0000', state, now);
    expect(wrong).toEqual({ ok: false, error: 'INVALID_OTP' });
    expect(state.attempts).toBe(1);

    // Fail 4 more times to reach 5 attempts
    for (let i = 0; i < 4; i += 1) {
      validateOtp('0000', state, now);
    }
    expect(state.attempts).toBe(5);
    expect(state.lockedUntil !== null).toBe(true);

    const lockedRes = validateOtp('0000', state, now);
    expect(lockedRes).toEqual({ ok: false, error: 'OTP_LOCKED_OUT' });

    // Correct OTP state test separately
    const freshState: OtpState = {
      otp: '7890',
      attempts: 0,
      lockedUntil: null,
      isUsed: false,
    };
    const success = validateOtp('7890', freshState, now);
    expect(success).toEqual({ ok: true });
    expect(freshState.isUsed).toBe(true);

    const reused = validateOtp('7890', freshState, now);
    expect(reused).toEqual({ ok: false, error: 'OTP_ALREADY_USED' });
  });

  it('calculates per-minute overtime charge with 10% uplift and 10-minute grace period', () => {
    // Hourly rate ₹60. Scheduled exit exceeded by 15 mins. Grace = 10 mins -> chargeable = 5 mins.
    // Revised hourly rate = 60 * 1.10 = 66. Extra charge = 66 * 5 / 60 = 5.50.
    const scheduled = '2026-12-20T12:00:00Z';
    const actual = '2026-12-20T12:15:00Z'; // 15 mins late

    const res = calculateOvertimeCharge({
      hourlyRate: 60,
      scheduledExitIso: scheduled,
      actualExitIso: actual,
    });

    expect(res.chargeableMinutes).toBe(5);
    expect(res.extraCharge).toBe(5.50);

    // Within grace (8 mins late) -> 0 chargeable minutes
    const resGrace = calculateOvertimeCharge({
      hourlyRate: 60,
      scheduledExitIso: scheduled,
      actualExitIso: '2026-12-20T12:08:00Z',
    });
    expect(resGrace.chargeableMinutes).toBe(0);
    expect(resGrace.extraCharge).toBe(0);
  });

  it('verifies manual bypass and automatically sets partner and admin flags', () => {
    const validBypass = verifyManualBypass({
      hasBooking: true,
      couponMatches: true,
      vehicleMatches: true,
      facilityMatches: true,
      isConfirmed: true,
      reasonCategory: 'network_failure',
      writtenExplanation: '',
      gatekeeperAuthorized: true,
    });
    expect(validBypass.result).toBe('verified');
    expect(validBypass.flags).toEqual({ partner: true, admin: true });

    const invalidBypass = verifyManualBypass({
      hasBooking: false,
      couponMatches: false,
      vehicleMatches: false,
      facilityMatches: false,
      isConfirmed: false,
      reasonCategory: 'network_failure',
      writtenExplanation: '',
      gatekeeperAuthorized: false,
    });
    expect(invalidBypass.result).toBe('rejected');
    expect(invalidBypass.flags).toEqual({ partner: true, admin: true });

    const otherRequiresReview = verifyManualBypass({
      hasBooking: true,
      couponMatches: true,
      vehicleMatches: true,
      facilityMatches: true,
      isConfirmed: true,
      reasonCategory: 'other',
      writtenExplanation: '   ',
      gatekeeperAuthorized: true,
    });
    expect(otherRequiresReview.result).toBe('requires_review');
  });
});
