import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export const ADMIN_REAUTH_MAX_AGE_SECONDS = 15 * 60; // 15 minutes for sensitive IAM mutations
export const DEFAULT_RECOVERY_CODE_COUNT = 8;

export interface JwtMfaClaims {
  aal: 'aal1' | 'aal2' | null;
  amr: readonly string[];
  authTimeSeconds: number | null;
}

export interface RecoveryCodeHashRecord {
  codeHash: string;
  salt: string;
}

export interface GeneratedRecoveryCodeSet {
  plaintextCodes: string[];
  hashedRecords: RecoveryCodeHashRecord[];
}

export interface MfaPolicyOptions {
  requireAdminMfa: boolean;
  requireRecentReauth: boolean;
  reauthMaxAgeSeconds?: number;
  nowSeconds?: number;
}

export function resolveAdminMfaRequired(envMap: Record<string, string | undefined> = process.env): boolean {
  const raw = envMap.SPOTZA_REQUIRE_ADMIN_MFA?.trim().toLowerCase();
  const isProd = (envMap.NODE_ENV || '').trim().toLowerCase() === 'production';
  // Production always fails closed: MFA is mandatory unless explicitly overridden in non-production testing.
  if (isProd) return true;
  if (raw === 'false' || raw === '0') return false;
  return true;
}

/**
 * Extracts Supabase JWT MFA/assurance claims (`aal`, `amr`, `iat`/`auth_time`)
 * from an ALREADY signature-verified access token. Never use this as a standalone signature check.
 */
export function extractVerifiedJwtMfaClaims(accessToken: string): JwtMfaClaims {
  const parts = (accessToken || '').split('.');
  if (parts.length !== 3 || !parts[1]) {
    return { aal: null, amr: [], authTimeSeconds: null };
  }
  try {
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as {
      aal?: unknown;
      amr?: unknown;
      iat?: unknown;
      auth_time?: unknown;
    };

    const aal =
      payload.aal === 'aal2'
        ? 'aal2'
        : payload.aal === 'aal1'
          ? 'aal1'
          : null;

    const amr: string[] = [];
    if (Array.isArray(payload.amr)) {
      for (const entry of payload.amr) {
        if (typeof entry === 'string') {
          amr.push(entry);
        } else if (entry && typeof entry === 'object' && typeof (entry as { method?: unknown }).method === 'string') {
          amr.push((entry as { method: string }).method);
        }
      }
    }

    const authTimeSeconds =
      typeof payload.auth_time === 'number' && Number.isFinite(payload.auth_time)
        ? payload.auth_time
        : typeof payload.iat === 'number' && Number.isFinite(payload.iat)
          ? payload.iat
          : null;

    return { aal, amr, authTimeSeconds };
  } catch {
    return { aal: null, amr: [], authTimeSeconds: null };
  }
}

export function evaluateAdminMfaPolicy(
  claims: JwtMfaClaims,
  options: MfaPolicyOptions
): { ok: true } | { ok: false; code: 'MFA_REQUIRED' | 'REAUTH_REQUIRED'; message: string } {
  if (!options.requireAdminMfa) {
    return { ok: true };
  }

  if (claims.aal !== 'aal2') {
    return {
      ok: false,
      code: 'MFA_REQUIRED',
      message: 'Multi-factor authentication (AAL2) is required for administrator access.',
    };
  }

  if (options.requireRecentReauth) {
    const maxAge = options.reauthMaxAgeSeconds ?? ADMIN_REAUTH_MAX_AGE_SECONDS;
    const nowSec = options.nowSeconds ?? Math.floor(Date.now() / 1000);
    if (claims.authTimeSeconds === null || nowSec - claims.authTimeSeconds > maxAge) {
      return {
        ok: false,
        code: 'REAUTH_REQUIRED',
        message: 'Recent MFA re-authentication is required to perform this sensitive action.',
      };
    }
  }

  return { ok: true };
}

function formatRecoveryCode(bytes: Buffer): string {
  const hex = bytes.toString('hex').toUpperCase().slice(0, 12);
  return `${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8, 12)}`;
}

function normalizeRecoveryCode(code: string): string {
  return (code || '').trim().toUpperCase().replaceAll(/[^A-Z0-9]/g, '');
}

export function hashRecoveryCode(code: string, salt: string): string {
  const normalized = normalizeRecoveryCode(code);
  const derived = scryptSync(normalized, salt, 32);
  return createHash('sha256').update(derived).digest('hex');
}

/**
 * Generates single-use human-readable recovery codes and their scrypt+SHA-256 hashes.
 * Plaintext codes must be displayed ONCE to the enrolling admin and never logged or stored.
 */
export function generateAdminRecoveryCodes(count = DEFAULT_RECOVERY_CODE_COUNT): GeneratedRecoveryCodeSet {
  const safeCount = Math.min(16, Math.max(4, count));
  const plaintextCodes: string[] = [];
  const hashedRecords: RecoveryCodeHashRecord[] = [];

  for (let i = 0; i < safeCount; i += 1) {
    const code = formatRecoveryCode(randomBytes(8));
    const salt = randomBytes(16).toString('hex');
    plaintextCodes.push(code);
    hashedRecords.push({
      codeHash: hashRecoveryCode(code, salt),
      salt,
    });
  }

  return { plaintextCodes, hashedRecords };
}

export function verifyRecoveryCodeHash(
  candidateCode: string,
  stored: RecoveryCodeHashRecord
): boolean {
  const normalized = normalizeRecoveryCode(candidateCode);
  if (normalized.length < 8 || !stored.codeHash || !stored.salt) return false;
  const computed = Buffer.from(hashRecoveryCode(normalized, stored.salt), 'hex');
  const expected = Buffer.from(stored.codeHash, 'hex');
  if (computed.length !== expected.length || computed.length === 0) return false;
  return timingSafeEqual(computed, expected);
}
