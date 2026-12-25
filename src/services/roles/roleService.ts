import type {
  DbUserRole,
  UserRoleInsert,
  UserRoleRow,
} from '@/src/types/database';
import {
  createValidationError,
  failResult,
  mapSupabaseError,
  okResult,
  resolveConfiguredClient,
  type ServiceResult,
} from '../supabase/serviceUtils';

/**
 * Only baseline driver accounts may be self-assigned without administrative review.
 * Individual owner and business partner roles require approval via `role_approval_requests`.
 */
export const SELF_ASSIGNABLE_ROLES: readonly DbUserRole[] = ['driver'];

export const APPROVAL_REQUIRED_ROLES: readonly Exclude<DbUserRole, 'driver' | 'admin'>[] = [
  'individual_owner',
  'business_partner',
];

export interface RoleApprovalRequestRecord {
  id: string;
  user_id: string;
  requested_role: 'individual_owner' | 'business_partner';
  status: 'pending_review' | 'approved' | 'rejected' | 'revoked';
  organization_name: string | null;
  justification: string | null;
  created_at: string;
}

export async function getRolesByUserId(
  userId: string
): Promise<ServiceResult<readonly UserRoleRow[]>> {
  if (!userId.trim()) {
    return createValidationError('User ID is required to fetch roles.');
  }

  const resolved = resolveConfiguredClient<readonly UserRoleRow[]>();
  if (!resolved.ready) return resolved.failure;

  const { data, error } = await resolved.client
    .from('user_roles')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: true });

  if (error) {
    return mapSupabaseError(error, 'Failed to load user roles.');
  }

  return okResult(data ?? []);
}

/**
 * Assigns a role to a user profile.
 * Strictly blocks self-assignment of admin, individual_owner, and business_partner roles.
 */
export async function assignUserRole(
  payload: UserRoleInsert
): Promise<ServiceResult<UserRoleRow>> {
  if (!payload.user_id.trim()) {
    return createValidationError('User ID is required.');
  }
  if (!SELF_ASSIGNABLE_ROLES.includes(payload.role)) {
    return failResult(
      'PERMISSION_DENIED',
      'Only the driver role can be self-assigned. Individual owner and business partner roles require approval.',
      'supabase',
      'ROLE_APPROVAL_REQUIRED'
    );
  }

  const resolved = resolveConfiguredClient<UserRoleRow>();
  if (!resolved.ready) return resolved.failure;

  const { data, error } = await resolved.client
    .from('user_roles')
    .insert({
      user_id: payload.user_id,
      role: payload.role,
    })
    .select('*')
    .single();

  if (error) {
    return mapSupabaseError(error, 'Failed to assign user role.');
  }

  return okResult(data);
}

/**
 * Submits an approval request for individual_owner or business_partner activation.
 */
export async function submitRoleApprovalRequest(params: {
  userId: string;
  requestedRole: 'individual_owner' | 'business_partner';
  organizationName?: string;
  justification?: string;
}): Promise<ServiceResult<RoleApprovalRequestRecord>> {
  if (!params.userId.trim()) {
    return createValidationError('User ID is required.');
  }
  if (!APPROVAL_REQUIRED_ROLES.includes(params.requestedRole)) {
    return failResult(
      'PERMISSION_DENIED',
      'Only individual_owner and business_partner roles may be requested through approval.',
      'supabase'
    );
  }

  const resolved = resolveConfiguredClient<RoleApprovalRequestRecord>();
  if (!resolved.ready) return resolved.failure;

  const { data, error } = await (resolved.client as never as {
    from: (t: string) => {
      insert: (v: Record<string, unknown>) => {
        select: (c: string) => { single: () => Promise<{ data: RoleApprovalRequestRecord | null; error: { message: string } | null }> };
      };
    };
  })
    .from('role_approval_requests')
    .insert({
      user_id: params.userId,
      requested_role: params.requestedRole,
      status: 'pending_review',
      organization_name: params.organizationName?.trim() || null,
      justification: params.justification?.trim() || null,
    })
    .select('id, user_id, requested_role, status, organization_name, justification, created_at')
    .single();

  if (error || !data) {
    return failResult('UNKNOWN_ERROR', error?.message || 'Failed to submit role approval request.', 'supabase');
  }

  return okResult(data);
}

export async function removeUserRole(
  userId: string,
  role: Exclude<DbUserRole, 'admin'>
): Promise<ServiceResult<null>> {
  if (!userId.trim()) {
    return createValidationError('User ID is required.');
  }

  const resolved = resolveConfiguredClient<null>();
  if (!resolved.ready) return resolved.failure;

  const { error } = await resolved.client
    .from('user_roles')
    .delete()
    .eq('user_id', userId)
    .eq('role', role);

  if (error) {
    return mapSupabaseError(error, 'Failed to remove user role.');
  }

  return okResult(null);
}
