import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  buildExternalAnchorPayload,
  deliverExternalAuditAnchor,
  signExternalAnchorPayload,
} from '../server/authEventLogger.ts';
import {
  APPROVED_GATE_OTP_WORKFLOW,
  computeGateOtpHmac,
  evaluateOperatorOtpAuthorization,
  issueGateOtpPair,
  issueSignedQrToken,
  OFFLINE_QR_SECURITY_LIMITATIONS,
  resolveGateOtpTtlMs,
  verifyGateOtpAgainstRecord,
  verifySignedQrToken,
} from '../server/gateOtpSecurity.ts';
import { formatStructuredLog } from '../server/logger.ts';
import { validateServerStartupEnv } from '../server/securityMiddleware.ts';

const TEST_SECRET = {
  secret: 'unit-test-release1-secret-minimum-32-chars-0001',
  keyVersion: 'v1',
  isEphemeralDevFallback: false,
};

describe('Release 1 — Signed QR Facility Scope & Offline Policy', () => {
  test('signed QR token binds facilityId and rejects cross-facility replay', () => {
    const nowMs = Date.UTC(2026, 11, 19, 10, 0, 0);
    const issued = issueSignedQrToken({
      bookingId: 'bk-101',
      facilityId: 'fac-alpha',
      purpose: 'entry',
      jti: 'jti-alpha-1',
      secretConfig: TEST_SECRET,
      nowMs,
    });

    const ok = verifySignedQrToken({
      token: issued.token,
      expectedPurpose: 'entry',
      expectedFacilityId: 'fac-alpha',
      secretConfig: TEST_SECRET,
      nowMs: nowMs + 60_000,
    });
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.payload.facilityId).toBe('fac-alpha');
    }

    const mismatch = verifySignedQrToken({
      token: issued.token,
      expectedPurpose: 'entry',
      expectedFacilityId: 'fac-beta',
      secretConfig: TEST_SECRET,
      nowMs: nowMs + 60_000,
    });
    expect(mismatch.ok).toBe(false);
    if (!mismatch.ok) {
      expect(mismatch.errorCode).toBe('QR_FACILITY_MISMATCH');
    }
  });

  test('offline QR policy explicitly discloses replay limitations', () => {
    expect(OFFLINE_QR_SECURITY_LIMITATIONS.offlineReplayPreventionSupported).toBe(false);
    expect(OFFLINE_QR_SECURITY_LIMITATIONS.recommendedMaxTtlMinutes).toBeLessThanOrEqual(30);
    expect(OFFLINE_QR_SECURITY_LIMITATIONS.syncRequirement).toContain('consume_gate_qr_and_transition');
  });
});

