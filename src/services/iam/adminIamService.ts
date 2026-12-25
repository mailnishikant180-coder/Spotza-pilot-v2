import type {
  AdminAccountStatus,
  AdminActionKey,
  AdminModuleKey,
  AdminPermissionAssignment,
  AdminScopeType,
  AdminTier,
  VerifiedAdminAccountSummary,
} from '@/src/constants/permissions';
import { getSupabaseClient } from '../supabase/client';
import {
  createValidationError,
  failResult,
  mapSupabaseError,
  okResult,
  resolveConfiguredClient,
  type ServiceResult,
} from '../supabase/serviceUtils';

export interface MyAdminIamContextPayload {
  is_internal_admin: boolean;
  is_active: boolean;
  account: VerifiedAdminAccountSummary | null;
  assignments: AdminPermissionAssignment[];
  blocked_reason: string | null;
}

export interface AdminDirectoryAccount extends VerifiedAdminAccountSummary {
  created_at: string;
  updated_at: string;
  last_activated_at: string | null;
  suspended_at: string | null;
  suspension_reason: string | null;
  revoked_at: string | null;
  revocation_reason: string | null;
  notes: string | null;
  assignments: AdminPermissionAssignment[];
}

export interface AdminBootstrapStateSummary {
  is_completed: boolean;
  principal_admin_account_id: string | null;
  principal_admin_user_id: string | null;
  completed_at: string | null;
  bootstrap_method: string | null;
}

export interface AdminAuditLogEntry {
  id: string;
  actor_admin_id: string | null;
  actor_user_id: string | null;
  actor_email: string | null;
  actor_tier: string | null;
  action_type: string;
  target_admin_id: string | null;
  target_user_id: string | null;
  target_email: string | null;
  before_state: Record<string, unknown> | null;
  after_state: Record<string, unknown> | null;
  reason: string | null;
  request_context: Record<string, unknown>;
  created_at: string;
}

export interface ProvisionAdminInput {
  email: string;
  fullName: string;
  tier: Exclude<AdminTier, 'principal_admin'>;
  department?: string;
  notes?: string;
  deliveryMode: 'email_otp' | 'invite_email';
  canDelegate: boolean;
  maxDelegableTier?: Exclude<AdminTier, 'principal_admin'> | null;
  assignments: AdminPermissionAssignment[];
  reason?: string;
}

export interface UpdateAdminPermissionsInput {
  targetAdminId: string;
  tier?: Exclude<AdminTier, 'principal_admin'>;
  canDelegate?: boolean;
  maxDelegableTier?: Exclude<AdminTier, 'principal_admin'> | null;
  assignments: AdminPermissionAssignment[];
  reason: string;
}

export interface UpdateAdminStatusInput {
  targetAdminId: string;
  status: Exclude<AdminAccountStatus, 'invited'>;
  reason: string;
}

async function getCurrentAccessToken(): Promise<string | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  const { data } = await client.auth.getSession();
  return data.session?.access_token ?? null;
}

