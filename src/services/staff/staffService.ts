import type {
  DbFacilityPermission,
  DbOperatorStaffStatus,
  OperatorStaffFacilityPermissionRow,
  OperatorStaffMembershipRow,
} from '@/src/types/database';
import {
  createValidationError,
  failResult,
  mapSupabaseError,
  okResult,
  resolveConfiguredClient,
  type ServiceResult,
} from '../supabase/serviceUtils';

export interface FacilityPermissionDefinition {
  key: DbFacilityPermission;
  label: string;
  description: string;
}

export const FACILITY_PERMISSION_CATALOG: readonly FacilityPermissionDefinition[] = [
  {
    key: 'view_facility',
    label: 'View Facility',
    description: 'Read facility details, amenities, photos, and operating hours.',
  },
  {
    key: 'edit_facility',
    label: 'Edit Facility',
    description: 'Update descriptions, amenities, photos, and pause/resume status.',
  },
  {
    key: 'view_bookings',
    label: 'View Bookings',
    description: 'Inspect upcoming, active, and completed reservations.',
  },
  {
    key: 'manage_bookings',
    label: 'Manage Bookings',
    description: 'Assist drivers with operational booking status checks.',
  },
  {
    key: 'view_pricing',
    label: 'View Pricing',
    description: 'Inspect active and historical facility rate cards.',
  },
  {
    key: 'edit_pricing',
    label: 'Edit Pricing',
    description: 'Configure and schedule pricing rules per vehicle category.',
  },
  {
    key: 'manage_availability',
    label: 'Manage Availability',
    description: 'Adjust weekday capacity, hours, and blocked maintenance dates.',
  },
  {
    key: 'view_complaints',
    label: 'View Complaints',
    description: 'Inspect driver complaints and dispute threads.',
  },
  {
    key: 'respond_complaints',
    label: 'Respond to Complaints',
    description: 'Submit operator responses and upload supporting evidence.',
  },
  {
    key: 'view_performance',
    label: 'View Performance & Earnings',
    description: 'Inspect facility occupancy metrics and settlement summaries.',
  },
] as const;

const VALID_FACILITY_PERMISSIONS = new Set<string>(
  FACILITY_PERMISSION_CATALOG.map((item) => item.key)
);

export interface StaffFacilityAssignmentInput {
  listingId: string;
  permissions: readonly DbFacilityPermission[];
}

export interface OperatorStaffMemberRecord {
  membership: OperatorStaffMembershipRow;
  facilityAssignments: readonly OperatorStaffFacilityPermissionRow[];
}

export function normalizeAndValidateStaffPermissions(
  permissions: readonly DbFacilityPermission[]
): ServiceResult<DbFacilityPermission[]> {
  const unique = Array.from(new Set(permissions)).filter((perm) =>
    VALID_FACILITY_PERMISSIONS.has(perm)
  ) as DbFacilityPermission[];

  if (unique.length === 0) {
    return createValidationError(
      'Select at least one valid operational permission.'
    );
  }

  return okResult(unique);
}

export function validateStaffAssignmentScope(params: {
  allowedOrganizationListingIds: ReadonlySet<string>;
  assignments: readonly StaffFacilityAssignmentInput[];
  callerIsOwner: boolean;
  callerUserId: string;
  targetStaffUserId?: string | null;
}): ServiceResult<true> {
  if (!params.callerIsOwner) {
    return failResult(
      'PERMISSION_DENIED',
      'Only the operator business owner may manage staff memberships or permissions.',
      'supabase',
      'FORBIDDEN_STAFF_PRIVILEGE_ESCALATION'
    );
  }

  if (params.targetStaffUserId && params.targetStaffUserId === params.callerUserId) {
    return createValidationError(
      'Operator owner already holds full permissions and cannot be added as staff.'
    );
  }

  if (params.assignments.length === 0) {
    return createValidationError(
      'Assign staff access to at least one authorized facility.'
    );
  }

  for (const assignment of params.assignments) {
    if (!params.allowedOrganizationListingIds.has(assignment.listingId)) {
      return failResult(
        'PERMISSION_DENIED',
        'Cross-operator facility assignment is forbidden. Staff may only access facilities inside your business profile.',
        'supabase',
        'CROSS_OPERATOR_ASSIGNMENT_FORBIDDEN'
      );
    }
    const permCheck = normalizeAndValidateStaffPermissions(assignment.permissions);
    if (!permCheck.ok) {
      return permCheck as ServiceResult<true>;
    }
  }

  return okResult(true);
}

export async function listOperatorStaffMembers(
  businessProfileId: string
): Promise<ServiceResult<readonly OperatorStaffMemberRecord[]>> {
  if (!businessProfileId.trim()) {
    return createValidationError('Business profile ID is required.');
  }

  const resolved = resolveConfiguredClient<readonly OperatorStaffMemberRecord[]>();
  if (!resolved.ready) return resolved.failure;

  const { data: memberships, error: memberError } = await resolved.client
    .from('operator_staff_memberships')
    .select('*')
    .eq('business_profile_id', businessProfileId)
    .order('created_at', { ascending: false });

  if (memberError) {
    return mapSupabaseError(memberError, 'Failed to load operator staff list.');
  }

  const rows = memberships ?? [];
  if (rows.length === 0) {
    return okResult([]);
  }

  const membershipIds = rows.map((m) => m.id);
  const { data: permRows, error: permError } = await resolved.client
    .from('operator_staff_facility_permissions')
    .select('*')
    .in('membership_id', membershipIds);

  if (permError) {
    return mapSupabaseError(
      permError,
      'Failed to load staff facility permissions.'
    );
  }

  const permsByMembership = new Map<string, OperatorStaffFacilityPermissionRow[]>();
  for (const row of permRows ?? []) {
    const arr = permsByMembership.get(row.membership_id) ?? [];
    arr.push(row);
    permsByMembership.set(row.membership_id, arr);
  }

  return okResult(
    rows.map((membership) => ({
      membership,
      facilityAssignments: permsByMembership.get(membership.id) ?? [],
    }))
  );
}

