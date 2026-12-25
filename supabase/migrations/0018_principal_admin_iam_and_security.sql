-- =============================================================================
-- SPOTZA — Migration 0018: Principal Admin IAM, Strict Identity Isolation,
-- 4D Authorization, Immutable Audit Trail, and 0016 Permissive RLS Remediation
-- Run AFTER 0017_owner_operator_workflows_and_rls.sql.
--
-- Scope (Chunk 2B):
-- 1. Create `admin_accounts`, `admin_permission_assignments`,
--    `admin_bootstrap_state`, and append-only `admin_audit_logs`.
-- 2. Enforce single Principal Admin uniqueness & founder immutability guards.
-- 3. Enforce strict separation between internal Admin identities and external
--    Driver / Individual Owner / Business Partner / Operator Staff identities
--    across `handle_new_auth_user()`, `user_roles`, `admin_accounts`, and
--    `operator_staff_memberships`.
-- 4. Upgrade `public.is_admin()` to verify active status and add granular
--    4D helpers (`has_admin_permission`, `can_delegate_admin_permission`,
--    `is_principal_admin`, `get_admin_tier`, `get_my_admin_iam_context`).
-- 5. Add server-validated IAM RPCs (`set_admin_account_status`,
--    `update_admin_permissions_and_delegation`, `record_admin_audit_log`).
-- 6. Remediate wide-open `USING (true)` policies introduced in 0016 when present.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Tier Rank Utility (IMMUTABLE, safe search_path)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_tier_rank(target_tier TEXT)
RETURNS INTEGER
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog, public
AS $$
  SELECT CASE target_tier
    WHEN 'principal_admin' THEN 5
    WHEN 'c_suite_master_admin' THEN 4
    WHEN 'head_admin' THEN 3
    WHEN 'admin' THEN 2
    WHEN 'operational_staff' THEN 1
    ELSE 0
  END;
$$;

-- -----------------------------------------------------------------------------
-- 2. Internal Admin Accounts Table (Strict Separate Security Boundary)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admin_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  admin_email TEXT NOT NULL,
  full_name TEXT NOT NULL DEFAULT '',
  tier TEXT NOT NULL
    CHECK (tier IN ('principal_admin', 'c_suite_master_admin', 'head_admin', 'admin', 'operational_staff')),
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('invited', 'active', 'suspended', 'revoked')),
  is_bootstrap_founder BOOLEAN NOT NULL DEFAULT FALSE,
  department TEXT,
  notes TEXT,
  session_version INTEGER NOT NULL DEFAULT 1 CHECK (session_version >= 1),
  can_delegate BOOLEAN NOT NULL DEFAULT FALSE,
  max_delegable_tier TEXT
    CHECK (
      max_delegable_tier IS NULL
      OR max_delegable_tier IN ('c_suite_master_admin', 'head_admin', 'admin', 'operational_staff')
    ),
  delegation_scope_limit JSONB NOT NULL DEFAULT '{}'::jsonb,
  invited_by UUID REFERENCES public.admin_accounts(id) ON DELETE SET NULL,
  created_by UUID REFERENCES public.admin_accounts(id) ON DELETE SET NULL,
  approved_by UUID REFERENCES public.admin_accounts(id) ON DELETE SET NULL,
  suspended_by UUID REFERENCES public.admin_accounts(id) ON DELETE SET NULL,
  suspended_at TIMESTAMPTZ,
  suspension_reason TEXT,
  revoked_by UUID REFERENCES public.admin_accounts(id) ON DELETE SET NULL,
  revoked_at TIMESTAMPTZ,
  revocation_reason TEXT,
  last_activated_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_admin_accounts_email_nonempty CHECK (LENGTH(TRIM(admin_email)) > 0),
  CONSTRAINT chk_principal_cannot_be_suspended_or_revoked CHECK (
    tier <> 'principal_admin' OR status = 'active'
  ),
  CONSTRAINT chk_delegation_tier_ceiling CHECK (
    max_delegable_tier IS NULL
    OR public.admin_tier_rank(max_delegable_tier) < public.admin_tier_rank(tier)
  )
);

-- Normalized unique email & single-Principal-Admin uniqueness
CREATE UNIQUE INDEX IF NOT EXISTS idx_admin_accounts_email_unique
  ON public.admin_accounts (LOWER(TRIM(admin_email)));

CREATE UNIQUE INDEX IF NOT EXISTS uq_single_principal_admin
  ON public.admin_accounts (tier)
  WHERE tier = 'principal_admin';

CREATE INDEX IF NOT EXISTS idx_admin_accounts_tier_status
  ON public.admin_accounts (tier, status);

DROP TRIGGER IF EXISTS trg_admin_accounts_updated_at ON public.admin_accounts;
CREATE TRIGGER trg_admin_accounts_updated_at
  BEFORE UPDATE ON public.admin_accounts
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 3. 4D Permission Assignments Table (Module x Action x Scope x Delegation)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admin_permission_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_account_id UUID NOT NULL REFERENCES public.admin_accounts(id) ON DELETE CASCADE,
  module_key TEXT NOT NULL
    CHECK (module_key IN (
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
      'storage'
    )),
  allowed_actions TEXT[] NOT NULL DEFAULT ARRAY['view']::TEXT[],
  scope_type TEXT NOT NULL DEFAULT 'all_facilities'
    CHECK (scope_type IN ('global', 'all_facilities', 'region', 'city', 'business_partner', 'facility')),
  scope_values TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  can_delegate BOOLEAN NOT NULL DEFAULT FALSE,
  delegatable_actions TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  granted_by UUID REFERENCES public.admin_accounts(id) ON DELETE SET NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_admin_module_assignment UNIQUE (admin_account_id, module_key),
  CONSTRAINT chk_admin_allowed_actions_valid CHECK (
    array_length(allowed_actions, 1) >= 1
    AND allowed_actions <@ ARRAY['view', 'create', 'edit', 'approve', 'reject', 'suspend', 'export', 'configure', 'delegate']::TEXT[]
  ),
  CONSTRAINT chk_admin_delegatable_actions_valid CHECK (
    delegatable_actions <@ ARRAY['view', 'create', 'edit', 'approve', 'reject', 'suspend', 'export', 'configure']::TEXT[]
    AND delegatable_actions <@ allowed_actions
  ),
  CONSTRAINT chk_admin_scope_values_coherent CHECK (
    scope_type IN ('global', 'all_facilities')
    OR array_length(scope_values, 1) >= 1
  )
);