async function callServerIamApi<T>(
  path: string,
  options: {
    method: 'GET' | 'POST' | 'PATCH';
    body?: unknown;
  }
): Promise<ServiceResult<T>> {
  const token = await getCurrentAccessToken();
  if (!token) {
    return failResult(
      'AUTHENTICATION_REQUIRED',
      'An active authenticated session is required for Admin IAM operations.',
      'supabase'
    );
  }

  try {
    const response = await fetch(`/api/admin/iam${path}`, {
      method: options.method,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      ...(options.body !== undefined
        ? { body: JSON.stringify(options.body) }
        : {}),
    });

    const parsed = (await response.json().catch(() => null)) as
      | { ok: true; data: T }
      | { ok: false; error?: { code?: string; message?: string } }
      | null;

    if (!response.ok || !parsed || !parsed.ok) {
      const errCode = parsed && !parsed.ok ? parsed.error?.code : undefined;
      const errMsg =
        (parsed && !parsed.ok ? parsed.error?.message : null) ??
        `Server IAM request failed with HTTP ${response.status}.`;
      return failResult(
        errCode === 'UNAUTHORIZED' ||
          errCode === 'INVALID_SESSION' ||
          errCode === 'STALE_SESSION_REVOKED'
          ? 'AUTHENTICATION_REQUIRED'
          : errCode === 'IDENTITY_BOUNDARY_VIOLATION' ||
              errCode === 'ALREADY_BOOTSTRAPPED' ||
              errCode === 'ADMIN_ALREADY_EXISTS'
            ? 'CONFLICT'
            : errCode === 'ADMIN_ACCOUNT_SUSPENDED' ||
                errCode === 'ADMIN_ACCOUNT_REVOKED' ||
                errCode === 'PRINCIPAL_ADMIN_REQUIRED' ||
                errCode === 'FORBIDDEN_PRINCIPAL_ONLY' ||
                errCode === 'DELEGATION_NOT_AUTHORIZED'
              ? 'PERMISSION_DENIED'
              : 'DATABASE_ERROR',
        errMsg,
        'supabase',
        errCode
      );
    }

    return okResult(parsed.data);
  } catch (err) {
    return failResult(
      'UNKNOWN_ERROR',
      err instanceof Error
        ? `Unable to reach Admin IAM server endpoint: ${err.message}`
        : 'Unable to reach Admin IAM server endpoint.',
      'supabase'
    );
  }
}

/**
 * Fetches live database-verified Admin IAM context via Migration 0018 RPC.
 * Always fails closed if the account is suspended, revoked, or has an identity conflict.
 */
export async function getMyAdminIamContext(): Promise<
  ServiceResult<MyAdminIamContextPayload>
> {
  const resolved = resolveConfiguredClient<MyAdminIamContextPayload>();
  if (!resolved.ready) return resolved.failure;

  const { data, error } = await resolved.client.rpc(
    'get_my_admin_iam_context'
  );

  if (error) {
    return mapSupabaseError(
      error,
      'Failed to verify live Admin IAM account status.'
    );
  }

  const raw = (data ?? {}) as Record<string, unknown>;
  const rawAccount = (raw.account ?? null) as Record<string, unknown> | null;
  const rawAssignments = Array.isArray(raw.assignments)
    ? (raw.assignments as Array<Record<string, unknown>>)
    : [];

  return okResult({
    is_internal_admin: Boolean(raw.is_internal_admin),
    is_active: Boolean(raw.is_active),
    blocked_reason:
      typeof raw.blocked_reason === 'string' ? raw.blocked_reason : null,
    account: rawAccount
      ? {
          id: String(rawAccount.id ?? ''),
          user_id: String(rawAccount.user_id ?? ''),
          admin_email: String(rawAccount.admin_email ?? ''),
          full_name: String(rawAccount.full_name ?? ''),
          tier: rawAccount.tier as AdminTier,
          status: rawAccount.status as AdminAccountStatus,
          is_bootstrap_founder: Boolean(rawAccount.is_bootstrap_founder),
          department:
            typeof rawAccount.department === 'string'
              ? rawAccount.department
              : null,
          session_version: Number(rawAccount.session_version ?? 1),
          can_delegate: Boolean(rawAccount.can_delegate),
          max_delegable_tier:
            typeof rawAccount.max_delegable_tier === 'string'
              ? (rawAccount.max_delegable_tier as Exclude<
                  AdminTier,
                  'principal_admin'
                >)
              : null,
        }
      : null,
    assignments: rawAssignments.map((item) => ({
      module_key: item.module_key as AdminModuleKey,
      allowed_actions: Array.isArray(item.allowed_actions)
        ? (item.allowed_actions as AdminActionKey[])
        : [],
      scope_type: (item.scope_type as AdminScopeType) ?? 'all_facilities',
      scope_values: Array.isArray(item.scope_values)
        ? item.scope_values.map(String)
        : [],
      can_delegate: Boolean(item.can_delegate),
      delegatable_actions: Array.isArray(item.delegatable_actions)
        ? (item.delegatable_actions as AdminActionKey[])
        : [],
      is_active: item.is_active === undefined ? true : Boolean(item.is_active),
    })),
  });
}

