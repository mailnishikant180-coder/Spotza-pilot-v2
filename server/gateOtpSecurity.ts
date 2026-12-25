import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

export type GatePurpose = 'entry' | 'exit';

export const GATE_OTP_MAX_ATTEMPTS = 5;
export const GATE_OTP_LOCKOUT_MS = 15 * 60 * 1000;
export const GATE_OTP_REISSUE_LIMIT = 3;
export const GATE_OTP_DEFAULT_TTL_MINUTES = 60;
export const GATE_OTP_DEFAULT_TTL_MS = GATE_OTP_DEFAULT_TTL_MINUTES * 60 * 1000;
export const GATE_QR_DEFAULT_TTL_MS = 30 * 60 * 1000; // 30 minutes

export function resolveGateOtpTtlMs(
  envMap: Record<string, string | undefined> = process.env
): number {
  const parsed = Number(envMap.GATE_OTP_TTL_MINUTES);
  if (Number.isFinite(parsed) && parsed >= 5 && parsed <= 240) {
    return Math.floor(parsed) * 60 * 1000;
  }
  return GATE_OTP_DEFAULT_TTL_MS;
}

export interface GateOtpSecretConfig {
  secret: string;
  keyVersion: string;
  isEphemeralDevFallback: boolean;
}

export interface IssuedGateOtpRecord {
  bookingId: string;
  entryOtp: string;
  exitOtp: string;
  entryOtpHmac: string;
  exitOtpHmac: string;
  entrySalt: string;
  exitSalt: string;
  keyVersion: string;
  entryExpiresAt: string;
  exitExpiresAt: string;
  qrEntryJti: string;
  qrExitJti: string;
}

export interface StoredGateOtpVerifier {
  bookingId: string;
  facilityId?: string | null;
  entryOtpHmac: string | null;
  exitOtpHmac: string | null;
  entrySalt: string | null;
  exitSalt: string | null;
  keyVersion: string;
  entryExpiresAt: string | null;
  exitExpiresAt: string | null;
  entryUsedAt: string | null;
  exitUsedAt: string | null;
  attemptCount: number;
  lockedUntil: string | null;
  reissueCount: number;
  qrEntryJti: string | null;
  qrExitJti: string | null;
}

export interface GateOtpVerifyOutcome {
  ok: boolean;
  errorCode?:
    | 'INVALID_OTP_FORMAT'
    | 'OTP_LOCKED'
    | 'OTP_EXPIRED'
    | 'OTP_ALREADY_USED'
    | 'OTP_NOT_ISSUED'
    | 'OTP_MISMATCH'
    | 'SECRET_UNAVAILABLE';
  errorMessage?: string;
  nextAttemptCount: number;
  lockedUntil: string | null;
}

export interface SignedQrPayload {
  v: 1;
  bookingId: string;
  facilityId?: string;
  purpose: GatePurpose;
  jti: string;
  iat: number;
  exp: number;
}

export const OFFLINE_QR_SECURITY_LIMITATIONS = {
  offlineReplayPreventionSupported: false,
  recommendedMaxTtlMinutes: 30,
  syncRequirement:
    'Offline gate scanners must enforce local single-use JTI caches and reconcile against consume_gate_qr_and_transition immediately upon reconnect; online verification is required for authoritative replay prevention.',
} as const;

export const APPROVED_GATE_OTP_WORKFLOW = {
  model: 'driver_to_operator_submission',
  staffCanRetrieveStoredOtp: false,
  staffCanSubmitDriverSharedOtp: true,
  driverCanRetrieveOwnOtp: true,
  maxAttempts: GATE_OTP_MAX_ATTEMPTS,
  lockoutMinutes: 15,
  maxReissues: GATE_OTP_REISSUE_LIMIT,
} as const;

export function evaluateOperatorOtpAuthorization(params: {
  callerUserId: string;
  bookingDriverUserId: string;
  bookingListingId: string;
  requestedFacilityId?: string | null;
  isAuthorizedFacilityOwnerOrStaff: boolean;
}): { ok: true; actorRole: 'operator_or_owner' | 'driver' } | { ok: false; code: 'OTP_FACILITY_MISMATCH' | 'FORBIDDEN'; message: string } {
  if (params.requestedFacilityId && params.requestedFacilityId !== params.bookingListingId) {
    return {
      ok: false,
      code: 'OTP_FACILITY_MISMATCH',
      message: 'Submitted OTP does not match this parking facility.',
    };
  }
  if (params.isAuthorizedFacilityOwnerOrStaff) {
    return { ok: true, actorRole: 'operator_or_owner' };
  }
  if (params.callerUserId === params.bookingDriverUserId) {
    return { ok: true, actorRole: 'driver' };
  }
  return {
    ok: false,
    code: 'FORBIDDEN',
    message: 'Only authorized facility staff/operators or the booking driver may verify this OTP.',
  };
}

