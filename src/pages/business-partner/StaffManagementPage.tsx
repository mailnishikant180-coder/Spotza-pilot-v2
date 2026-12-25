import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import { useAuth } from '@/src/app/AuthContext';
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  Container,
  EmptyState,
  Input,
  Modal,
  useOperatorFacilityContext,
} from '@/src/components';
import {
  FACILITY_PERMISSION_CATALOG,
  inviteOperatorStaffMember,
  listOperatorStaffMembers,
  replaceStaffFacilityPermissions,
  updateOperatorStaffStatus,
  type OperatorStaffMemberRecord,
  type StaffFacilityAssignmentInput,
} from '@/src/services';
import type { DbFacilityPermission } from '@/src/types/database';

const STATUS_BADGE_VARIANT = {
  invited: 'warning',
  active: 'success',
  suspended: 'info',
  revoked: 'error',
} as const;

export function StaffManagementPage() {
  const { authUser, isLiveBackend } = useAuth();
  const operatorCtx = useOperatorFacilityContext();

  const facilities = operatorCtx?.facilities ?? [];
  const businessProfileId = operatorCtx?.activeBusinessProfileId ?? null;
  const businessOwnerId =
    operatorCtx?.businessProfiles[0]?.owner_user_id ?? authUser?.id ?? null;

  const isOrganizationOwner = Boolean(
    authUser &&
      businessOwnerId &&
      authUser.id === businessOwnerId &&
      businessProfileId
  );

  const [staffRecords, setStaffRecords] = useState<
    readonly OperatorStaffMemberRecord[]
  >([]);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    variant: 'success' | 'error';
    message: string;
  } | null>(null);

  // Invite modal state
  const [isInviteModalOpen, setIsInviteModalOpen] = useState(false);
  const [staffNameInput, setStaffNameInput] = useState('');
  const [staffEmailInput, setStaffEmailInput] = useState('');
  const [staffRoleLabel, setStaffRoleLabel] = useState(
    'Facility Operations Staff'
  );
  const [selectedFacilityIds, setSelectedFacilityIds] = useState<string[]>([]);
  const [selectedPermissions, setSelectedPermissions] = useState<
    DbFacilityPermission[]
  >(['view_facility', 'view_bookings']);
  const [isSavingInvite, setIsSavingInvite] = useState(false);

  // Edit permissions modal state
  const [editingMember, setEditingMember] =
    useState<OperatorStaffMemberRecord | null>(null);
  const [editFacilityIds, setEditFacilityIds] = useState<string[]>([]);
  const [editPermissions, setEditPermissions] = useState<
    DbFacilityPermission[]
  >([]);
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  // Revoke confirmation modal state
  const [confirmRevokeMember, setConfirmRevokeMember] =
    useState<OperatorStaffMemberRecord | null>(null);

  const allowedOrgListingIds = useMemo(
    () =>
      new Set(
        facilities
          .filter((f) => f.effectivePermissions === 'full_owner')
          .map((f) => f.listing.id)
      ),
    [facilities]
  );

  const facilityTitleById = useMemo(() => {
    const map = new Map<string, string>();
    for (const f of facilities) {
      map.set(f.listing.id, f.listing.title);
    }
    return map;
  }, [facilities]);

  const loadStaff = useCallback(async () => {
    if (!isLiveBackend || !businessProfileId) {
      setStaffRecords([]);
      return;
    }
    setIsLoading(true);
    setErrorMessage(null);
    const res = await listOperatorStaffMembers(businessProfileId);
    setIsLoading(false);
    if (!res.ok) {
      setErrorMessage(res.error.message);
      setStaffRecords([]);
      return;
    }
    setStaffRecords(res.data);
  }, [businessProfileId, isLiveBackend]);

  useEffect(() => {
    void loadStaff();
  }, [loadStaff]);

  const openInviteModal = () => {
    setFeedback(null);
    setStaffNameInput('');
    setStaffEmailInput('');
    setStaffRoleLabel('Facility Operations Staff');
    setSelectedFacilityIds(
      Array.from(allowedOrgListingIds).slice(0, 1)
    );
    setSelectedPermissions(['view_facility', 'view_bookings']);
    setIsInviteModalOpen(true);
  };

  const openEditPermissionsModal = (record: OperatorStaffMemberRecord) => {
    setFeedback(null);
    setEditingMember(record);
    setEditFacilityIds(record.facilityAssignments.map((a) => a.listing_id));
    const mergedPerms = Array.from(
      new Set(record.facilityAssignments.flatMap((a) => a.permissions))
    );
    setEditPermissions(
      mergedPerms.length > 0 ? mergedPerms : ['view_facility']
    );
  };

  const toggleItem = <T extends string>(
    list: readonly T[],
    value: T,
    setter: (next: T[]) => void
  ) => {
    setter(
      list.includes(value)
        ? list.filter((i) => i !== value)
        : [...list, value]
    );
  };

  const handleInviteSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!authUser || !businessProfileId) return;
    setFeedback(null);

    const assignments: StaffFacilityAssignmentInput[] = selectedFacilityIds.map(
      (listingId) => ({
        listingId,
        permissions: selectedPermissions,
      })
    );

    setIsSavingInvite(true);
    const res = await inviteOperatorStaffMember({
      businessProfileId,
      ownerUserId: authUser.id,
      invitedEmail: staffEmailInput,
      staffName: staffNameInput,
      roleLabel: staffRoleLabel,
      assignments,
      allowedOrganizationListingIds: allowedOrgListingIds,
    });
    setIsSavingInvite(false);

    if (!res.ok) {
      setFeedback({ variant: 'error', message: res.error.message });
      return;
    }

    setIsInviteModalOpen(false);
    setFeedback({
      variant: 'success',
      message: `Invited ${res.data.membership.invited_email} with least-privilege access to ${assignments.length} facility(s).`,
    });
    await loadStaff();
  };

  const handleSaveEditedPermissions = async (e: FormEvent) => {
    e.preventDefault();
    if (!authUser || !editingMember) return;
    setFeedback(null);

    const assignments: StaffFacilityAssignmentInput[] = editFacilityIds.map(
      (listingId) => ({
        listingId,
        permissions: editPermissions,
      })
    );

    setIsSavingEdit(true);
    const res = await replaceStaffFacilityPermissions({
      membershipId: editingMember.membership.id,
      ownerUserId: authUser.id,
      assignments,
      allowedOrganizationListingIds: allowedOrgListingIds,
    });
    setIsSavingEdit(false);

    if (!res.ok) {
      setFeedback({ variant: 'error', message: res.error.message });
      return;
    }

    setEditingMember(null);
    setFeedback({
      variant: 'success',
      message: 'Staff facility assignments and permissions updated.',
    });
    await loadStaff();
  };

  const handleStatusChange = async (
    member: OperatorStaffMemberRecord,
    nextStatus: 'active' | 'suspended' | 'revoked'
  ) => {
    const res = await updateOperatorStaffStatus(member.membership.id, nextStatus);
    setConfirmRevokeMember(null);
    if (!res.ok) {
      setFeedback({ variant: 'error', message: res.error.message });
      return;
    }
    setFeedback({
      variant: 'success',
      message: `Staff member status updated to ${nextStatus}.`,
    });
    await loadStaff();
  };

  if (!isLiveBackend) {
    return (
      <Container maxWidth="xl" className="space-y-6 py-6 sm:py-8">
        <Alert variant="info" title="Supabase Connection Required for Staff Governance">
          Connect authenticated Supabase credentials to invite staff members,
          bind facility-scoped permissions, and enforce least-privilege access.
        </Alert>
      </Container>
    );
  }

  return (
    <Container maxWidth="xl" className="space-y-6 py-6 sm:py-8">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--spotza-border-subtle)] pb-5">
        <div className="space-y-1">
          <Badge variant="success" showIcon={false}>
            Operator · Staff Management
          </Badge>
          <h1 className="text-2xl font-extrabold tracking-tight text-[var(--spotza-deep-forest)] sm:text-3xl">
            Facility Staff &amp; Permissions
          </h1>
          <p className="text-xs text-[var(--spotza-text-secondary)] sm:text-sm">
            Assign staff to specific parking facilities with least-privilege
            operational permissions scoped strictly inside your organization.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
            onClick={() => void loadStaff()}
            isLoading={isLoading}
          >
            Refresh
          </Button>
          {isOrganizationOwner && allowedOrgListingIds.size > 0 && (
            <Button
              variant="primary"
              size="sm"
              leftIcon={<UserPlus className="h-4 w-4" />}
              onClick={openInviteModal}
            >
              Add Staff Member
            </Button>
          )}
        </div>
      </header>

      <Alert variant="info" title="Organization & Least-Privilege Isolation">
        Staff accounts can only access facilities explicitly assigned to them
        within your business profile. Staff members cannot view unassigned
        facilities, access other operators&apos; portfolios, or grant themselves
        elevated permissions.
      </Alert>

      {!businessProfileId && (
        <Alert variant="warning" title="Business Profile Required">
          Complete your Business Partner profile first before adding operator
          staff members.
        </Alert>
      )}

      {businessProfileId && !isOrganizationOwner && (
        <Alert variant="warning" title="Owner Authority Required">
          Only the primary Business Partner account holder may invite or modify
          staff permissions.
        </Alert>
      )}

      {errorMessage && (
        <Alert variant="error" title="Unable to Load Staff Roster">
          {errorMessage}
        </Alert>
      )}

      {feedback && (
        <Alert
          variant={feedback.variant}
          title={
            feedback.variant === 'success'
              ? 'Staff Governance Updated'
              : 'Action Blocked'
          }
        >
          {feedback.message}
        </Alert>
      )}

      {staffRecords.length === 0 ? (
        <EmptyState
          title="No facility staff members assigned yet"
          description={
            allowedOrgListingIds.size === 0
              ? 'Create at least one commercial facility first, then invite operational staff.'
              : 'Invite facility staff, gate attendants, site managers, or pricing analysts and bind their access to specific facilities.'
          }
          action={
            isOrganizationOwner && allowedOrgListingIds.size > 0 ? (
              <Button
                variant="primary"
                size="sm"
                leftIcon={<Plus className="h-4 w-4" />}
                onClick={openInviteModal}
              >
                Invite First Staff Member
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {staffRecords.map((record) => {
            const { membership, facilityAssignments } = record;
            return (
              <Card
                key={membership.id}
                header={
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5">
                      <Users className="mt-0.5 h-4 w-4 shrink-0 text-[var(--spotza-emerald)]" />
                      <div>
                        <h2 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                          {membership.staff_name || membership.invited_email}
                        </h2>
                        <p className="text-xs text-[var(--spotza-text-secondary)]">
                          {membership.invited_email} · {membership.role_label}
                        </p>
                      </div>
                    </div>
                    <Badge
                      variant={STATUS_BADGE_VARIANT[membership.status]}
                      showIcon={false}
                    >
                      {membership.status}
                    </Badge>
                  </div>
                }
              >
                <div className="space-y-4 text-xs">
                  <div className="space-y-1.5">
                    <p className="font-bold text-[var(--spotza-deep-forest)]">
                      Authorized Facilities ({facilityAssignments.length})
                    </p>
                    {facilityAssignments.map((assign) => (
                      <div
                        key={assign.id}
                        className="rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-warm-white)]/65 p-2.5"
                      >
                        <p className="font-semibold text-[var(--spotza-deep-forest)]">
                          {facilityTitleById.get(assign.listing_id) ??
                            assign.listing_id}
                        </p>
                        <p className="mt-1 text-[11px] text-[var(--spotza-text-secondary)]">
                          Permissions:{' '}
                          {assign.permissions
                            .map((p) => p.replace('_', ' '))
                            .join(', ')}
                        </p>
                      </div>
                    ))}
                  </div>

                  {isOrganizationOwner && (
                    <div className="flex flex-wrap items-center gap-2 border-t border-[var(--spotza-border-subtle)] pt-3">
                      <Button
                        variant="outline"
                        size="sm"
                        leftIcon={<ShieldCheck className="h-3.5 w-3.5" />}
                        onClick={() => openEditPermissionsModal(record)}
                        disabled={membership.status === 'revoked'}
                      >
                        Edit Access
                      </Button>

                      {membership.status === 'active' && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            void handleStatusChange(record, 'suspended')
                          }
                        >
                          Suspend
                        </Button>
                      )}

                      {membership.status === 'suspended' && (
                        <Button
                          variant="secondary"
                          size="sm"
                          leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
                          onClick={() =>
                            void handleStatusChange(record, 'active')
                          }
                        >
                          Reactivate
                        </Button>
                      )}

                      {membership.status !== 'revoked' && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setConfirmRevokeMember(record)}
                        >
                          Revoke Access
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Invite Staff Modal */}
      <Modal
        isOpen={isInviteModalOpen}
        onClose={() => setIsInviteModalOpen(false)}
        size="lg"
        title="Invite Facility Staff Member"
        description="Assign least-privilege operational permissions strictly scoped to selected facilities inside your organization."
        footer={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsInviteModalOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="invite-staff-form"
              variant="primary"
              size="sm"
              isLoading={isSavingInvite}
            >
              Send Invitation &amp; Grant Scope
            </Button>
          </>
        }
      >
        <form
          id="invite-staff-form"
          onSubmit={(e) => void handleInviteSubmit(e)}
          className="space-y-4"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Full Name *"
              placeholder="e.g. Rohan Sharma"
              value={staffNameInput}
              onChange={(e) => setStaffNameInput(e.target.value)}
              required
            />
            <Input
              label="Work Email *"
              type="email"
              placeholder="rohan@company.com"
              value={staffEmailInput}
              onChange={(e) => setStaffEmailInput(e.target.value)}
              required
            />
          </div>

          <Input
            label="Operational Title"
            placeholder="e.g. Site Manager, Gate Supervisor, Pricing Analyst"
            value={staffRoleLabel}
            onChange={(e) => setStaffRoleLabel(e.target.value)}
          />

          <div className="space-y-2 rounded-xl border border-[var(--spotza-border-subtle)] p-3">
            <p className="text-xs font-bold text-[var(--spotza-deep-forest)]">
              Authorized Facilities *
            </p>
            <div className="grid gap-1.5 sm:grid-cols-2">
              {facilities
                .filter((f) => f.effectivePermissions === 'full_owner')
                .map((f) => (
                  <Checkbox
                    key={f.listing.id}
                    checked={selectedFacilityIds.includes(f.listing.id)}
                    onChange={() =>
                      toggleItem(
                        selectedFacilityIds,
                        f.listing.id,
                        setSelectedFacilityIds
                      )
                    }
                    label={`${f.listing.title} (${f.property.locality})`}
                  />
                ))}
            </div>
          </div>

          <div className="space-y-2 rounded-xl border border-[var(--spotza-border-subtle)] p-3">
            <p className="text-xs font-bold text-[var(--spotza-deep-forest)]">
              Operational Permissions *
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              {FACILITY_PERMISSION_CATALOG.map((perm) => (
                <Checkbox
                  key={perm.key}
                  checked={selectedPermissions.includes(perm.key)}
                  onChange={() =>
                    toggleItem(
                      selectedPermissions,
                      perm.key,
                      setSelectedPermissions
                    )
                  }
                  label={perm.label}
                  description={perm.description}
                />
              ))}
            </div>
          </div>
        </form>
      </Modal>

      {/* Edit Staff Permissions Modal */}
      <Modal
        isOpen={Boolean(editingMember)}
        onClose={() => setEditingMember(null)}
        size="lg"
        title={`Edit Staff Scope: ${editingMember?.membership.staff_name || editingMember?.membership.invited_email}`}
        description="Update assigned facilities and granular operational permissions."
        footer={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setEditingMember(null)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="edit-staff-form"
              variant="primary"
              size="sm"
              isLoading={isSavingEdit}
            >
              Save Permissions
            </Button>
          </>
        }
      >
        <form
          id="edit-staff-form"
          onSubmit={(e) => void handleSaveEditedPermissions(e)}
          className="space-y-4"
        >
          <div className="space-y-2 rounded-xl border border-[var(--spotza-border-subtle)] p-3">
            <p className="text-xs font-bold text-[var(--spotza-deep-forest)]">
              Assigned Facilities *
            </p>
            <div className="grid gap-1.5 sm:grid-cols-2">
              {facilities
                .filter((f) => f.effectivePermissions === 'full_owner')
                .map((f) => (
                  <Checkbox
                    key={f.listing.id}
                    checked={editFacilityIds.includes(f.listing.id)}
                    onChange={() =>
                      toggleItem(
                        editFacilityIds,
                        f.listing.id,
                        setEditFacilityIds
                      )
                    }
                    label={`${f.listing.title} (${f.property.locality})`}
                  />
                ))}
            </div>
          </div>

          <div className="space-y-2 rounded-xl border border-[var(--spotza-border-subtle)] p-3">
            <p className="text-xs font-bold text-[var(--spotza-deep-forest)]">
              Granular Permissions *
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              {FACILITY_PERMISSION_CATALOG.map((perm) => (
                <Checkbox
                  key={perm.key}
                  checked={editPermissions.includes(perm.key)}
                  onChange={() =>
                    toggleItem(editPermissions, perm.key, setEditPermissions)
                  }
                  label={perm.label}
                  description={perm.description}
                />
              ))}
            </div>
          </div>
        </form>
      </Modal>

      {/* Confirm Revoke Modal */}
      <Modal
        isOpen={Boolean(confirmRevokeMember)}
        onClose={() => setConfirmRevokeMember(null)}
        title="Revoke Staff Access?"
        description="This immediately removes the staff member's access to all assigned operator facilities."
        footer={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setConfirmRevokeMember(null)}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                if (confirmRevokeMember) {
                  void handleStatusChange(confirmRevokeMember, 'revoked');
                }
              }}
            >
              Confirm Revoke
            </Button>
          </>
        }
      >
        <div className="flex items-start gap-2.5 text-xs text-[var(--spotza-text-secondary)]">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          <p>
            Revoking access for{' '}
            <strong>{confirmRevokeMember?.membership.invited_email}</strong>{' '}
            prevents all facility operations under their staff membership.
          </p>
        </div>
      </Modal>
    </Container>
  );
}
