import { describe, expect, it } from 'bun:test';
import {
  authenticateAdminActor,
  bootstrapPrincipalAdmin,
  getAdminAuditLogs,
  getAdminDirectory,
  provisionAdminAccount,
  updateAdminPermissions,
  updateAdminStatus,
  type AdminAccountDbRecord,
  type AdminIamStore,
} from '../server/adminIamCore.ts';
import {
  canAdminDelegateGrant,
  hasVerifiedAdminModuleAction,
  resolveVerifiedAdminAccessContext,
  type AdminPermissionAssignment,
  type AdminTier,
} from '../src/constants/permissions.ts';

interface InMemoryAuthUser {
  id: string;
  email: string;
  app_metadata: Record<string, unknown>;
}

function createInMemoryIamStore() {
  let idSeq = 1;
  const nextUuid = (prefix: string) =>
    `${prefix}-${String(idSeq++).padStart(4, '0')}`;

  const authUsers = new Map<string, InMemoryAuthUser>();
  const tokensToUserId = new Map<string, string>();
  const revokedUserIds = new Set<string>();
  const adminAccounts: AdminAccountDbRecord[] = [];
  const adminUserRoles = new Map<string, Set<string>>();
  const externalProfilesByEmail = new Map<string, { id: string; email: string }>();
  const externalPartnerEmails = new Set<string>();
  const assignments: Array<
    AdminPermissionAssignment & {
      id: string;
      admin_account_id: string;
      granted_by: string | null;
      created_at: string;
      updated_at: string;
    }
  > = [];
  const auditLogs: Array<Record<string, unknown>> = [];
  let bootstrapState: {
    is_completed: boolean;
    principal_admin_account_id: string | null;
    principal_admin_user_id: string | null;
    completed_at: string | null;
    bootstrap_method: string | null;
  } | null = null;

  const store: AdminIamStore = {
    async getAuthUserByToken(token) {
      const uid = tokensToUserId.get(token);
      if (!uid) return null;
      const u = authUsers.get(uid);
      return u ? { ...u, app_metadata: { ...u.app_metadata } } : null;
    },
    async findAuthUserByEmail(email) {
      const norm = email.trim().toLowerCase();
      for (const u of authUsers.values()) {
        if (u.email === norm) {
          return { ...u, app_metadata: { ...u.app_metadata } };
        }
      }
      return null;
    },
    async createInternalAdminAuthUser({ email, tier, status }) {
      const id = nextUuid('auth');
      const norm = email.trim().toLowerCase();
      authUsers.set(id, {
        id,
        email: norm,
        app_metadata: {
          spotza_identity_type: 'internal_admin',
          admin_tier: tier,
          admin_status: status,
          session_version: 1,
        },
      });
      tokensToUserId.set(`token:${norm}`, id);
      return { id, email: norm };
    },
    async updateAuthUserAdminMetadata(userId, metadata) {
      const u = authUsers.get(userId);
      if (u) {
        u.app_metadata = { ...u.app_metadata, ...metadata };
      }
    },
    async revokeAuthUserSessions(userId) {
      revokedUserIds.add(userId);
    },
    async hasExternalIdentityFootprint(email, userId) {
      const norm = email.trim().toLowerCase();
      if (externalProfilesByEmail.has(norm)) {
        return { conflict: true, reason: 'existing external customer profile' };
      }
      if (externalPartnerEmails.has(norm)) {
        return { conflict: true, reason: 'existing business partner record' };
      }
      if (userId) {
        const roles = adminUserRoles.get(userId);
        if (roles) {
          for (const r of roles) {
            if (r !== 'admin') {
              return { conflict: true, reason: `external user_role=${r}` };
            }
          }
        }
      }
      return { conflict: false, reason: null };
    },
    async getAdminByUserId(userId) {
      return adminAccounts.find((a) => a.user_id === userId) ?? null;
    },
    async getAdminById(id) {
      return adminAccounts.find((a) => a.id === id) ?? null;
    },
    async getAdminByEmail(email) {
      const norm = email.trim().toLowerCase();
      return adminAccounts.find((a) => a.admin_email === norm) ?? null;
    },
    async getPrincipalAdmin() {
      return adminAccounts.find((a) => a.tier === 'principal_admin') ?? null;
    },
    async getBootstrapState() {
      return bootstrapState;
    },
    async markBootstrapCompleted(params) {
      bootstrapState = {
        is_completed: true,
        principal_admin_account_id: params.principalAdminAccountId,
        principal_admin_user_id: params.principalAdminUserId,
        completed_at: new Date().toISOString(),
        bootstrap_method: params.bootstrapMethod,
      };
    },
    async listAdminAccounts() {
      return [...adminAccounts];
    },
    async listAllPermissionAssignments() {
      return [...assignments];
    },
    async listPermissionAssignmentsByAdminId(adminAccountId) {
      return assignments.filter((a) => a.admin_account_id === adminAccountId);
    },
    async insertAdminAccount(payload) {
      if (
        payload.tier === 'principal_admin' &&
        adminAccounts.some((a) => a.tier === 'principal_admin')
      ) {
        throw new Error('uq_single_principal_admin constraint violation');
      }
      const now = new Date().toISOString();
      const row: AdminAccountDbRecord = {
        ...payload,
        id: nextUuid('adm'),
        suspended_at: null,
        revoked_at: null,
        created_at: now,
        updated_at: now,
      };
      adminAccounts.push(row);
      return row;
    },
    async ensureAdminUserRole(userId) {
      const set = adminUserRoles.get(userId) ?? new Set<string>();
      set.add('admin');
      adminUserRoles.set(userId, set);
    },
    async replaceAdminPermissionAssignments({
      adminAccountId,
      grantedByAdminId,
      assignments: nextList,
    }) {
      for (let i = assignments.length - 1; i >= 0; i -= 1) {
        if (assignments[i]!.admin_account_id === adminAccountId) {
          assignments.splice(i, 1);
        }
      }
      const now = new Date().toISOString();
      for (const item of nextList) {
        assignments.push({
          ...item,
          id: nextUuid('perm'),
          admin_account_id: adminAccountId,
          granted_by: grantedByAdminId,
          created_at: now,
          updated_at: now,
        });
      }
    },
    async updateAdminAccountFields(adminAccountId, patch) {
      const idx = adminAccounts.findIndex((a) => a.id === adminAccountId);
      if (idx === -1) throw new Error('Admin not found');
      adminAccounts[idx] = {
        ...adminAccounts[idx]!,
        ...patch,
        updated_at: new Date().toISOString(),
      };
      return adminAccounts[idx]!;
    },
    async insertAuditLog(entry) {
      auditLogs.unshift({
        id: nextUuid('log'),
        ...entry,
        created_at: new Date().toISOString(),
      });
    },
    async listAuditLogs(filters) {
      let filtered = [...auditLogs];
      if (filters?.actionType && filters.actionType !== 'all') {
        filtered = filtered.filter((l) => l.action_type === filters.actionType);
      }
      return filtered.slice(0, filters?.limit ?? 100);
    },
  };

  const registerExternalUser = (email: string, role: string) => {
    const norm = email.trim().toLowerCase();
    const id = nextUuid('ext');
    authUsers.set(id, { id, email: norm, app_metadata: {} });
    tokensToUserId.set(`token:${norm}`, id);
    externalProfilesByEmail.set(norm, { id, email: norm });
    adminUserRoles.set(id, new Set([role]));
    return { id, token: `Bearer token:${norm}` };
  };

  return {
    store,
    authUsers,
    tokensToUserId,
    revokedUserIds,
    adminAccounts,
    auditLogs,
    externalPartnerEmails,
    registerExternalUser,
    tokenForEmail: (email: string) =>
      `Bearer token:${email.trim().toLowerCase()}`,
    issueLegacyTokenWithVersion: (email: string, staleVersion: number) => {
      const norm = email.trim().toLowerCase();
      const target = adminAccounts.find((a) => a.admin_email === norm)!;
      const staleId = `${target.user_id}::stale`;
      const staleToken = `stale:${norm}:${staleVersion}`;
      authUsers.set(staleId, {
        id: target.user_id,
        email: norm,
        app_metadata: {
          spotza_identity_type: 'internal_admin',
          admin_tier: target.tier,
          admin_status: target.status,
          session_version: staleVersion,
        },
      });
      // Replace mapping temporarily to simulate an unrefreshed JWT carrying old session_version
      tokensToUserId.set(staleToken, staleId);
      return `Bearer ${staleToken}`;
    },
  };
}

