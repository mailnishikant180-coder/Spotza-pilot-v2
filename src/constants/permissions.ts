import type { User } from '@supabase/supabase-js';
import type { UserRole } from '../types/account.ts';

/**
 * Agreed SPOTZA Administrative Hierarchy (highest privilege to lowest).
 * Permissions are resolved strictly from authenticated server-backed roles/claims
 * and never through open registration or client-only route toggles.
 */
export type AdminTier =
  | 'principal_admin'
  | 'c_suite_master_admin'
  | 'head_admin'
  | 'admin'
  | 'operational_staff';

export const ADMIN_TIER_LABELS: Record<AdminTier, string> = {
  principal_admin: 'Principal Admin',
  c_suite_master_admin: 'C-suite Master Admin',
  head_admin: 'Head Admin',
  admin: 'Admin',
  operational_staff: 'Operational Staff',
};

export const ADMIN_TIER_RANK: Record<AdminTier, number> = {
  principal_admin: 5,
  c_suite_master_admin: 4,
  head_admin: 3,
  admin: 2,
  operational_staff: 1,
};

/**
 * Granular permissions governing Admin Command Centre navigation visibility and route access.
 */
export type AdminPermission =
  | 'admin.overview.view'
  | 'admin.users.manage'
  | 'admin.facilities.manage'
  | 'admin.bookings.manage'
  | 'admin.business_models.manage'
  | 'admin.earnings.manage'
  | 'admin.claims.manage'
  | 'admin.features.manage'
  | 'admin.connect.manage'
  | 'admin.analytics.view'
  | 'admin.complaints.manage'
  | 'admin.iam.manage'
  | 'admin.monitoring.view'
  | 'admin.storage.manage';

const OPERATIONAL_STAFF_PERMISSIONS: readonly AdminPermission[] = [
  'admin.overview.view',
  'admin.facilities.manage',
  'admin.bookings.manage',
  'admin.claims.manage',
  'admin.complaints.manage',
];

const STANDARD_ADMIN_PERMISSIONS: readonly AdminPermission[] = [
  ...OPERATIONAL_STAFF_PERMISSIONS,
  'admin.users.manage',
  'admin.features.manage',
  'admin.analytics.view',
];

const HEAD_ADMIN_PERMISSIONS: readonly AdminPermission[] = [
  ...STANDARD_ADMIN_PERMISSIONS,
  'admin.connect.manage',
  'admin.earnings.manage',
];

const C_SUITE_MASTER_ADMIN_PERMISSIONS: readonly AdminPermission[] = [
  ...HEAD_ADMIN_PERMISSIONS,
  'admin.business_models.manage',
  'admin.monitoring.view',
  'admin.storage.manage',
];

const PRINCIPAL_ADMIN_PERMISSIONS: readonly AdminPermission[] = [
  ...C_SUITE_MASTER_ADMIN_PERMISSIONS,
  'admin.iam.manage',
];

export const ADMIN_TIER_PERMISSIONS: Record<
  AdminTier,
  readonly AdminPermission[]
> = {
  operational_staff: OPERATIONAL_STAFF_PERMISSIONS,
  admin: STANDARD_ADMIN_PERMISSIONS,
  head_admin: HEAD_ADMIN_PERMISSIONS,
  c_suite_master_admin: C_SUITE_MASTER_ADMIN_PERMISSIONS,
  principal_admin: PRINCIPAL_ADMIN_PERMISSIONS,
};

export const ADMIN_MODULE_KEYS = [
  'overview',
  'users',
  'facilities',
  'bookings',
  'business_models',
  'earnings',
  'claims',
  'features',
  'connect',
  'analytics',
  'complaints',
  'iam',
  'monitoring',
  'storage',
] as const;

export type AdminModuleKey = (typeof ADMIN_MODULE_KEYS)[number];