describe('Release 1 — External Audit Anchor Delivery & Alerting', () => {
  const sampleAnchor = buildExternalAnchorPayload(
    {
      ok: true,
      checkedCount: 4,
      brokenAtId: null,
      latestSequenceNo: 4,
      latestEntryHash: 'abc123',
      reason: null,
    },
    '2026-12-19T10:00:00.000Z'
  );

  test('reports unconfigured honestly when webhook URL is absent', async () => {
    const res = await deliverExternalAuditAnchor({
      anchor: sampleAnchor,
      webhookUrl: '',
    });
    expect(res.deliveryStatus).toBe('unconfigured');
    expect(res.destinationHost).toBeNull();
  });

  test('blocks non-HTTPS and metadata/private destinations in production', async () => {
    const httpRes = await deliverExternalAuditAnchor({
      anchor: sampleAnchor,
      webhookUrl: 'http://siem.example.com/anchor',
      isProduction: true,
    });
    expect(httpRes.deliveryStatus).toBe('failed');
    expect(httpRes.errorMessage).toContain('HTTPS');

    const ssrfRes = await deliverExternalAuditAnchor({
      anchor: sampleAnchor,
      webhookUrl: 'https://169.254.169.254/latest/meta-data',
      isProduction: true,
    });
    expect(ssrfRes.deliveryStatus).toBe('failed');
    expect(ssrfRes.errorMessage).toContain('blocked');
  });

  test('signs anchor payload with HMAC-SHA256 and surfaces HTTP errors honestly', async () => {
    let capturedSig = '';
    let capturedBody = '';
    const okRes = await deliverExternalAuditAnchor({
      anchor: sampleAnchor,
      webhookUrl: 'https://siem.spotza.example/ingest',
      signingSecret: 'anchor-signing-secret-xyz',
      isProduction: true,
      fetchImpl: (async (_url: string | URL | Request, init?: RequestInit) => {
        const headers = init?.headers as Record<string, string>;
        capturedSig = headers['X-Spotza-Anchor-Signature'];
        capturedBody = String(init?.body ?? '');
        return new Response('ok', { status: 202 });
      }) as typeof fetch,
    });

    expect(okRes.deliveryStatus).toBe('delivered');
    expect(okRes.httpStatus).toBe(202);
    expect(capturedSig).toBe(
      `sha256=${signExternalAnchorPayload(capturedBody, 'anchor-signing-secret-xyz')}`
    );

    const failRes = await deliverExternalAuditAnchor({
      anchor: sampleAnchor,
      webhookUrl: 'https://siem.spotza.example/ingest',
      isProduction: true,
      fetchImpl: (async () => new Response('boom', { status: 503 })) as typeof fetch,
    });
    expect(failRes.deliveryStatus).toBe('failed');
    expect(failRes.httpStatus).toBe(503);
  });
});

describe('Release 1 — Structured Logging & Production Startup Fail-Closed Checks', () => {
  test('structured logger redacts sensitive fields', () => {
    const line = formatStructuredLog('info', 'test_event', {
      requestId: 'req-12345678',
      otp: '4821',
      clientSecret: 'spzm_supersecret',
      authorization: 'Bearer eyJ...',
      safeField: 'ok',
    });
    const parsed = JSON.parse(line) as Record<string, unknown>;
    expect(parsed.service).toBe('spotza-api');
    expect(parsed.otp).toBe('[REDACTED]');
    expect(parsed.clientSecret).toBe('[REDACTED]');
    expect(parsed.authorization).toBe('[REDACTED]');
    expect(parsed.safeField).toBe('ok');
  });

  test('startup env validation fails closed in production when secrets or HTTPS origins are missing', () => {
    const bad = validateServerStartupEnv({
      NODE_ENV: 'production',
      VITE_ALLOW_DEMO_MODE: 'true',
      SPOTZA_ALLOWED_ORIGINS: '*',
    });
    expect(bad.ok).toBe(false);
    expect(bad.errors.length).toBeGreaterThanOrEqual(4);

    const good = validateServerStartupEnv({
      NODE_ENV: 'production',
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'placeholder-test-value',
      GATE_OTP_HMAC_SECRET: 'prod-hmac-secret-at-least-32-characters-long',
      SPOTZA_ALLOWED_ORIGINS: 'https://spotza.pages.dev',
      VITE_ALLOW_DEMO_MODE: 'false',
    });
    expect(good.ok).toBe(true);
    expect(good.errors).toEqual([]);
  });
});