export async function triggerPrincipalAdminBootstrap(
  fullName?: string
): Promise<
  ServiceResult<{
    alreadyBootstrapped: boolean;
    principalAdmin: VerifiedAdminAccountSummary;
  }>
> {
  return callServerIamApi('/bootstrap', {
    method: 'POST',
    body: { fullName },
  });
}

export async function fetchAdminIamDirectory(): Promise<
  ServiceResult<{
    accounts: AdminDirectoryAccount[];
    bootstrapState: AdminBootstrapStateSummary | null;
  }>
> {
  const apiResult = await callServerIamApi<{
    accounts: AdminDirectoryAccount[];
    bootstrapState: AdminBootstrapStateSummary | null;
  }>('/directory', { method: 'GET' });

  if (apiResult.ok) return apiResult;

  // Read-only RLS-protected fallback if server Express proxy is unavailable in static preview
  const resolved = resolveConfiguredClient<{
    accounts: AdminDirectoryAccount[];
    bootstrapState: AdminBootstrapStateSummary | null;
  }>();
  if (!resolved.ready) return apiResult;

  const [accountsRes, assignmentsRes, bootstrapRes] = await Promise.all([
    resolved.client
      .from('admin_accounts')
      .select('*')
      .order('created_at', { ascending: true }),
    resolved.client.from('admin_permission_assignments').select('*'),
    resolved.client
      .from('admin_bootstrap_state')
      .select('*')
      .eq('id', 1)
      .maybeSingle(),
  ]);

  if (accountsRes.error) {
    return apiResult;
  }

  const byAdmin = new Map<string, AdminPermissionAssignment[]>();
  for (const row of assignmentsRes.data ?? []) {
    const list = byAdmin.get(row.admin_account_id) ?? [];
    list.push({
      module_key: row.module_key as AdminModuleKey,
      allowed_actions: row.allowed_actions as AdminActionKey[],
      scope_type: row.scope_type as AdminScopeType,
      scope_values: row.scope_values ?? [],
      can_delegate: row.can_delegate,
      delegatable_actions:
        (row.delegatable_actions as AdminActionKey[]) ?? [],
      is_active: row.is_active,
    });
    byAdmin.set(row.admin_account_id, list);
  }

  return okResult({
    accounts: (accountsRes.data ?? []).map((acc) => ({
      ...acc,
      tier: acc.tier as AdminTier,
      status: acc.status as AdminAccountStatus,
      max_delegable_tier:
        (acc.max_delegable_tier as Exclude<
          AdminTier,
          'principal_admin'
        > | null) ?? null,
      assignments: byAdmin.get(acc.id) ?? [],
    })),
    bootstrapState: bootstrapRes.data
      ? {
          is_completed: bootstrapRes.data.is_completed,
          principal_admin_account_id:
            bootstrapRes.data.principal_admin_account_id,
          principal_admin_user_id: bootstrapRes.data.principal_admin_user_id,
          completed_at: bootstrapRes.data.completed_at,
          bootstrap_method: bootstrapRes.data.bootstrap_method,
        }
      : null,
  });
}