export async function inviteOperatorStaffMember(params: {
  businessProfileId: string;
  ownerUserId: string;
  invitedEmail: string;
  staffName: string;
  roleLabel?: string;
  assignments: readonly StaffFacilityAssignmentInput[];
  allowedOrganizationListingIds: ReadonlySet<string>;
}): Promise<ServiceResult<OperatorStaffMemberRecord>> {
  const emailClean = params.invitedEmail.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailClean)) {
    return createValidationError('Enter a valid staff work email address.');
  }
  if (!params.staffName.trim()) {
    return createValidationError('Staff member full name is required.');
  }

  const scopeCheck = validateStaffAssignmentScope({
    allowedOrganizationListingIds: params.allowedOrganizationListingIds,
    assignments: params.assignments,
    callerIsOwner: true,
    callerUserId: params.ownerUserId,
  });
  if (!scopeCheck.ok) {
    return scopeCheck as ServiceResult<OperatorStaffMemberRecord>;
  }

  const resolved = resolveConfiguredClient<OperatorStaffMemberRecord>();
  if (!resolved.ready) return resolved.failure;

  const { data: membership, error: memberError } = await resolved.client
    .from('operator_staff_memberships')
    .insert({
      business_profile_id: params.businessProfileId,
      owner_user_id: params.ownerUserId,
      invited_email: emailClean,
      staff_name: params.staffName.trim(),
      role_label: params.roleLabel?.trim() || 'Facility Operations Staff',
      status: 'invited',
      created_by: params.ownerUserId,
    })
    .select('*')
    .single();

  if (memberError || !membership) {
    return mapSupabaseError(
      memberError ?? { message: 'Failed to create staff invitation.' },
      'Failed to invite staff member.'
    );
  }

  const insertPerms = params.assignments.map((a) => ({
    membership_id: membership.id,
    listing_id: a.listingId,
    permissions: Array.from(new Set(a.permissions)),
    granted_by: params.ownerUserId,
  }));

  const { data: permRows, error: permError } = await resolved.client
    .from('operator_staff_facility_permissions')
    .insert(insertPerms)
    .select('*');

  if (permError) {
    return mapSupabaseError(
      permError,
      'Staff invited, but facility permission assignment failed.'
    );
  }

  return okResult({
    membership,
    facilityAssignments: permRows ?? [],
  });
}

export async function replaceStaffFacilityPermissions(params: {
  membershipId: string;
  ownerUserId: string;
  assignments: readonly StaffFacilityAssignmentInput[];
  allowedOrganizationListingIds: ReadonlySet<string>;
}): Promise<ServiceResult<readonly OperatorStaffFacilityPermissionRow[]>> {
  const scopeCheck = validateStaffAssignmentScope({
    allowedOrganizationListingIds: params.allowedOrganizationListingIds,
    assignments: params.assignments,
    callerIsOwner: true,
    callerUserId: params.ownerUserId,
  });
  if (!scopeCheck.ok) {
    return scopeCheck as ServiceResult<readonly OperatorStaffFacilityPermissionRow[]>;
  }

  const resolved =
    resolveConfiguredClient<readonly OperatorStaffFacilityPermissionRow[]>();
  if (!resolved.ready) return resolved.failure;

  const { error: deleteError } = await resolved.client
    .from('operator_staff_facility_permissions')
    .delete()
    .eq('membership_id', params.membershipId);

  if (deleteError) {
    return mapSupabaseError(
      deleteError,
      'Failed to update existing facility assignments.'
    );
  }

  const { data, error } = await resolved.client
    .from('operator_staff_facility_permissions')
    .insert(
      params.assignments.map((a) => ({
        membership_id: params.membershipId,
        listing_id: a.listingId,
        permissions: Array.from(new Set(a.permissions)),
        granted_by: params.ownerUserId,
      }))
    )
    .select('*');

  if (error) {
    return mapSupabaseError(error, 'Failed to save facility permissions.');
  }

  return okResult(data ?? []);
}

export async function updateOperatorStaffStatus(
  membershipId: string,
  status: DbOperatorStaffStatus
): Promise<ServiceResult<OperatorStaffMembershipRow>> {
  if (!membershipId.trim()) {
    return createValidationError('Staff membership ID is required.');
  }

  const resolved = resolveConfiguredClient<OperatorStaffMembershipRow>();
  if (!resolved.ready) return resolved.failure;

  const { data, error } = await resolved.client
    .from('operator_staff_memberships')
    .update({
      status,
      revoked_at: status === 'revoked' ? new Date().toISOString() : null,
    })
    .eq('id', membershipId)
    .select('*')
    .single();

  if (error) {
    return mapSupabaseError(error, 'Failed to update staff membership status.');
  }

  return okResult(data);
}

export async function acceptStaffInvitation(
  membershipId: string
): Promise<ServiceResult<OperatorStaffMembershipRow>> {
  if (!membershipId.trim()) {
    return createValidationError('Invitation membership ID is required.');
  }

  const resolved = resolveConfiguredClient<OperatorStaffMembershipRow>();
  if (!resolved.ready) return resolved.failure;

  const { data, error } = await resolved.client.rpc('accept_staff_invitation', {
    p_membership_id: membershipId,
  });

  if (error || !data) {
    return mapSupabaseError(
      error ?? { message: 'Unable to accept invitation.' },
      'Unable to accept staff invitation.'
    );
  }

  return okResult(data);
}