describe('SPOTZA Chunk 2B — Principal Admin IAM Security & Access Control Suite', () => {
  const FOUNDER_EMAIL = 'founder@spotza-internal.test';
  const BOOTSTRAP_SECRET = 'test-bootstrap-secret-999';
  const envCfg = {
    principalAdminEmail: FOUNDER_EMAIL,
    bootstrapSecret: BOOTSTRAP_SECRET,
  };

  it('enforces single-use Founder bootstrap, blocks non-founder, and prevents replay', async () => {
    const harness = createInMemoryIamStore();

    // Missing config fails closed
    const unconfigured = await bootstrapPrincipalAdmin(
      harness.store,
      { principalAdminEmail: null, bootstrapSecret: BOOTSTRAP_SECRET },
      { bootstrapSecretHeader: BOOTSTRAP_SECRET }
    );
    expect(unconfigured.status).toBe(503);

    // Non-founder external user rejected and logged
    const driver = harness.registerExternalUser('driver@example.com', 'driver');
    const nonFounder = await bootstrapPrincipalAdmin(harness.store, envCfg, {
      authorizationHeader: driver.token,
    });
    expect(nonFounder.status).toBe(403);
    expect(harness.auditLogs[0]?.action_type).toBe('unauthorized_attempt');

    // Legitimate first-time CLI/server bootstrap succeeds
    const first = await bootstrapPrincipalAdmin(harness.store, envCfg, {
      bootstrapSecretHeader: BOOTSTRAP_SECRET,
      fullName: 'Founder Principal',
    });
    expect(first.status).toBe(201);
    expect(first.body.ok).toBe(true);
    if (first.body.ok) {
      expect(first.body.data.principalAdmin.tier).toBe('principal_admin');
      expect(first.body.data.principalAdmin.is_bootstrap_founder).toBe(true);
    }

    // Second bootstrap attempt with secret fails closed (409)
    const replay = await bootstrapPrincipalAdmin(harness.store, envCfg, {
      bootstrapSecretHeader: BOOTSTRAP_SECRET,
    });
    expect(replay.status).toBe(409);

    // Founder session bootstrap is idempotent for same verified Founder user
    const sameFounder = await bootstrapPrincipalAdmin(harness.store, envCfg, {
      authorizationHeader: harness.tokenForEmail(FOUNDER_EMAIL),
    });
    expect(sameFounder.status).toBe(200);
    if (sameFounder.body.ok) {
      expect(sameFounder.body.data.alreadyBootstrapped).toBe(true);
    }
  });

  it('rejects reusing external Driver/Owner/Partner/Staff accounts for Principal or Sub-Admin provisioning', async () => {
    const harness = createInMemoryIamStore();
    const externalFounder = harness.registerExternalUser(
      FOUNDER_EMAIL,
      'business_partner'
    );

    const bootstrapConflict = await bootstrapPrincipalAdmin(harness.store, envCfg, {
      authorizationHeader: externalFounder.token,
    });
    expect(bootstrapConflict.status).toBe(409);
    expect(bootstrapConflict.body.ok).toBe(false);

    // Clean bootstrap on a fresh store
    const clean = createInMemoryIamStore();
    await bootstrapPrincipalAdmin(clean.store, envCfg, {
      bootstrapSecretHeader: BOOTSTRAP_SECRET,
    });
    const founderToken = clean.tokenForEmail(FOUNDER_EMAIL);

    clean.registerExternalUser('owner@external.test', 'individual_owner');
    const ownerConflict = await provisionAdminAccount(
      clean.store,
      founderToken,
      {
        email: 'owner@external.test',
        fullName: 'Converted Owner',
        tier: 'admin',
        assignments: [
          {
            module_key: 'facilities',
            allowed_actions: ['view'],
            scope_type: 'all_facilities',
            scope_values: [],
            can_delegate: false,
            delegatable_actions: [],
            is_active: true,
          },
        ],
      }
    );
    expect(ownerConflict.status).toBe(409);
    expect(ownerConflict.body.ok).toBe(false);
    if (!ownerConflict.body.ok) {
      expect(ownerConflict.body.error.code).toBe('IDENTITY_BOUNDARY_VIOLATION');
    }
  });

  it('blocks creating a second Principal Admin and locks iam module away from non-Principal tiers', async () => {
    const harness = createInMemoryIamStore();
    await bootstrapPrincipalAdmin(harness.store, envCfg, {
      bootstrapSecretHeader: BOOTSTRAP_SECRET,
    });
    const founderToken = harness.tokenForEmail(FOUNDER_EMAIL);

    const secondPrincipal = await provisionAdminAccount(
      harness.store,
      founderToken,
      {
        email: 'second.principal@spotza.in',
        fullName: 'Co Principal',
        tier: 'principal_admin',
        assignments: [
          {
            module_key: 'overview',
            allowed_actions: ['view'],
            scope_type: 'global',
            scope_values: [],
            can_delegate: false,
            delegatable_actions: [],
            is_active: true,
          },
        ],
      }
    );
    expect(secondPrincipal.status).toBe(403);

    const iamAssignment = await provisionAdminAccount(
      harness.store,
      founderToken,
      {
        email: 'csuite@spotza.in',
        fullName: 'C Suite',
        tier: 'c_suite_master_admin',
        assignments: [
          {
            module_key: 'iam',
            allowed_actions: ['view', 'create'],
            scope_type: 'global',
            scope_values: [],
            can_delegate: false,
            delegatable_actions: [],
            is_active: true,
          },
        ],
      }
    );
    expect(iamAssignment.status).toBe(400);
    if (!iamAssignment.body.ok) {
      expect(iamAssignment.body.error.code).toBe('IAM_PRINCIPAL_ADMIN_ONLY');
    }
  });

  it('enforces bounded delegation limits and blocks upward, peer, scope, and nested delegation', async () => {
    const harness = createInMemoryIamStore();
    await bootstrapPrincipalAdmin(harness.store, envCfg, {
      bootstrapSecretHeader: BOOTSTRAP_SECRET,
    });
    const founderToken = harness.tokenForEmail(FOUNDER_EMAIL);

    // Provision a Head Admin who can delegate ONLY facilities [view, edit] within city "Delhi NCR" up to tier 'admin'
    const headRes = await provisionAdminAccount(harness.store, founderToken, {
      email: 'head.delhi@spotza.in',
      fullName: 'Delhi Head Admin',
      tier: 'head_admin',
      canDelegate: true,
      maxDelegableTier: 'admin',
      assignments: [
        {
          module_key: 'facilities',
          allowed_actions: ['view', 'edit', 'approve'],
          scope_type: 'city',
          scope_values: ['Delhi NCR'],
          can_delegate: true,
          delegatable_actions: ['view', 'edit'],
          is_active: true,
        },
      ],
    });
    expect(headRes.status).toBe(201);
    const headToken = harness.tokenForEmail('head.delhi@spotza.in');

    // Non-Principal Admin cannot view /directory or /audit-logs
    const headDirectory = await getAdminDirectory(harness.store, headToken);
    expect(headDirectory.status).toBe(403);
    const headLogs = await getAdminAuditLogs(harness.store, headToken);
    expect(headLogs.status).toBe(403);

    // Peer tier delegation blocked (head_admin -> head_admin)
    const peerAttempt = await provisionAdminAccount(harness.store, headToken, {
      email: 'peer.head@spotza.in',
      fullName: 'Peer Head',
      tier: 'head_admin',
      assignments: [
        {
          module_key: 'facilities',
          allowed_actions: ['view'],
          scope_type: 'city',
          scope_values: ['Delhi NCR'],
          can_delegate: false,
          delegatable_actions: [],
          is_active: true,
        },
      ],
    });
    expect(peerAttempt.status).toBe(403);

    // Out-of-scope city blocked (Mumbai not inside Delhi NCR)
    const outOfScope = await provisionAdminAccount(harness.store, headToken, {
      email: 'ops.mumbai@spotza.in',
      fullName: 'Mumbai Ops',
      tier: 'operational_staff',
      assignments: [
        {
          module_key: 'facilities',
          allowed_actions: ['view'],
          scope_type: 'city',
          scope_values: ['Mumbai'],
          can_delegate: false,
          delegatable_actions: [],
          is_active: true,
        },
      ],
    });
    expect(outOfScope.status).toBe(403);

    // Escalated action blocked ('approve' not in delegatable_actions)
    const extraAction = await provisionAdminAccount(harness.store, headToken, {
      email: 'ops.delhi.approve@spotza.in',
      fullName: 'Delhi Approver',
      tier: 'admin',
      assignments: [
        {
          module_key: 'facilities',
          allowed_actions: ['approve'],
          scope_type: 'city',
          scope_values: ['Delhi NCR'],
          can_delegate: false,
          delegatable_actions: [],
          is_active: true,
        },
      ],
    });
    expect(extraAction.status).toBe(403);

    // Nested delegation blocked
    const nestedDeleg = await provisionAdminAccount(harness.store, headToken, {
      email: 'ops.nested@spotza.in',
      fullName: 'Nested Delegator',
      tier: 'admin',
      canDelegate: true,
      assignments: [
        {
          module_key: 'facilities',
          allowed_actions: ['view'],
          scope_type: 'city',
          scope_values: ['Delhi NCR'],
          can_delegate: true,
          delegatable_actions: ['view'],
          is_active: true,
        },
      ],
    });
    expect(nestedDeleg.status).toBe(403);

    // Valid bounded delegation within tier + module + action + city scope succeeds
    const validSub = await provisionAdminAccount(harness.store, headToken, {
      email: 'ops.delhi@spotza.in',
      fullName: 'Delhi Ops Staff',
      tier: 'operational_staff',
      assignments: [
        {
          module_key: 'facilities',
          allowed_actions: ['view', 'edit'],
          scope_type: 'city',
          scope_values: ['Delhi NCR'],
          can_delegate: false,
          delegatable_actions: [],
          is_active: true,
        },
      ],
    });
    expect(validSub.status).toBe(201);
  });

  it('prevents self-escalation, Principal Admin suspension/revocation, and invalidates stale sessions on suspend/revoke', async () => {
    const harness = createInMemoryIamStore();
    const bootRes = await bootstrapPrincipalAdmin(harness.store, envCfg, {
      bootstrapSecretHeader: BOOTSTRAP_SECRET,
    });
    expect(bootRes.body.ok).toBe(true);
    const principalId = bootRes.body.ok
      ? bootRes.body.data.principalAdmin.id
      : '';
    const founderToken = harness.tokenForEmail(FOUNDER_EMAIL);

    const adminRes = await provisionAdminAccount(harness.store, founderToken, {
      email: 'ops.staff@spotza.in',
      fullName: 'Ops Member',
      tier: 'operational_staff',
      assignments: [
        {
          module_key: 'bookings',
          allowed_actions: ['view'],
          scope_type: 'all_facilities',
          scope_values: [],
          can_delegate: false,
          delegatable_actions: [],
          is_active: true,
        },
      ],
    });
    expect(adminRes.body.ok).toBe(true);
    const staffId = adminRes.body.ok ? adminRes.body.data.admin.id : '';
    const staffToken = harness.tokenForEmail('ops.staff@spotza.in');
    const staleStaffTokenV1 = harness.issueLegacyTokenWithVersion(
      'ops.staff@spotza.in',
      1
    );

    // Self-modification blocked
    const selfEdit = await updateAdminPermissions(harness.store, staffToken, {
      targetAdminId: staffId,
      tier: 'c_suite_master_admin',
      assignments: [
        {
          module_key: 'iam',
          allowed_actions: ['view'],
          scope_type: 'global',
          scope_values: [],
          can_delegate: false,
          delegatable_actions: [],
          is_active: true,
        },
      ],
      reason: 'self escalation attempt',
    });
    expect(selfEdit.status).toBe(403);

    // Suspending Principal Admin is permanently blocked
    const suspendPrincipal = await updateAdminStatus(
      harness.store,
      founderToken,
      {
        targetAdminId: principalId,
        status: 'suspended',
        reason: 'malicious suspend principal test',
      }
    );
    expect(suspendPrincipal.status).toBe(403);

    // Permission update increments session_version -> v1 token becomes STALE_SESSION_REVOKED
    const permUpdate = await updateAdminPermissions(
      harness.store,
      founderToken,
      {
        targetAdminId: staffId,
        assignments: [
          {
            module_key: 'bookings',
            allowed_actions: ['view', 'edit'],
            scope_type: 'all_facilities',
            scope_values: [],
            can_delegate: false,
            delegatable_actions: [],
            is_active: true,
          },
        ],
        reason: 'Grant edit access for pilot desk',
      }
    );
    expect(permUpdate.status).toBe(200);

    const staleAuthCheck = await authenticateAdminActor(
      harness.store,
      staleStaffTokenV1
    );
    expect(staleAuthCheck.ok).toBe(false);
    if (!staleAuthCheck.ok) {
      expect(staleAuthCheck.response.status).toBe(401);
      expect(staleAuthCheck.response.body.ok).toBe(false);
      if (!staleAuthCheck.response.body.ok) {
        expect(staleAuthCheck.response.body.error.code).toBe(
          'STALE_SESSION_REVOKED'
        );
      }
    }

    // Suspending staff revokes auth sessions and locks out active session immediately
    const suspendRes = await updateAdminStatus(harness.store, founderToken, {
      targetAdminId: staffId,
      status: 'suspended',
      reason: 'Security review pause',
    });
    expect(suspendRes.status).toBe(200);
    const staffRecord = harness.adminAccounts.find((a) => a.id === staffId)!;
    expect(harness.revokedUserIds.has(staffRecord.user_id)).toBe(true);

    const postSuspendAuth = await authenticateAdminActor(
      harness.store,
      staffToken
    );
    expect(postSuspendAuth.ok).toBe(false);
    if (!postSuspendAuth.ok) {
      expect(postSuspendAuth.response.status).toBe(403);
      if (!postSuspendAuth.response.body.ok) {
        expect(postSuspendAuth.response.body.error.code).toBe(
          'ADMIN_ACCOUNT_SUSPENDED'
        );
      }
    }

    // Permanent revoke
    const revokeRes = await updateAdminStatus(harness.store, founderToken, {
      targetAdminId: staffId,
      status: 'revoked',
      reason: 'Offboarded from team',
    });
    expect(revokeRes.status).toBe(200);

    const postRevokeAuth = await authenticateAdminActor(
      harness.store,
      staffToken
    );
    expect(postRevokeAuth.ok).toBe(false);
    if (!postRevokeAuth.ok && !postRevokeAuth.response.body.ok) {
      expect(postRevokeAuth.response.body.error.code).toBe(
        'ADMIN_ACCOUNT_REVOKED'
      );
    }

    // Audit logs contain complete trail and never store secrets, OTPs, or passwords
    const logs = await harness.store.listAuditLogs({ limit: 50 });
    expect(logs.some((l) => l.action_type === 'principal_bootstrap')).toBe(true);
    expect(logs.some((l) => l.action_type === 'admin_provisioned')).toBe(true);
    expect(logs.some((l) => l.action_type === 'permissions_updated')).toBe(true);
    expect(logs.some((l) => l.action_type === 'admin_suspended')).toBe(true);
    expect(logs.some((l) => l.action_type === 'admin_revoked')).toBe(true);

    const serializedLogs = JSON.stringify(logs);
    expect(serializedLogs).not.toContain(BOOTSTRAP_SECRET);
    expect(serializedLogs).not.toContain('password');
    expect(serializedLogs).not.toContain('service_role');
  });

  it('enforces client fail-closed VerifiedAdminAccessContext and 4D module/action/scope authorization', () => {
    const blockedSuspended = resolveVerifiedAdminAccessContext({
      authUser: null,
      enabledRoles: ['admin'],
      adminAccount: {
        id: 'adm-1',
        user_id: 'usr-1',
        admin_email: 'ops@spotza.in',
        full_name: 'Ops',
        tier: 'operational_staff',
        status: 'suspended',
        is_bootstrap_founder: false,
        department: null,
        session_version: 2,
        can_delegate: false,
        max_delegable_tier: null,
      },
      assignments: [],
      isLiveBackend: true,
    });
    expect(blockedSuspended.hasAdminAccess).toBe(false);
    expect(blockedSuspended.blockedReason).toBe('ADMIN_ACCOUNT_SUSPENDED');

    const staleSessionCtx = resolveVerifiedAdminAccessContext({
      authUser: {
        id: 'usr-1',
        app_metadata: { session_version: 1 },
      } as never,
      enabledRoles: ['admin'],
      adminAccount: {
        id: 'adm-1',
        user_id: 'usr-1',
        admin_email: 'ops@spotza.in',
        full_name: 'Ops',
        tier: 'admin',
        status: 'active',
        is_bootstrap_founder: false,
        department: null,
        session_version: 2,
        can_delegate: false,
        max_delegable_tier: null,
      },
      assignments: [],
      isLiveBackend: true,
    });
    expect(staleSessionCtx.hasAdminAccess).toBe(false);
    expect(staleSessionCtx.blockedReason).toBe('STALE_SESSION_REVOKED');

    const scopedHeadCtx = resolveVerifiedAdminAccessContext({
      authUser: {
        id: 'usr-2',
        app_metadata: { session_version: 1 },
      } as never,
      enabledRoles: ['admin'],
      adminAccount: {
        id: 'adm-2',
        user_id: 'usr-2',
        admin_email: 'head@spotza.in',
        full_name: 'Head',
        tier: 'head_admin' as AdminTier,
        status: 'active',
        is_bootstrap_founder: false,
        department: 'North',
        session_version: 1,
        can_delegate: true,
        max_delegable_tier: 'admin',
      },
      assignments: [
        {
          module_key: 'facilities',
          allowed_actions: ['view', 'edit'],
          scope_type: 'city',
          scope_values: ['Delhi NCR'],
          can_delegate: true,
          delegatable_actions: ['view'],
          is_active: true,
        },
      ],
      isLiveBackend: true,
    });

    expect(
      hasVerifiedAdminModuleAction(scopedHeadCtx, 'facilities', 'view', 'Delhi NCR')
    ).toBe(true);
    expect(
      hasVerifiedAdminModuleAction(scopedHeadCtx, 'facilities', 'view', 'Mumbai')
    ).toBe(false);
    expect(
      hasVerifiedAdminModuleAction(scopedHeadCtx, 'facilities', 'suspend', 'Delhi NCR')
    ).toBe(false);
    expect(
      hasVerifiedAdminModuleAction(scopedHeadCtx, 'iam', 'view')
    ).toBe(false);

    const delegAllowed = canAdminDelegateGrant({
      actorTier: 'head_admin',
      actorCanDelegate: true,
      actorMaxDelegableTier: 'admin',
      actorAssignments: scopedHeadCtx.assignments,
      targetTier: 'operational_staff',
      requestedAssignments: [
        {
          module_key: 'facilities',
          allowed_actions: ['view'],
          scope_type: 'city',
          scope_values: ['Delhi NCR'],
          can_delegate: false,
          delegatable_actions: [],
          is_active: true,
        },
      ],
    });
    expect(delegAllowed.allowed).toBe(true);

    // Non-Principal admin with zero active assignments MUST fail closed with empty permissions (no tier fallback)
    const emptyAssignmentsAdmin = resolveVerifiedAdminAccessContext({
      authUser: { id: 'usr-3', app_metadata: { session_version: 1 } } as never,
      enabledRoles: ['admin'],
      adminAccount: {
        id: 'adm-3',
        user_id: 'usr-3',
        admin_email: 'csuite.noassign@spotza.in',
        full_name: 'Unassigned C-Suite',
        tier: 'c_suite_master_admin',
        status: 'active',
        is_bootstrap_founder: false,
        department: null,
        session_version: 1,
        can_delegate: false,
        max_delegable_tier: null,
      },
      assignments: [],
      isLiveBackend: true,
    });
    expect(emptyAssignmentsAdmin.permissions).toEqual([]);
    expect(
      hasVerifiedAdminModuleAction(emptyAssignmentsAdmin, 'facilities', 'view', 'Delhi NCR')
    ).toBe(false);

    // Scoped assignment MUST fail closed when scopeValue is omitted or empty
    expect(
      hasVerifiedAdminModuleAction(scopedHeadCtx, 'facilities', 'view')
    ).toBe(false);
    expect(
      hasVerifiedAdminModuleAction(scopedHeadCtx, 'facilities', 'view', '   ')
    ).toBe(false);
  });

  it('rejects stale tokens missing session_version claim when DB session_version > 1', async () => {
    const harness = createInMemoryIamStore();
    await bootstrapPrincipalAdmin(harness.store, envCfg, {
      bootstrapSecretHeader: BOOTSTRAP_SECRET,
    });
    const founderToken = harness.tokenForEmail(FOUNDER_EMAIL);

    const created = await provisionAdminAccount(harness.store, founderToken, {
      email: 'ops.missingclaim@spotza.in',
      fullName: 'Ops Missing Claim',
      tier: 'admin',
      assignments: [
        {
          module_key: 'bookings',
          allowed_actions: ['view'],
          scope_type: 'all_facilities',
          scope_values: [],
          can_delegate: false,
          delegatable_actions: [],
          is_active: true,
        },
      ],
    });
    expect(created.body.ok).toBe(true);
    const staffId = created.body.ok ? created.body.data.admin.id : '';

    await updateAdminPermissions(harness.store, founderToken, {
      targetAdminId: staffId,
      assignments: [
        {
          module_key: 'bookings',
          allowed_actions: ['view', 'edit'],
          scope_type: 'all_facilities',
          scope_values: [],
          can_delegate: false,
          delegatable_actions: [],
          is_active: true,
        },
      ],
      reason: 'Bump session version to 2',
    });

    const staffRecord = harness.adminAccounts.find((a) => a.id === staffId)!;
    const noClaimToken = 'stale:no-claim';
    harness.authUsers.set(`${staffRecord.user_id}::noclaim`, {
      id: staffRecord.user_id,
      email: staffRecord.admin_email,
      app_metadata: {},
    });
    harness.tokensToUserId.set(noClaimToken, `${staffRecord.user_id}::noclaim`);

    const authCheck = await authenticateAdminActor(
      harness.store,
      `Bearer ${noClaimToken}`
    );
    expect(authCheck.ok).toBe(false);
    if (!authCheck.ok && !authCheck.response.body.ok) {
      expect(authCheck.response.body.error.code).toBe('STALE_SESSION_REVOKED');
    }
  });
});