export const ADMIN_MODULE_LABELS: Record<AdminModuleKey, string> = {
  overview: 'Platform Overview',
  users: 'User Management',
  facilities: 'Facility Management',
  bookings: 'Booking Management',
  business_models: 'Business Models',
  earnings: 'Earnings & Settlements',
  claims: 'Vehicle Protection & Claims',
  features: 'Feature Catalogue',
  connect: 'SPOTZA Connect',
  analytics: 'Analytics & Reports',
  complaints: 'Complaints & Support',
  iam: 'Admin Identity & Access Management',
  monitoring: 'System Monitoring',
  storage: 'Storage Management',
};

export const ADMIN_MODULE_TO_PERMISSION: Record<
  AdminModuleKey,
  AdminPermission
> = {
  overview: 'admin.overview.view',
  users: 'admin.users.manage',
  facilities: 'admin.facilities.manage',
  bookings: 'admin.bookings.manage',
  business_models: 'admin.business_models.manage',
  earnings: 'admin.earnings.manage',
  claims: 'admin.claims.manage',
  features: 'admin.features.manage',
  connect: 'admin.connect.manage',
  analytics: 'admin.analytics.view',
  complaints: 'admin.complaints.manage',
  iam: 'admin.iam.manage',
  monitoring: 'admin.monitoring.view',
  storage: 'admin.storage.manage',
};

export const ADMIN_PERMISSION_TO_MODULE: Record<
  AdminPermission,
  AdminModuleKey
> = {
  'admin.overview.view': 'overview',
  'admin.users.manage': 'users',
  'admin.facilities.manage': 'facilities',
  'admin.bookings.manage': 'bookings',
  'admin.business_models.manage': 'business_models',
  'admin.earnings.manage': 'earnings',
  'admin.claims.manage': 'claims',
  'admin.features.manage': 'features',
  'admin.connect.manage': 'connect',
  'admin.analytics.view': 'analytics',
  'admin.complaints.manage': 'complaints',
  'admin.iam.manage': 'iam',
  'admin.monitoring.view': 'monitoring',
  'admin.storage.manage': 'storage',
};

export const ADMIN_ACTION_KEYS = [
  'view',
  'create',
  'edit',
  'approve',
  'reject',
  'suspend',
  'export',
  'configure',
  'delegate',
] as const;

export type AdminActionKey = (typeof ADMIN_ACTION_KEYS)[number];

export const ADMIN_SCOPE_TYPES = [
  'global',
  'all_facilities',
  'region',
  'city',
  'business_partner',
  'facility',
] as const;

export type AdminScopeType = (typeof ADMIN_SCOPE_TYPES)[number];

export type AdminAccountStatus = 'invited' | 'active' | 'suspended' | 'revoked';

export interface AdminPermissionAssignment {
  module_key: AdminModuleKey;
  allowed_actions: AdminActionKey[];
  scope_type: AdminScopeType;
  scope_values: string[];
  can_delegate: boolean;
  delegatable_actions: AdminActionKey[];
  is_active: boolean;
}

export interface VerifiedAdminAccountSummary {
  id: string;
  user_id: string;
  admin_email: string;
  full_name: string;
  tier: AdminTier;
  status: AdminAccountStatus;
  is_bootstrap_founder: boolean;
  department: string | null;
  session_version: number;
  can_delegate: boolean;
  max_delegable_tier: Exclude<AdminTier, 'principal_admin'> | null;
}

export interface AdminAccessContext {
  hasAdminAccess: boolean;
  tier: AdminTier | null;
  tierLabel: string | null;
  permissions: readonly AdminPermission[];
  isPrincipalAdmin: boolean;
}

export interface VerifiedAdminAccessContext extends AdminAccessContext {
  accountId: string | null;
  status: AdminAccountStatus | null;
  sessionVersion: number | null;
  canDelegate: boolean;
  maxDelegableTier: Exclude<AdminTier, 'principal_admin'> | null;
  assignments: readonly AdminPermissionAssignment[];
  blockedReason: string | null;
}

const VALID_ADMIN_TIERS: readonly AdminTier[] = [
  'principal_admin',
  'c_suite_master_admin',
  'head_admin',
  'admin',
  'operational_staff',
];

export function isValidAdminTier(value: unknown): value is AdminTier {
  return (
    typeof value === 'string' && VALID_ADMIN_TIERS.includes(value as AdminTier)
  );
}