let devFallbackSecret: string | null = null;

/**
 * Resolves the server-side HMAC secret for Gate OTPs and signed QR tokens.
 * Production fails closed if GATE_OTP_HMAC_SECRET is missing or shorter than 32 chars.
 */
export function resolveGateOtpSecret(envMap: Record<string, string | undefined> = process.env): GateOtpSecretConfig {
  const configured = envMap.GATE_OTP_HMAC_SECRET?.trim();
  const keyVersion = envMap.GATE_OTP_KEY_VERSION?.trim() || 'v1';
  const nodeEnv = (envMap.NODE_ENV || 'development').trim().toLowerCase();
  const isProd = nodeEnv === 'production' || (envMap.VITE_APP_ENV || '').trim().toLowerCase() === 'production';

  if (configured && configured.length >= 32) {
    return { secret: configured, keyVersion, isEphemeralDevFallback: false };
  }

  if (isProd) {
    throw new Error('GATE_OTP_HMAC_SECRET must be configured with at least 32 characters in production.');
  }

  if (!devFallbackSecret) {
    devFallbackSecret = randomBytes(32).toString('hex');
  }

  return {
    secret: devFallbackSecret,
    keyVersion: `${keyVersion}-dev-ephemeral`,
    isEphemeralDevFallback: true,
  };
}

/**
 * Generates a 4-digit OTP using Node's CSPRNG (never Math.random or SQL RANDOM()).
 */
export function generateCsprngGateOtp(): string {
  return String(randomInt(0, 10_000)).padStart(4, '0');
}

export function generateSalt(): string {
  return randomBytes(16).toString('hex');
}

export function computeGateOtpHmac(params: {
  secret: string;
  bookingId: string;
  facilityId?: string | null;
  purpose: GatePurpose;
  salt: string;
  otp: string;
}): string {
  const normalizedOtp = params.otp.trim();
  const domainInput = params.facilityId
    ? `spotza:gate-otp:v2|${params.bookingId}|${params.facilityId}|${params.purpose}|${params.salt}|${normalizedOtp}`
    : `spotza:gate-otp:v1|${params.bookingId}|${params.purpose}|${params.salt}|${normalizedOtp}`;
  return createHmac('sha256', params.secret).update(domainInput, 'utf8').digest('hex');
}

export function constantTimeHexEqual(expectedHex: string, candidateHex: string): boolean {
  if (!expectedHex || !candidateHex || expectedHex.length !== candidateHex.length) {
    return false;
  }
  const a = Buffer.from(expectedHex, 'hex');
  const b = Buffer.from(candidateHex, 'hex');
  if (a.length !== b.length || a.length === 0) return false;
  return timingSafeEqual(a, b);
}

/**
 * Generates distinct CSPRNG entry and exit OTPs and returns only HMAC verifiers for DB storage.
 * Raw OTPs must ONLY be returned to the authenticated booking owner — never staff or logs.
 */
export function issueGateOtpPair(params: {
  bookingId: string;
  facilityId?: string | null;
  entryWindowEndIso?: string | null;
  exitWindowEndIso?: string | null;
  ttlMs?: number;
  secretConfig?: GateOtpSecretConfig;
  nowMs?: number;
}): IssuedGateOtpRecord {
  const nowMs = params.nowMs ?? Date.now();
  const cfg = params.secretConfig ?? resolveGateOtpSecret();
  const baseTtlMs = params.ttlMs ?? resolveGateOtpTtlMs();

  const entryOtp = generateCsprngGateOtp();
  let exitOtp = generateCsprngGateOtp();
  while (exitOtp === entryOtp) {
    exitOtp = generateCsprngGateOtp();
  }

  const entrySalt = generateSalt();
  const exitSalt = generateSalt();
  const facilityId = params.facilityId?.trim() || null;

  const entryExpiresMs = params.entryWindowEndIso
    ? Math.max(nowMs + 15 * 60 * 1000, Date.parse(params.entryWindowEndIso) + 2 * 60 * 60 * 1000)
    : nowMs + baseTtlMs;
  const exitExpiresMs = params.exitWindowEndIso
    ? Math.max(entryExpiresMs + 60 * 60 * 1000, Date.parse(params.exitWindowEndIso) + 6 * 60 * 60 * 1000)
    : nowMs + baseTtlMs * 2;

  const versionTag = facilityId && !cfg.keyVersion.endsWith('-fb')
    ? `${cfg.keyVersion}-fb`
    : cfg.keyVersion;

  return {
    bookingId: params.bookingId,
    entryOtp,
    exitOtp,
    entryOtpHmac: computeGateOtpHmac({
      secret: cfg.secret,
      bookingId: params.bookingId,
      facilityId,
      purpose: 'entry',
      salt: entrySalt,
      otp: entryOtp,
    }),
    exitOtpHmac: computeGateOtpHmac({
      secret: cfg.secret,
      bookingId: params.bookingId,
      facilityId,
      purpose: 'exit',
      salt: exitSalt,
      otp: exitOtp,
    }),
    entrySalt,
    exitSalt,
    keyVersion: versionTag,
    entryExpiresAt: new Date(entryExpiresMs).toISOString(),
    exitExpiresAt: new Date(exitExpiresMs).toISOString(),
    qrEntryJti: randomBytes(12).toString('hex'),
    qrExitJti: randomBytes(12).toString('hex'),
  };
}