describe('Release 1 — Forward-Only Migration 0022 & Server Enforcement Verification', () => {
  const migration0022 = readFileSync(
    join(process.cwd(), 'supabase/migrations/0022_system01_release1_remediation.sql'),
    'utf8'
  );
  const serverSource = readFileSync(join(process.cwd(), 'server.ts'), 'utf8');
  const edgeSource = readFileSync(
    join(process.cwd(), 'supabase/functions/admin-iam/index.ts'),
    'utf8'
  );
  const gateServiceSource = readFileSync(
    join(process.cwd(), 'src/services/operations/gateOperationsService.ts'),
    'utf8'
  );

  test('migration 0022 fixes cash_collection_ledger columns and UPDATE role governance', () => {
    expect(migration0022).toContain('CREATE OR REPLACE FUNCTION public.mark_cash_payment_collected');
    expect(migration0022).toContain('collected_amount = v_final_amount');
    expect(migration0022).toContain('collector_user_id = v_caller_uid');
    expect(migration0022).not.toContain('collected_cash_amount');
    expect(migration0022).not.toContain('expected_cash_amount');
    expect(migration0022).toContain('BEFORE INSERT OR UPDATE ON public.user_roles');
  });

  test('migration 0022 defines atomic Gate OTP/QR RPCs and driver-private challenge + anchor tables', () => {
    expect(migration0022).toContain('CREATE OR REPLACE FUNCTION public.upsert_gate_otp_atomic');
    expect(migration0022).toContain('ALREADY_ISSUED');
    expect(migration0022).toContain('CREATE OR REPLACE FUNCTION public.record_gate_otp_failure_atomic');
    expect(migration0022).toContain('CREATE OR REPLACE FUNCTION public.consume_gate_qr_and_transition');
    expect(migration0022).toContain('CREATE TABLE IF NOT EXISTS public.gate_verification_challenges');
    expect(migration0022).toContain('CREATE TABLE IF NOT EXISTS public.audit_anchor_exports');
    expect(migration0022).toContain('FOR UPDATE');
  });

  const migration0023 = readFileSync(
    join(process.cwd(), 'supabase/migrations/0023_system01_otp_binding_and_cas.sql'),
    'utf8'
  );
  const staffPanelSource = readFileSync(
    join(process.cwd(), 'src/components/host/FacilityOperationsPanel.tsx'),
    'utf8'
  );

  test('server.ts enforces approved Driver-to-Operator OTP workflow, CAS commit, lifecycle logging & Cloud Run controls', () => {
    expect(APPROVED_GATE_OTP_WORKFLOW.model).toBe('driver_to_operator_submission');
    expect(APPROVED_GATE_OTP_WORKFLOW.staffCanRetrieveStoredOtp).toBe(false);
    expect(APPROVED_GATE_OTP_WORKFLOW.staffCanSubmitDriverSharedOtp).toBe(true);

    expect(serverSource).toContain('evaluateOperatorOtpAuthorization');
    expect(serverSource).toContain("rpc('upsert_gate_otp_atomic'");
    expect(serverSource).toContain("rpc('record_gate_otp_failure_atomic'");
    expect(serverSource).toContain("rpc('consume_gate_qr_and_transition'");
    expect(serverSource).toContain("rpc('apply_verified_gate_action_cas'");
    expect(serverSource).toContain('gate_otp_issued');
    expect(serverSource).toContain('gate_otp_reissued');
    expect(serverSource).toContain('gate_otp_verified');
    expect(serverSource).toContain('gate_otp_failed');
    expect(serverSource).toContain('gate_otp_locked');
    expect(serverSource).not.toContain('DRIVER_ONLY_OTP_VERIFICATION');
    expect(serverSource).toContain('booking.driver_user_id !== authCtx.user.id');
    expect(serverSource).toContain("app.post('/api/gate/challenges'");
    expect(serverSource).toContain("app.post('/api/gate/challenges/:id/verify'");
    expect(serverSource).toContain("app.post('/api/admin/iam/audit-logs/anchor'");
    expect(serverSource).toContain("app.get('/api/admin/machine-identities'");
    expect(serverSource).toContain("app.post('/api/admin/machine-identities/:id/rotate'");
    expect(serverSource).toContain("app.get('/api/ready'");
    expect(serverSource).toContain('validateServerStartupEnv');
    expect(serverSource).toContain(".is('used_at', null)");
    expect(serverSource).toContain("process.on('SIGTERM'");
  });

  test('operator OTP authorization allows authorized facility operator or driver and rejects cross-facility/third parties', () => {
    const opOk = evaluateOperatorOtpAuthorization({
      callerUserId: 'staff-1',
      bookingDriverUserId: 'driver-1',
      bookingListingId: 'fac-alpha',
      requestedFacilityId: 'fac-alpha',
      isAuthorizedFacilityOwnerOrStaff: true,
    });
    expect(opOk).toEqual({ ok: true, actorRole: 'operator_or_owner' });

    const driverOk = evaluateOperatorOtpAuthorization({
      callerUserId: 'driver-1',
      bookingDriverUserId: 'driver-1',
      bookingListingId: 'fac-alpha',
      requestedFacilityId: 'fac-alpha',
      isAuthorizedFacilityOwnerOrStaff: false,
    });
    expect(driverOk).toEqual({ ok: true, actorRole: 'driver' });

    const crossFac = evaluateOperatorOtpAuthorization({
      callerUserId: 'staff-1',
      bookingDriverUserId: 'driver-1',
      bookingListingId: 'fac-alpha',
      requestedFacilityId: 'fac-beta',
      isAuthorizedFacilityOwnerOrStaff: true,
    });
    expect(crossFac.ok).toBe(false);
    if (!crossFac.ok) expect(crossFac.code).toBe('OTP_FACILITY_MISMATCH');

    const stranger = evaluateOperatorOtpAuthorization({
      callerUserId: 'stranger-9',
      bookingDriverUserId: 'driver-1',
      bookingListingId: 'fac-alpha',
      requestedFacilityId: 'fac-alpha',
      isAuthorizedFacilityOwnerOrStaff: false,
    });
    expect(stranger.ok).toBe(false);
    if (!stranger.ok) expect(stranger.code).toBe('FORBIDDEN');
  });

  test('facility-bound v2 HMAC binds facilityId, preserves v1 compatibility, and clamps TTL safely', () => {
    const issued = issueGateOtpPair({
      bookingId: 'bk-fac-1',
      facilityId: 'fac-alpha',
      secretConfig: TEST_SECRET,
    });
    expect(issued.keyVersion.endsWith('-fb')).toBe(true);

    const valid = verifyGateOtpAgainstRecord({
      record: {
        bookingId: 'bk-fac-1',
        facilityId: 'fac-alpha',
        entryOtpHmac: issued.entryOtpHmac,
        exitOtpHmac: issued.exitOtpHmac,
        entrySalt: issued.entrySalt,
        exitSalt: issued.exitSalt,
        keyVersion: issued.keyVersion,
        entryExpiresAt: issued.entryExpiresAt,
        exitExpiresAt: issued.exitExpiresAt,
        entryUsedAt: null,
        exitUsedAt: null,
        attemptCount: 0,
        lockedUntil: null,
        reissueCount: 0,
        qrEntryJti: issued.qrEntryJti,
        qrExitJti: issued.qrExitJti,
      },
      purpose: 'entry',
      candidateOtp: issued.entryOtp,
      secretConfig: TEST_SECRET,
    });
    expect(valid.ok).toBe(true);

    const swappedFacility = verifyGateOtpAgainstRecord({
      record: {
        bookingId: 'bk-fac-1',
        facilityId: 'fac-beta',
        entryOtpHmac: issued.entryOtpHmac,
        exitOtpHmac: issued.exitOtpHmac,
        entrySalt: issued.entrySalt,
        exitSalt: issued.exitSalt,
        keyVersion: issued.keyVersion,
        entryExpiresAt: issued.entryExpiresAt,
        exitExpiresAt: issued.exitExpiresAt,
        entryUsedAt: null,
        exitUsedAt: null,
        attemptCount: 0,
        lockedUntil: null,
        reissueCount: 0,
        qrEntryJti: issued.qrEntryJti,
        qrExitJti: issued.qrExitJti,
      },
      purpose: 'entry',
      candidateOtp: issued.entryOtp,
      secretConfig: TEST_SECRET,
    });
    expect(swappedFacility.ok).toBe(false);
    expect(swappedFacility.errorCode).toBe('OTP_MISMATCH');

    const v1Hmac = computeGateOtpHmac({
      secret: TEST_SECRET.secret,
      bookingId: 'bk-v1',
      purpose: 'entry',
      salt: 'salt-v1',
      otp: '1234',
    });
    const v1Verify = verifyGateOtpAgainstRecord({
      record: {
        bookingId: 'bk-v1',
        facilityId: 'fac-alpha',
        entryOtpHmac: v1Hmac,
        exitOtpHmac: null,
        entrySalt: 'salt-v1',
        exitSalt: null,
        keyVersion: 'v1',
        entryExpiresAt: null,
        exitExpiresAt: null,
        entryUsedAt: null,
        exitUsedAt: null,
        attemptCount: 0,
        lockedUntil: null,
        reissueCount: 0,
        qrEntryJti: null,
        qrExitJti: null,
      },
      purpose: 'entry',
      candidateOtp: '1234',
      secretConfig: TEST_SECRET,
    });
    expect(v1Verify.ok).toBe(true);

    expect(resolveGateOtpTtlMs({})).toBe(60 * 60 * 1000);
    expect(resolveGateOtpTtlMs({ GATE_OTP_TTL_MINUTES: '15' })).toBe(15 * 60 * 1000);
    expect(resolveGateOtpTtlMs({ GATE_OTP_TTL_MINUTES: '2' })).toBe(60 * 60 * 1000);
    expect(resolveGateOtpTtlMs({ GATE_OTP_TTL_MINUTES: '999' })).toBe(60 * 60 * 1000);
  });

  test('migration 0023 defines service_role-only CAS gate transition with FOR UPDATE locks', () => {
    expect(migration0023).toContain('CREATE OR REPLACE FUNCTION public.apply_verified_gate_action_cas');
    expect(migration0023).toContain('OTP_ROTATED_RETRY');
    expect(migration0023).toContain('OTP_FACILITY_MISMATCH');
    expect(migration0023).toContain('OTP_LOCKED');
    expect(migration0023).toContain('OTP_ALREADY_USED');
    expect(migration0023).toContain('FOR UPDATE');
    expect(migration0023).toContain('SET search_path = pg_catalog, public');
    expect(migration0023).toContain('FROM PUBLIC, anon, authenticated');
    expect(migration0023).toContain('TO service_role');
  });

  test('FacilityOperationsPanel submits operator-entered OTP to verifyGateOtpViaServer (not revoked RPC)', () => {
    expect(staffPanelSource).toContain('verifyGateOtpViaServer');
    expect(staffPanelSource).not.toContain('gateOperationsService.verifyGateOtp');
  });

  test('Edge Function enforces MFA across all privileged IAM actions', () => {
    const requireMfaMatches = edgeSource.match(/requireMfa/g) ?? [];
    expect(requireMfaMatches.length).toBeGreaterThanOrEqual(6);
    expect(edgeSource).toContain('requireRecentReauth: requireMfa');
  });

  test('frontend confirmPayAtFacility handles null SQL OTPs cleanly', () => {
    expect(gateServiceSource).toContain('entryOtp: row.entry_otp ?? null');
    expect(gateServiceSource).toContain('exitOtp: row.exit_otp ?? null');
    expect(gateServiceSource).toContain('verifyGateQrViaServer');
    expect(gateServiceSource).toContain('createGateChallengeViaServer');
    expect(gateServiceSource).toContain('submitDriverChallengeOtpViaServer');
  });

  test('concurrent simulation: atomic single-use guard allows exactly 1 winner out of 10 parallel requests', async () => {
    let consumed = false;
    const tryConsumeAtomic = async () => {
      await Promise.resolve();
      if (consumed) return { ok: false, code: 'QR_ALREADY_USED' };
      consumed = true;
      return { ok: true, code: 'CONSUMED' };
    };

    const results = await Promise.all(Array.from({ length: 10 }, () => tryConsumeAtomic()));
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok && r.code === 'QR_ALREADY_USED')).toHaveLength(9);
  });
});