export function isValidAdminModule(value: unknown): value is AdminModuleKey {
  return (
    typeof value === 'string' &&
    ADMIN_MODULE_KEYS.includes(value as AdminModuleKey)
  );
}

export function isValidAdminAction(value: unknown): value is AdminActionKey {
  return (
    typeof value === 'string' &&
    ADMIN_ACTION_KEYS.includes(value as AdminActionKey)
  );
}

export function isValidAdminScopeType(value: unknown): value is AdminScopeType {
  return (
    typeof value === 'string' &&
    ADMIN_SCOPE_TYPES.includes(value as AdminScopeType)
  );
}

function parseServerAdminTier(authUser: User | null): AdminTier {
  const claim = authUser?.app_metadata?.admin_tier;
  if (typeof claim === 'string' && VALID_ADMIN_TIERS.includes(claim as AdminTier)) {
    return claim as AdminTier;
  }
  // Least-privilege default when DB user_roles grants 'admin' without an elevated server claim.
  return 'admin';
}

/**
 * Resolves the administrative hierarchy tier and permissions strictly from
 * verified session roles (`enabledRoles` sourced from PostgreSQL `user_roles`)
 * and server-controlled `app_metadata`. Never reads `user_metadata` or URL params.
 */
export function resolveAdminAccessContext(
  authUser: User | null,
  enabledRoles: readonly UserRole[]
): AdminAccessContext {
  if (!enabledRoles.includes('admin')) {
    return {
      hasAdminAccess: false,
      tier: null,
      tierLabel: null,
      permissions: [],
      isPrincipalAdmin: false,
    };
  }

  const tier = parseServerAdminTier(authUser);
  return {
    hasAdminAccess: true,
    tier,
    tierLabel: ADMIN_TIER_LABELS[tier],
    permissions: ADMIN_TIER_PERMISSIONS[tier],
    isPrincipalAdmin: tier === 'principal_admin',
  };
}

/**
 * Resolves live, database-backed Admin access context enforcing active status,
 * stale session-version checks, strict non-Principal IAM isolation, and 4D assignments.
 */
