import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export type MachineIdentityType =
  | 'anpr_camera'
  | 'boom_barrier'
  | 'ev_charger'
  | 'partner_api'
  | 'edge_gateway';

export type MachineIdentityStatus = 'active' | 'suspended' | 'revoked' | 'expired';

export const ALLOWED_MACHINE_SCOPES = new Set([
  'gate:read_status',
  'gate:verify_qr',
  'anpr:submit_plate',
  'ev:report_telemetry',
  'partner:read_availability',
]);

export interface MachineIdentityRecord {
  id: string;
  facilityId: string | null;
  clientId: string;
  identityType: MachineIdentityType;
  credentialHash: string;
  credentialSalt: string;
  allowedScopes: readonly string[];
  status: MachineIdentityStatus;
  keyVersion: number;
  expiresAt: string | null;
  revokedAt: string | null;
}

export interface ProvisionedMachineCredential {
  clientId: string;
  rawSecret: string;
  credentialHash: string;
  credentialSalt: string;
  keyVersion: number;
}

export function validateMachineScopes(scopes: readonly string[]): {
  ok: true;
  normalized: string[];
} | { ok: false; errorMessage: string } {
  const unique = [...new Set(scopes.map((s) => s.trim()).filter(Boolean))];
  if (unique.length === 0) {
    return { ok: false, errorMessage: 'At least one restricted machine scope is required.' };
  }
  for (const scope of unique) {
    if (scope === '*' || scope.includes('admin')) {
      return { ok: false, errorMessage: `Privileged or wildcard scope "${scope}" is forbidden for machine identities.` };
    }
    if (!ALLOWED_MACHINE_SCOPES.has(scope)) {
      return { ok: false, errorMessage: `Unsupported machine scope "${scope}".` };
    }
  }
  return { ok: true, normalized: unique };
}

export function hashMachineSecret(secret: string, salt: string): string {
  return createHash('sha256').update(scryptSync(secret, salt, 32)).digest('hex');
}

export function generateMachineCredential(prefix: MachineIdentityType, keyVersion = 1): ProvisionedMachineCredential {
  const clientId = `spz_${prefix}_${randomBytes(8).toString('hex')}`;
  const rawSecret = `spzm_${randomBytes(24).toString('base64url')}`;
  const credentialSalt = randomBytes(16).toString('hex');
  return {
    clientId,
    rawSecret,
    credentialHash: hashMachineSecret(rawSecret, credentialSalt),
    credentialSalt,
    keyVersion,
  };
}

export function verifyMachineAccess(params: {
  record: MachineIdentityRecord;
  candidateSecret: string;
  requiredScope: string;
  targetFacilityId?: string | null;
  nowMs?: number;
}): { ok: true } | { ok: false; code: string; message: string } {
  const nowMs = params.nowMs ?? Date.now();

  if (params.record.status !== 'active' || params.record.revokedAt) {
    return { ok: false, code: 'MACHINE_REVOKED', message: 'Machine identity is inactive or revoked.' };
  }
  if (params.record.expiresAt && Date.parse(params.record.expiresAt) <= nowMs) {
    return { ok: false, code: 'MACHINE_EXPIRED', message: 'Machine identity credential has expired.' };
  }
  if (
    params.targetFacilityId &&
    params.record.facilityId &&
    params.record.facilityId !== params.targetFacilityId
  ) {
    return { ok: false, code: 'MACHINE_FACILITY_DENIED', message: 'Machine identity is not authorized for this facility.' };
  }
  if (!params.record.allowedScopes.includes(params.requiredScope)) {
    return { ok: false, code: 'MACHINE_SCOPE_DENIED', message: 'Machine identity lacks the required scope.' };
  }

  const candidateHash = Buffer.from(
    hashMachineSecret(params.candidateSecret || '', params.record.credentialSalt),
    'hex'
  );
  const storedHash = Buffer.from(params.record.credentialHash || '', 'hex');
  if (candidateHash.length !== storedHash.length || storedHash.length === 0) {
    return { ok: false, code: 'MACHINE_INVALID_SECRET', message: 'Invalid machine credential.' };
  }
  if (!timingSafeEqual(candidateHash, storedHash)) {
    return { ok: false, code: 'MACHINE_INVALID_SECRET', message: 'Invalid machine credential.' };
  }

  return { ok: true };
}
