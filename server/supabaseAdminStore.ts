import type { SupabaseClient } from '@supabase/supabase-js';
import type { AdminPermissionAssignment } from '../src/constants/permissions.ts';
import type { AdminAccountDbRecord, AdminIamStore } from './adminIamCore.ts';

function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function createSupabaseAdminIamStore(
  supabaseAdmin: SupabaseClient
): AdminIamStore {
  return {
    async getAuthUserByToken(accessToken: string) {
      const { data, error } = await supabaseAdmin.auth.getUser(accessToken);
      if (error || !data.user) return null;
      return {
        id: data.user.id,
        email: data.user.email,
        app_metadata: (data.user.app_metadata ?? {}) as Record<string, unknown>,
      };
    },

    async findAuthUserByEmail(email: string) {
      const targetEmail = normalizeEmail(email);

      const { data: profileMatch } = await supabaseAdmin
        .from('profiles')
        .select('id')
        .ilike('email', targetEmail)
        .limit(1)
        .maybeSingle();

      if (profileMatch?.id) {
        const { data: userRes } = await supabaseAdmin.auth.admin.getUserById(
          profileMatch.id
        );
        if (userRes.user) {
          return {
            id: userRes.user.id,
            email: userRes.user.email,
            app_metadata: (userRes.user.app_metadata ?? {}) as Record<
              string,
              unknown
            >,
          };
        }
      }

      const { data: pageData } = await supabaseAdmin.auth.admin.listUsers({
        page: 1,
        perPage: 200,
      });
      const found = pageData?.users?.find(
        (u) => u.email && normalizeEmail(u.email) === targetEmail
      );
      if (!found) return null;
      return {
        id: found.id,
        email: found.email,
        app_metadata: (found.app_metadata ?? {}) as Record<string, unknown>,
      };
    },

    async createInternalAdminAuthUser({
      email,
      fullName,
      tier,
      status,
      deliveryMode,
    }) {
      const targetEmail = normalizeEmail(email);
      const appMetadata = {
        spotza_identity_type: 'internal_admin',
        admin_tier: tier,
        admin_status: status,
        session_version: 1,
      };

      if (deliveryMode === 'invite_email') {
        const { data, error } =
          await supabaseAdmin.auth.admin.inviteUserByEmail(targetEmail, {
            data: { full_name: fullName },
          });
        if (error || !data.user) {
          throw new Error(
            error?.message ?? 'Failed to invite internal admin Auth user.'
          );
        }
        await supabaseAdmin.auth.admin.updateUserById(data.user.id, {
          app_metadata: appMetadata,
          user_metadata: { full_name: fullName },
        });
        return { id: data.user.id, email: data.user.email ?? targetEmail };
      }

      const { data, error } = await supabaseAdmin.auth.admin.createUser({
        email: targetEmail,
        email_confirm: true,
        user_metadata: { full_name: fullName },
        app_metadata: appMetadata,
      });
      if (error || !data.user) {
        throw new Error(
          error?.message ?? 'Failed to provision internal admin Auth user.'
        );
      }
      return { id: data.user.id, email: data.user.email ?? targetEmail };
    },

    async updateAuthUserAdminMetadata(userId, metadata) {
      const { error } = await supabaseAdmin.auth.admin.updateUserById(userId, {
        app_metadata: metadata,
      });
      if (error) {
        throw new Error(
          error.message ?? 'Failed to synchronize admin app_metadata.'
        );
      }
    },

    async revokeAuthUserSessions(userId) {
      const { error } = await supabaseAdmin.auth.admin.signOut(
        userId,
        'global'
      );
      if (error) {
        // Non-fatal fallback if session already expired; session_version still blocks stale sessions.
        console.warn('[SPOTZA IAM] Global auth signOut warning:', error.message);
      }
    },

    async hasExternalIdentityFootprint(email, userId) {
      const targetEmail = normalizeEmail(email);

      const { data: staffByEmail } = await supabaseAdmin
        .from('operator_staff_memberships')
        .select('id')
        .ilike('invited_email', targetEmail)
        .limit(1);
      if (staffByEmail && staffByEmail.length > 0) {
        return { conflict: true, reason: 'operator_staff_membership email match' };
      }

      const { data: profileByEmail } = await supabaseAdmin
        .from('profiles')
        .select('id')
        .ilike('email', targetEmail)
        .limit(1)
        .maybeSingle();

      const candidateIds = new Set<string>();
      if (userId) candidateIds.add(userId);
      if (profileByEmail?.id) candidateIds.add(profileByEmail.id);

      for (const uid of candidateIds) {
        const [rolesRes, staffRes, vehiclesRes, bizRes, propRes, bookingsRes, payoutRes] =
          await Promise.all([
            supabaseAdmin
              .from('user_roles')
              .select('role')
              .eq('user_id', uid)
              .neq('role', 'admin')
              .limit(1),
            supabaseAdmin
              .from('operator_staff_memberships')
              .select('id')
              .eq('staff_user_id', uid)
              .limit(1),
            supabaseAdmin
              .from('vehicles')
              .select('id')
              .eq('user_id', uid)
              .limit(1),
            supabaseAdmin
              .from('business_profiles')
              .select('id')
              .eq('owner_user_id', uid)
              .limit(1),
            supabaseAdmin
              .from('parking_properties')
              .select('id')
              .eq('owner_user_id', uid)
              .limit(1),
            supabaseAdmin
              .from('bookings')
              .select('id')
              .eq('driver_user_id', uid)
              .limit(1),
            supabaseAdmin
              .from('payout_accounts')
              .select('id')
              .eq('user_id', uid)
              .limit(1),
          ]);

        if (rolesRes.data && rolesRes.data.length > 0) {
          return {
            conflict: true,
            reason: `external role "${rolesRes.data[0].role}" assigned`,
          };
        }
        if (staffRes.data && staffRes.data.length > 0) {
          return { conflict: true, reason: 'external operator staff record' };
        }
        if (vehiclesRes.data && vehiclesRes.data.length > 0) {
          return { conflict: true, reason: 'driver vehicles record' };
        }
        if (bizRes.data && bizRes.data.length > 0) {
          return { conflict: true, reason: 'business partner profile' };
        }
        if (propRes.data && propRes.data.length > 0) {
          return { conflict: true, reason: 'owner parking property' };
        }
        if (bookingsRes.data && bookingsRes.data.length > 0) {
          return { conflict: true, reason: 'driver booking history' };
        }
        if (payoutRes.data && payoutRes.data.length > 0) {
          return { conflict: true, reason: 'owner payout account' };
        }
      }

      return { conflict: false, reason: null };
    },

    async getAdminByUserId(userId) {
      const { data, error } = await supabaseAdmin
        .from('admin_accounts')
        .select('*')
        .eq('user_id', userId)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return (data as AdminAccountDbRecord | null) ?? null;
    },

    async getAdminById(id) {
      const { data, error } = await supabaseAdmin
        .from('admin_accounts')
        .select('*')
        .eq('id', id)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return (data as AdminAccountDbRecord | null) ?? null;
    },

    async getAdminByEmail(email) {
      const { data, error } = await supabaseAdmin
        .from('admin_accounts')
        .select('*')
        .ilike('admin_email', normalizeEmail(email))
        .maybeSingle();
      if (error) throw new Error(error.message);
      return (data as AdminAccountDbRecord | null) ?? null;
    },

    async getPrincipalAdmin() {
      const { data, error } = await supabaseAdmin
        .from('admin_accounts')
        .select('*')
        .eq('tier', 'principal_admin')
        .maybeSingle();
      if (error) throw new Error(error.message);
      return (data as AdminAccountDbRecord | null) ?? null;
    },

    async getBootstrapState() {
      const { data, error } = await supabaseAdmin
        .from('admin_bootstrap_state')
        .select('*')
        .eq('id', 1)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return (data as {
        is_completed: boolean;
        principal_admin_account_id: string | null;
        principal_admin_user_id: string | null;
        completed_at: string | null;
        bootstrap_method: string | null;
      } | null) ?? null;
    },

    async markBootstrapCompleted({
      principalAdminAccountId,
      principalAdminUserId,
      bootstrapMethod,
    }) {
      const { error } = await supabaseAdmin
        .from('admin_bootstrap_state')
        .upsert(
          {
            id: 1,
            is_completed: true,
            principal_admin_account_id: principalAdminAccountId,
            principal_admin_user_id: principalAdminUserId,
            completed_at: new Date().toISOString(),
            bootstrap_method: bootstrapMethod,
          },
          { onConflict: 'id' }
        );
      if (error) throw new Error(error.message);
    },

    async listAdminAccounts() {
      const { data, error } = await supabaseAdmin
        .from('admin_accounts')
        .select('*')
        .order('created_at', { ascending: true });
      if (error) throw new Error(error.message);
      return (data ?? []) as AdminAccountDbRecord[];
    },

    async listAllPermissionAssignments() {
      const { data, error } = await supabaseAdmin
        .from('admin_permission_assignments')
        .select('*')
        .order('module_key', { ascending: true });
      if (error) throw new Error(error.message);
      return (data ?? []) as Array<
        AdminPermissionAssignment & {
          id: string;
          admin_account_id: string;
          granted_by: string | null;
          created_at: string;
          updated_at: string;
        }
      >;
    },

    async listPermissionAssignmentsByAdminId(adminAccountId) {
      const { data, error } = await supabaseAdmin
        .from('admin_permission_assignments')
        .select('*')
        .eq('admin_account_id', adminAccountId)
        .eq('is_active', true);
      if (error) throw new Error(error.message);
      return (data ?? []) as Array<
        AdminPermissionAssignment & {
          id: string;
          admin_account_id: string;
          granted_by: string | null;
        }
      >;
    },

    async insertAdminAccount(payload) {
      const { data, error } = await supabaseAdmin
        .from('admin_accounts')
        .insert(payload)
        .select('*')
        .single();
      if (error || !data) {
        throw new Error(error?.message ?? 'Failed to create admin account.');
      }
      return data as AdminAccountDbRecord;
    },

    async ensureAdminUserRole(userId) {
      const { error } = await supabaseAdmin
        .from('user_roles')
        .upsert(
          { user_id: userId, role: 'admin' },
          { onConflict: 'user_id,role' }
        );
      if (error) throw new Error(error.message);
    },

    async replaceAdminPermissionAssignments({
      adminAccountId,
      grantedByAdminId,
      assignments,
    }) {
      const { error: deleteError } = await supabaseAdmin
        .from('admin_permission_assignments')
        .delete()
        .eq('admin_account_id', adminAccountId);
      if (deleteError) throw new Error(deleteError.message);

      if (assignments.length === 0) return;

      const rows = assignments.map((item) => ({
        admin_account_id: adminAccountId,
        module_key: item.module_key,
        allowed_actions: item.allowed_actions,
        scope_type: item.scope_type,
        scope_values: item.scope_values,
        can_delegate: item.can_delegate,
        delegatable_actions: item.delegatable_actions,
        granted_by: grantedByAdminId,
        is_active: item.is_active,
      }));

      const { error: insertError } = await supabaseAdmin
        .from('admin_permission_assignments')
        .insert(rows);
      if (insertError) throw new Error(insertError.message);
    },

    async updateAdminAccountFields(adminAccountId, patch) {
      const { data, error } = await supabaseAdmin
        .from('admin_accounts')
        .update(patch)
        .eq('id', adminAccountId)
        .select('*')
        .single();
      if (error || !data) {
        throw new Error(error?.message ?? 'Failed to update admin account.');
      }
      return data as AdminAccountDbRecord;
    },

    async insertAuditLog(entry) {
      const { error } = await supabaseAdmin.from('admin_audit_logs').insert({
        actor_admin_id: entry.actor_admin_id,
        actor_user_id: entry.actor_user_id,
        actor_email: entry.actor_email,
        actor_tier: entry.actor_tier,
        action_type: entry.action_type,
        target_admin_id: entry.target_admin_id ?? null,
        target_user_id: entry.target_user_id ?? null,
        target_email: entry.target_email ?? null,
        before_state: entry.before_state ?? null,
        after_state: entry.after_state ?? null,
        reason: entry.reason ?? null,
        request_context: entry.request_context ?? {},
      });
      if (error) {
        console.error('[SPOTZA IAM] Failed to write audit log:', error.message);
      }
    },

    async listAuditLogs(filters) {
      let query = supabaseAdmin
        .from('admin_audit_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(Math.min(Math.max(filters?.limit ?? 100, 1), 250));

      if (filters?.actionType && filters.actionType !== 'all') {
        query = query.eq('action_type', filters.actionType);
      }

      const { data, error } = await query;
      if (error) throw new Error(error.message);
      return (data ?? []) as Array<Record<string, unknown>>;
    },

    async insertAuthEventLog(event) {
      const { error } = await supabaseAdmin.from('auth_event_logs').insert(event);
      if (error) {
        console.warn('[SPOTZA Auth Event] Failed to record auth event:', error.message);
      }
    },
  };
}