export function verifyGateOtpAgainstRecord(params: {
  record: StoredGateOtpVerifier;
  purpose: GatePurpose;
  candidateOtp: string;
  secretConfig?: GateOtpSecretConfig;
  nowMs?: number;
}): GateOtpVerifyOutcome {
  const nowMs = params.nowMs ?? Date.now();
  const normalizedOtp = (params.candidateOtp || '').trim();
  const currentAttempts = params.record.attemptCount || 0;

  if (!/^\d{4}$/.test(normalizedOtp)) {
    return {
      ok: false,
      errorCode: 'INVALID_OTP_FORMAT',
      errorMessage: 'OTP must be a 4-digit numeric code.',
      nextAttemptCount: currentAttempts,
      lockedUntil: params.record.lockedUntil,
    };
  }

  if (params.record.lockedUntil && Date.parse(params.record.lockedUntil) > nowMs) {
    return {
      ok: false,
      errorCode: 'OTP_LOCKED',
      errorMessage: 'OTP verification is temporarily locked after 5 failed attempts.',
      nextAttemptCount: currentAttempts,
      lockedUntil: params.record.lockedUntil,
    };
  }

  const expectedHmac =
    params.purpose === 'entry' ? params.record.entryOtpHmac : params.record.exitOtpHmac;
  const salt =
    params.purpose === 'entry' ? params.record.entrySalt : params.record.exitSalt;
  const expiresAt =
    params.purpose === 'entry' ? params.record.entryExpiresAt : params.record.exitExpiresAt;
  const usedAt =
    params.purpose === 'entry' ? params.record.entryUsedAt : params.record.exitUsedAt;

  if (usedAt) {
    return {
      ok: false,
      errorCode: 'OTP_ALREADY_USED',
      errorMessage: `This ${params.purpose} OTP has already been used.`,
      nextAttemptCount: currentAttempts,
      lockedUntil: null,
    };
  }

  if (!expectedHmac || !salt) {
    return {
      ok: false,
      errorCode: 'OTP_NOT_ISSUED',
      errorMessage: `No active ${params.purpose} OTP exists for this booking.`,
      nextAttemptCount: currentAttempts,
      lockedUntil: null,
    };
  }

  if (expiresAt && Date.parse(expiresAt) <= nowMs) {
    return {
      ok: false,
      errorCode: 'OTP_EXPIRED',
      errorMessage: `This ${params.purpose} OTP has expired. Request a new code.`,
      nextAttemptCount: currentAttempts,
      lockedUntil: null,
    };
  }

  let cfg: GateOtpSecretConfig;
  try {
    cfg = params.secretConfig ?? resolveGateOtpSecret();
  } catch {
    return {
      ok: false,
      errorCode: 'SECRET_UNAVAILABLE',
      errorMessage: 'Gate verification service is temporarily unavailable.',
      nextAttemptCount: currentAttempts,
      lockedUntil: null,
    };
  }

  const useFacilityBinding =
    Boolean(params.record.facilityId) && params.record.keyVersion.endsWith('-fb');

  const candidateHmac = computeGateOtpHmac({
    secret: cfg.secret,
    bookingId: params.record.bookingId,
    facilityId: useFacilityBinding ? params.record.facilityId : null,
    purpose: params.purpose,
    salt,
    otp: normalizedOtp,
  });

  if (!constantTimeHexEqual(expectedHmac, candidateHmac)) {
    const nextAttemptCount = currentAttempts + 1;
    const lockedUntil =
      nextAttemptCount >= GATE_OTP_MAX_ATTEMPTS
        ? new Date(nowMs + GATE_OTP_LOCKOUT_MS).toISOString()
        : null;
    return {
      ok: false,
      errorCode: lockedUntil ? 'OTP_LOCKED' : 'OTP_MISMATCH',
      errorMessage: lockedUntil
        ? '5 failed OTP attempts reached. Gate OTP locked for 15 minutes.'
        : `Invalid 4-digit ${params.purpose} OTP. ${GATE_OTP_MAX_ATTEMPTS - nextAttemptCount} attempts remaining.`,
      nextAttemptCount,
      lockedUntil,
    };
  }

  return {
    ok: true,
    nextAttemptCount: 0,
    lockedUntil: null,
  };
}