export function resolveVerifiedAdminAccessContext(params: {
  authUser: User | null;
  enabledRoles: readonly UserRole[];
  adminAccount: VerifiedAdminAccountSummary | null;
  assignments: readonly AdminPermissionAssignment[];
  isLiveBackend: boolean;
  blockedReason?: string | null;
}): VerifiedAdminAccessContext {
  const {
    authUser,
    enabledRoles,
    adminAccount,
    assignments,
    isLiveBackend,
    blockedReason,
  } = params;

  if (blockedReason) {
    return {
      hasAdminAccess: false,
      tier: adminAccount?.tier ?? null,
      tierLabel: adminAccount ? ADMIN_TIER_LABELS[adminAccount.tier] : null,
      permissions: [],
      isPrincipalAdmin: false,
      accountId: adminAccount?.id ?? null,
      status: adminAccount?.status ?? null,
      sessionVersion: adminAccount?.session_version ?? null,
      canDelegate: false,
      maxDelegableTier: null,
      assignments: [],
      blockedReason,
    };
  }

  if (!isLiveBackend) {
    const legacy = resolveAdminAccessContext(authUser, enabledRoles);
    return {
      ...legacy,
      accountId: null,
      status: legacy.hasAdminAccess ? 'active' : null,
      sessionVersion: legacy.hasAdminAccess ? 1 : null,
      canDelegate: legacy.isPrincipalAdmin,
      maxDelegableTier: legacy.isPrincipalAdmin ? 'c_suite_master_admin' : null,
      assignments: legacy.hasAdminAccess
        ? ADMIN_TIER_PERMISSIONS[legacy.tier!].map((perm) => ({
            module_key: ADMIN_PERMISSION_TO_MODULE[perm],
            allowed_actions: ['view', 'create', 'edit'],
            scope_type: 'all_facilities',
            scope_values: [],
            can_delegate: false,
            delegatable_actions: [],
            is_active: true,
          }))
        : [],
      blockedReason: null,
    };
  }

  if (!enabledRoles.includes('admin') || !adminAccount) {
    return {
      hasAdminAccess: false,
      tier: null,
      tierLabel: null,
      permissions: [],
      isPrincipalAdmin: false,
      accountId: null,
      status: null,
      sessionVersion: null,
      canDelegate: false,
      maxDelegableTier: null,
      assignments: [],
      blockedReason: null,
    };
  }

  if (adminAccount.status !== 'active') {
    return {
      hasAdminAccess: false,
      tier: adminAccount.tier,
      tierLabel: ADMIN_TIER_LABELS[adminAccount.tier],
      permissions: [],
      isPrincipalAdmin: false,
      accountId: adminAccount.id,
      status: adminAccount.status,
      sessionVersion: adminAccount.session_version,
      canDelegate: false,
      maxDelegableTier: null,
      assignments: [],
      blockedReason:
        adminAccount.status === 'suspended'
          ? 'ADMIN_ACCOUNT_SUSPENDED'
          : adminAccount.status === 'revoked'
            ? 'ADMIN_ACCOUNT_REVOKED'
            : 'ADMIN_ACCOUNT_PENDING_ACTIVATION',
    };
  }

  const claimSessionVersion = authUser?.app_metadata?.session_version;
  if (
    typeof claimSessionVersion === 'number' &&
    claimSessionVersion < adminAccount.session_version
  ) {
    return {
      hasAdminAccess: false,
      tier: adminAccount.tier,
      tierLabel: ADMIN_TIER_LABELS[adminAccount.tier],
      permissions: [],
      isPrincipalAdmin: false,
      accountId: adminAccount.id,
      status: adminAccount.status,
      sessionVersion: adminAccount.session_version,
      canDelegate: false,
      maxDelegableTier: null,
      assignments: [],
      blockedReason: 'STALE_SESSION_REVOKED',
    };
  }

  const isPrincipal = adminAccount.tier === 'principal_admin';
  const activeAssignments = assignments.filter(
    (item) => item.is_active && (isPrincipal || item.module_key !== 'iam')
  );

  const effectivePermissions = isPrincipal
    ? ADMIN_TIER_PERMISSIONS.principal_admin
    : activeAssignments
        .filter((a) => a.allowed_actions.length > 0)
        .map((a) => ADMIN_MODULE_TO_PERMISSION[a.module_key]);

  return {
    hasAdminAccess: true,
    tier: adminAccount.tier,
    tierLabel: ADMIN_TIER_LABELS[adminAccount.tier],
    permissions: effectivePermissions,
    isPrincipalAdmin: isPrincipal,
    accountId: adminAccount.id,
    status: adminAccount.status,
    sessionVersion: adminAccount.session_version,
    canDelegate: adminAccount.can_delegate,
    maxDelegableTier: adminAccount.max_delegable_tier,
    assignments: activeAssignments,
    blockedReason: null,
  };
}