CREATE INDEX IF NOT EXISTS idx_admin_perm_assignments_account
  ON public.admin_permission_assignments (admin_account_id, is_active);

DROP TRIGGER IF EXISTS trg_admin_perm_assignments_updated_at ON public.admin_permission_assignments;
CREATE TRIGGER trg_admin_perm_assignments_updated_at
  BEFORE UPDATE ON public.admin_permission_assignments
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 4. Single-Use Idempotent Principal Admin Bootstrap Lock
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admin_bootstrap_state (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  is_completed BOOLEAN NOT NULL DEFAULT FALSE,
  principal_admin_account_id UUID REFERENCES public.admin_accounts(id) ON DELETE RESTRICT,
  principal_admin_user_id UUID REFERENCES auth.users(id) ON DELETE RESTRICT,
  completed_at TIMESTAMPTZ,
  bootstrap_method TEXT CHECK (bootstrap_method IN ('server_bootstrap', 'cli_seed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- -----------------------------------------------------------------------------
-- 5. Immutable Admin Audit Log Table
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_admin_id UUID REFERENCES public.admin_accounts(id) ON DELETE RESTRICT,
  actor_user_id UUID REFERENCES auth.users(id) ON DELETE RESTRICT,
  actor_email TEXT,
  actor_tier TEXT,
  action_type TEXT NOT NULL
    CHECK (action_type IN (
      'principal_bootstrap',
      'admin_invited',
      'admin_provisioned',
      'admin_activated',
      'admin_role_changed',
      'permissions_updated',
      'delegation_updated',
      'admin_suspended',
      'admin_reactivated',
      'admin_revoked',
      'session_invalidated',
      'login_verified',
      'unauthorized_attempt'
    )),
  target_admin_id UUID REFERENCES public.admin_accounts(id) ON DELETE RESTRICT,
  target_user_id UUID,
  target_email TEXT,
  before_state JSONB,
  after_state JSONB,
  reason TEXT,
  request_context JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_created_at
  ON public.admin_audit_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_action_target
  ON public.admin_audit_logs (action_type, target_admin_id, created_at DESC);

-- Enforce strict append-only immutability at database engine level
CREATE OR REPLACE FUNCTION public.prevent_admin_audit_log_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  RAISE EXCEPTION 'IMMUTABLE_AUDIT_LOG: admin_audit_logs is append-only and cannot be updated or deleted.';
END;
$$;

DROP TRIGGER IF EXISTS trg_admin_audit_logs_immutable ON public.admin_audit_logs;
CREATE TRIGGER trg_admin_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON public.admin_audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_admin_audit_log_mutation();

-- -----------------------------------------------------------------------------
-- 6. Strict Internal Admin vs External User Identity Separation Triggers
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  derived_full_name TEXT;
  derived_status TEXT;
  is_internal_admin BOOLEAN;
BEGIN
  derived_full_name := COALESCE(
    NULLIF(TRIM(NEW.raw_user_meta_data ->> 'full_name'), ''),
    ''
  );

  IF NEW.email_confirmed_at IS NOT NULL OR NEW.phone_confirmed_at IS NOT NULL THEN
    derived_status := 'active';
  ELSE
    derived_status := 'pending_verification';
  END IF;

  is_internal_admin := (
    COALESCE(NEW.raw_app_meta_data ->> 'spotza_identity_type', '') = 'internal_admin'
    OR EXISTS (
      SELECT 1 FROM public.admin_accounts aa WHERE aa.user_id = NEW.id
    )
  );

  INSERT INTO public.profiles (
    id,
    full_name,
    email,
    phone,
    account_status
  )
  VALUES (
    NEW.id,
    derived_full_name,
    NEW.email,
    NEW.phone,
    derived_status
  )
  ON CONFLICT (id) DO UPDATE
  SET
    full_name = CASE
      WHEN LENGTH(TRIM(public.profiles.full_name)) = 0 THEN EXCLUDED.full_name
      ELSE public.profiles.full_name
    END,
    email = COALESCE(EXCLUDED.email, public.profiles.email),
    phone = COALESCE(EXCLUDED.phone, public.profiles.phone),
    account_status = CASE
      WHEN public.profiles.account_status = 'suspended' THEN 'suspended'
      WHEN public.profiles.account_status = 'deactivated' THEN 'deactivated'
      WHEN EXCLUDED.account_status = 'active' THEN 'active'
      ELSE public.profiles.account_status
    END;

  -- External registrations receive the baseline 'driver' role.
  -- Internal Admin identities NEVER automatically receive 'driver'.
  IF NOT is_internal_admin THEN
    INSERT INTO public.user_roles (user_id, role)
    VALUES (NEW.id, 'driver')
    ON CONFLICT (user_id, role) DO NOTHING;
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.enforce_user_role_identity_boundary()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_internal_ctx TEXT;
BEGIN
  v_internal_ctx := COALESCE(current_setting('app.spotza_iam_internal', true), '');

  IF NEW.role = 'admin' THEN
    IF auth.uid() IS NOT NULL AND auth.role() <> 'service_role' AND v_internal_ctx <> 'on' THEN
      RAISE EXCEPTION 'ADMIN_ROLE_CLIENT_FORBIDDEN: Admin roles can only be provisioned by trusted backend IAM workflows.';
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.user_roles ur
      WHERE ur.user_id = NEW.user_id AND ur.role <> 'admin'
    )
    OR EXISTS (
      SELECT 1 FROM public.operator_staff_memberships osm WHERE osm.staff_user_id = NEW.user_id
    )
    OR EXISTS (
      SELECT 1 FROM public.vehicles v WHERE v.user_id = NEW.user_id
    )
    OR EXISTS (
      SELECT 1 FROM public.business_profiles bp WHERE bp.owner_user_id = NEW.user_id
    )
    OR EXISTS (
      SELECT 1 FROM public.parking_properties pp WHERE pp.owner_user_id = NEW.user_id
    )
    OR EXISTS (
      SELECT 1 FROM public.bookings b WHERE b.driver_user_id = NEW.user_id
    ) THEN
      RAISE EXCEPTION 'IDENTITY_BOUNDARY_VIOLATION: External user account cannot be converted into or share an Admin identity.';
    END IF;
  ELSE
    IF EXISTS (
      SELECT 1 FROM public.admin_accounts aa WHERE aa.user_id = NEW.user_id
    )
    OR EXISTS (
      SELECT 1 FROM public.user_roles ur WHERE ur.user_id = NEW.user_id AND ur.role = 'admin'
    ) THEN
      RAISE EXCEPTION 'IDENTITY_BOUNDARY_VIOLATION: Internal Admin identity cannot hold external Driver, Owner, or Partner roles.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_user_roles_identity_boundary ON public.user_roles;
CREATE TRIGGER trg_user_roles_identity_boundary
  BEFORE INSERT OR UPDATE ON public.user_roles
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_user_role_identity_boundary();

CREATE OR REPLACE FUNCTION public.enforce_admin_account_isolation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_norm_email TEXT;
  v_should_check_identity BOOLEAN := FALSE;
BEGIN
  v_norm_email := LOWER(TRIM(NEW.admin_email));
  NEW.admin_email := v_norm_email;

  IF TG_OP = 'INSERT' THEN
    v_should_check_identity := TRUE;
  ELSIF NEW.user_id IS DISTINCT FROM OLD.user_id OR v_norm_email IS DISTINCT FROM OLD.admin_email THEN
    v_should_check_identity := TRUE;
  END IF;

  IF v_should_check_identity THEN
    IF EXISTS (
      SELECT 1 FROM public.user_roles ur
      WHERE ur.user_id = NEW.user_id AND ur.role <> 'admin'
    )
    OR EXISTS (
      SELECT 1 FROM public.operator_staff_memberships osm
      WHERE osm.staff_user_id = NEW.user_id OR LOWER(TRIM(osm.invited_email)) = v_norm_email
    )
    OR EXISTS (
      SELECT 1 FROM public.vehicles v WHERE v.user_id = NEW.user_id
    )
    OR EXISTS (
      SELECT 1 FROM public.business_profiles bp WHERE bp.owner_user_id = NEW.user_id
    )
    OR EXISTS (
      SELECT 1 FROM public.parking_properties pp WHERE pp.owner_user_id = NEW.user_id
    )
    OR EXISTS (
      SELECT 1 FROM public.parking_listings pl WHERE pl.owner_user_id = NEW.user_id
    )
    OR EXISTS (
      SELECT 1 FROM public.bookings b WHERE b.driver_user_id = NEW.user_id
    )
    OR EXISTS (
      SELECT 1 FROM public.payout_accounts pa WHERE pa.user_id = NEW.user_id
    )
    OR EXISTS (
      SELECT 1
      FROM public.profiles p
      JOIN public.user_roles ur ON ur.user_id = p.id
      WHERE LOWER(TRIM(COALESCE(p.email, ''))) = v_norm_email
        AND ur.role <> 'admin'
    ) THEN
      RAISE EXCEPTION 'IDENTITY_BOUNDARY_VIOLATION: Non-admin Driver, Owner, Business Partner, or Staff identity/email cannot be reused or converted for Admin provisioning.';
    END IF;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.tier = 'principal_admin' THEN
      IF NEW.tier IS DISTINCT FROM OLD.tier
         OR NEW.status IS DISTINCT FROM 'active'
         OR NEW.user_id IS DISTINCT FROM OLD.user_id
         OR NEW.is_bootstrap_founder IS DISTINCT FROM OLD.is_bootstrap_founder THEN
        RAISE EXCEPTION 'PRINCIPAL_ADMIN_PROTECTED: Principal Admin cannot be suspended, demoted, reassigned, or revoked.';
      END IF;
    END IF;

    IF NEW.status IN ('suspended', 'revoked') AND NEW.status IS DISTINCT FROM OLD.status THEN
      NEW.session_version := GREATEST(NEW.session_version, OLD.session_version + 1);
      IF NEW.status = 'suspended' AND NEW.suspended_at IS NULL THEN
        NEW.suspended_at := NOW();
      ELSIF NEW.status = 'revoked' AND NEW.revoked_at IS NULL THEN
        NEW.revoked_at := NOW();
      END IF;
    ELSIF NEW.status = 'active' AND OLD.status IN ('invited', 'suspended') THEN
      NEW.last_activated_at := NOW();
      IF OLD.status = 'suspended' THEN
        NEW.session_version := GREATEST(NEW.session_version, OLD.session_version + 1);
      END IF;
    END IF;

    IF NEW.tier IS DISTINCT FROM OLD.tier OR NEW.can_delegate IS DISTINCT FROM OLD.can_delegate THEN
      NEW.session_version := GREATEST(NEW.session_version, OLD.session_version + 1);
    END IF;
  ELSIF TG_OP = 'INSERT' AND NEW.status = 'active' AND NEW.last_activated_at IS NULL THEN
    NEW.last_activated_at := NOW();
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_admin_accounts_isolation ON public.admin_accounts;
CREATE TRIGGER trg_admin_accounts_isolation
  BEFORE INSERT OR UPDATE ON public.admin_accounts
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_admin_account_isolation();

CREATE OR REPLACE FUNCTION public.block_admin_from_operator_staff()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF (
    NEW.staff_user_id IS NOT NULL
    AND EXISTS (SELECT 1 FROM public.admin_accounts aa WHERE aa.user_id = NEW.staff_user_id)
  ) OR EXISTS (
    SELECT 1 FROM public.admin_accounts aa WHERE LOWER(TRIM(aa.admin_email)) = LOWER(TRIM(NEW.invited_email))
  ) THEN
    RAISE EXCEPTION 'IDENTITY_BOUNDARY_VIOLATION: Internal Admin accounts cannot be invited or attached as external Operator Staff.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_block_admin_from_operator_staff ON public.operator_staff_memberships;
CREATE TRIGGER trg_block_admin_from_operator_staff
  BEFORE INSERT OR UPDATE ON public.operator_staff_memberships
  FOR EACH ROW
  EXECUTE FUNCTION public.block_admin_from_operator_staff();

CREATE OR REPLACE FUNCTION public.enforce_admin_permission_assignment_rules()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_target public.admin_accounts;
BEGIN
  SELECT * INTO v_target
  FROM public.admin_accounts
  WHERE id = NEW.admin_account_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ADMIN_ACCOUNT_NOT_FOUND: Target admin account does not exist.';
  END IF;

  IF v_target.status = 'revoked' THEN
    RAISE EXCEPTION 'ADMIN_REVOKED: Cannot assign permissions to a revoked admin account.';
  END IF;

  IF NEW.module_key = 'iam' AND v_target.tier <> 'principal_admin' THEN
    RAISE EXCEPTION 'IAM_PRINCIPAL_ADMIN_ONLY: The IAM module cannot be delegated or granted to non-Principal Admin tiers.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_admin_perm_assignment_rules ON public.admin_permission_assignments;
CREATE TRIGGER trg_admin_perm_assignment_rules
  BEFORE INSERT OR UPDATE ON public.admin_permission_assignments
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_admin_permission_assignment_rules();

-- -----------------------------------------------------------------------------
-- 7. Active Admin & 4D Permission Evaluators (Replaces Flat 0002 is_admin)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT
    auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.admin_accounts aa
      JOIN public.profiles p ON p.id = aa.user_id
      JOIN public.user_roles ur ON ur.user_id = aa.user_id AND ur.role = 'admin'
      WHERE aa.user_id = auth.uid()
        AND aa.status = 'active'
        AND p.account_status NOT IN ('suspended', 'deactivated')
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.user_roles ur_ext
      WHERE ur_ext.user_id = auth.uid()
        AND ur_ext.role <> 'admin'
    );
$$;

CREATE OR REPLACE FUNCTION public.is_principal_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT
    public.is_admin()
    AND EXISTS (
      SELECT 1
      FROM public.admin_accounts aa
      WHERE aa.user_id = auth.uid()
        AND aa.tier = 'principal_admin'
        AND aa.status = 'active'
    );
$$;

CREATE OR REPLACE FUNCTION public.get_admin_tier()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT CASE
    WHEN public.is_admin() THEN (
      SELECT aa.tier
      FROM public.admin_accounts aa
      WHERE aa.user_id = auth.uid()
        AND aa.status = 'active'
      LIMIT 1
    )
    ELSE NULL
  END;
$$;

CREATE OR REPLACE FUNCTION public.has_admin_permission(
  p_module TEXT,
  p_action TEXT DEFAULT 'view',
  p_scope_value TEXT DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT
    public.is_admin()
    AND (
      public.is_principal_admin()
      OR (
        p_module <> 'iam'
        AND EXISTS (
          SELECT 1
          FROM public.admin_accounts aa
          JOIN public.admin_permission_assignments apa ON apa.admin_account_id = aa.id
          WHERE aa.user_id = auth.uid()
            AND aa.status = 'active'
            AND apa.is_active = TRUE
            AND apa.module_key = p_module
            AND p_action = ANY(apa.allowed_actions)
            AND (
              apa.scope_type IN ('global', 'all_facilities')
              OR p_scope_value IS NULL
              OR p_scope_value = ANY(apa.scope_values)
            )
        )
      )
    );
$$;

CREATE OR REPLACE FUNCTION public.can_delegate_admin_permission(
  p_target_tier TEXT,
  p_module TEXT,
  p_actions TEXT[]
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_actor public.admin_accounts;
  v_assignment public.admin_permission_assignments;
BEGIN
  IF NOT public.is_admin() THEN
    RETURN FALSE;
  END IF;

  IF p_target_tier = 'principal_admin' OR p_module = 'iam' THEN
    RETURN FALSE;
  END IF;

  SELECT * INTO v_actor
  FROM public.admin_accounts
  WHERE user_id = auth.uid()
    AND status = 'active'
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN FALSE;
  END IF;

  IF v_actor.tier = 'principal_admin' THEN
    RETURN public.admin_tier_rank(p_target_tier) BETWEEN 1 AND 4;
  END IF;

  IF v_actor.can_delegate IS NOT TRUE THEN
    RETURN FALSE;
  END IF;

  IF public.admin_tier_rank(p_target_tier) = 0
     OR public.admin_tier_rank(p_target_tier) >= public.admin_tier_rank(v_actor.tier) THEN
    RETURN FALSE;
  END IF;

  IF v_actor.max_delegable_tier IS NOT NULL
     AND public.admin_tier_rank(p_target_tier) > public.admin_tier_rank(v_actor.max_delegable_tier) THEN
    RETURN FALSE;
  END IF;

  SELECT * INTO v_assignment
  FROM public.admin_permission_assignments
  WHERE admin_account_id = v_actor.id
    AND module_key = p_module
    AND is_active = TRUE
    AND can_delegate = TRUE;

  IF NOT FOUND THEN
    RETURN FALSE;
  END IF;

  IF p_actions IS NULL OR array_length(p_actions, 1) IS NULL THEN
    RETURN TRUE;
  END IF;

  RETURN p_actions <@ v_assignment.delegatable_actions;
END;
$$;

-- Live caller verification & session integrity check RPC
CREATE OR REPLACE FUNCTION public.get_my_admin_iam_context()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_caller_uid UUID;
  v_admin public.admin_accounts;
  v_has_external_role BOOLEAN;
  v_assignments JSONB;
BEGIN
  v_caller_uid := auth.uid();
  IF v_caller_uid IS NULL THEN
    RETURN jsonb_build_object(
      'is_internal_admin', false,
      'is_active', false,
      'blocked_reason', 'UNAUTHENTICATED'
    );
  END IF;

  SELECT * INTO v_admin
  FROM public.admin_accounts
  WHERE user_id = v_caller_uid
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'is_internal_admin', false,
      'is_active', false,
      'blocked_reason', NULL
    );
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.user_roles ur
    WHERE ur.user_id = v_caller_uid AND ur.role <> 'admin'
  ) INTO v_has_external_role;

  IF v_has_external_role THEN
    RETURN jsonb_build_object(
      'is_internal_admin', true,
      'is_active', false,
      'status', 'revoked',
      'blocked_reason', 'IDENTITY_BOUNDARY_CONFLICT'
    );
  END IF;

  IF v_admin.status <> 'active' THEN
    RETURN jsonb_build_object(
      'is_internal_admin', true,
      'is_active', false,
      'account_id', v_admin.id,
      'tier', v_admin.tier,
      'status', v_admin.status,
      'session_version', v_admin.session_version,
      'blocked_reason', CASE
        WHEN v_admin.status = 'suspended' THEN 'ADMIN_ACCOUNT_SUSPENDED'
        WHEN v_admin.status = 'revoked' THEN 'ADMIN_ACCOUNT_REVOKED'
        ELSE 'ADMIN_ACCOUNT_PENDING_ACTIVATION'
      END
    );
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', apa.id,
        'module_key', apa.module_key,
        'allowed_actions', apa.allowed_actions,
        'scope_type', apa.scope_type,
        'scope_values', apa.scope_values,
        'can_delegate', apa.can_delegate,
        'delegatable_actions', apa.delegatable_actions,
        'is_active', apa.is_active
      )
      ORDER BY apa.module_key
    ),
    '[]'::jsonb
  )
  INTO v_assignments
  FROM public.admin_permission_assignments apa
  WHERE apa.admin_account_id = v_admin.id
    AND apa.is_active = TRUE;

  RETURN jsonb_build_object(
    'is_internal_admin', true,
    'is_active', true,
    'account', jsonb_build_object(
      'id', v_admin.id,
      'user_id', v_admin.user_id,
      'admin_email', v_admin.admin_email,
      'full_name', v_admin.full_name,
      'tier', v_admin.tier,
      'status', v_admin.status,
      'is_bootstrap_founder', v_admin.is_bootstrap_founder,
      'department', v_admin.department,
      'session_version', v_admin.session_version,
      'can_delegate', v_admin.can_delegate,
      'max_delegable_tier', v_admin.max_delegable_tier,
      'delegation_scope_limit', v_admin.delegation_scope_limit
    ),
    'assignments', v_assignments,
    'blocked_reason', NULL
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 8. Server-Validated Audit & Mutation RPCs
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_admin_audit_log(
  p_actor_admin_id UUID,
  p_actor_user_id UUID,
  p_actor_email TEXT,
  p_actor_tier TEXT,
  p_action_type TEXT,
  p_target_admin_id UUID DEFAULT NULL,
  p_target_user_id UUID DEFAULT NULL,
  p_target_email TEXT DEFAULT NULL,
  p_before_state JSONB DEFAULT NULL,
  p_after_state JSONB DEFAULT NULL,
  p_reason TEXT DEFAULT NULL,
  p_request_context JSONB DEFAULT '{}'::jsonb
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_log_id UUID;
BEGIN
  INSERT INTO public.admin_audit_logs (
    actor_admin_id,
    actor_user_id,
    actor_email,
    actor_tier,
    action_type,
    target_admin_id,
    target_user_id,
    target_email,
    before_state,
    after_state,
    reason,
    request_context
  )
  VALUES (
    p_actor_admin_id,
    p_actor_user_id,
    p_actor_email,
    p_actor_tier,
    p_action_type,
    p_target_admin_id,
    p_target_user_id,
    p_target_email,
    p_before_state,
    p_after_state,
    NULLIF(TRIM(COALESCE(p_reason, '')), ''),
    COALESCE(p_request_context, '{}'::jsonb)
  )
  RETURNING id INTO v_log_id;

  RETURN v_log_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_admin_account_status(
  p_target_admin_id UUID,
  p_new_status TEXT,
  p_reason TEXT
)
RETURNS public.admin_accounts
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_caller_uid UUID;
  v_actor public.admin_accounts;
  v_target public.admin_accounts;
  v_updated public.admin_accounts;
  v_action_type TEXT;
BEGIN
  v_caller_uid := auth.uid();
  IF v_caller_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Authentication is required.';
  END IF;

  IF p_new_status NOT IN ('active', 'suspended', 'revoked') THEN
    RAISE EXCEPTION 'INVALID_STATUS: Target status must be active, suspended, or revoked.';
  END IF;

  IF LENGTH(TRIM(COALESCE(p_reason, ''))) < 3 THEN
    RAISE EXCEPTION 'REASON_REQUIRED: A concise audit reason is required for admin status changes.';
  END IF;

  SELECT * INTO v_actor
  FROM public.admin_accounts
  WHERE user_id = v_caller_uid
    AND status = 'active'
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'FORBIDDEN: Active administrator record is required.';
  END IF;

  SELECT * INTO v_target
  FROM public.admin_accounts
  WHERE id = p_target_admin_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Target administrator account not found.';
  END IF;

  IF v_target.id = v_actor.id THEN
    RAISE EXCEPTION 'SELF_ACTION_FORBIDDEN: Administrators cannot suspend or revoke their own account.';
  END IF;

  IF v_target.tier = 'principal_admin' THEN
    RAISE EXCEPTION 'PRINCIPAL_ADMIN_PROTECTED: Principal Admin cannot be suspended or revoked.';
  END IF;

  IF v_actor.tier <> 'principal_admin' THEN
    IF p_new_status = 'revoked' THEN
      RAISE EXCEPTION 'FORBIDDEN_PRINCIPAL_ONLY: Permanent revocation requires Principal Admin authority.';
    END IF;
    IF NOT public.can_delegate_admin_permission(v_target.tier, 'users', ARRAY['suspend']) THEN
      RAISE EXCEPTION 'FORBIDDEN_DELEGATION_LIMIT: Insufficient delegation authority over target admin tier.';
    END IF;
  END IF;

  IF v_target.status = 'revoked' AND p_new_status = 'active' AND v_actor.tier <> 'principal_admin' THEN
    RAISE EXCEPTION 'FORBIDDEN_PRINCIPAL_ONLY: Only Principal Admin may reactivate a revoked admin account.';
  END IF;

  UPDATE public.admin_accounts
  SET
    status = p_new_status,
    suspended_by = CASE WHEN p_new_status = 'suspended' THEN v_actor.id ELSE suspended_by END,
    suspended_at = CASE WHEN p_new_status = 'suspended' THEN NOW() ELSE suspended_at END,
    suspension_reason = CASE WHEN p_new_status = 'suspended' THEN TRIM(p_reason) ELSE suspension_reason END,
    revoked_by = CASE WHEN p_new_status = 'revoked' THEN v_actor.id ELSE revoked_by END,
    revoked_at = CASE WHEN p_new_status = 'revoked' THEN NOW() ELSE revoked_at END,
    revocation_reason = CASE WHEN p_new_status = 'revoked' THEN TRIM(p_reason) ELSE revocation_reason END
  WHERE id = p_target_admin_id
  RETURNING * INTO v_updated;

  v_action_type := CASE
    WHEN p_new_status = 'suspended' THEN 'admin_suspended'
    WHEN p_new_status = 'revoked' THEN 'admin_revoked'
    ELSE 'admin_reactivated'
  END;

  PERFORM public.record_admin_audit_log(
    v_actor.id,
    v_caller_uid,
    v_actor.admin_email,
    v_actor.tier,
    v_action_type,
    v_target.id,
    v_target.user_id,
    v_target.admin_email,
    jsonb_build_object('status', v_target.status, 'session_version', v_target.session_version),
    jsonb_build_object('status', v_updated.status, 'session_version', v_updated.session_version),
    p_reason,
    '{"source": "rpc.set_admin_account_status"}'::jsonb
  );

  RETURN v_updated;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_admin_permissions_and_delegation(
  p_target_admin_id UUID,
  p_new_tier TEXT DEFAULT NULL,
  p_can_delegate BOOLEAN DEFAULT NULL,
  p_max_delegable_tier TEXT DEFAULT NULL,
  p_assignments JSONB DEFAULT NULL,
  p_reason TEXT DEFAULT 'Updated via IAM'
)
RETURNS public.admin_accounts
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_caller_uid UUID;
  v_actor public.admin_accounts;
  v_target public.admin_accounts;
  v_updated public.admin_accounts;
  v_effective_tier TEXT;
  v_item JSONB;
  v_module TEXT;
  v_actions TEXT[];
  v_scope_type TEXT;
  v_scope_values TEXT[];
  v_item_delegate BOOLEAN;
  v_item_delegatable_actions TEXT[];
BEGIN
  v_caller_uid := auth.uid();
  IF v_caller_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Authentication is required.';
  END IF;

  SELECT * INTO v_actor
  FROM public.admin_accounts
  WHERE user_id = v_caller_uid
    AND status = 'active'
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'FORBIDDEN: Active administrator record is required.';
  END IF;

  SELECT * INTO v_target
  FROM public.admin_accounts
  WHERE id = p_target_admin_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Target administrator account not found.';
  END IF;

  IF v_target.id = v_actor.id THEN
    RAISE EXCEPTION 'SELF_ESCALATION_FORBIDDEN: Administrators cannot modify their own tier or permissions.';
  END IF;

  IF v_target.tier = 'principal_admin' THEN
    RAISE EXCEPTION 'PRINCIPAL_ADMIN_PROTECTED: Principal Admin account cannot be modified through delegation endpoints.';
  END IF;

  v_effective_tier := COALESCE(NULLIF(TRIM(p_new_tier), ''), v_target.tier);
  IF v_effective_tier = 'principal_admin' OR public.admin_tier_rank(v_effective_tier) = 0 THEN
    RAISE EXCEPTION 'INVALID_TIER: Cannot assign principal_admin or unknown tier.';
  END IF;

  IF v_actor.tier <> 'principal_admin' THEN
    IF p_new_tier IS NOT NULL AND p_new_tier IS DISTINCT FROM v_target.tier THEN
      RAISE EXCEPTION 'FORBIDDEN_PRINCIPAL_ONLY: Changing administrative tiers requires Principal Admin authority.';
    END IF;
    IF p_can_delegate IS NOT NULL AND p_can_delegate IS DISTINCT FROM v_target.can_delegate THEN
      RAISE EXCEPTION 'FORBIDDEN_PRINCIPAL_ONLY: Granting or revoking delegation authority requires Principal Admin authority.';
    END IF;
  END IF;

  UPDATE public.admin_accounts
  SET
    tier = v_effective_tier,
    can_delegate = COALESCE(p_can_delegate, can_delegate),
    max_delegable_tier = CASE
      WHEN COALESCE(p_can_delegate, can_delegate) = FALSE THEN NULL
      WHEN p_max_delegable_tier IS NOT NULL THEN p_max_delegable_tier
      ELSE max_delegable_tier
    END
  WHERE id = p_target_admin_id
  RETURNING * INTO v_updated;

  IF p_assignments IS NOT NULL AND jsonb_typeof(p_assignments) = 'array' THEN
    FOR v_item IN SELECT value FROM jsonb_array_elements(p_assignments)
    LOOP
      v_module := v_item ->> 'module_key';
      v_actions := ARRAY(SELECT jsonb_array_elements_text(COALESCE(v_item -> 'allowed_actions', '["view"]'::jsonb)));
      v_scope_type := COALESCE(v_item ->> 'scope_type', 'all_facilities');
      v_scope_values := ARRAY(SELECT jsonb_array_elements_text(COALESCE(v_item -> 'scope_values', '[]'::jsonb)));
      v_item_delegate := COALESCE((v_item ->> 'can_delegate')::BOOLEAN, FALSE);
      v_item_delegatable_actions := ARRAY(SELECT jsonb_array_elements_text(COALESCE(v_item -> 'delegatable_actions', '[]'::jsonb)));

      IF NOT public.can_delegate_admin_permission(v_effective_tier, v_module, v_actions) THEN
        RAISE EXCEPTION 'DELEGATION_NOT_AUTHORIZED: Actor lacks permission to grant module % with actions % for tier %.', v_module, v_actions, v_effective_tier;
      END IF;

      IF v_actor.tier <> 'principal_admin' AND v_item_delegate THEN
        RAISE EXCEPTION 'NESTED_DELEGATION_RESTRICTED: Sub-admins cannot grant delegation rights.';
      END IF;

      INSERT INTO public.admin_permission_assignments (
        admin_account_id,
        module_key,
        allowed_actions,
        scope_type,
        scope_values,
        can_delegate,
        delegatable_actions,
        granted_by,
        is_active
      )
      VALUES (
        p_target_admin_id,
        v_module,
        v_actions,
        v_scope_type,
        v_scope_values,
        v_item_delegate AND v_updated.can_delegate,
        CASE WHEN v_item_delegate AND v_updated.can_delegate THEN v_item_delegatable_actions ELSE ARRAY[]::TEXT[] END,
        v_actor.id,
        COALESCE((v_item ->> 'is_active')::BOOLEAN, TRUE)
      )
      ON CONFLICT (admin_account_id, module_key) DO UPDATE
      SET
        allowed_actions = EXCLUDED.allowed_actions,
        scope_type = EXCLUDED.scope_type,
        scope_values = EXCLUDED.scope_values,
        can_delegate = EXCLUDED.can_delegate,
        delegatable_actions = EXCLUDED.delegatable_actions,
        granted_by = EXCLUDED.granted_by,
        is_active = EXCLUDED.is_active;
    END LOOP;
  END IF;

  PERFORM public.record_admin_audit_log(
    v_actor.id,
    v_caller_uid,
    v_actor.admin_email,
    v_actor.tier,
    'permissions_updated',
    v_target.id,
    v_target.user_id,
    v_target.admin_email,
    jsonb_build_object('tier', v_target.tier, 'can_delegate', v_target.can_delegate),
    jsonb_build_object('tier', v_updated.tier, 'can_delegate', v_updated.can_delegate, 'assignments', COALESCE(p_assignments, '[]'::jsonb)),
    p_reason,
    '{"source": "rpc.update_admin_permissions_and_delegation"}'::jsonb
  );

  RETURN v_updated;
END;
$$;

-- Tighten function execution grants
REVOKE ALL ON FUNCTION public.admin_tier_rank(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_tier_rank(TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.is_principal_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_principal_admin() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.get_admin_tier() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_admin_tier() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.has_admin_permission(TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.has_admin_permission(TEXT, TEXT, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.can_delegate_admin_permission(TEXT, TEXT, TEXT[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_delegate_admin_permission(TEXT, TEXT, TEXT[]) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.get_my_admin_iam_context() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_my_admin_iam_context() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.record_admin_audit_log(UUID, UUID, TEXT, TEXT, TEXT, UUID, UUID, TEXT, JSONB, JSONB, TEXT, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_admin_audit_log(UUID, UUID, TEXT, TEXT, TEXT, UUID, UUID, TEXT, JSONB, JSONB, TEXT, JSONB) TO service_role;

REVOKE ALL ON FUNCTION public.set_admin_account_status(UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_admin_account_status(UUID, TEXT, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.update_admin_permissions_and_delegation(UUID, TEXT, BOOLEAN, TEXT, JSONB, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_admin_permissions_and_delegation(UUID, TEXT, BOOLEAN, TEXT, JSONB, TEXT) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 9. Row Level Security on IAM & Bootstrap & Audit Tables
-- -----------------------------------------------------------------------------
ALTER TABLE public.admin_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_permission_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_bootstrap_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;

-- Restrict user_roles client inserts strictly to external roles (no admin insert via client)
DROP POLICY IF EXISTS "user_roles_insert_non_admin" ON public.user_roles;
CREATE POLICY "user_roles_insert_non_admin"
  ON public.user_roles FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND role IN ('driver', 'individual_owner', 'business_partner')
    AND NOT EXISTS (
      SELECT 1 FROM public.admin_accounts aa WHERE aa.user_id = auth.uid()
    )
  );

-- admin_accounts: active admin may read own record; Principal Admin reads all; mutations happen via backend service_role or RPC
DROP POLICY IF EXISTS "admin_accounts_select_self_or_principal" ON public.admin_accounts;
CREATE POLICY "admin_accounts_select_self_or_principal"
  ON public.admin_accounts FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    OR public.is_principal_admin()
    OR (
      public.is_admin()
      AND public.admin_tier_rank(tier) < public.admin_tier_rank(public.get_admin_tier())
    )
  );

-- admin_permission_assignments: active admin reads own; Principal Admin reads all
DROP POLICY IF EXISTS "admin_permission_assignments_select_authorized" ON public.admin_permission_assignments;
CREATE POLICY "admin_permission_assignments_select_authorized"
  ON public.admin_permission_assignments FOR SELECT
  TO authenticated
  USING (
    public.is_principal_admin()
    OR EXISTS (
      SELECT 1 FROM public.admin_accounts aa
      WHERE aa.id = admin_account_id
        AND (
          aa.user_id = auth.uid()
          OR (
            public.is_admin()
            AND public.admin_tier_rank(aa.tier) < public.admin_tier_rank(public.get_admin_tier())
          )
        )
    )
  );

-- admin_bootstrap_state: read-only status for active Principal Admin; zero client writes
DROP POLICY IF EXISTS "admin_bootstrap_state_select_principal" ON public.admin_bootstrap_state;
CREATE POLICY "admin_bootstrap_state_select_principal"
  ON public.admin_bootstrap_state FOR SELECT
  TO authenticated
  USING (public.is_principal_admin());

-- admin_audit_logs: Principal Admin (or explicit IAM-authorized active admin) read-only; no client INSERT/UPDATE/DELETE
DROP POLICY IF EXISTS "admin_audit_logs_select_principal_only" ON public.admin_audit_logs;
CREATE POLICY "admin_audit_logs_select_principal_only"
  ON public.admin_audit_logs FOR SELECT
  TO authenticated
  USING (public.is_principal_admin());

-- -----------------------------------------------------------------------------
-- 10. Remediate Wide-Open 0016 RLS Policies (Defensive Guard If Tables Exist)
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.manual_bypass_audits') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Allow public read manual bypass audits" ON public.manual_bypass_audits;
    DROP POLICY IF EXISTS "Allow authenticated insert manual bypass audits" ON public.manual_bypass_audits;
    DROP POLICY IF EXISTS "Allow authenticated update manual bypass audits" ON public.manual_bypass_audits;

    CREATE POLICY "manual_bypass_audits_select_admin_or_facility_owner"
      ON public.manual_bypass_audits FOR SELECT
      TO authenticated
      USING (
        public.has_admin_permission('bookings', 'view')
        OR public.owns_listing(facility_id)
        OR public.has_facility_permission(facility_id, 'view_bookings')
      );

    CREATE POLICY "manual_bypass_audits_insert_authorized_only"
      ON public.manual_bypass_audits FOR INSERT
      TO authenticated
      WITH CHECK (
        public.has_admin_permission('bookings', 'edit')
        OR (
          gatekeeper_id = auth.uid()
          AND (
            public.owns_listing(facility_id)
            OR public.has_facility_permission(facility_id, 'manage_bookings')
          )
        )
      );

    CREATE POLICY "manual_bypass_audits_update_admin_only"
      ON public.manual_bypass_audits FOR UPDATE
      TO authenticated
      USING (public.has_admin_permission('bookings', 'edit') OR public.is_admin())
      WITH CHECK (public.has_admin_permission('bookings', 'edit') OR public.is_admin());
  END IF;

  IF to_regclass('public.business_payout_settings') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Allow public read payout settings" ON public.business_payout_settings;
    DROP POLICY IF EXISTS "Allow authenticated manage payout settings" ON public.business_payout_settings;

    CREATE POLICY "business_payout_settings_select_owner_or_admin"
      ON public.business_payout_settings FOR SELECT
      TO authenticated
      USING (
        public.has_admin_permission('earnings', 'view')
        OR partner_id = auth.uid()
        OR EXISTS (
          SELECT 1 FROM public.business_profiles bp
          WHERE bp.id = partner_id AND bp.owner_user_id = auth.uid()
        )
      );

    CREATE POLICY "business_payout_settings_manage_admin_only"
      ON public.business_payout_settings FOR ALL
      TO authenticated
      USING (public.has_admin_permission('earnings', 'configure') OR public.is_admin())
      WITH CHECK (public.has_admin_permission('earnings', 'configure') OR public.is_admin());
  END IF;

  IF to_regclass('public.refund_requests') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Allow public read refund requests" ON public.refund_requests;
    DROP POLICY IF EXISTS "Allow authenticated manage refund requests" ON public.refund_requests;

    CREATE POLICY "refund_requests_select_owner_user_or_admin"
      ON public.refund_requests FOR SELECT
      TO authenticated
      USING (
        user_id = auth.uid()
        OR public.has_admin_permission('bookings', 'view')
        OR public.has_admin_permission('earnings', 'view')
        OR public.is_admin()
      );

    CREATE POLICY "refund_requests_insert_own"
      ON public.refund_requests FOR INSERT
      TO authenticated
      WITH CHECK (
        user_id = auth.uid()
        AND refund_status = 'refund_requested'
      );

    CREATE POLICY "refund_requests_manage_admin_only"
      ON public.refund_requests FOR UPDATE
      TO authenticated
      USING (public.has_admin_permission('earnings', 'approve') OR public.is_admin())
      WITH CHECK (public.has_admin_permission('earnings', 'approve') OR public.is_admin());
  END IF;
END $$;
