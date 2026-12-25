import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  History,
  KeyRound,
  Lock,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  UserMinus,
  UserPlus,
  UserX,
} from 'lucide-react';
import { useAuth } from '@/src/app/AuthContext';
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  Container,
  Divider,
  Input,
  Modal,
  Select,
  Spinner,
  Textarea,
  type BadgeVariant,
  type SelectOption,
} from '@/src/components';
import {
  ADMIN_ACTION_KEYS,
  ADMIN_MODULE_KEYS,
  ADMIN_MODULE_LABELS,
  ADMIN_SCOPE_TYPES,
  ADMIN_TIER_LABELS,
  buildDefaultAssignmentsForTier,
  type AdminAccountStatus,
  type AdminActionKey,
  type AdminModuleKey,
  type AdminPermissionAssignment,
  type AdminScopeType,
  type AdminTier,
} from '@/src/constants/permissions';
import {
  fetchAdminAuditLogs,
  fetchAdminIamDirectory,
  provisionAdminAccountClient,
  triggerPrincipalAdminBootstrap,
  updateAdminPermissionsClient,
  updateAdminStatusClient,
  type AdminAuditLogEntry,
  type AdminBootstrapStateSummary,
  type AdminDirectoryAccount,
} from '@/src/services';

type SubAdminTier = Exclude<AdminTier, 'principal_admin'>;

const SUB_ADMIN_TIER_OPTIONS: readonly SelectOption[] = [
  { value: 'c_suite_master_admin', label: 'C-suite Master Admin' },
  { value: 'head_admin', label: 'Head Admin' },
  { value: 'admin', label: 'Admin' },
  { value: 'operational_staff', label: 'Operational Staff' },
];

const TIER_FILTER_OPTIONS: readonly SelectOption[] = [
  { value: 'all', label: 'All Tiers' },
  { value: 'principal_admin', label: 'Principal Admin' },
  ...SUB_ADMIN_TIER_OPTIONS,
];

const STATUS_FILTER_OPTIONS: readonly SelectOption[] = [
  { value: 'all', label: 'All Statuses' },
  { value: 'active', label: 'Active' },
  { value: 'invited', label: 'Invited' },
  { value: 'suspended', label: 'Suspended' },
  { value: 'revoked', label: 'Revoked' },
];

const SCOPE_TYPE_OPTIONS: readonly SelectOption[] = [
  { value: 'all_facilities', label: 'All Facilities' },
  { value: 'global', label: 'Global Platform' },
  { value: 'region', label: 'Region(s)' },
  { value: 'city', label: 'City / Cities' },
  { value: 'business_partner', label: 'Business Partner(s)' },
  { value: 'facility', label: 'Specific Facility ID(s)' },
];

const AUDIT_ACTION_OPTIONS: readonly SelectOption[] = [
  { value: 'all', label: 'All Audit Events' },
  { value: 'principal_bootstrap', label: 'Principal Bootstrap' },
  { value: 'admin_invited', label: 'Admin Invited' },
  { value: 'admin_provisioned', label: 'Admin Provisioned' },
  { value: 'permissions_updated', label: 'Permissions Updated' },
  { value: 'delegation_updated', label: 'Delegation Updated' },
  { value: 'admin_suspended', label: 'Admin Suspended' },
  { value: 'admin_reactivated', label: 'Admin Reactivated' },
  { value: 'admin_revoked', label: 'Admin Revoked' },
  { value: 'unauthorized_attempt', label: 'Unauthorized Attempt' },
];

function statusToBadgeVariant(status: AdminAccountStatus): BadgeVariant {
  switch (status) {
    case 'active':
      return 'success';
    case 'invited':
      return 'info';
    case 'suspended':
      return 'warning';
    case 'revoked':
      return 'error';
  }
}

function tierToBadgeVariant(tier: AdminTier): BadgeVariant {
  switch (tier) {
    case 'principal_admin':
      return 'success';
    case 'c_suite_master_admin':
      return 'info';
    case 'head_admin':
      return 'warning';
    default:
      return 'default';
  }
}

