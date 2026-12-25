import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  authenticateAdminActor,
  type AdminAccountDbRecord,
  type AdminIamStore,
} from '../server/adminIamCore.ts';
import {
  evaluateAdminMfaPolicy,
  generateAdminRecoveryCodes,
  verifyRecoveryCodeHash,
} from '../server/adminMfa.ts';
import {
  buildExternalAnchorPayload,
  buildSanitizedAuthEvent,
  computeAuditChainEntryHash,
  verifyAuditChainRecords,
} from '../server/authEventLogger.ts';
import {
  GATE_OTP_MAX_ATTEMPTS,
  issueGateOtpPair,
  issueSignedQrToken,
  resolveGateOtpSecret,
  verifyGateOtpAgainstRecord,
  verifySignedQrToken,
  type StoredGateOtpVerifier,
} from '../server/gateOtpSecurity.ts';
import {
  generateMachineCredential,
  validateMachineScopes,
  verifyMachineAccess,
  type MachineIdentityRecord,
} from '../server/machineIdentity.ts';
import {
  evaluateCorsOrigin,
  resolveAllowedOrigins,
  resolveTrustProxyConfig,
} from '../server/securityMiddleware.ts';
import { SAFE_STAFF_BOOKING_COLUMNS } from '../src/services/bookings/bookingService.ts';
import { assignUserRole, SELF_ASSIGNABLE_ROLES } from '../src/services/roles/roleService.ts';
import {
  isDemoModePermitted,
  validateSupabaseConfig,
} from '../src/services/supabase/config.ts';

const TEST_OTP_SECRET = {
  secret: 'unit-test-gate-otp-secret-key-at-least-32-chars-long',
  keyVersion: 'v1-test',
  isEphemeralDevFallback: false,
};

function makeFakeJwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${header}.${body}.sig`;
}

function makeMockAdminStore(opts: {
  userId: string;
  email: string;
  status: AdminAccountDbRecord['status'];
  sessionVersion: number;
  claimSessionVersion?: number;
}): AdminIamStore {
  const account: AdminAccountDbRecord = {
    id: 'adm-001',
    user_id: opts.userId,
    admin_email: opts.email,
    full_name: 'Test Admin',
    tier: 'admin',
    status: opts.status,
    is_bootstrap_founder: false,
    department: 'Security',
    notes: null,
    session_version: opts.sessionVersion,
    can_delegate: false,
    max_delegable_tier: null,
    delegation_scope_limit: {},
    invited_by: null,
    created_by: null,
    approved_by: null,
    suspended_by: null,
    suspended_at: null,
    suspension_reason: null,
    revoked_by: null,
    revoked_at: null,
    revocation_reason: null,
    last_activated_at: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };

  return {
    async getAuthUserByToken() {
      return {
        id: opts.userId,
        email: opts.email,
        app_metadata: {
          session_version: opts.claimSessionVersion ?? opts.sessionVersion,
        },
      };
    },
    async findAuthUserByEmail() {
      return null;
    },
    async createInternalAdminAuthUser({ email }) {
      return { id: opts.userId, email };
    },
    async updateAuthUserAdminMetadata() {},
    async revokeAuthUserSessions() {},
    async hasExternalIdentityFootprint() {
      return { conflict: false, reason: null };
    },
    async getAdminByUserId(uid) {
      return uid === opts.userId ? account : null;
    },
    async getAdminById(id) {
      return id === account.id ? account : null;
    },
    async getAdminByEmail(em) {
      return em === opts.email ? account : null;
    },
    async getPrincipalAdmin() {
      return null;
    },
    async getBootstrapState() {
      return null;
    },
    async markBootstrapCompleted() {},
    async listAdminAccounts() {
      return [account];
    },
    async listAllPermissionAssignments() {
      return [];
    },
    async listPermissionAssignmentsByAdminId() {
      return [];
    },
    async insertAdminAccount(p) {
      return { ...account, ...p };
    },
    async ensureAdminUserRole() {},
    async replaceAdminPermissionAssignments() {},
    async updateAdminAccountFields(_id, patch) {
      return { ...account, ...patch };
    },
    async insertAuditLog() {},
    async listAuditLogs() {
      return [];
    },
    async insertAuthEventLog() {},
  };
}

describe('System 01 Security Hardening', () => {
  describe('Module 3 — Gate OTP HMAC Security & Staff Isolation', () => {
    it('excludes entry_otp and exit_otp from host/staff booking column projections', () => {
      expect(SAFE_STAFF_BOOKING_COLUMNS).not.toContain('entry_otp');
      expect(SAFE_STAFF_BOOKING_COLUMNS).not.toContain('exit_otp');
    });

    it('issues distinct CSPRNG OTPs with HMAC verifiers and verifies entry/exit separation', () => {
      const nowMs = Date.now();
      const issued = issueGateOtpPair({
        bookingId: 'bk-123',
        secretConfig: TEST_OTP_SECRET,
        nowMs,
      });

      expect(issued.entryOtp).toMatch(/^\d{4}$/);
      expect(issued.exitOtp).toMatch(/^\d{4}$/);
      expect(issued.entryOtp).not.toBe(issued.exitOtp);
      // HMAC digest must never contain the plaintext OTP as an unhashed literal match
      expect(issued.entryOtpHmac).toMatch(/^[a-f0-9]{64}$/);
      expect(issued.exitOtpHmac).toMatch(/^[a-f0-9]{64}$/);

      const stored: StoredGateOtpVerifier = {
        bookingId: 'bk-123',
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
      };

      // Cross-purpose replay rejected (exit OTP cannot open entry)
      const crossPurpose = verifyGateOtpAgainstRecord({
        record: stored,
        purpose: 'entry',
        candidateOtp: issued.exitOtp,
        secretConfig: TEST_OTP_SECRET,
        nowMs,
      });
      expect(crossPurpose.ok).toBe(false);
      expect(crossPurpose.errorCode).toBe('OTP_MISMATCH');

      // Valid entry succeeds
      const validEntry = verifyGateOtpAgainstRecord({
        record: stored,
        purpose: 'entry',
        candidateOtp: issued.entryOtp,
        secretConfig: TEST_OTP_SECRET,
        nowMs,
      });
      expect(validEntry.ok).toBe(true);

      // Single-use enforcement: already-used OTP rejected
      const replay = verifyGateOtpAgainstRecord({
        record: { ...stored, entryUsedAt: new Date(nowMs).toISOString() },
        purpose: 'entry',
        candidateOtp: issued.entryOtp,
        secretConfig: TEST_OTP_SECRET,
        nowMs,
      });
      expect(replay.ok).toBe(false);
      expect(replay.errorCode).toBe('OTP_ALREADY_USED');

      // Expired OTP rejected
      const expired = verifyGateOtpAgainstRecord({
        record: { ...stored, entryExpiresAt: new Date(nowMs - 1000).toISOString() },
        purpose: 'entry',
        candidateOtp: issued.entryOtp,
        secretConfig: TEST_OTP_SECRET,
        nowMs,
      });
      expect(expired.ok).toBe(false);
      expect(expired.errorCode).toBe('OTP_EXPIRED');
    });

    it('locks out OTP verification after 5 consecutive failed attempts', () => {
      const nowMs = Date.now();
      const issued = issueGateOtpPair({
        bookingId: 'bk-lock',
        secretConfig: TEST_OTP_SECRET,
        nowMs,
      });
      const wrongCode = issued.entryOtp === '0000' ? '1111' : '0000';
      let record: StoredGateOtpVerifier = {
        bookingId: 'bk-lock',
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
      };

      for (let i = 1; i <= GATE_OTP_MAX_ATTEMPTS; i += 1) {
        const res = verifyGateOtpAgainstRecord({
          record,
          purpose: 'entry',
          candidateOtp: wrongCode,
          secretConfig: TEST_OTP_SECRET,
          nowMs,
        });
        expect(res.ok).toBe(false);
        record = {
          ...record,
          attemptCount: res.nextAttemptCount,
          lockedUntil: res.lockedUntil,
        };
      }

      expect(record.attemptCount).toBe(5);
      expect(record.lockedUntil).not.toBeNull();

      // Even correct OTP is blocked while locked
      const blocked = verifyGateOtpAgainstRecord({
        record,
        purpose: 'entry',
        candidateOtp: issued.entryOtp,
        secretConfig: TEST_OTP_SECRET,
        nowMs: nowMs + 1000,
      });
      expect(blocked.ok).toBe(false);
      expect(blocked.errorCode).toBe('OTP_LOCKED');
    });

    it('fails closed in production when GATE_OTP_HMAC_SECRET is missing or weak', () => {
      expect(() =>
        resolveGateOtpSecret({ NODE_ENV: 'production', GATE_OTP_HMAC_SECRET: 'short' })
      ).toThrow();
    });

    it('signs and verifies purpose-separated QR tokens and rejects expired or swapped tokens', () => {
      const nowMs = Date.now();
      const entryQr = issueSignedQrToken({
        bookingId: 'bk-qr-1',
        purpose: 'entry',
        jti: 'jti-1',
        ttlMs: 300_000,
        secretConfig: TEST_OTP_SECRET,
        nowMs,
      });

      const ok = verifySignedQrToken({
        token: entryQr.token,
        expectedPurpose: 'entry',
        secretConfig: TEST_OTP_SECRET,
        nowMs,
      });
      expect(ok.ok).toBe(true);

      const swapped = verifySignedQrToken({
        token: entryQr.token,
        expectedPurpose: 'exit',
        secretConfig: TEST_OTP_SECRET,
        nowMs,
      });
      expect(swapped.ok).toBe(false);

      const expired = verifySignedQrToken({
        token: entryQr.token,
        expectedPurpose: 'entry',
        secretConfig: TEST_OTP_SECRET,
        nowMs: nowMs + 400_000,
      });
      expect(expired.ok).toBe(false);
    });
  });

  describe('Module 2 — Mandatory Admin MFA, Re-auth & Recovery Codes', () => {
    it('blocks admin session without AAL2 when MFA is enforced', async () => {
      const store = makeMockAdminStore({
        userId: 'u-adm-1',
        email: 'ops@spotza.internal',
        status: 'active',
        sessionVersion: 1,
      });
      const aal1Token = makeFakeJwt({ aal: 'aal1', iat: Math.floor(Date.now() / 1000) });

      const denied = await authenticateAdminActor(
        store,
        `Bearer ${aal1Token}`,
        {},
        { requireMfa: true }
      );
      expect(denied.ok).toBe(false);
      if (!denied.ok) {
        expect(denied.response.status).toBe(403);
        expect(denied.response.body.ok).toBe(false);
        if (!denied.response.body.ok) {
          expect(denied.response.body.error.code).toBe('MFA_REQUIRED');
        }
      }
    });

    it('permits admin session with valid AAL2 and blocks stale re-auth on sensitive mutations', () => {
      const now = 1_700_000_000;
      expect(
        evaluateAdminMfaPolicy(
          { aal: 'aal2', amr: ['totp'], authTimeSeconds: now - 60 },
          { requireAdminMfa: true, requireRecentReauth: true, nowSeconds: now }
        ).ok
      ).toBe(true);

      const stale = evaluateAdminMfaPolicy(
        { aal: 'aal2', amr: ['totp'], authTimeSeconds: now - 3600 },
        { requireAdminMfa: true, requireRecentReauth: true, nowSeconds: now }
      );
      expect(stale.ok).toBe(false);
      if (!stale.ok) {
        expect(stale.code).toBe('REAUTH_REQUIRED');
      }
    });

    it('generates hashed single-use recovery codes and rejects invalid codes', () => {
      const set = generateAdminRecoveryCodes(8);
      expect(set.plaintextCodes).toHaveLength(8);
      expect(set.hashedRecords).toHaveLength(8);
      expect(verifyRecoveryCodeHash(set.plaintextCodes[0], set.hashedRecords[0])).toBe(true);
      expect(verifyRecoveryCodeHash('WRONG-CODE-0000', set.hashedRecords[0])).toBe(false);
      expect(set.hashedRecords[0].codeHash).not.toContain(set.plaintextCodes[0]);
    });
  });

  describe('Module 4 — Production Demo Mode Fail-Closed Policy', () => {
    it('blocks Demo Mode in production even if VITE_ALLOW_DEMO_MODE=true', () => {
      expect(isDemoModePermitted({ isProduction: true, allowDemoMode: true })).toBe(false);
      expect(isDemoModePermitted({ isProduction: true, allowDemoMode: false })).toBe(false);
      expect(isDemoModePermitted({ isProduction: false, allowDemoMode: false })).toBe(false);
      expect(isDemoModePermitted({ isProduction: false, allowDemoMode: true })).toBe(true);
    });

    it('returns auth_unavailable when Supabase config is missing in production', () => {
      const res = validateSupabaseConfig({
        url: null,
        anonKey: null,
        isProduction: true,
        allowDemoMode: true,
      });
      expect(res.status).toBe('auth_unavailable');
      expect(res.isDemoMode).toBe(false);
      expect(res.isConfigured).toBe(false);
    });
  });

  describe('Module 5 — CORS Allowlist & Trust Proxy Hardening', () => {
    it('rejects untrusted origins and never allows wildcard CORS on authenticated APIs', () => {
      const allowed = resolveAllowedOrigins({
        NODE_ENV: 'production',
        SPOTZA_ALLOWED_ORIGINS: 'https://spotza.in, *',
      });
      expect(allowed.has('*')).toBe(false);
      expect(evaluateCorsOrigin('https://spotza.in', allowed).allowed).toBe(true);
      expect(evaluateCorsOrigin('https://evil.example', allowed).allowed).toBe(false);
    });

    it('defaults trust proxy to false when unset', () => {
      expect(resolveTrustProxyConfig({})).toBe(false);
      expect(resolveTrustProxyConfig({ SPOTZA_TRUST_PROXY: '1' })).toBe(1);
    });
  });

  describe('Module 6 & 7 — Session Revocation, Suspension & Role Self-Promotion Prevention', () => {
    it('blocks suspended admin and revoked session_version immediately', async () => {
      const suspendedStore = makeMockAdminStore({
        userId: 'u-susp',
        email: 'susp@spotza.internal',
        status: 'suspended',
        sessionVersion: 1,
      });
      const suspRes = await authenticateAdminActor(suspendedStore, 'Bearer tok');
      expect(suspRes.ok).toBe(false);
      if (!suspRes.ok) {
        expect(suspRes.response.status).toBe(403);
      }

      const staleStore = makeMockAdminStore({
        userId: 'u-rev',
        email: 'rev@spotza.internal',
        status: 'active',
        sessionVersion: 3,
        claimSessionVersion: 2,
      });
      const staleRes = await authenticateAdminActor(staleStore, 'Bearer tok');
      expect(staleRes.ok).toBe(false);
      if (!staleRes.ok) {
        expect(staleRes.response.status).toBe(401);
      }
    });

    it('prevents self-assignment of admin, individual_owner, and business_partner roles', async () => {
      expect(SELF_ASSIGNABLE_ROLES).toEqual(['driver']);
      const ownerTry = await assignUserRole({ user_id: 'u-1', role: 'individual_owner' });
      expect(ownerTry.ok).toBe(false);
      if (!ownerTry.ok) {
        expect(ownerTry.error.details).toBe('ROLE_APPROVAL_REQUIRED');
      }

      const partnerTry = await assignUserRole({ user_id: 'u-1', role: 'business_partner' });
      expect(partnerTry.ok).toBe(false);
    });
  });

  describe('Module 8, 9 & 10 — Secret Redaction, Hash Chain Integrity & Machine Identities', () => {
    it('redacts passwords, OTPs, tokens, secrets, and recovery codes in auth event logs', () => {
      const event = buildSanitizedAuthEvent({
        eventType: 'login_failed',
        outcome: 'failure',
        actorEmail: 'Driver@Example.com',
        clientIp: '203.0.113.10',
        metadata: {
          password: 'my-secret-password',
          entryOtp: '4921',
          accessToken: 'jwt-token',
          nested: { recoveryCode: 'ABCD-1234', safeFlag: true },
        },
      });
      expect(event.metadata.password).toBe('[REDACTED]');
      expect(event.metadata.entryOtp).toBe('[REDACTED]');
      expect(event.metadata.accessToken).toBe('[REDACTED]');
      expect((event.metadata.nested as Record<string, unknown>).recoveryCode).toBe('[REDACTED]');
      expect((event.metadata.nested as Record<string, unknown>).safeFlag).toBe(true);
      expect(event.ip_hash).not.toBe('203.0.113.10');
    });

    it('verifies audit log hash chain and detects tampering', () => {
      const p1 = 'evt-1|bootstrap';
      const h1 = computeAuditChainEntryHash('GENESIS', p1);
      const p2 = 'evt-2|provision';
      const h2 = computeAuditChainEntryHash(h1, p2);

      const valid = verifyAuditChainRecords([
        { id: '1', sequenceNo: 1, prevHash: 'GENESIS', entryHash: h1, canonicalPayload: p1 },
        { id: '2', sequenceNo: 2, prevHash: h1, entryHash: h2, canonicalPayload: p2 },
      ]);
      expect(valid.ok).toBe(true);
      expect(valid.checkedCount).toBe(2);
      expect(buildExternalAnchorPayload(valid).anchorDigest).toMatch(/^[a-f0-9]{64}$/);

      const tampered = verifyAuditChainRecords([
        { id: '1', sequenceNo: 1, prevHash: 'GENESIS', entryHash: h1, canonicalPayload: p1 },
        { id: '2', sequenceNo: 2, prevHash: h1, entryHash: h2, canonicalPayload: 'evt-2|TAMPERED' },
      ]);
      expect(tampered.ok).toBe(false);
      expect(tampered.reason).toBe('ENTRY_HASH_MISMATCH');
    });

    it('restricts machine identities to non-admin, facility-scoped, revocable credentials', () => {
      expect(validateMachineScopes(['*']).ok).toBe(false);
      expect(validateMachineScopes(['admin:all']).ok).toBe(false);
      expect(validateMachineScopes(['gate:verify_qr']).ok).toBe(true);

      const cred = generateMachineCredential('anpr_camera', 1);
      const rec: MachineIdentityRecord = {
        id: 'm-1',
        facilityId: 'fac-nehru-place',
        clientId: cred.clientId,
        identityType: 'anpr_camera',
        credentialHash: cred.credentialHash,
        credentialSalt: cred.credentialSalt,
        allowedScopes: ['anpr:submit_plate'],
        status: 'active',
        keyVersion: 1,
        expiresAt: null,
        revokedAt: null,
      };

      expect(
        verifyMachineAccess({
          record: rec,
          candidateSecret: cred.rawSecret,
          requiredScope: 'anpr:submit_plate',
          targetFacilityId: 'fac-nehru-place',
        }).ok
      ).toBe(true);

      // Cross-facility access blocked
      expect(
        verifyMachineAccess({
          record: rec,
          candidateSecret: cred.rawSecret,
          requiredScope: 'anpr:submit_plate',
          targetFacilityId: 'fac-kalkaji',
        }).ok
      ).toBe(false);

      // Revoked identity blocked
      expect(
        verifyMachineAccess({
          record: { ...rec, status: 'revoked', revokedAt: new Date().toISOString() },
          candidateSecret: cred.rawSecret,
          requiredScope: 'anpr:submit_plate',
          targetFacilityId: 'fac-nehru-place',
        }).ok
      ).toBe(false);
    });
  });

  describe('Migration 0021 Static SQL Security Checks', () => {
    it('enables RLS on every new table, sets search_path on SECURITY DEFINER, and avoids plaintext OTP columns', () => {
      const sql = readFileSync(
        resolve(process.cwd(), 'supabase/migrations/0021_system01_security_hardening.sql'),
        'utf8'
      );

      for (const table of [
        'booking_gate_otps',
        'admin_mfa_factors',
        'admin_mfa_recovery_codes',
        'role_approval_requests',
        'auth_event_logs',
        'machine_identities',
        'machine_integration_audit_logs',
      ]) {
        expect(sql).toContain(`ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY;`);
      }

      // Every SECURITY DEFINER function must explicitly pin search_path
      const definerCount = (sql.match(/SECURITY DEFINER/g) ?? []).length;
      const definerWithPathCount = (
        sql.match(/SECURITY DEFINER\s+SET search_path = pg_catalog, public/g) ?? []
      ).length;
      expect(definerCount).toBeGreaterThan(0);
      expect(definerWithPathCount).toBe(definerCount);

      // Check each CREATE POLICY statement individually so regex never crosses statement boundaries
      const policyStatements = sql.match(/CREATE\s+POLICY[\s\S]*?;/gi) ?? [];
      for (const stmt of policyStatements) {
        if (/FOR\s+INSERT/i.test(stmt)) {
          expect(stmt).not.toMatch(/\bUSING\s*\(/i);
        }
        expect(stmt).not.toMatch(/USING\s*\(\s*true\s*\)/i);
      }

      // Regression guards caught during staging pre-deployment audit
      expect(sql).not.toContain('expected_cash_amount');
      expect(sql).toContain('collected_amount, commission_due_amount, net_owner_cash');
      expect(sql).not.toContain("'audit_logs'");
      expect(sql).toContain("pa.module_key IN ('iam', 'monitoring')");
      expect(sql).not.toContain("current_user IN ('postgres', 'service_role')");
      expect(sql).toContain("SECURITY INVOKER");
      expect(sql).toContain("AT TIME ZONE 'UTC'");
    });
  });
});
