import type {
  AdminActionKey,
  AdminModuleKey,
  AdminPermissionAssignment,
  AdminScopeType,
  AdminTier,
} from '../src/constants/permissions.ts';
import {
  ADMIN_MODULE_KEYS,
  ADMIN_TIER_RANK,
  canAdminDelegateGrant,
  isValidAdminAction,
  isValidAdminModule,
  isValidAdminScopeType,
  isValidAdminTier,
} from '../src/constants/permissions.ts';
import {
  evaluateAdminMfaPolicy,
  extractVerifiedJwtMfaClaims,
  type JwtMfaClaims,
} from './adminMfa.ts';
import {
  buildSanitizedAuthEvent,
  type AuthEventInput,
} from './authEventLogger.ts';

export interface AdminAuthPolicyOptions {
  requireMfa?: boolean;
  requireRecentReauth?: boolean;
  reauthMaxAgeSeconds?: number;
  nowSeconds?: number;
}

export interface AdminAccountDbRecord {
  id: string;
  user_id: string;
  admin_email: string;
  full_name: string;
  tier: AdminTier;
  status: 'invited' | 'active' | 'suspended' | 'revoked';
  is_bootstrap_founder: boolean;
  department: string | null;
  notes: string | null;
  session_version: number;
  can_delegate: boolean;
  max_delegable_tier: Exclude<AdminTier, 'principal_admin'> | null;
  delegation_scope_limit: Record<string, unknown>;
  invited_by: string | null;
  created_by: string | null;
  approved_by: string | null;
  suspended_by: string | null;
  suspended_at: string | null;
  suspension_reason: string | null;
  revoked_by: string | null;
  revoked_at: string | null;
  revocation_reason: string | null;
  last_activated_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AdminIamStore {
  getAuthUserByToken(
    accessToken: string
  ): Promise<{
    id: string;
    email?: string;
    app_metadata?: Record<string, unknown>;
  } | null>;
  findAuthUserByEmail(email: string): Promise<{
    id: string;
    email?: string;
    app_metadata?: Record<string, unknown>;
  } | null>;
  createInternalAdminAuthUser(params: {
    email: string;
    fullName: string;
    tier: AdminTier;
    status: 'invited' | 'active';
    deliveryMode: 'email_otp' | 'invite_email';
  }): Promise<{ id: string; email: string }>;
  updateAuthUserAdminMetadata(
    userId: string,
    metadata: Record<string, unknown>
  ): Promise<void>;
  revokeAuthUserSessions(userId: string): Promise<void>;
  hasExternalIdentityFootprint(
    email: string,
    userId?: string | null
  ): Promise<{ conflict: boolean; reason: string | null }>;
  getAdminByUserId(userId: string): Promise<AdminAccountDbRecord | null>;
  getAdminById(id: string): Promise<AdminAccountDbRecord | null>;
  getAdminByEmail(email: string): Promise<AdminAccountDbRecord | null>;
  getPrincipalAdmin(): Promise<AdminAccountDbRecord | null>;
  getBootstrapState(): Promise<{
    is_completed: boolean;
    principal_admin_account_id: string | null;
    principal_admin_user_id: string | null;
    completed_at: string | null;
    bootstrap_method: string | null;
  } | null>;
  markBootstrapCompleted(params: {
    principalAdminAccountId: string;
    principalAdminUserId: string;
    bootstrapMethod: 'server_bootstrap' | 'cli_seed';
  }): Promise<void>;
  listAdminAccounts(): Promise<AdminAccountDbRecord[]>;
  listAllPermissionAssignments(): Promise<
    Array<
      AdminPermissionAssignment & {
        id: string;
        admin_account_id: string;
        granted_by: string | null;
        created_at: string;
        updated_at: string;
      }
    >
  >;
  listPermissionAssignmentsByAdminId(adminAccountId: string): Promise<
    Array<
      AdminPermissionAssignment & {
        id: string;
        admin_account_id: string;
        granted_by: string | null;
      }
    >
  >;
  insertAdminAccount(
    payload: Omit<
      AdminAccountDbRecord,
      'id' | 'created_at' | 'updated_at' | 'suspended_at' | 'revoked_at'
    >
  ): Promise<AdminAccountDbRecord>;
  ensureAdminUserRole(userId: string): Promise<void>;
  replaceAdminPermissionAssignments(params: {
    adminAccountId: string;
    grantedByAdminId: string;
    assignments: readonly AdminPermissionAssignment[];
  }): Promise<void>;
  updateAdminAccountFields(
    adminAccountId: string,
    patch: Partial<AdminAccountDbRecord>
  ): Promise<AdminAccountDbRecord>;
  insertAuditLog(entry: {
    actor_admin_id: string | null;
    actor_user_id: string | null;
    actor_email: string | null;
    actor_tier: string | null;
    action_type: string;
    target_admin_id?: string | null;
    target_user_id?: string | null;
    target_email?: string | null;
    before_state?: Record<string, unknown> | null;
    after_state?: Record<string, unknown> | null;
    reason?: string | null;
    request_context?: Record<string, unknown>;
  }): Promise<void>;
  listAuditLogs(filters?: {
    actionType?: string;
    limit?: number;
  }): Promise<Array<Record<string, unknown>>>;
  insertAuthEventLog?(event: ReturnType<typeof buildSanitizedAuthEvent>): Promise<void>;
}

async function emitAuthEvent(store: AdminIamStore, input: AuthEventInput): Promise<void> {
  if (!store.insertAuthEventLog) return;
  try {
    await store.insertAuthEventLog(buildSanitizedAuthEvent(input));
  } catch {
    // Non-fatal: audit trail must never crash auth denial path
  }
}

export interface ServerIamEnv {
  principalAdminEmail: string | null;
  bootstrapSecret: string | null;
}

export interface HandlerResponse<T = unknown> {
  status: number;
  body:
    | { ok: true; data: T }
    | { ok: false; error: { code: string; message: string } };
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

function safeCompareSecret(provided: string, expected: string): boolean {
  const encoder = new TextEncoder();
  const a = encoder.encode(provided);
  const b = encoder.encode(expected);
  if (a.length === 0 || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  }
  return diff === 0;
}

function ok<T>(status: number, data: T): HandlerResponse<T> {
  return { status, body: { ok: true, data } };
}

function fail<T = never>(
  status: number,
  code: string,
  message: string
): HandlerResponse<T> {
  return { status, body: { ok: false, error: { code, message } } };
}

export interface AuthenticatedAdminActor {
  authUser: {
    id: string;
    email?: string;
    app_metadata?: Record<string, unknown>;
  };
  account: AdminAccountDbRecord;
  assignments: readonly AdminPermissionAssignment[];
}

export function normalizeAndValidateAssignments(
  rawAssignments: unknown,
  targetTier: AdminTier
):
  | { ok: true; assignments: AdminPermissionAssignment[] }
  | { ok: false; code: string; message: string } {
  if (!Array.isArray(rawAssignments) || rawAssignments.length === 0) {
    return {
      ok: false,
      code: 'INVALID_ASSIGNMENTS',
      message: 'At least one module permission assignment must be supplied.',
    };
  }

  const seenModules = new Set<AdminModuleKey>();
  const normalized: AdminPermissionAssignment[] = [];

  for (const item of rawAssignments) {
    if (!item || typeof item !== 'object') {
      return {
        ok: false,
        code: 'INVALID_ASSIGNMENTS',
        message: 'Permission assignment entries must be objects.',
      };
    }

    const row = item as Record<string, unknown>;
    if (!isValidAdminModule(row.module_key)) {
      return {
        ok: false,
        code: 'INVALID_MODULE',
        message: `Unsupported admin module: ${String(row.module_key)}`,
      };
    }

    if (row.module_key === 'iam' && targetTier !== 'principal_admin') {
      return {
        ok: false,
        code: 'IAM_PRINCIPAL_ADMIN_ONLY',
        message:
          'The Admin IAM module cannot be assigned or delegated to non-Principal Admin tiers.',
      };
    }

    if (seenModules.has(row.module_key)) {
      return {
        ok: false,
        code: 'DUPLICATE_MODULE',
        message: `Duplicate assignment for module ${row.module_key}.`,
      };
    }
    seenModules.add(row.module_key);

    if (!Array.isArray(row.allowed_actions) || row.allowed_actions.length === 0) {
      return {
        ok: false,
        code: 'INVALID_ACTIONS',
        message: `Module ${row.module_key} requires at least one valid action.`,
      };
    }

    const allowedActions: AdminActionKey[] = [];
    for (const action of row.allowed_actions) {
      if (!isValidAdminAction(action)) {
        return {
          ok: false,
          code: 'INVALID_ACTION',
          message: `Unsupported action "${String(action)}" on module ${row.module_key}.`,
        };
      }
      if (!allowedActions.includes(action)) {
        allowedActions.push(action);
      }
    }

    const scopeType: AdminScopeType = isValidAdminScopeType(row.scope_type)
      ? row.scope_type
      : 'all_facilities';

    const scopeValues = Array.isArray(row.scope_values)
      ? row.scope_values
          .map((v) => String(v).trim())
          .filter((v) => v.length > 0)
      : [];

    if (
      scopeType !== 'global' &&
      scopeType !== 'all_facilities' &&
      scopeValues.length === 0
    ) {
      return {
        ok: false,
        code: 'INVALID_SCOPE',
        message: `Module ${row.module_key} with scope "${scopeType}" requires at least one scope identifier.`,
      };
    }

    const canDelegate = Boolean(row.can_delegate);
    const delegatableActions: AdminActionKey[] = [];
    if (canDelegate && Array.isArray(row.delegatable_actions)) {
      for (const act of row.delegatable_actions) {
        if (
          isValidAdminAction(act) &&
          act !== 'delegate' &&
          allowedActions.includes(act) &&
          !delegatableActions.includes(act)
        ) {
          delegatableActions.push(act);
        }
      }
    }

    normalized.push({
      module_key: row.module_key,
      allowed_actions: allowedActions,
      scope_type: scopeType,
      scope_values: scopeValues,
      can_delegate: canDelegate,
      delegatable_actions: delegatableActions,
      is_active: row.is_active === undefined ? true : Boolean(row.is_active),
    });
  }

  return { ok: true, assignments: normalized };
}

export async function authenticateAdminActor(
  store: AdminIamStore,
  authorizationHeader: string | undefined,
  requestContext: Record<string, unknown> = {},
  options: AdminAuthPolicyOptions = {}
): Promise<
  | { ok: true; actor: AuthenticatedAdminActor }
  | { ok: false; response: HandlerResponse<never> }
> {
  const token = authorizationHeader?.startsWith('Bearer ')
    ? authorizationHeader.slice('Bearer '.length).trim()
    : '';

  if (!token) {
    return {
      ok: false,
      response: fail(401, 'UNAUTHORIZED', 'Bearer access token is required.'),
    };
  }

  const authUser = await store.getAuthUserByToken(token);
  if (!authUser) {
    return {
      ok: false,
      response: fail(401, 'INVALID_SESSION', 'Invalid or expired auth session.'),
    };
  }

  const account = await store.getAdminByUserId(authUser.id);
  if (!account) {
    await store.insertAuditLog({
      actor_admin_id: null,
      actor_user_id: authUser.id,
      actor_email: authUser.email ?? null,
      actor_tier: null,
      action_type: 'unauthorized_attempt',
      reason: 'Authenticated non-admin attempted to access Admin IAM endpoint.',
      request_context: requestContext,
    });
    return {
      ok: false,
      response: fail(
        403,
        'ADMIN_ACCOUNT_REQUIRED',
        'No verified internal Admin account is associated with this session.'
      ),
    };
  }

  const externalCheck = await store.hasExternalIdentityFootprint(
    account.admin_email,
    authUser.id
  );
  if (externalCheck.conflict) {
    await store.insertAuditLog({
      actor_admin_id: account.id,
      actor_user_id: authUser.id,
      actor_email: account.admin_email,
      actor_tier: account.tier,
      action_type: 'unauthorized_attempt',
      reason: `Identity boundary conflict: ${externalCheck.reason ?? 'external role conflict'}`,
      request_context: requestContext,
    });
    return {
      ok: false,
      response: fail(
        403,
        'IDENTITY_BOUNDARY_VIOLATION',
        'Session blocked due to external role conflict on internal Admin identity.'
      ),
    };
  }

  if (account.status !== 'active') {
    await store.insertAuditLog({
      actor_admin_id: account.id,
      actor_user_id: authUser.id,
      actor_email: account.admin_email,
      actor_tier: account.tier,
      action_type: 'unauthorized_attempt',
      reason: `Blocked ${account.status} admin session.`,
      request_context: requestContext,
    });
    return {
      ok: false,
      response: fail(
        403,
        account.status === 'suspended'
          ? 'ADMIN_ACCOUNT_SUSPENDED'
          : account.status === 'revoked'
            ? 'ADMIN_ACCOUNT_REVOKED'
            : 'ADMIN_ACCOUNT_PENDING_ACTIVATION',
        `Admin access denied: account status is ${account.status}.`
      ),
    };
  }

  const rawClaimSessionVersion = authUser.app_metadata?.session_version;
  const metaSessionVersion =
    rawClaimSessionVersion === undefined || rawClaimSessionVersion === null
      ? account.session_version > 1
        ? 0
        : 1
      : Number(rawClaimSessionVersion);
  if (
    !Number.isFinite(metaSessionVersion) ||
    metaSessionVersion < account.session_version
  ) {
    await emitAuthEvent(store, {
      eventType: 'admin_session_revoked',
      outcome: 'blocked',
      severity: 'warning',
      actorUserId: authUser.id,
      actorEmail: account.admin_email,
      reasonCode: 'STALE_SESSION_REVOKED',
      clientIp: typeof requestContext.clientIp === 'string' ? requestContext.clientIp : null,
      userAgent: typeof requestContext.userAgent === 'string' ? requestContext.userAgent : null,
    });
    return {
      ok: false,
      response: fail(
        401,
        'STALE_SESSION_REVOKED',
        'Your admin session has been invalidated after a privilege or status change. Sign in again.'
      ),
    };
  }

  const isProdRuntime =
    typeof process !== 'undefined' &&
    (process.env?.NODE_ENV || '').trim().toLowerCase() === 'production';
  const enforceMfa = options.requireMfa === true || isProdRuntime;

  if (enforceMfa) {
    const metaClaims = authUser.app_metadata as Record<string, unknown> | undefined;
    const jwtClaims: JwtMfaClaims = extractVerifiedJwtMfaClaims(token);
    const mergedClaims: JwtMfaClaims = {
      aal:
        jwtClaims.aal ??
        (metaClaims?.aal === 'aal2'
          ? 'aal2'
          : metaClaims?.aal === 'aal1'
            ? 'aal1'
            : null),
      amr: jwtClaims.amr,
      authTimeSeconds:
        jwtClaims.authTimeSeconds ??
        (typeof metaClaims?.auth_time === 'number' ? metaClaims.auth_time : null),
    };
    const mfaResult = evaluateAdminMfaPolicy(mergedClaims, {
      requireAdminMfa: true,
      requireRecentReauth: Boolean(options.requireRecentReauth),
      reauthMaxAgeSeconds: options.reauthMaxAgeSeconds,
      nowSeconds: options.nowSeconds,
    });
    if (!mfaResult.ok) {
      await emitAuthEvent(store, {
        eventType: mfaResult.code === 'REAUTH_REQUIRED' ? 'admin_reauth_required' : 'admin_mfa_required',
        outcome: 'blocked',
        severity: 'warning',
        actorUserId: authUser.id,
        actorEmail: account.admin_email,
        reasonCode: mfaResult.code,
        clientIp: typeof requestContext.clientIp === 'string' ? requestContext.clientIp : null,
        userAgent: typeof requestContext.userAgent === 'string' ? requestContext.userAgent : null,
      });
      return {
        ok: false,
        response: fail(403, mfaResult.code, mfaResult.message),
      };
    }
  }

  const assignments = await store.listPermissionAssignmentsByAdminId(account.id);
  return {
    ok: true,
    actor: { authUser, account, assignments },
  };
}

export async function bootstrapPrincipalAdmin(
  store: AdminIamStore,
  env: ServerIamEnv,
  params: {
    authorizationHeader?: string;
    bootstrapSecretHeader?: string;
    fullName?: string;
    requestContext?: Record<string, unknown>;
  }
): Promise<
  HandlerResponse<{
    alreadyBootstrapped: boolean;
    principalAdmin: AdminAccountDbRecord;
  }>
> {
  const configuredEmail = env.principalAdminEmail
    ? normalizeEmail(env.principalAdminEmail)
    : '';

  if (!configuredEmail || !EMAIL_REGEX.test(configuredEmail)) {
    return fail(
      503,
      'BOOTSTRAP_NOT_CONFIGURED',
      'Server environment variable SPOTZA_PRINCIPAL_ADMIN_EMAIL must be configured before Principal Admin bootstrap.'
    );
  }

  const token = params.authorizationHeader?.startsWith('Bearer ')
    ? params.authorizationHeader.slice('Bearer '.length).trim()
    : '';
  const callerUser = token ? await store.getAuthUserByToken(token) : null;
  const secretProvided = params.bootstrapSecretHeader?.trim() || '';
  const hasValidBootstrapSecret = Boolean(
    env.bootstrapSecret &&
      secretProvided &&
      safeCompareSecret(secretProvided, env.bootstrapSecret)
  );

  if (!callerUser && !hasValidBootstrapSecret) {
    return fail(
      401,
      'UNAUTHORIZED',
      'Founder session authentication or valid server bootstrap secret is required.'
    );
  }

  if (callerUser) {
    const callerEmail = callerUser.email ? normalizeEmail(callerUser.email) : '';
    if (callerEmail !== configuredEmail) {
      await store.insertAuditLog({
        actor_admin_id: null,
        actor_user_id: callerUser.id,
        actor_email: callerEmail || null,
        actor_tier: null,
        action_type: 'unauthorized_attempt',
        reason: 'Non-founder email attempted Principal Admin bootstrap.',
        request_context: params.requestContext ?? {},
      });
      return fail(
        403,
        'FOUNDER_VERIFICATION_FAILED',
        'Authenticated user does not match the server-configured Principal Admin Founder identity.'
      );
    }
  }

  const existingPrincipal = await store.getPrincipalAdmin();
  const bootstrapState = await store.getBootstrapState();

  if (existingPrincipal || bootstrapState?.is_completed) {
    if (callerUser && existingPrincipal?.user_id === callerUser.id) {
      return ok(200, {
        alreadyBootstrapped: true,
        principalAdmin: existingPrincipal,
      });
    }
    return fail(
      409,
      'ALREADY_BOOTSTRAPPED',
      'Principal Admin bootstrap has already completed and cannot be repeated or overwritten.'
    );
  }

  const existingAuthUser =
    callerUser ?? (await store.findAuthUserByEmail(configuredEmail));

  const conflict = await store.hasExternalIdentityFootprint(
    configuredEmail,
    existingAuthUser?.id ?? null
  );
  if (conflict.conflict) {
    return fail(
      409,
      'IDENTITY_BOUNDARY_VIOLATION',
      `Founder identity cannot reuse an existing external account (${conflict.reason ?? 'external role/activity found'}).`
    );
  }

  let targetUserId = existingAuthUser?.id ?? '';
  if (!targetUserId) {
    const created = await store.createInternalAdminAuthUser({
      email: configuredEmail,
      fullName: params.fullName?.trim() || 'SPOTZA Principal Admin',
      tier: 'principal_admin',
      status: 'active',
      deliveryMode: 'email_otp',
    });
    targetUserId = created.id;
  } else {
    await store.updateAuthUserAdminMetadata(targetUserId, {
      spotza_identity_type: 'internal_admin',
      admin_tier: 'principal_admin',
      admin_status: 'active',
      session_version: 1,
    });
  }

  const principalRecord = await store.insertAdminAccount({
    user_id: targetUserId,
    admin_email: configuredEmail,
    full_name: params.fullName?.trim() || 'SPOTZA Principal Admin',
    tier: 'principal_admin',
    status: 'active',
    is_bootstrap_founder: true,
    department: 'Executive Governance',
    notes: 'Single-use verified Founder bootstrap',
    session_version: 1,
    can_delegate: true,
    max_delegable_tier: 'c_suite_master_admin',
    delegation_scope_limit: { scope: 'global' },
    invited_by: null,
    created_by: null,
    approved_by: null,
    suspended_by: null,
    suspension_reason: null,
    revoked_by: null,
    revocation_reason: null,
    last_activated_at: new Date().toISOString(),
  });

  await store.ensureAdminUserRole(targetUserId);

  const fullPrincipalAssignments: AdminPermissionAssignment[] =
    ADMIN_MODULE_KEYS.map((moduleKey) => ({
      module_key: moduleKey,
      allowed_actions: [
        'view',
        'create',
        'edit',
        'approve',
        'reject',
        'suspend',
        'export',
        'configure',
        'delegate',
      ],
      scope_type: 'global',
      scope_values: [],
      can_delegate: moduleKey !== 'iam',
      delegatable_actions:
        moduleKey === 'iam'
          ? []
          : [
              'view',
              'create',
              'edit',
              'approve',
              'reject',
              'suspend',
              'export',
              'configure',
            ],
      is_active: true,
    }));

  await store.replaceAdminPermissionAssignments({
    adminAccountId: principalRecord.id,
    grantedByAdminId: principalRecord.id,
    assignments: fullPrincipalAssignments,
  });

  await store.markBootstrapCompleted({
    principalAdminAccountId: principalRecord.id,
    principalAdminUserId: targetUserId,
    bootstrapMethod: hasValidBootstrapSecret ? 'cli_seed' : 'server_bootstrap',
  });

  await store.insertAuditLog({
    actor_admin_id: principalRecord.id,
    actor_user_id: targetUserId,
    actor_email: configuredEmail,
    actor_tier: 'principal_admin',
    action_type: 'principal_bootstrap',
    target_admin_id: principalRecord.id,
    target_user_id: targetUserId,
    target_email: configuredEmail,
    after_state: {
      tier: 'principal_admin',
      status: 'active',
      is_bootstrap_founder: true,
    },
    reason: 'Initial single-use Founder Principal Admin bootstrap verified.',
    request_context: params.requestContext ?? {},
  });

  return ok(201, {
    alreadyBootstrapped: false,
    principalAdmin: principalRecord,
  });
}

export async function provisionAdminAccount(
  store: AdminIamStore,
  authorizationHeader: string | undefined,
  body: {
    email?: string;
    fullName?: string;
    tier?: unknown;
    department?: string;
    notes?: string;
    deliveryMode?: 'email_otp' | 'invite_email';
    canDelegate?: boolean;
    maxDelegableTier?: unknown;
    assignments?: unknown;
    reason?: string;
  },
  requestContext: Record<string, unknown> = {}
): Promise<HandlerResponse<{ admin: AdminAccountDbRecord }>> {
  const authResult = await authenticateAdminActor(
    store,
    authorizationHeader,
    requestContext
  );
  if (!authResult.ok) return authResult.response;

  const { actor } = authResult;
  const email = typeof body.email === 'string' ? normalizeEmail(body.email) : '';
  const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : '';
  if (!EMAIL_REGEX.test(email)) {
    return fail(400, 'INVALID_EMAIL', 'A valid internal admin email is required.');
  }
  if (fullName.length < 2) {
    return fail(400, 'INVALID_NAME', 'Full name must be at least 2 characters.');
  }

  if (!isValidAdminTier(body.tier)) {
    return fail(400, 'INVALID_TIER', 'Invalid administrative tier selected.');
  }
  const targetTier: AdminTier = body.tier;
  if (targetTier === 'principal_admin') {
    return fail(
      403,
      'PRINCIPAL_ADMIN_SINGLETON',
      'Additional Principal Admin accounts cannot be created.'
    );
  }

  const assignmentValidation = normalizeAndValidateAssignments(
    body.assignments,
    targetTier
  );
  if (!assignmentValidation.ok) {
    return fail(400, assignmentValidation.code, assignmentValidation.message);
  }

  const actorIsPrincipal = actor.account.tier === 'principal_admin';
  const requestedCanDelegate = Boolean(body.canDelegate);
  let requestedMaxDelegableTier: Exclude<AdminTier, 'principal_admin'> | null =
    null;

  if (requestedCanDelegate) {
    if (!actorIsPrincipal) {
      return fail(
        403,
        'FORBIDDEN_PRINCIPAL_ONLY',
        'Only Principal Admin may grant delegation authority to another administrator.'
      );
    }
    if (
      body.maxDelegableTier &&
      isValidAdminTier(body.maxDelegableTier) &&
      body.maxDelegableTier !== 'principal_admin' &&
      ADMIN_TIER_RANK[body.maxDelegableTier] < ADMIN_TIER_RANK[targetTier]
    ) {
      requestedMaxDelegableTier = body.maxDelegableTier;
    } else if (targetTier === 'operational_staff') {
      return fail(
        400,
        'INVALID_DELEGATION_TIER',
        'Operational Staff cannot hold delegation authority over lower tiers.'
      );
    } else {
      requestedMaxDelegableTier =
        targetTier === 'c_suite_master_admin'
          ? 'head_admin'
          : targetTier === 'head_admin'
            ? 'admin'
            : 'operational_staff';
    }
  }

  if (!actorIsPrincipal) {
    const delegationCheck = canAdminDelegateGrant({
      actorTier: actor.account.tier,
      actorCanDelegate: actor.account.can_delegate,
      actorMaxDelegableTier: actor.account.max_delegable_tier,
      actorAssignments: actor.assignments,
      targetTier,
      requestedAssignments: assignmentValidation.assignments,
    });
    if (!delegationCheck.allowed) {
      await store.insertAuditLog({
        actor_admin_id: actor.account.id,
        actor_user_id: actor.authUser.id,
        actor_email: actor.account.admin_email,
        actor_tier: actor.account.tier,
        action_type: 'unauthorized_attempt',
        target_email: email,
        reason: delegationCheck.reason,
        request_context: requestContext,
      });
      return fail(403, 'DELEGATION_NOT_AUTHORIZED', delegationCheck.reason);
    }
  }

  const existingAdmin = await store.getAdminByEmail(email);
  if (existingAdmin) {
    return fail(
      409,
      'ADMIN_ALREADY_EXISTS',
      'An administrator account with this email already exists.'
    );
  }

  const existingAuthUser = await store.findAuthUserByEmail(email);
  if (existingAuthUser) {
    return fail(
      409,
      'IDENTITY_BOUNDARY_VIOLATION',
      'Email is already registered in Auth and cannot be converted or reused for Admin provisioning. Provision a clean dedicated internal email.'
    );
  }

  const externalConflict = await store.hasExternalIdentityFootprint(email, null);
  if (externalConflict.conflict) {
    return fail(
      409,
      'IDENTITY_BOUNDARY_VIOLATION',
      `Email is associated with an external Driver, Owner, Partner, or Staff record (${externalConflict.reason ?? 'external footprint'}) and cannot be provisioned as Admin.`
    );
  }

  const deliveryMode =
    body.deliveryMode === 'invite_email' ? 'invite_email' : 'email_otp';
  const initialStatus = deliveryMode === 'invite_email' ? 'invited' : 'active';

  const authUser = await store.createInternalAdminAuthUser({
    email,
    fullName,
    tier: targetTier,
    status: initialStatus,
    deliveryMode,
  });

  const adminRecord = await store.insertAdminAccount({
    user_id: authUser.id,
    admin_email: email,
    full_name: fullName,
    tier: targetTier,
    status: initialStatus,
    is_bootstrap_founder: false,
    department: body.department?.trim() || null,
    notes: body.notes?.trim() || null,
    session_version: 1,
    can_delegate: requestedCanDelegate,
    max_delegable_tier: requestedMaxDelegableTier,
    delegation_scope_limit: {},
    invited_by: deliveryMode === 'invite_email' ? actor.account.id : null,
    created_by: actor.account.id,
    approved_by: actor.account.id,
    suspended_by: null,
    suspension_reason: null,
    revoked_by: null,
    revocation_reason: null,
    last_activated_at: initialStatus === 'active' ? new Date().toISOString() : null,
  });

  await store.ensureAdminUserRole(authUser.id);
  await store.replaceAdminPermissionAssignments({
    adminAccountId: adminRecord.id,
    grantedByAdminId: actor.account.id,
    assignments: assignmentValidation.assignments,
  });

  await store.insertAuditLog({
    actor_admin_id: actor.account.id,
    actor_user_id: actor.authUser.id,
    actor_email: actor.account.admin_email,
    actor_tier: actor.account.tier,
    action_type:
      deliveryMode === 'invite_email' ? 'admin_invited' : 'admin_provisioned',
    target_admin_id: adminRecord.id,
    target_user_id: authUser.id,
    target_email: email,
    after_state: {
      tier: targetTier,
      status: initialStatus,
      can_delegate: requestedCanDelegate,
      max_delegable_tier: requestedMaxDelegableTier,
      assignments: assignmentValidation.assignments,
    },
    reason: body.reason?.trim() || 'Manual internal admin provisioning',
    request_context: requestContext,
  });

  return ok(201, { admin: adminRecord });
}

export async function updateAdminPermissions(
  store: AdminIamStore,
  authorizationHeader: string | undefined,
  body: {
    targetAdminId?: string;
    tier?: unknown;
    canDelegate?: boolean;
    maxDelegableTier?: unknown;
    assignments?: unknown;
    reason?: string;
  },
  requestContext: Record<string, unknown> = {}
): Promise<HandlerResponse<{ admin: AdminAccountDbRecord }>> {
  const authResult = await authenticateAdminActor(
    store,
    authorizationHeader,
    requestContext
  );
  if (!authResult.ok) return authResult.response;

  const { actor } = authResult;
  const targetId = body.targetAdminId?.trim() || '';
  if (!targetId) {
    return fail(400, 'INVALID_TARGET', 'targetAdminId is required.');
  }

  const target = await store.getAdminById(targetId);
  if (!target) {
    return fail(404, 'NOT_FOUND', 'Target administrator account was not found.');
  }

  if (target.id === actor.account.id) {
    return fail(
      403,
      'SELF_ESCALATION_FORBIDDEN',
      'Administrators cannot modify their own tier or permissions.'
    );
  }

  if (target.tier === 'principal_admin') {
    return fail(
      403,
      'PRINCIPAL_ADMIN_PROTECTED',
      'Principal Admin permissions cannot be downgraded or altered.'
    );
  }

  const nextTier =
    body.tier !== undefined ? body.tier : target.tier;
  if (!isValidAdminTier(nextTier) || nextTier === 'principal_admin') {
    return fail(400, 'INVALID_TIER', 'Invalid target tier.');
  }

  const actorIsPrincipal = actor.account.tier === 'principal_admin';
  if (!actorIsPrincipal && nextTier !== target.tier) {
    return fail(
      403,
      'FORBIDDEN_PRINCIPAL_ONLY',
      'Only Principal Admin may change another administrator tier.'
    );
  }

  const nextCanDelegate =
    body.canDelegate !== undefined ? Boolean(body.canDelegate) : target.can_delegate;
  if (!actorIsPrincipal && nextCanDelegate !== target.can_delegate) {
    return fail(
      403,
      'FORBIDDEN_PRINCIPAL_ONLY',
      'Only Principal Admin may grant or revoke delegation authority.'
    );
  }

  const assignmentValidation = normalizeAndValidateAssignments(
    body.assignments,
    nextTier
  );
  if (!assignmentValidation.ok) {
    return fail(400, assignmentValidation.code, assignmentValidation.message);
  }

  if (!actorIsPrincipal) {
    const delegationCheck = canAdminDelegateGrant({
      actorTier: actor.account.tier,
      actorCanDelegate: actor.account.can_delegate,
      actorMaxDelegableTier: actor.account.max_delegable_tier,
      actorAssignments: actor.assignments,
      targetTier: nextTier,
      requestedAssignments: assignmentValidation.assignments,
    });
    if (!delegationCheck.allowed) {
      return fail(403, 'DELEGATION_NOT_AUTHORIZED', delegationCheck.reason);
    }
  }

  const previousAssignments = await store.listPermissionAssignmentsByAdminId(
    target.id
  );

  let nextMaxDelegableTier: Exclude<AdminTier, 'principal_admin'> | null =
    target.max_delegable_tier;
  if (!nextCanDelegate) {
    nextMaxDelegableTier = null;
  } else if (
    body.maxDelegableTier &&
    isValidAdminTier(body.maxDelegableTier) &&
    body.maxDelegableTier !== 'principal_admin' &&
    ADMIN_TIER_RANK[body.maxDelegableTier] < ADMIN_TIER_RANK[nextTier]
  ) {
    nextMaxDelegableTier = body.maxDelegableTier;
  }

  const nextSessionVersion = target.session_version + 1;
  const updated = await store.updateAdminAccountFields(target.id, {
    tier: nextTier,
    can_delegate: nextCanDelegate,
    max_delegable_tier: nextMaxDelegableTier,
    session_version: nextSessionVersion,
  });

  await store.replaceAdminPermissionAssignments({
    adminAccountId: target.id,
    grantedByAdminId: actor.account.id,
    assignments: assignmentValidation.assignments,
  });

  await store.updateAuthUserAdminMetadata(target.user_id, {
    spotza_identity_type: 'internal_admin',
    admin_tier: nextTier,
    admin_status: updated.status,
    session_version: nextSessionVersion,
  });

  await store.insertAuditLog({
    actor_admin_id: actor.account.id,
    actor_user_id: actor.authUser.id,
    actor_email: actor.account.admin_email,
    actor_tier: actor.account.tier,
    action_type:
      nextTier !== target.tier ? 'admin_role_changed' : 'permissions_updated',
    target_admin_id: target.id,
    target_user_id: target.user_id,
    target_email: target.admin_email,
    before_state: {
      tier: target.tier,
      can_delegate: target.can_delegate,
      assignments: previousAssignments,
    },
    after_state: {
      tier: updated.tier,
      can_delegate: updated.can_delegate,
      assignments: assignmentValidation.assignments,
    },
    reason: body.reason?.trim() || 'Permissions updated by authorized admin',
    request_context: requestContext,
  });

  return ok(200, { admin: updated });
}

export async function updateAdminStatus(
  store: AdminIamStore,
  authorizationHeader: string | undefined,
  body: {
    targetAdminId?: string;
    status?: 'active' | 'suspended' | 'revoked';
    reason?: string;
  },
  requestContext: Record<string, unknown> = {}
): Promise<HandlerResponse<{ admin: AdminAccountDbRecord }>> {
  const authResult = await authenticateAdminActor(
    store,
    authorizationHeader,
    requestContext
  );
  if (!authResult.ok) return authResult.response;

  const { actor } = authResult;
  const targetId = body.targetAdminId?.trim() || '';
  const nextStatus = body.status;
  const reason = body.reason?.trim() || '';

  if (!targetId) {
    return fail(400, 'INVALID_TARGET', 'targetAdminId is required.');
  }
  if (
    nextStatus !== 'active' &&
    nextStatus !== 'suspended' &&
    nextStatus !== 'revoked'
  ) {
    return fail(
      400,
      'INVALID_STATUS',
      'Status must be active, suspended, or revoked.'
    );
  }
  if (reason.length < 3) {
    return fail(
      400,
      'REASON_REQUIRED',
      'An audit reason of at least 3 characters is required.'
    );
  }

  const target = await store.getAdminById(targetId);
  if (!target) {
    return fail(404, 'NOT_FOUND', 'Target administrator account was not found.');
  }

  if (target.id === actor.account.id) {
    return fail(
      403,
      'SELF_ACTION_FORBIDDEN',
      'Administrators cannot suspend or revoke their own account.'
    );
  }

  if (target.tier === 'principal_admin') {
    return fail(
      403,
      'PRINCIPAL_ADMIN_PROTECTED',
      'Principal Admin account cannot be suspended, demoted, or revoked.'
    );
  }

  const actorIsPrincipal = actor.account.tier === 'principal_admin';
  if (!actorIsPrincipal) {
    if (nextStatus === 'revoked' || target.status === 'revoked') {
      return fail(
        403,
        'FORBIDDEN_PRINCIPAL_ONLY',
        'Permanent revocation and revoked-account restoration require Principal Admin authority.'
      );
    }
    const canSuspend = canAdminDelegateGrant({
      actorTier: actor.account.tier,
      actorCanDelegate: actor.account.can_delegate,
      actorMaxDelegableTier: actor.account.max_delegable_tier,
      actorAssignments: actor.assignments,
      targetTier: target.tier,
      requestedAssignments: [
        {
          module_key: 'users',
          allowed_actions: ['suspend'],
          scope_type: 'all_facilities',
          scope_values: [],
          can_delegate: false,
          delegatable_actions: [],
          is_active: true,
        },
      ],
    });
    if (!canSuspend.allowed) {
      return fail(403, 'FORBIDDEN_DELEGATION_LIMIT', canSuspend.reason);
    }
  }

  const nowIso = new Date().toISOString();
  const nextSessionVersion = target.session_version + 1;
  const updated = await store.updateAdminAccountFields(target.id, {
    status: nextStatus,
    session_version: nextSessionVersion,
    suspended_by: nextStatus === 'suspended' ? actor.account.id : target.suspended_by,
    suspended_at: nextStatus === 'suspended' ? nowIso : target.suspended_at,
    suspension_reason:
      nextStatus === 'suspended' ? reason : target.suspension_reason,
    revoked_by: nextStatus === 'revoked' ? actor.account.id : target.revoked_by,
    revoked_at: nextStatus === 'revoked' ? nowIso : target.revoked_at,
    revocation_reason: nextStatus === 'revoked' ? reason : target.revocation_reason,
    last_activated_at:
      nextStatus === 'active' ? nowIso : target.last_activated_at,
  });

  await store.updateAuthUserAdminMetadata(target.user_id, {
    spotza_identity_type: 'internal_admin',
    admin_tier: updated.tier,
    admin_status: nextStatus,
    session_version: nextSessionVersion,
  });

  if (nextStatus === 'suspended' || nextStatus === 'revoked') {
    await store.revokeAuthUserSessions(target.user_id);
  }

  await store.insertAuditLog({
    actor_admin_id: actor.account.id,
    actor_user_id: actor.authUser.id,
    actor_email: actor.account.admin_email,
    actor_tier: actor.account.tier,
    action_type:
      nextStatus === 'suspended'
        ? 'admin_suspended'
        : nextStatus === 'revoked'
          ? 'admin_revoked'
          : 'admin_reactivated',
    target_admin_id: target.id,
    target_user_id: target.user_id,
    target_email: target.admin_email,
    before_state: {
      status: target.status,
      session_version: target.session_version,
    },
    after_state: {
      status: updated.status,
      session_version: updated.session_version,
    },
    reason,
    request_context: requestContext,
  });

  return ok(200, { admin: updated });
}

export async function getAdminDirectory(
  store: AdminIamStore,
  authorizationHeader: string | undefined
): Promise<
  HandlerResponse<{
    accounts: Array<
      AdminAccountDbRecord & { assignments: AdminPermissionAssignment[] }
    >;
    bootstrapState: Awaited<ReturnType<AdminIamStore['getBootstrapState']>>;
  }>
> {
  const authResult = await authenticateAdminActor(store, authorizationHeader);
  if (!authResult.ok) return authResult.response;

  const { actor } = authResult;
  if (actor.account.tier !== 'principal_admin') {
    return fail(
      403,
      'PRINCIPAL_ADMIN_REQUIRED',
      'Full Admin IAM directory is restricted strictly to Principal Admin.'
    );
  }

  const [accounts, allAssignments, bootstrapState] = await Promise.all([
    store.listAdminAccounts(),
    store.listAllPermissionAssignments(),
    store.getBootstrapState(),
  ]);

  const byAdmin = new Map<string, AdminPermissionAssignment[]>();
  for (const row of allAssignments) {
    const list = byAdmin.get(row.admin_account_id) ?? [];
    list.push({
      module_key: row.module_key,
      allowed_actions: row.allowed_actions,
      scope_type: row.scope_type,
      scope_values: row.scope_values,
      can_delegate: row.can_delegate,
      delegatable_actions: row.delegatable_actions,
      is_active: row.is_active,
    });
    byAdmin.set(row.admin_account_id, list);
  }

  return ok(200, {
    accounts: accounts.map((acc) => ({
      ...acc,
      assignments: byAdmin.get(acc.id) ?? [],
    })),
    bootstrapState,
  });
}

export async function getAdminAuditLogs(
  store: AdminIamStore,
  authorizationHeader: string | undefined,
  filters?: { actionType?: string; limit?: number }
): Promise<HandlerResponse<{ logs: Array<Record<string, unknown>> }>> {
  const authResult = await authenticateAdminActor(store, authorizationHeader);
  if (!authResult.ok) return authResult.response;

  if (authResult.actor.account.tier !== 'principal_admin') {
    return fail(
      403,
      'PRINCIPAL_ADMIN_REQUIRED',
      'Admin IAM audit logs are restricted strictly to Principal Admin.'
    );
  }

  const logs = await store.listAuditLogs(filters);
  return ok(200, { logs });
}