export function canAdminDelegateGrant(params: {
  actorTier: AdminTier;
  actorCanDelegate: boolean;
  actorMaxDelegableTier: Exclude<AdminTier, 'principal_admin'> | null;
  actorAssignments: readonly AdminPermissionAssignment[];
  targetTier: AdminTier;
  requestedAssignments: readonly AdminPermissionAssignment[];
}): { allowed: true } | { allowed: false; reason: string } {
  const {
    actorTier,
    actorCanDelegate,
    actorMaxDelegableTier,
    actorAssignments,
    targetTier,
    requestedAssignments,
  } = params;

  if (targetTier === 'principal_admin') {
    return {
      allowed: false,
      reason: 'Additional Principal Admin accounts cannot be delegated or created.',
    };
  }

  for (const grant of requestedAssignments) {
    if (grant.module_key === 'iam') {
      return {
        allowed: false,
        reason: 'Admin IAM governance cannot be delegated to non-Principal Admin tiers.',
      };
    }
  }

  if (actorTier === 'principal_admin') {
    return { allowed: true };
  }

  if (!actorCanDelegate) {
    return {
      allowed: false,
      reason: 'Actor account does not hold delegation authority.',
    };
  }

  if (ADMIN_TIER_RANK[targetTier] >= ADMIN_TIER_RANK[actorTier]) {
    return {
      allowed: false,
      reason: 'Cannot provision or delegate to an equal or higher admin tier.',
    };
  }

  if (
    actorMaxDelegableTier &&
    ADMIN_TIER_RANK[targetTier] > ADMIN_TIER_RANK[actorMaxDelegableTier]
  ) {
    return {
      allowed: false,
      reason: `Delegation is restricted to tier ${ADMIN_TIER_LABELS[actorMaxDelegableTier]} or lower.`,
    };
  }

  for (const grant of requestedAssignments) {
    if (grant.can_delegate) {
      return {
        allowed: false,
        reason: 'Sub-administrators cannot grant nested delegation authority.',
      };
    }
    const actorModule = actorAssignments.find(
      (a) => a.is_active && a.module_key === grant.module_key
    );
    if (!actorModule || !actorModule.can_delegate) {
      return {
        allowed: false,
        reason: `Actor is not authorized to delegate module "${grant.module_key}".`,
      };
    }
    for (const action of grant.allowed_actions) {
      if (action === 'delegate' || !actorModule.delegatable_actions.includes(action)) {
        return {
          allowed: false,
          reason: `Action "${action}" on module "${grant.module_key}" exceeds actor's delegatable authority.`,
        };
      }
    }
    if (
      actorModule.scope_type !== 'global' &&
      actorModule.scope_type !== 'all_facilities'
    ) {
      if (
        grant.scope_type === 'global' ||
        grant.scope_type === 'all_facilities'
      ) {
        return {
          allowed: false,
          reason: `Cannot expand data scope beyond actor's "${actorModule.scope_type}" ceiling.`,
        };
      }
      for (const val of grant.scope_values) {
        if (!actorModule.scope_values.includes(val)) {
          return {
            allowed: false,
            reason: `Scope identifier "${val}" is outside actor's authorized data scope.`,
          };
        }
      }
    }
  }

  return { allowed: true };
}

export function buildDefaultAssignmentsForTier(
  tier: Exclude<AdminTier, 'principal_admin'>
): AdminPermissionAssignment[] {
  return ADMIN_TIER_PERMISSIONS[tier].map((perm) => {
    const moduleKey = ADMIN_PERMISSION_TO_MODULE[perm];
    const allowedActions: AdminActionKey[] =
      tier === 'operational_staff'
        ? ['view', 'edit']
        : tier === 'admin'
          ? ['view', 'create', 'edit']
          : tier === 'head_admin'
            ? ['view', 'create', 'edit', 'approve', 'reject', 'suspend']
            : ['view', 'create', 'edit', 'approve', 'reject', 'suspend', 'export', 'configure'];

    return {
      module_key: moduleKey,
      allowed_actions: allowedActions,
      scope_type: 'all_facilities',
      scope_values: [],
      can_delegate: false,
      delegatable_actions: [],
      is_active: true,
    };
  });
}

export function hasAdminPermission(
  context: AdminAccessContext,
  requiredPermission?: AdminPermission
): boolean {
  if (!context.hasAdminAccess) return false;
  if (!requiredPermission) return true;
  return context.permissions.includes(requiredPermission);
}

export function hasVerifiedAdminModuleAction(
  context: VerifiedAdminAccessContext,
  moduleKey: AdminModuleKey,
  action: AdminActionKey = 'view',
  scopeValue?: string
): boolean {
  if (!context.hasAdminAccess || context.status !== 'active') return false;
  if (context.isPrincipalAdmin) return true;
  if (moduleKey === 'iam') return false;

  const assignment = context.assignments.find(
    (a) => a.is_active && a.module_key === moduleKey
  );
  if (!assignment || !assignment.allowed_actions.includes(action)) {
    return false;
  }

  if (
    assignment.scope_type === 'global' ||
    assignment.scope_type === 'all_facilities'
  ) {
    return true;
  }

  if (!scopeValue || !scopeValue.trim()) {
    return false;
  }

  const normalizedTarget = scopeValue.trim().toLowerCase();
  return assignment.scope_values.some(
    (v) => v.trim().toLowerCase() === normalizedTarget
  );
}