export async function fetchAdminAuditLogs(filters?: {
  actionType?: string;
  limit?: number;
}): Promise<ServiceResult<{ logs: AdminAuditLogEntry[] }>> {
  const params = new URLSearchParams();
  if (filters?.actionType && filters.actionType !== 'all') {
    params.set('actionType', filters.actionType);
  }
  if (filters?.limit) {
    params.set('limit', String(filters.limit));
  }
  const suffix = params.toString() ? `?${params.toString()}` : '';
  const apiResult = await callServerIamApi<{ logs: AdminAuditLogEntry[] }>(
    `/audit-logs${suffix}`,
    { method: 'GET' }
  );
  if (apiResult.ok) return apiResult;

  const resolved = resolveConfiguredClient<{ logs: AdminAuditLogEntry[] }>();
  if (!resolved.ready) return apiResult;

  let query = resolved.client
    .from('admin_audit_logs')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(filters?.limit ?? 100);

  if (filters?.actionType && filters.actionType !== 'all') {
    query = query.eq('action_type', filters.actionType);
  }

  const { data, error } = await query;
  if (error) return apiResult;
  return okResult({ logs: (data ?? []) as AdminAuditLogEntry[] });
}

export async function provisionAdminAccountClient(
  input: ProvisionAdminInput
): Promise<ServiceResult<{ admin: AdminDirectoryAccount }>> {
  if (!input.email.trim()) {
    return createValidationError('Internal admin email is required.');
  }
  if (input.fullName.trim().length < 2) {
    return createValidationError('Full name must be at least 2 characters.');
  }
  if (input.assignments.length === 0) {
    return createValidationError(
      'Select at least one module permission assignment.'
    );
  }

  return callServerIamApi<{ admin: AdminDirectoryAccount }>('/provision', {
    method: 'POST',
    body: input,
  });
}

export async function updateAdminPermissionsClient(
  input: UpdateAdminPermissionsInput
): Promise<ServiceResult<{ admin: AdminDirectoryAccount }>> {
  if (!input.targetAdminId.trim()) {
    return createValidationError('Target admin ID is required.');
  }
  if (!input.reason.trim() || input.reason.trim().length < 3) {
    return createValidationError(
      'Please enter an audit reason (minimum 3 characters).'
    );
  }

  return callServerIamApi<{ admin: AdminDirectoryAccount }>('/permissions', {
    method: 'PATCH',
    body: input,
  });
}

export async function updateAdminStatusClient(
  input: UpdateAdminStatusInput
): Promise<ServiceResult<{ admin: AdminDirectoryAccount }>> {
  if (!input.targetAdminId.trim()) {
    return createValidationError('Target admin ID is required.');
  }
  if (!input.reason.trim() || input.reason.trim().length < 3) {
    return createValidationError(
      'An audit reason of at least 3 characters is required.'
    );
  }

  return callServerIamApi<{ admin: AdminDirectoryAccount }>('/status', {
    method: 'POST',
    body: input,
  });
}

export interface AdminMfaStatusResult {
  mfaRequired: boolean;
  currentAal: 'aal1' | 'aal2';
  verifiedForPrivilegedOps: boolean;
}

export interface AdminAuditIntegrityResult {
  verification: {
    ok: boolean;
    checkedCount: number;
    brokenAtId: string | null;
    latestSequenceNo: number | null;
    latestEntryHash: string | null;
    reason: string | null;
  };
  externalAnchor: {
    anchoredAt: string;
    anchorDigest: string;
    verified: boolean;
    note: string;
  };
}

export async function getAdminMfaStatusClient(): Promise<ServiceResult<AdminMfaStatusResult>> {
  return callServerIamApi<AdminMfaStatusResult>('/mfa/status', { method: 'GET' });
}

export async function generateAdminRecoveryCodesClient(): Promise<
  ServiceResult<{ batchId: string; recoveryCodes: string[]; warning: string }>
> {
  return callServerIamApi<{ batchId: string; recoveryCodes: string[]; warning: string }>(
    '/mfa/recovery-codes',
    { method: 'POST' }
  );
}

export async function verifyAdminRecoveryCodeClient(
  code: string
): Promise<ServiceResult<{ verified: boolean; singleUseConsumed: boolean }>> {
  if (!code.trim()) return createValidationError('Recovery code is required.');
  return callServerIamApi<{ verified: boolean; singleUseConsumed: boolean }>(
    '/mfa/verify-recovery',
    { method: 'POST', body: { code: code.trim() } }
  );
}