function base64UrlEncode(input: string): string {
  return Buffer.from(input, 'utf8').toString('base64url');
}

function base64UrlDecode(input: string): string {
  return Buffer.from(input, 'base64url').toString('utf8');
}

/**
 * Signs a short-lived purpose-separated QR entry/exit token using the same server secret
 * with an independent domain separation prefix.
 */
export function issueSignedQrToken(params: {
  bookingId: string;
  facilityId?: string | null;
  purpose: GatePurpose;
  jti: string;
  ttlMs?: number;
  secretConfig?: GateOtpSecretConfig;
  nowMs?: number;
}): { token: string; expiresAt: string } {
  const cfg = params.secretConfig ?? resolveGateOtpSecret();
  const nowSec = Math.floor((params.nowMs ?? Date.now()) / 1000);
  const ttlSec = Math.max(60, Math.floor((params.ttlMs ?? GATE_QR_DEFAULT_TTL_MS) / 1000));
  const payload: SignedQrPayload = {
    v: 1,
    bookingId: params.bookingId,
    ...(params.facilityId ? { facilityId: params.facilityId } : {}),
    purpose: params.purpose,
    jti: params.jti,
    iat: nowSec,
    exp: nowSec + ttlSec,
  };
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const signature = createHmac('sha256', cfg.secret)
    .update(`spotza:gate-qr:v1.${encodedPayload}`, 'utf8')
    .digest('base64url');
  return {
    token: `${encodedPayload}.${signature}`,
    expiresAt: new Date(payload.exp * 1000).toISOString(),
  };
}

export function verifySignedQrToken(params: {
  token: string;
  expectedPurpose: GatePurpose;
  expectedFacilityId?: string | null;
  secretConfig?: GateOtpSecretConfig;
  nowMs?: number;
}): { ok: true; payload: SignedQrPayload } | { ok: false; errorCode: string; errorMessage: string } {
  const parts = (params.token || '').trim().split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return { ok: false, errorCode: 'INVALID_QR_TOKEN', errorMessage: 'Malformed QR token.' };
  }

  let cfg: GateOtpSecretConfig;
  try {
    cfg = params.secretConfig ?? resolveGateOtpSecret();
  } catch {
    return { ok: false, errorCode: 'SECRET_UNAVAILABLE', errorMessage: 'QR verification unavailable.' };
  }

  const expectedSig = createHmac('sha256', cfg.secret)
    .update(`spotza:gate-qr:v1.${parts[0]}`, 'utf8')
    .digest();
  const providedSig = Buffer.from(parts[1], 'base64url');
  if (expectedSig.length !== providedSig.length || !timingSafeEqual(expectedSig, providedSig)) {
    return { ok: false, errorCode: 'INVALID_QR_SIGNATURE', errorMessage: 'QR token signature mismatch.' };
  }

  try {
    const parsed = JSON.parse(base64UrlDecode(parts[0])) as SignedQrPayload;
    const nowSec = Math.floor((params.nowMs ?? Date.now()) / 1000);
    if (parsed.v !== 1 || !parsed.bookingId || !parsed.jti) {
      return { ok: false, errorCode: 'INVALID_QR_PAYLOAD', errorMessage: 'Invalid QR token payload.' };
    }
    if (parsed.purpose !== params.expectedPurpose) {
      return { ok: false, errorCode: 'QR_PURPOSE_MISMATCH', errorMessage: `QR token is not valid for ${params.expectedPurpose}.` };
    }
    if (
      params.expectedFacilityId &&
      parsed.facilityId &&
      parsed.facilityId !== params.expectedFacilityId
    ) {
      return {
        ok: false,
        errorCode: 'QR_FACILITY_MISMATCH',
        errorMessage: 'QR token is not valid for this parking facility.',
      };
    }
    if (typeof parsed.exp !== 'number' || parsed.exp <= nowSec) {
      return { ok: false, errorCode: 'QR_EXPIRED', errorMessage: 'QR token has expired.' };
    }
    return { ok: true, payload: parsed };
  } catch {
    return { ok: false, errorCode: 'INVALID_QR_PAYLOAD', errorMessage: 'Unable to decode QR token.' };
  }
}