function formatDateTime(value: string | null | undefined): string {
  if (!value) return 'Never';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

function cloneAssignments(
  items: readonly AdminPermissionAssignment[]
): AdminPermissionAssignment[] {
  return items.map((item) => ({
    ...item,
    allowed_actions: [...item.allowed_actions],
    scope_values: [...item.scope_values],
    delegatable_actions: [...item.delegatable_actions],
  }));
}

interface PermissionMatrixEditorProps {
  assignments: AdminPermissionAssignment[];
  onChange: (next: AdminPermissionAssignment[]) => void;
}

function PermissionMatrixEditor({
  assignments,
  onChange,
}: PermissionMatrixEditorProps) {
  const byModule = useMemo(() => {
    const map = new Map<AdminModuleKey, AdminPermissionAssignment>();
    for (const item of assignments) {
      map.set(item.module_key, item);
    }
    return map;
  }, [assignments]);

  const editableModules = ADMIN_MODULE_KEYS.filter((m) => m !== 'iam');

  const toggleModule = (moduleKey: AdminModuleKey, enabled: boolean) => {
    if (enabled) {
      const existing = byModule.get(moduleKey);
      if (existing) {
        onChange(
          assignments.map((a) =>
            a.module_key === moduleKey ? { ...a, is_active: true } : a
          )
        );
      } else {
        onChange([
          ...assignments,
          {
            module_key: moduleKey,
            allowed_actions: ['view'],
            scope_type: 'all_facilities',
            scope_values: [],
            can_delegate: false,
            delegatable_actions: [],
            is_active: true,
          },
        ]);
      }
    } else {
      onChange(assignments.filter((a) => a.module_key !== moduleKey));
    }
  };

  const toggleAction = (moduleKey: AdminModuleKey, action: AdminActionKey) => {
    onChange(
      assignments.map((item) => {
        if (item.module_key !== moduleKey) return item;
        const exists = item.allowed_actions.includes(action);
        const nextActions = exists
          ? item.allowed_actions.filter((a) => a !== action)
          : [...item.allowed_actions, action];
        const nextDelegatable = item.delegatable_actions.filter((a) =>
          nextActions.includes(a)
        );
        return {
          ...item,
          allowed_actions: nextActions.length > 0 ? nextActions : ['view'],
          delegatable_actions: nextDelegatable,
        };
      })
    );
  };

  const updateScopeType = (
    moduleKey: AdminModuleKey,
    scopeType: AdminScopeType
  ) => {
    onChange(
      assignments.map((item) =>
        item.module_key === moduleKey
          ? {
              ...item,
              scope_type: scopeType,
              scope_values:
                scopeType === 'global' || scopeType === 'all_facilities'
                  ? []
                  : item.scope_values,
            }
          : item
      )
    );
  };

  const updateScopeValues = (moduleKey: AdminModuleKey, rawCsv: string) => {
    const parsed = rawCsv
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    onChange(
      assignments.map((item) =>
        item.module_key === moduleKey ? { ...item, scope_values: parsed } : item
      )
    );
  };

  const toggleModuleDelegation = (
    moduleKey: AdminModuleKey,
    canDelegate: boolean
  ) => {
    onChange(
      assignments.map((item) =>
        item.module_key === moduleKey
          ? {
              ...item,
              can_delegate: canDelegate,
              delegatable_actions: canDelegate
                ? item.delegatable_actions.length > 0
                  ? item.delegatable_actions
                  : item.allowed_actions.filter((a) => a !== 'delegate')
                : [],
            }
          : item
      )
    );
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-sm font-bold text-[var(--spotza-deep-forest)]">
            4D Authorization Matrix (Module × Action × Data Scope × Delegation)
          </h4>
          <p className="text-xs text-[var(--spotza-text-secondary)]">
            The <code>iam</code> module is permanently locked to the Founder
            Principal Admin and cannot be assigned here.
          </p>
        </div>
      </div>

      <div className="max-h-[340px] space-y-2.5 overflow-y-auto pr-1">
        {editableModules.map((moduleKey) => {
          const assignment = byModule.get(moduleKey);
          const isAssigned = Boolean(assignment?.is_active);
          const needsScopeValues =
            assignment &&
            assignment.scope_type !== 'global' &&
            assignment.scope_type !== 'all_facilities';

          return (
            <div
              key={moduleKey}
              className="rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-warm-white)]/65 p-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Checkbox
                  label={ADMIN_MODULE_LABELS[moduleKey]}
                  description={`Module key: ${moduleKey}`}
                  checked={isAssigned}
                  onChange={(e) => toggleModule(moduleKey, e.target.checked)}
                />
                {assignment && (
                  <Badge variant="info" showIcon={false}>
                    {assignment.allowed_actions.length} action(s) ·{' '}
                    {assignment.scope_type}
                  </Badge>
                )}
              </div>

              {assignment && (
                <div className="mt-3 space-y-3 border-t border-[var(--spotza-border-subtle)] pt-3">
                  <div>
                    <p className="mb-1.5 text-xs font-semibold text-[var(--spotza-deep-forest)]">
                      Allowed Actions
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {ADMIN_ACTION_KEYS.filter((a) => a !== 'delegate').map(
                        (action) => {
                          const checked =
                            assignment.allowed_actions.includes(action);
                          return (
                            <button
                              key={action}
                              type="button"
                              onClick={() => toggleAction(moduleKey, action)}
                              className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors ${
                                checked
                                  ? 'border-[var(--spotza-emerald)] bg-[var(--spotza-mint)] text-[var(--spotza-deep-forest)]'
                                  : 'border-[var(--spotza-border-subtle)] bg-[var(--spotza-white)] text-[var(--spotza-text-secondary)] hover:border-[var(--spotza-emerald)]/50'
                              }`}
                            >
                              {action}
                            </button>
                          );
                        }
                      )}
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <Select
                      label="Data Scope"
                      options={SCOPE_TYPE_OPTIONS}
                      value={assignment.scope_type}
                      onChange={(e) =>
                        updateScopeType(
                          moduleKey,
                          ADMIN_SCOPE_TYPES.includes(
                            e.target.value as AdminScopeType
                          )
                            ? (e.target.value as AdminScopeType)
                            : 'all_facilities'
                        )
                      }
                    />
                    {needsScopeValues ? (
                      <Input
                        label="Scope Identifiers (comma-separated)"
                        placeholder="e.g. Delhi NCR, Mumbai"
                        value={assignment.scope_values.join(', ')}
                        onChange={(e) =>
                          updateScopeValues(moduleKey, e.target.value)
                        }
                      />
                    ) : (
                      <div className="flex items-end pb-1">
                        <Checkbox
                          label="Allow module delegation (non-IAM)"
                          checked={assignment.can_delegate}
                          onChange={(e) =>
                            toggleModuleDelegation(moduleKey, e.target.checked)
                          }
                        />
                      </div>
                    )}
                  </div>

                  {needsScopeValues && (
                    <Checkbox
                      label="Allow bounded delegation within this data scope"
                      checked={assignment.can_delegate}
                      onChange={(e) =>
                        toggleModuleDelegation(moduleKey, e.target.checked)
                      }
                    />
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function AdminIamPage() {
  const { authUser, adminIamAccount, adminIamContext, isLiveBackend, refreshAccountData } =
    useAuth();

  const [accounts, setAccounts] = useState<AdminDirectoryAccount[]>([]);
  const [bootstrapState, setBootstrapState] =
    useState<AdminBootstrapStateSummary | null>(null);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLogEntry[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isLogsLoading, setIsLogsLoading] = useState(false);
  const [feedback, setFeedback] = useState<{
    variant: 'success' | 'error' | 'info';
    message: string;
  } | null>(null);

  // Filters
  const [searchTerm, setSearchTerm] = useState('');
  const [tierFilter, setTierFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [auditActionFilter, setAuditActionFilter] = useState<string>('all');
  const [expandedLogId, setExpandedLogId] = useState<string | null>(null);

  // Bootstrap trigger state
  const [isBootstrapping, setIsBootstrapping] = useState(false);

  // Provision Modal State
  const [isProvisionOpen, setIsProvisionOpen] = useState(false);
  const [provisionEmail, setProvisionEmail] = useState('');
  const [provisionName, setProvisionName] = useState('');
  const [provisionTier, setProvisionTier] = useState<SubAdminTier>('admin');
  const [provisionDept, setProvisionDept] = useState('');
  const [provisionNotes, setProvisionNotes] = useState('');
  const [provisionDelivery, setProvisionDelivery] = useState<
    'email_otp' | 'invite_email'
  >('email_otp');
  const [provisionCanDelegate, setProvisionCanDelegate] = useState(false);
  const [provisionMaxTier, setProvisionMaxTier] =
    useState<SubAdminTier>('operational_staff');
  const [provisionAssignments, setProvisionAssignments] = useState<
    AdminPermissionAssignment[]
  >(() => buildDefaultAssignmentsForTier('admin'));
  const [provisionReviewStep, setProvisionReviewStep] = useState(false);
  const [isProvisionSubmitting, setIsProvisionSubmitting] = useState(false);

  // Edit Permissions Modal State
  const [editTarget, setEditTarget] = useState<AdminDirectoryAccount | null>(
    null
  );
  const [editTier, setEditTier] = useState<SubAdminTier>('admin');
  const [editCanDelegate, setEditCanDelegate] = useState(false);
  const [editMaxTier, setEditMaxTier] =
    useState<SubAdminTier>('operational_staff');
  const [editAssignments, setEditAssignments] = useState<
    AdminPermissionAssignment[]
  >([]);
  const [editReason, setEditReason] = useState('');
  const [isEditSubmitting, setIsEditSubmitting] = useState(false);

  // Status Change Modal State (Suspend / Reactivate / Revoke)
  const [statusTarget, setStatusTarget] =
    useState<AdminDirectoryAccount | null>(null);
  const [statusAction, setStatusAction] = useState<
    Exclude<AdminAccountStatus, 'invited'>
  >('suspended');
  const [statusReason, setStatusReason] = useState('');
  const [isStatusSubmitting, setIsStatusSubmitting] = useState(false);

  const loadDirectoryAndLogs = useCallback(async () => {
    if (!isLiveBackend) return;
    setIsLoading(true);
    setIsLogsLoading(true);
    const [dirRes, logsRes] = await Promise.all([
      fetchAdminIamDirectory(),
      fetchAdminAuditLogs({
        actionType: auditActionFilter,
        limit: 120,
      }),
    ]);
    setIsLoading(false);
    setIsLogsLoading(false);

    if (dirRes.ok) {
      setAccounts(dirRes.data.accounts);
      setBootstrapState(dirRes.data.bootstrapState);
    } else {
      setFeedback({
        variant: 'error',
        message: dirRes.error.message,
      });
    }

    if (logsRes.ok) {
      setAuditLogs(logsRes.data.logs);
    }
  }, [auditActionFilter, isLiveBackend]);

  useEffect(() => {
    void loadDirectoryAndLogs();
  }, [loadDirectoryAndLogs]);

  const reloadAuditLogsOnly = useCallback(async (actionType: string) => {
    if (!isLiveBackend) return;
    setIsLogsLoading(true);
    const logsRes = await fetchAdminAuditLogs({ actionType, limit: 120 });
    setIsLogsLoading(false);
    if (logsRes.ok) {
      setAuditLogs(logsRes.data.logs);
    }
  }, [isLiveBackend]);

  const filteredAccounts = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return accounts.filter((acc) => {
      if (tierFilter !== 'all' && acc.tier !== tierFilter) return false;
      if (statusFilter !== 'all' && acc.status !== statusFilter) return false;
      if (!q) return true;
      return (
        acc.full_name.toLowerCase().includes(q) ||
        acc.admin_email.toLowerCase().includes(q) ||
        (acc.department ?? '').toLowerCase().includes(q)
      );
    });
  }, [accounts, searchTerm, statusFilter, tierFilter]);

  const stats = useMemo(() => {
    const activeCount = accounts.filter((a) => a.status === 'active').length;
    const suspendedOrRevoked = accounts.filter(
      (a) => a.status === 'suspended' || a.status === 'revoked'
    ).length;
    const delegators = accounts.filter(
      (a) => a.status === 'active' && a.can_delegate
    ).length;
    return {
      total: accounts.length,
      activeCount,
      suspendedOrRevoked,
      delegators,
    };
  }, [accounts]);

  const handleBootstrapLock = async () => {
    setFeedback(null);
    setIsBootstrapping(true);
    const res = await triggerPrincipalAdminBootstrap(
      adminIamAccount?.full_name ?? authUser?.email ?? undefined
    );
    setIsBootstrapping(false);

    if (!res.ok) {
      setFeedback({ variant: 'error', message: res.error.message });
      return;
    }

    setFeedback({
      variant: 'success',
      message: res.data.alreadyBootstrapped
        ? 'Single Principal Admin bootstrap lock is already sealed and active.'
        : 'Principal Admin bootstrap lock completed and recorded in immutable audit logs.',
    });
    await Promise.all([loadDirectoryAndLogs(), refreshAccountData()]);
  };

  const openProvisionModal = () => {
    setProvisionEmail('');
    setProvisionName('');
    setProvisionTier('admin');
    setProvisionDept('');
    setProvisionNotes('');
    setProvisionDelivery('email_otp');
    setProvisionCanDelegate(false);
    setProvisionMaxTier('operational_staff');
    setProvisionAssignments(buildDefaultAssignmentsForTier('admin'));
    setProvisionReviewStep(false);
    setIsProvisionOpen(true);
  };

  const handleProvisionTierChange = (nextTier: SubAdminTier) => {
    setProvisionTier(nextTier);
    setProvisionAssignments(buildDefaultAssignmentsForTier(nextTier));
    if (nextTier === 'operational_staff') {
      setProvisionCanDelegate(false);
    }
  };

  const handleProvisionSubmit = async () => {
    setFeedback(null);
    setIsProvisionSubmitting(true);
    const res = await provisionAdminAccountClient({
      email: provisionEmail.trim().toLowerCase(),
      fullName: provisionName.trim(),
      tier: provisionTier,
      department: provisionDept.trim() || undefined,
      notes: provisionNotes.trim() || undefined,
      deliveryMode: provisionDelivery,
      canDelegate: provisionCanDelegate,
      maxDelegableTier: provisionCanDelegate ? provisionMaxTier : null,
      assignments: provisionAssignments,
      reason: `Principal Admin provisioned ${provisionTier} account.`,
    });
    setIsProvisionSubmitting(false);

    if (!res.ok) {
      setFeedback({ variant: 'error', message: res.error.message });
      return;
    }

    setIsProvisionOpen(false);
    setFeedback({
      variant: 'success',
      message: `Provisioned internal Admin account for ${res.data.admin.admin_email} (${ADMIN_TIER_LABELS[res.data.admin.tier]}).`,
    });
    await loadDirectoryAndLogs();
  };

  const openEditPermissionsModal = (acc: AdminDirectoryAccount) => {
    if (acc.tier === 'principal_admin') return;
    setEditTarget(acc);
    setEditTier(acc.tier as SubAdminTier);
    setEditCanDelegate(acc.can_delegate);
    setEditMaxTier(
      (acc.max_delegable_tier as SubAdminTier | null) ?? 'operational_staff'
    );
    setEditAssignments(cloneAssignments(acc.assignments));
    setEditReason('');
  };

  const handleSavePermissions = async () => {
    if (!editTarget) return;
    setFeedback(null);
    setIsEditSubmitting(true);
    const res = await updateAdminPermissionsClient({
      targetAdminId: editTarget.id,
      tier: editTier,
      canDelegate: editCanDelegate,
      maxDelegableTier: editCanDelegate ? editMaxTier : null,
      assignments: editAssignments,
      reason: editReason.trim(),
    });
    setIsEditSubmitting(false);

    if (!res.ok) {
      setFeedback({ variant: 'error', message: res.error.message });
      return;
    }

    setEditTarget(null);
    setFeedback({
      variant: 'success',
      message: `Updated 4D permissions and incremented session version for ${res.data.admin.admin_email}.`,
    });
    await loadDirectoryAndLogs();
  };

  const openStatusModal = (
    acc: AdminDirectoryAccount,
    nextStatus: Exclude<AdminAccountStatus, 'invited'>
  ) => {
    if (acc.tier === 'principal_admin') return;
    setStatusTarget(acc);
    setStatusAction(nextStatus);
    setStatusReason('');
  };

  const handleConfirmStatusChange = async () => {
    if (!statusTarget) return;
    setFeedback(null);
    setIsStatusSubmitting(true);
    const res = await updateAdminStatusClient({
      targetAdminId: statusTarget.id,
      status: statusAction,
      reason: statusReason.trim(),
    });
    setIsStatusSubmitting(false);

    if (!res.ok) {
      setFeedback({ variant: 'error', message: res.error.message });
      return;
    }

    setStatusTarget(null);
    setFeedback({
      variant: 'success',
      message: `Updated status of ${res.data.admin.admin_email} to "${res.data.admin.status}" and revoked prior sessions.`,
    });
    await loadDirectoryAndLogs();
  };

  return (
    <Container maxWidth="xl" className="space-y-6 py-6">
      <header className="flex flex-col justify-between gap-4 rounded-2xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-white)] p-6 shadow-xs sm:flex-row sm:items-center">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="success">
              <ShieldCheck className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
              Principal Admin Exclusive
            </Badge>
            <Badge variant="info" showIcon={false}>
              4D IAM + Identity Separation
            </Badge>
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[var(--spotza-deep-forest)]">
            Admin Identity &amp; Access Management
          </h1>
          <p className="max-w-2xl text-sm text-[var(--spotza-text-secondary)]">
            Provision internal SPOTZA administrators, enforce strict 4D
            permissions (Module × Action × Data Scope × Delegation), and inspect
            the immutable administrative audit trail.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            variant="outline"
            size="sm"
            leftIcon={<RefreshCw className="h-4 w-4" />}
            onClick={() => void loadDirectoryAndLogs()}
            disabled={!isLiveBackend || isLoading}
          >
            Refresh
          </Button>
          <Button
            variant="primary"
            size="md"
            leftIcon={<UserPlus className="h-4 w-4" />}
            onClick={openProvisionModal}
            disabled={!isLiveBackend || !adminIamContext.isPrincipalAdmin}
          >
            Provision Admin
          </Button>
        </div>
      </header>

      {!isLiveBackend && (
        <Alert variant="warning" title="Live Supabase Backend Required for IAM">
          You are viewing <code>/admin/iam</code> in local preview mode. Live
          Admin provisioning, bootstrap verification, session invalidation, and
          immutable audit logs require a configured Supabase instance and server
          role keys.
        </Alert>
      )}

      {feedback && (
        <Alert
          variant={feedback.variant}
          title={
            feedback.variant === 'error'
              ? 'IAM Action Blocked'
              : feedback.variant === 'success'
                ? 'IAM Update Confirmed'
                : 'IAM Notice'
          }
        >
          {feedback.message}
        </Alert>
      )}

      {/* Principal Admin Bootstrap & Identity Isolation Status */}
      <Card padding="md">
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
          <div className="flex items-start gap-3">
            <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--spotza-mint)] text-[var(--spotza-deep-forest)]">
              <Lock className="h-5 w-5 text-[var(--spotza-emerald)]" />
            </span>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                  Single Principal Admin Bootstrap Lock
                </h2>
                {bootstrapState?.is_completed ? (
                  <Badge variant="success">Sealed &amp; Enforced</Badge>
                ) : (
                  <Badge variant="warning">Pending Verification</Badge>
                )}
              </div>
              <p className="text-xs text-[var(--spotza-text-secondary)]">
                {bootstrapState?.is_completed
                  ? `Completed via ${bootstrapState.bootstrap_method ?? 'server_bootstrap'} on ${formatDateTime(bootstrapState.completed_at)}. PostgreSQL partial unique index uq_single_principal_admin enforces max 1 Principal Admin.`
                  : 'Verify Founder email lock to seal single-use Principal Admin bootstrap state.'}
              </p>
            </div>
          </div>

          {!bootstrapState?.is_completed && isLiveBackend && (
            <Button
              variant="secondary"
              size="sm"
              isLoading={isBootstrapping}
              leftIcon={<KeyRound className="h-4 w-4" />}
              onClick={() => void handleBootstrapLock()}
            >
              Verify Bootstrap Lock
            </Button>
          )}
        </div>
      </Card>

      {/* Summary KPIs */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card padding="md">
          <p className="text-xs font-semibold text-[var(--spotza-text-secondary)]">
            Total Internal Admins
          </p>
          <p className="mt-1 text-2xl font-extrabold text-[var(--spotza-deep-forest)]">
            {stats.total}
          </p>
          <p className="mt-1 text-xs text-[var(--spotza-secondary-green)]">
            Strictly isolated from external users
          </p>
        </Card>
        <Card padding="md">
          <p className="text-xs font-semibold text-[var(--spotza-text-secondary)]">
            Active Accounts
          </p>
          <p className="mt-1 text-2xl font-extrabold text-[#138A57]">
            {stats.activeCount}
          </p>
          <p className="mt-1 text-xs text-[var(--spotza-text-secondary)]">
            Live session_version verified
          </p>
        </Card>
        <Card padding="md">
          <p className="text-xs font-semibold text-[var(--spotza-text-secondary)]">
            Delegation Enabled
          </p>
          <p className="mt-1 text-2xl font-extrabold text-[var(--spotza-deep-forest)]">
            {stats.delegators}
          </p>
          <p className="mt-1 text-xs text-[var(--spotza-text-secondary)]">
            Bounded sub-tier delegation only
          </p>
        </Card>
        <Card padding="md">
          <p className="text-xs font-semibold text-[var(--spotza-text-secondary)]">
            Suspended / Revoked
          </p>
          <p className="mt-1 text-2xl font-extrabold text-[#B91C1C]">
            {stats.suspendedOrRevoked}
          </p>
          <p className="mt-1 text-xs text-[var(--spotza-text-secondary)]">
            Locked out immediately via RLS
          </p>
        </Card>
      </section>

      {/* Admin Directory */}
      <Card padding="lg" className="space-y-5">
        <div className="flex flex-col justify-between gap-3 md:flex-row md:items-end">
          <div>
            <h2 className="text-lg font-extrabold text-[var(--spotza-deep-forest)]">
              Internal Admin Directory
            </h2>
            <p className="text-xs text-[var(--spotza-text-secondary)]">
              External Driver, Individual Owner, and Business Partner emails are
              rejected automatically at both server and trigger levels.
            </p>
          </div>
          <div className="grid gap-2.5 sm:grid-cols-3 md:w-[540px]">
            <Input
              placeholder="Search name, email, dept..."
              leftIcon={<Search className="h-4 w-4" />}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
            <Select
              options={TIER_FILTER_OPTIONS}
              value={tierFilter}
              onChange={(e) => setTierFilter(e.target.value)}
            />
            <Select
              options={STATUS_FILTER_OPTIONS}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            />
          </div>
        </div>

        <Divider />

        {isLoading ? (
          <div className="flex items-center justify-center py-12">
            <Spinner size="lg" />
          </div>
        ) : filteredAccounts.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[var(--spotza-border-subtle)] p-8 text-center text-sm text-[var(--spotza-text-secondary)]">
            {isLiveBackend
              ? 'No internal admin records match your current filter.'
              : 'Connect a live Supabase instance to inspect provisioned Admin IAM accounts.'}
          </div>
        ) : (
          <div className="space-y-3">
            {filteredAccounts.map((acc) => {
              const isPrincipal = acc.tier === 'principal_admin';
              const isSelf = acc.id === adminIamAccount?.id;
              return (
                <div
                  key={acc.id}
                  className="flex flex-col justify-between gap-4 rounded-2xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-warm-white)]/50 p-4 lg:flex-row lg:items-center"
                >
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-[var(--spotza-deep-forest)]">
                        {acc.full_name}
                      </span>
                      <Badge variant={tierToBadgeVariant(acc.tier)} showIcon={false}>
                        {ADMIN_TIER_LABELS[acc.tier]}
                      </Badge>
                      <Badge variant={statusToBadgeVariant(acc.status)}>
                        {acc.status}
                      </Badge>
                      {acc.can_delegate && (
                        <Badge variant="info" showIcon={false}>
                          Delegator
                        </Badge>
                      )}
                      {isSelf && (
                        <Badge variant="default" showIcon={false}>
                          Current Session
                        </Badge>
                      )}
                    </div>

                    <p className="text-xs text-[var(--spotza-text-secondary)]">
                      {acc.admin_email}
                      {acc.department ? ` · Dept: ${acc.department}` : ''} ·
                      Session v{acc.session_version} · Created{' '}
                      {formatDateTime(acc.created_at)}
                    </p>

                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {isPrincipal ? (
                        <Badge variant="success" showIcon={false}>
                          All 14 Admin Modules (Immutable Founder Authority)
                        </Badge>
                      ) : acc.assignments.length === 0 ? (
                        <span className="text-xs italic text-[var(--spotza-text-secondary)]">
                          No active module assignments
                        </span>
                      ) : (
                        acc.assignments.map((assign) => (
                          <span
                            key={assign.module_key}
                            className="inline-flex items-center rounded-md border border-[var(--spotza-border-subtle)] bg-[var(--spotza-white)] px-2 py-0.5 text-[11px] font-medium text-[var(--spotza-text-primary)]"
                          >
                            {assign.module_key}: {assign.allowed_actions.join('/')}
                            {assign.scope_type !== 'all_facilities' &&
                            assign.scope_type !== 'global'
                              ? ` (${assign.scope_type}: ${assign.scope_values.join(', ') || '*'})`
                              : ''}
                          </span>
                        ))
                      )}
                    </div>

                    {(acc.suspension_reason || acc.revocation_reason) && (
                      <p className="text-xs font-medium text-[#B91C1C]">
                        Reason: {acc.revocation_reason ?? acc.suspension_reason}
                      </p>
                    )}
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={isPrincipal || isSelf}
                      onClick={() => openEditPermissionsModal(acc)}
                    >
                      Edit Permissions
                    </Button>

                    {acc.status === 'active' || acc.status === 'invited' ? (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={isPrincipal || isSelf}
                        leftIcon={<UserMinus className="h-3.5 w-3.5" />}
                        onClick={() => openStatusModal(acc, 'suspended')}
                      >
                        Suspend
                      </Button>
                    ) : acc.status === 'suspended' ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={isPrincipal || isSelf}
                        leftIcon={<UserCheck className="h-3.5 w-3.5" />}
                        onClick={() => openStatusModal(acc, 'active')}
                      >
                        Reactivate
                      </Button>
                    ) : null}

                    {acc.status !== 'revoked' && (
                      <Button
                        variant="danger"
                        size="sm"
                        disabled={isPrincipal || isSelf}
                        leftIcon={<UserX className="h-3.5 w-3.5" />}
                        onClick={() => openStatusModal(acc, 'revoked')}
                      >
                        Revoke
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Immutable Audit Trail */}
      <Card padding="lg" className="space-y-4">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div className="flex items-start gap-2.5">
            <History
              className="mt-0.5 h-5 w-5 text-[var(--spotza-emerald)]"
              aria-hidden="true"
            />
            <div>
              <h2 className="text-lg font-extrabold text-[var(--spotza-deep-forest)]">
                Immutable Admin Audit Trail
              </h2>
              <p className="text-xs text-[var(--spotza-text-secondary)]">
                Protected by database trigger{' '}
                <code>prevent_admin_audit_log_mutation()</code> — updates and
                deletions are blocked at PostgreSQL level.
              </p>
            </div>
          </div>

          <div className="w-full sm:w-64">
            <Select
              options={AUDIT_ACTION_OPTIONS}
              value={auditActionFilter}
              onChange={(e) => {
                setAuditActionFilter(e.target.value);
                void reloadAuditLogsOnly(e.target.value);
              }}
            />
          </div>
        </div>

        <Divider />

        {isLogsLoading ? (
          <div className="flex items-center justify-center py-8">
            <Spinner />
          </div>
        ) : auditLogs.length === 0 ? (
          <p className="py-4 text-center text-sm text-[var(--spotza-text-secondary)]">
            No audit events recorded for the selected filter yet.
          </p>
        ) : (
          <div className="space-y-2">
            {auditLogs.map((log) => {
              const isExpanded = expandedLogId === log.id;
              return (
                <div
                  key={log.id}
                  className="rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-white)] p-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge
                        variant={
                          log.action_type === 'unauthorized_attempt' ||
                          log.action_type === 'admin_revoked'
                            ? 'error'
                            : log.action_type === 'admin_suspended'
                              ? 'warning'
                              : 'success'
                        }
                        showIcon={false}
                      >
                        {log.action_type}
                      </Badge>
                      <span className="text-xs font-semibold text-[var(--spotza-deep-forest)]">
                        {log.actor_email ?? 'system'}
                      </span>
                      {log.target_email && (
                        <span className="text-xs text-[var(--spotza-text-secondary)]">
                          → {log.target_email}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-xs text-[var(--spotza-text-secondary)]">
                        {formatDateTime(log.created_at)}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedLogId(isExpanded ? null : log.id)
                        }
                        className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-[var(--spotza-secondary-green)] hover:bg-[var(--spotza-mint)]/50"
                      >
                        {isExpanded ? (
                          <>
                            Hide Diff <ChevronUp className="h-3.5 w-3.5" />
                          </>
                        ) : (
                          <>
                            Details <ChevronDown className="h-3.5 w-3.5" />
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  {log.reason && (
                    <p className="mt-1.5 text-xs text-[var(--spotza-text-primary)]">
                      {log.reason}
                    </p>
                  )}

                  {isExpanded && (
                    <div className="mt-3 grid gap-3 rounded-lg bg-[var(--spotza-warm-white)] p-3 text-xs md:grid-cols-2">
                      <div>
                        <p className="mb-1 font-bold text-[var(--spotza-deep-forest)]">
                          Before State
                        </p>
                        <pre className="overflow-x-auto rounded bg-[var(--spotza-white)] p-2 text-[11px]">
                          {JSON.stringify(log.before_state ?? null, null, 2)}
                        </pre>
                      </div>
                      <div>
                        <p className="mb-1 font-bold text-[var(--spotza-deep-forest)]">
                          After State
                        </p>
                        <pre className="overflow-x-auto rounded bg-[var(--spotza-white)] p-2 text-[11px]">
                          {JSON.stringify(log.after_state ?? null, null, 2)}
                        </pre>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Provision New Internal Admin Modal */}
      <Modal
        isOpen={isProvisionOpen}
        onClose={() => setIsProvisionOpen(false)}
        size="lg"
        title={
          provisionReviewStep
            ? 'Confirm Internal Admin Provisioning'
            : 'Provision Internal SPOTZA Admin'
        }
        description="Creates a dedicated internal Admin identity. External Driver, Owner, and Partner emails are strictly rejected."
        footer={
          provisionReviewStep ? (
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setProvisionReviewStep(false)}
                disabled={isProvisionSubmitting}
              >
                Back to Edit
              </Button>
              <Button
                variant="primary"
                size="sm"
                isLoading={isProvisionSubmitting}
                leftIcon={<CheckCircle2 className="h-4 w-4" />}
                onClick={() => void handleProvisionSubmit()}
              >
                Confirm &amp; Provision Admin
              </Button>
            </>
          ) : (
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setIsProvisionOpen(false)}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                leftIcon={<Plus className="h-4 w-4" />}
                disabled={
                  !provisionEmail.trim() ||
                  provisionName.trim().length < 2 ||
                  provisionAssignments.length === 0
                }
                onClick={() => setProvisionReviewStep(true)}
              >
                Review Provisioning Summary
              </Button>
            </>
          )
        }
      >
        {provisionReviewStep ? (
          <div className="space-y-4">
            <Alert variant="info" title="Security Pre-Flight Summary">
              Please verify tier, identity separation, and 4D module scopes
              before creating this internal Admin account.
            </Alert>
            <div className="grid gap-3 rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-warm-white)] p-4 text-xs sm:grid-cols-2">
              <div>
                <p className="font-semibold text-[var(--spotza-text-secondary)]">
                  Full Name
                </p>
                <p className="font-bold text-[var(--spotza-deep-forest)]">
                  {provisionName}
                </p>
              </div>
              <div>
                <p className="font-semibold text-[var(--spotza-text-secondary)]">
                  Internal Email
                </p>
                <p className="font-bold text-[var(--spotza-deep-forest)]">
                  {provisionEmail.trim().toLowerCase()}
                </p>
              </div>
              <div>
                <p className="font-semibold text-[var(--spotza-text-secondary)]">
                  Admin Tier
                </p>
                <p className="font-bold text-[var(--spotza-deep-forest)]">
                  {ADMIN_TIER_LABELS[provisionTier]}
                </p>
              </div>
              <div>
                <p className="font-semibold text-[var(--spotza-text-secondary)]">
                  Onboarding Channel
                </p>
                <p className="font-bold text-[var(--spotza-deep-forest)]">
                  {provisionDelivery === 'email_otp'
                    ? 'Email OTP Activation (Active)'
                    : 'Supabase Invite Email (Pending Invite)'}
                </p>
              </div>
            </div>
            <div className="space-y-2">
              <p className="text-xs font-bold text-[var(--spotza-deep-forest)]">
                Assigned Modules ({provisionAssignments.length})
              </p>
              <div className="flex flex-wrap gap-1.5">
                {provisionAssignments.map((a) => (
                  <Badge key={a.module_key} variant="info" showIcon={false}>
                    {a.module_key}: {a.allowed_actions.join(', ')} ({a.scope_type})
                  </Badge>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                label="Full Name"
                required
                placeholder="e.g. Ananya Sharma"
                value={provisionName}
                onChange={(e) => setProvisionName(e.target.value)}
              />
              <Input
                label="Dedicated Internal Admin Email"
                type="email"
                required
                placeholder="name@spotza.in"
                value={provisionEmail}
                onChange={(e) => setProvisionEmail(e.target.value)}
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <Select
                label="Admin Tier"
                options={SUB_ADMIN_TIER_OPTIONS}
                value={provisionTier}
                onChange={(e) =>
                  handleProvisionTierChange(e.target.value as SubAdminTier)
                }
              />
              <Select
                label="Provisioning Mode"
                options={[
                  { value: 'email_otp', label: 'Email OTP (Active)' },
                  { value: 'invite_email', label: 'Email Invite Link' },
                ]}
                value={provisionDelivery}
                onChange={(e) =>
                  setProvisionDelivery(
                    e.target.value as 'email_otp' | 'invite_email'
                  )
                }
              />
              <Input
                label="Department (Optional)"
                placeholder="Operations / Trust & Safety"
                value={provisionDept}
                onChange={(e) => setProvisionDept(e.target.value)}
              />
            </div>

            <div className="rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-warm-white)]/60 p-3">
              <Checkbox
                label="Grant bounded delegation authority"
                description="Allows this administrator to provision lower tiers strictly within their own granted module scopes (never Principal Admin or IAM)."
                disabled={provisionTier === 'operational_staff'}
                checked={provisionCanDelegate}
                onChange={(e) => setProvisionCanDelegate(e.target.checked)}
              />
              {provisionCanDelegate && (
                <div className="mt-2 max-w-xs">
                  <Select
                    label="Maximum Delegable Tier"
                    options={SUB_ADMIN_TIER_OPTIONS}
                    value={provisionMaxTier}
                    onChange={(e) =>
                      setProvisionMaxTier(e.target.value as SubAdminTier)
                    }
                  />
                </div>
              )}
            </div>

            <PermissionMatrixEditor
              assignments={provisionAssignments}
              onChange={setProvisionAssignments}
            />

            <Input
              label="Internal Provisioning Notes (Optional)"
              placeholder="Ticket reference or operational justification"
              value={provisionNotes}
              onChange={(e) => setProvisionNotes(e.target.value)}
            />
          </div>
        )}
      </Modal>

      {/* Edit Permissions & Delegation Modal */}
      <Modal
        isOpen={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        size="lg"
        title={`Edit 4D Permissions — ${editTarget?.full_name ?? ''}`}
        description="Updates take effect immediately, increment session_version, and require an audit reason."
        footer={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setEditTarget(null)}
              disabled={isEditSubmitting}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              isLoading={isEditSubmitting}
              disabled={editReason.trim().length < 3 || editAssignments.length === 0}
              onClick={() => void handleSavePermissions()}
            >
              Save Permissions &amp; Log Audit
            </Button>
          </>
        }
      >
        {editTarget && (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <Select
                label="Administrative Tier"
                options={SUB_ADMIN_TIER_OPTIONS}
                value={editTier}
                onChange={(e) => setEditTier(e.target.value as SubAdminTier)}
              />
              <div className="flex flex-col justify-end">
                <Checkbox
                  label="Allow bounded delegation"
                  disabled={editTier === 'operational_staff'}
                  checked={editCanDelegate}
                  onChange={(e) => setEditCanDelegate(e.target.checked)}
                />
              </div>
            </div>

            {editCanDelegate && (
              <div className="max-w-xs">
                <Select
                  label="Max Delegable Tier"
                  options={SUB_ADMIN_TIER_OPTIONS}
                  value={editMaxTier}
                  onChange={(e) => setEditMaxTier(e.target.value as SubAdminTier)}
                />
              </div>
            )}

            <PermissionMatrixEditor
              assignments={editAssignments}
              onChange={setEditAssignments}
            />

            <Textarea
              label="Mandatory Audit Reason"
              required
              rows={2}
              placeholder="Explain why these permissions or delegation bounds are changing..."
              value={editReason}
              onChange={(e) => setEditReason(e.target.value)}
            />
          </div>
        )}
      </Modal>

      {/* Suspend / Reactivate / Revoke Modal */}
      <Modal
        isOpen={Boolean(statusTarget)}
        onClose={() => setStatusTarget(null)}
        size="md"
        title={
          statusAction === 'revoked'
            ? `Revoke Admin Access — ${statusTarget?.full_name ?? ''}`
            : statusAction === 'suspended'
              ? `Suspend Admin Account — ${statusTarget?.full_name ?? ''}`
              : `Reactivate Admin Account — ${statusTarget?.full_name ?? ''}`
        }
        footer={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setStatusTarget(null)}
              disabled={isStatusSubmitting}
            >
              Cancel
            </Button>
            <Button
              variant={statusAction === 'active' ? 'primary' : 'danger'}
              size="sm"
              isLoading={isStatusSubmitting}
              disabled={statusReason.trim().length < 3}
              onClick={() => void handleConfirmStatusChange()}
            >
              {statusAction === 'revoked'
                ? 'Revoke & Invalidate Sessions'
                : statusAction === 'suspended'
                  ? 'Suspend & Lock Sessions'
                  : 'Reactivate Account'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Alert
            variant={statusAction === 'active' ? 'info' : 'error'}
            title={
              statusAction === 'revoked'
                ? 'Permanent Revocation Warning'
                : statusAction === 'suspended'
                  ? 'Immediate Lockout Enforcement'
                  : 'Account Reactivation'
            }
          >
            <span className="inline-flex items-start gap-2">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                {statusAction === 'active'
                  ? `Reactivating ${statusTarget?.admin_email ?? ''} restores Admin Command Centre access under their current assignments.`
                  : `This increments session_version, triggers global Supabase sign-out, and blocks RLS access immediately for ${statusTarget?.admin_email ?? ''}.`}
              </span>
            </span>
          </Alert>

          <Textarea
            label="Mandatory Audit Reason"
            required
            rows={3}
            placeholder="Record reason for security audit log (minimum 3 characters)..."
            value={statusReason}
            onChange={(e) => setStatusReason(e.target.value)}
          />
        </div>
      </Modal>
    </Container>
  );
}