export async function checkAdminAuditIntegrityClient(): Promise<
  ServiceResult<AdminAuditIntegrityResult>
> {
  return callServerIamApi<AdminAuditIntegrityResult>('/audit-logs/integrity', {
    method: 'GET',
  });
}

export interface AuditAnchorDeliveryClientResult {
  verification: AdminAuditIntegrityResult['verification'];
  deliveryStatus: 'delivered' | 'failed' | 'unconfigured';
  httpStatus: number | null;
  destinationHost: string | null;
  errorMessage: string | null;
  externalAnchor: AdminAuditIntegrityResult['externalAnchor'];
}

export async function triggerAuditAnchorClient(): Promise<
  ServiceResult<AuditAnchorDeliveryClientResult>
> {
  return callServerIamApi<AuditAnchorDeliveryClientResult>('/audit-logs/anchor', {
    method: 'POST',
  });
}

export interface MachineIdentitySummary {
  id: string;
  facility_id: string | null;
  identity_name: string;
  identity_type: string;
  client_id: string;
  allowed_scopes: string[];
  status: string;
  key_version: number;
  expires_at: string | null;
  rotated_at: string | null;
  revoked_at: string | null;
  last_used_at: string | null;
  created_at: string;
}

export async function listMachineIdentitiesClient(): Promise<
  ServiceResult<{ identities: MachineIdentitySummary[] }>
> {
  const token = await getCurrentAccessToken();
  if (!token) {
    return failResult('AUTHENTICATION_REQUIRED', 'Sign in required.', 'supabase');
  }
  try {
    const resp = await fetch('/api/admin/machine-identities', {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
    });
    const json = (await resp.json().catch(() => null)) as
      | { ok: true; data: { identities: MachineIdentitySummary[] } }
      | { ok: false; error?: { code?: string; message?: string } }
      | null;
    if (!resp.ok || !json || !json.ok) {
      return failResult(
        resp.status === 403 ? 'PERMISSION_DENIED' : 'DATABASE_ERROR',
        (json && !json.ok ? json.error?.message : null) ?? 'Failed to load machine identities.',
        'supabase',
        json && !json.ok ? json.error?.code : undefined
      );
    }
    return okResult(json.data);
  } catch {
    return failResult('UNKNOWN_ERROR', 'Unable to reach machine identity endpoint.', 'supabase');
  }
}

export async function rotateMachineIdentityClient(identityId: string): Promise<
  ServiceResult<{
    id: string;
    clientId: string;
    clientSecret: string;
    keyVersion: number;
    warning: string;
  }>
> {
  if (!identityId.trim()) return createValidationError('Machine identity ID is required.');
  const token = await getCurrentAccessToken();
  if (!token) {
    return failResult('AUTHENTICATION_REQUIRED', 'Sign in required.', 'supabase');
  }
  try {
    const resp = await fetch(`/api/admin/machine-identities/${encodeURIComponent(identityId)}/rotate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    const json = (await resp.json().catch(() => null)) as
      | {
          ok: true;
          data: {
            id: string;
            clientId: string;
            clientSecret: string;
            keyVersion: number;
            warning: string;
          };
        }
      | { ok: false; error?: { code?: string; message?: string } }
      | null;
    if (!resp.ok || !json || !json.ok) {
      return failResult(
        resp.status === 403 ? 'PERMISSION_DENIED' : 'CONFLICT',
        (json && !json.ok ? json.error?.message : null) ?? 'Failed to rotate machine credential.',
        'supabase',
        json && !json.ok ? json.error?.code : undefined
      );
    }
    return okResult(json.data);
  } catch {
    return failResult('UNKNOWN_ERROR', 'Unable to reach machine identity rotation endpoint.', 'supabase');
  }
}
