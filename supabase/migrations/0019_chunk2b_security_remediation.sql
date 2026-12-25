-- =============================================================================
-- MIGRATION 0019: CHUNK 2B SECURITY REMEDIATION & SCOPED RLS HARDENING
-- Forward-only migration remediating:
--   1. user_roles DELETE privilege-escalation / self-role-strip vulnerability
--   2. Fail-closed scope checking in public.has_admin_permission()
--   3. Facility & partner scoped admin helper functions
--   4. Delegation scope-ceiling enforcement in can_delegate_admin_permission()
--      and update_admin_permissions_and_delegation()
--   5. Broken 0016 bookings(booking_id) FK definitions & staff_user_id reconciliation
--   6. Elimination of flat legacy global-admin RLS bypasses & triggers
--   7. Removal of obsolete standalone `'gatekeeper'` role references in constraints
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Fix user_roles DELETE policy (prevent any admin from deleting Principal Admin
--    or other admin roles directly via PostgREST, and preserve baseline 'driver' role)
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "user_roles_delete_non_admin" ON public.user_roles;
CREATE POLICY "user_roles_delete_non_admin"
  ON public.user_roles FOR DELETE
  TO authenticated
  USING (
    (
      user_id = auth.uid()
      AND role IN ('individual_owner', 'business_partner')
    )
    OR (
      public.is_principal_admin()
      AND role <> 'admin'
    )
  );

-- -----------------------------------------------------------------------------
-- 2. Fail-Closed 4D Admin Permission Checker + Scoped Resource Helpers
-- -----------------------------------------------------------------------------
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
              OR (
                p_scope_value IS NOT NULL
                AND LOWER(TRIM(p_scope_value)) <> ''
                AND EXISTS (
                  SELECT 1
                  FROM unnest(apa.scope_values) AS sv(val)
                  WHERE LOWER(TRIM(sv.val)) = LOWER(TRIM(p_scope_value))
                )
              )
            )
        )
      )
    );
$$;

CREATE OR REPLACE FUNCTION public.has_scoped_admin_for_listing(
  p_module TEXT,
  p_action TEXT,
  p_listing_id UUID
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
          LEFT JOIN public.parking_listings pl ON pl.id = p_listing_id
          LEFT JOIN public.parking_properties pp ON pp.id = pl.property_id
          WHERE aa.user_id = auth.uid()
            AND aa.status = 'active'
            AND apa.is_active = TRUE
            AND apa.module_key = p_module
            AND p_action = ANY(apa.allowed_actions)
            AND (
              apa.scope_type IN ('global', 'all_facilities')
              OR (
                apa.scope_type = 'facility'
                AND p_listing_id IS NOT NULL
                AND p_listing_id::TEXT = ANY(apa.scope_values)
              )
              OR (
                apa.scope_type = 'business_partner'
                AND pp.business_profile_id IS NOT NULL
                AND pp.business_profile_id::TEXT = ANY(apa.scope_values)
              )
              OR (
                apa.scope_type = 'city'
                AND pp.city IS NOT NULL
                AND EXISTS (
                  SELECT 1 FROM unnest(apa.scope_values) AS sv(val)
                  WHERE LOWER(TRIM(sv.val)) = LOWER(TRIM(pp.city))
                )
              )
              OR (
                apa.scope_type = 'region'
                AND pp.state IS NOT NULL
                AND EXISTS (
                  SELECT 1 FROM unnest(apa.scope_values) AS sv(val)
                  WHERE LOWER(TRIM(sv.val)) = LOWER(TRIM(pp.state))
                )
              )
            )
        )
      )
    );
$$;

CREATE OR REPLACE FUNCTION public.has_scoped_admin_for_partner(
  p_module TEXT,
  p_action TEXT,
  p_partner_id UUID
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
          LEFT JOIN public.business_profiles bp
            ON bp.id = p_partner_id OR bp.owner_user_id = p_partner_id
          WHERE aa.user_id = auth.uid()
            AND aa.status = 'active'
            AND apa.is_active = TRUE
            AND apa.module_key = p_module
            AND p_action = ANY(apa.allowed_actions)
            AND (
              apa.scope_type IN ('global', 'all_facilities')
              OR (
                apa.scope_type = 'business_partner'
                AND (
                  (p_partner_id IS NOT NULL AND p_partner_id::TEXT = ANY(apa.scope_values))
                  OR (bp.id IS NOT NULL AND bp.id::TEXT = ANY(apa.scope_values))
                )
              )
            )
        )
      )
    );
$$;

-- -----------------------------------------------------------------------------
-- 3. Upgrade Delegation Scope-Ceiling Validation (5-arg canonical + 3-arg compat)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.can_delegate_admin_permission(
  p_target_tier TEXT,
  p_module TEXT,
  p_actions TEXT[],
  p_scope_type TEXT,
  p_scope_values TEXT[]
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
  v_req_val TEXT;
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

  IF p_actions IS NOT NULL AND array_length(p_actions, 1) IS NOT NULL THEN
    IF 'delegate' = ANY(p_actions) OR NOT (p_actions <@ v_assignment.delegatable_actions) THEN
      RETURN FALSE;
    END IF;
  END IF;

  IF p_scope_type NOT IN ('global', 'all_facilities', 'region', 'city', 'business_partner', 'facility') THEN
    RETURN FALSE;
  END IF;

  IF v_assignment.scope_type NOT IN ('global', 'all_facilities') THEN
    IF p_scope_type IN ('global', 'all_facilities') THEN
      RETURN FALSE;
    END IF;
    IF p_scope_type <> v_assignment.scope_type THEN
      RETURN FALSE;
    END IF;
    IF p_scope_values IS NULL OR array_length(p_scope_values, 1) IS NULL THEN
      RETURN FALSE;
    END IF;
    FOREACH v_req_val IN ARRAY p_scope_values
    LOOP
      IF NOT EXISTS (
        SELECT 1 FROM unnest(v_assignment.scope_values) AS sv(val)
        WHERE LOWER(TRIM(sv.val)) = LOWER(TRIM(v_req_val))
      ) THEN
        RETURN FALSE;
      END IF;
    END LOOP;
  END IF;

  RETURN TRUE;
END;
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
BEGIN
  RETURN public.can_delegate_admin_permission(
    p_target_tier,
    p_module,
    p_actions,
    'all_facilities',
    ARRAY[]::TEXT[]
  );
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

      IF NOT public.can_delegate_admin_permission(v_effective_tier, v_module, v_actions, v_scope_type, v_scope_values) THEN
        RAISE EXCEPTION 'DELEGATION_NOT_AUTHORIZED: Actor lacks permission or scope ceiling to grant module % for tier %.', v_module, v_effective_tier;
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

REVOKE ALL ON FUNCTION public.has_scoped_admin_for_listing(TEXT, TEXT, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.has_scoped_admin_for_listing(TEXT, TEXT, UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.has_scoped_admin_for_partner(TEXT, TEXT, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.has_scoped_admin_for_partner(TEXT, TEXT, UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.can_delegate_admin_permission(TEXT, TEXT, TEXT[], TEXT, TEXT[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_delegate_admin_permission(TEXT, TEXT, TEXT[], TEXT, TEXT[]) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 4. Repair 0016 Broken FKs & Reconcile Gatekeeper -> Staff Identity Terminology
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.manual_bypass_audits (
  audit_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID REFERENCES public.bookings(id) ON DELETE SET NULL,
  facility_id UUID NOT NULL REFERENCES public.parking_listings(id) ON DELETE CASCADE,
  vehicle_registration VARCHAR(64) NOT NULL,
  coupon_reference VARCHAR(128) NOT NULL,
  staff_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  action_type VARCHAR(16) NOT NULL CHECK (action_type IN ('entry', 'exit')),
  reason_category VARCHAR(64) NOT NULL,
  written_explanation TEXT,
  automated_verification_result VARCHAR(32) NOT NULL,
  business_partner_flagged BOOLEAN DEFAULT TRUE,
  central_admin_flagged BOOLEAN DEFAULT TRUE,
  investigation_status VARCHAR(32) DEFAULT 'pending',
  investigation_notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE IF EXISTS public.manual_bypass_audits
  ADD COLUMN IF NOT EXISTS staff_user_id UUID;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'manual_bypass_audits' AND column_name = 'gatekeeper_id'
  ) THEN
    EXECUTE 'UPDATE public.manual_bypass_audits SET staff_user_id = gatekeeper_id WHERE staff_user_id IS NULL AND gatekeeper_id IS NOT NULL';
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.business_payout_settings (
  setting_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id UUID NOT NULL UNIQUE,
  agreed_commission_pct NUMERIC(5,2) DEFAULT 10.00,
  gross_booking_revenue NUMERIC(12,2) DEFAULT 0.00,
  spotza_commission_total NUMERIC(12,2) DEFAULT 0.00,
  refund_deductions NUMERIC(12,2) DEFAULT 0.00,
  net_payable NUMERIC(12,2) DEFAULT 0.00,
  payout_status VARCHAR(32) DEFAULT 'pending_approval',
  admin_approved BOOLEAN DEFAULT FALSE,
  approved_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.refund_requests (
  refund_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID REFERENCES public.bookings(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  requested_amount NUMERIC(10,2) NOT NULL CHECK (requested_amount >= 0),
  cancellation_reason TEXT NOT NULL,
  refund_status VARCHAR(32) DEFAULT 'refund_requested',
  admin_rejection_reason TEXT,
  target_resolution_deadline TIMESTAMPTZ DEFAULT (NOW() + INTERVAL '24 hours'),
  resolved_at TIMESTAMPTZ,
  gateway_transaction_id VARCHAR(128),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.manual_bypass_audits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_payout_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.refund_requests ENABLE ROW LEVEL SECURITY;

-- Replace 'gatekeeper' with 'staff' in facility_complaints.submitted_by_role constraint
UPDATE public.facility_complaints
SET submitted_by_role = 'staff'
WHERE submitted_by_role = 'gatekeeper';

ALTER TABLE public.facility_complaints
  DROP CONSTRAINT IF EXISTS facility_complaints_submitted_by_role_check;
ALTER TABLE public.facility_complaints
  ADD CONSTRAINT facility_complaints_submitted_by_role_check
  CHECK (submitted_by_role IN ('driver', 'owner', 'operator', 'staff', 'admin'));

-- -----------------------------------------------------------------------------
-- 5. Remove Flat Global-Admin Bypasses in Trigger Functions
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.prevent_non_admin_owner_transfer()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.has_admin_permission('facilities', 'edit', NEW.id::TEXT) THEN
    IF NEW.owner_user_id IS DISTINCT FROM OLD.owner_user_id THEN
      RAISE EXCEPTION 'FORBIDDEN_OWNER_TRANSFER: Only authorized administrators may reassign property ownership.';
    END IF;
    IF NEW.business_profile_id IS DISTINCT FROM OLD.business_profile_id THEN
      IF NEW.business_profile_id IS NOT NULL AND NOT EXISTS (
        SELECT 1
        FROM public.business_profiles bp
        WHERE bp.id = NEW.business_profile_id
          AND bp.owner_user_id = auth.uid()
      ) THEN
        RAISE EXCEPTION 'FORBIDDEN_BUSINESS_TRANSFER: Cannot move property to an unowned business profile.';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.prevent_non_admin_payout_account_verification()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.has_admin_permission('earnings', 'approve') THEN
    IF NEW.is_verified IS DISTINCT FROM OLD.is_verified THEN
      RAISE EXCEPTION 'FORBIDDEN_PAYOUT_VERIFY: Only earnings-authorized administrators may alter payout account verification.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.enforce_complaint_governance()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF auth.uid() IS NULL OR public.has_scoped_admin_for_listing('complaints', 'edit', NEW.listing_id) THEN
    IF NEW.status IN ('resolved', 'rejected', 'closed') AND NEW.resolved_at IS NULL THEN
      NEW.resolved_at := NOW();
      NEW.resolved_by := COALESCE(NEW.resolved_by, auth.uid());
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'submitted'
       OR NEW.resolved_by IS NOT NULL
       OR NEW.resolved_at IS NOT NULL
       OR NEW.resolution_notes IS NOT NULL THEN
      RAISE EXCEPTION 'FORBIDDEN_COMPLAINT_STATE: New complaints must start in submitted status without admin resolution fields.';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.listing_id IS DISTINCT FROM OLD.listing_id
     OR NEW.booking_id IS DISTINCT FROM OLD.booking_id
     OR NEW.submitted_by_user_id IS DISTINCT FROM OLD.submitted_by_user_id
     OR NEW.resolved_by IS DISTINCT FROM OLD.resolved_by
     OR NEW.resolved_at IS DISTINCT FROM OLD.resolved_at
     OR NEW.resolution_notes IS DISTINCT FROM OLD.resolution_notes THEN
    RAISE EXCEPTION 'FORBIDDEN_COMPLAINT_FIELD: Owners and staff cannot alter complaint ownership or official admin resolution fields.';
  END IF;

  IF OLD.status IN ('resolved', 'rejected', 'closed') THEN
    RAISE EXCEPTION 'COMPLAINT_LOCKED: Closed or resolved complaints cannot be reopened or altered by non-admin users.';
  END IF;

  IF NEW.status NOT IN ('response_submitted', 'escalated') THEN
    RAISE EXCEPTION 'FORBIDDEN_ADMIN_RESOLUTION_ONLY: Only authorized platform administrators may resolve, reject, or close complaints.';
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.upsert_listing_pricing_rate(
  p_listing_id UUID,
  p_vehicle_category TEXT,
  p_pricing_unit TEXT,
  p_amount NUMERIC,
  p_currency CHAR(3) DEFAULT 'INR',
  p_minimum_duration INTEGER DEFAULT 1,
  p_maximum_duration INTEGER DEFAULT NULL,
  p_effective_from TIMESTAMPTZ DEFAULT NOW(),
  p_effective_until TIMESTAMPTZ DEFAULT NULL
)
RETURNS public.parking_pricing
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_caller_uid UUID;
  v_inserted public.parking_pricing;
BEGIN
  v_caller_uid := auth.uid();
  IF v_caller_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Sign in is required.';
  END IF;

  IF NOT (
    public.owns_listing(p_listing_id)
    OR public.has_facility_permission(p_listing_id, 'edit_pricing')
    OR public.has_scoped_admin_for_listing('facilities', 'edit', p_listing_id)
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN: Not authorized to manage pricing for this facility.';
  END IF;

  IF p_amount IS NULL OR p_amount < 0 THEN
    RAISE EXCEPTION 'INVALID_AMOUNT: Rate amount cannot be negative.';
  END IF;

  IF p_minimum_duration IS NULL OR p_minimum_duration < 1 THEN
    RAISE EXCEPTION 'INVALID_DURATION: minimum_duration must be at least 1.';
  END IF;

  IF p_maximum_duration IS NOT NULL AND p_maximum_duration < p_minimum_duration THEN
    RAISE EXCEPTION 'INVALID_DURATION: maximum_duration cannot be less than minimum_duration.';
  END IF;

  IF p_effective_until IS NOT NULL AND p_effective_until <= COALESCE(p_effective_from, NOW()) THEN
    RAISE EXCEPTION 'INVALID_EFFECTIVE_WINDOW: effective_until must be after effective_from.';
  END IF;

  UPDATE public.parking_pricing
  SET is_active = FALSE
  WHERE listing_id = p_listing_id
    AND vehicle_category = p_vehicle_category
    AND pricing_unit = p_pricing_unit
    AND is_active = TRUE;

  INSERT INTO public.parking_pricing (
    listing_id, vehicle_category, pricing_unit, amount, currency,
    minimum_duration, maximum_duration, effective_from, effective_until, is_active
  )
  VALUES (
    p_listing_id, p_vehicle_category, p_pricing_unit, ROUND(p_amount, 2),
    UPPER(COALESCE(p_currency, 'INR')), p_minimum_duration, p_maximum_duration,
    COALESCE(p_effective_from, NOW()), p_effective_until, TRUE
  )
  RETURNING * INTO v_inserted;

  RETURN v_inserted;
END;
$$;

-- -----------------------------------------------------------------------------
-- 6. Replace All Flat `public.is_admin()` Policies with Granular Permission & Scope RLS
-- -----------------------------------------------------------------------------

-- profiles & users
DROP POLICY IF EXISTS "profiles_select_own_or_admin" ON public.profiles;
CREATE POLICY "profiles_select_own_or_admin"
  ON public.profiles FOR SELECT TO authenticated
  USING (id = auth.uid() OR public.has_admin_permission('users', 'view'));

DROP POLICY IF EXISTS "profiles_update_own_or_admin" ON public.profiles;
CREATE POLICY "profiles_update_own_or_admin"
  ON public.profiles FOR UPDATE TO authenticated
  USING (id = auth.uid() OR public.has_admin_permission('users', 'edit'))
  WITH CHECK (id = auth.uid() OR public.has_admin_permission('users', 'edit'));

DROP POLICY IF EXISTS "user_roles_select_own_or_admin" ON public.user_roles;
CREATE POLICY "user_roles_select_own_or_admin"
  ON public.user_roles FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.has_admin_permission('users', 'view'));

DROP POLICY IF EXISTS "vehicles_select_own_or_admin" ON public.vehicles;
CREATE POLICY "vehicles_select_own_or_admin"
  ON public.vehicles FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.has_admin_permission('users', 'view'));

DROP POLICY IF EXISTS "business_profiles_select_own_or_admin" ON public.business_profiles;
CREATE POLICY "business_profiles_select_own_or_admin"
  ON public.business_profiles FOR SELECT TO authenticated
  USING (owner_user_id = auth.uid() OR public.has_scoped_admin_for_partner('users', 'view', id));

DROP POLICY IF EXISTS "business_profiles_update_own_or_admin" ON public.business_profiles;
CREATE POLICY "business_profiles_update_own_or_admin"
  ON public.business_profiles FOR UPDATE TO authenticated
  USING (owner_user_id = auth.uid() OR public.has_scoped_admin_for_partner('users', 'edit', id))
  WITH CHECK (owner_user_id = auth.uid() OR public.has_scoped_admin_for_partner('users', 'edit', id));

-- properties & listings & spaces & facilities & pricing & availability & blocked dates
DROP POLICY IF EXISTS "parking_properties_select_owner_or_admin" ON public.parking_properties;
CREATE POLICY "parking_properties_select_owner_or_admin"
  ON public.parking_properties FOR SELECT TO authenticated
  USING (public.owns_property(id) OR public.has_admin_permission('facilities', 'view', city));

DROP POLICY IF EXISTS "parking_properties_update_owner_or_admin" ON public.parking_properties;
CREATE POLICY "parking_properties_update_owner_or_admin"
  ON public.parking_properties FOR UPDATE TO authenticated
  USING (public.owns_property(id) OR public.has_admin_permission('facilities', 'edit', city))
  WITH CHECK (public.owns_property(id) OR public.has_admin_permission('facilities', 'edit', city));

DROP POLICY IF EXISTS "parking_properties_delete_owner_or_admin" ON public.parking_properties;
CREATE POLICY "parking_properties_delete_owner_or_admin"
  ON public.parking_properties FOR DELETE TO authenticated
  USING (public.owns_property(id) OR public.has_admin_permission('facilities', 'suspend', city));

DROP POLICY IF EXISTS "parking_listings_select_active_or_owner" ON public.parking_listings;
CREATE POLICY "parking_listings_select_active_or_owner"
  ON public.parking_listings FOR SELECT TO anon, authenticated
  USING (
    status = 'active'
    OR (
      auth.role() = 'authenticated'
      AND (
        public.owns_listing(id)
        OR public.has_any_facility_permission(id)
        OR public.has_scoped_admin_for_listing('facilities', 'view', id)
      )
    )
  );

DROP POLICY IF EXISTS "parking_listings_update_owner_or_admin" ON public.parking_listings;
CREATE POLICY "parking_listings_update_owner_or_admin"
  ON public.parking_listings FOR UPDATE TO authenticated
  USING (
    public.owns_listing(id)
    OR public.has_facility_permission(id, 'manage_facilities')
    OR public.has_scoped_admin_for_listing('facilities', 'edit', id)
    OR public.has_scoped_admin_for_listing('facilities', 'approve', id)
  )
  WITH CHECK (
    public.owns_listing(id)
    OR public.has_facility_permission(id, 'manage_facilities')
    OR public.has_scoped_admin_for_listing('facilities', 'edit', id)
    OR public.has_scoped_admin_for_listing('facilities', 'approve', id)
  );

DROP POLICY IF EXISTS "parking_spaces_select_active_or_owner" ON public.parking_spaces;
CREATE POLICY "parking_spaces_select_active_or_owner"
  ON public.parking_spaces FOR SELECT TO anon, authenticated
  USING (
    EXISTS (SELECT 1 FROM public.parking_listings pl WHERE pl.id = listing_id AND pl.status = 'active')
    OR (
      auth.role() = 'authenticated'
      AND (
        public.owns_listing(listing_id)
        OR public.has_any_facility_permission(listing_id)
        OR public.has_scoped_admin_for_listing('facilities', 'view', listing_id)
      )
    )
  );

DROP POLICY IF EXISTS "parking_spaces_insert_owner_or_admin" ON public.parking_spaces;
CREATE POLICY "parking_spaces_insert_owner_or_admin"
  ON public.parking_spaces FOR INSERT TO authenticated
  WITH CHECK (
    public.owns_listing(listing_id)
    OR public.has_facility_permission(listing_id, 'manage_facilities')
    OR public.has_scoped_admin_for_listing('facilities', 'edit', listing_id)
  );

DROP POLICY IF EXISTS "parking_spaces_update_owner_or_admin" ON public.parking_spaces;
CREATE POLICY "parking_spaces_update_owner_or_admin"
  ON public.parking_spaces FOR UPDATE TO authenticated
  USING (
    public.owns_listing(listing_id)
    OR public.has_facility_permission(listing_id, 'manage_facilities')
    OR public.has_scoped_admin_for_listing('facilities', 'edit', listing_id)
  )
  WITH CHECK (
    public.owns_listing(listing_id)
    OR public.has_facility_permission(listing_id, 'manage_facilities')
    OR public.has_scoped_admin_for_listing('facilities', 'edit', listing_id)
  );

DROP POLICY IF EXISTS "parking_spaces_delete_owner_or_admin" ON public.parking_spaces;
CREATE POLICY "parking_spaces_delete_owner_or_admin"
  ON public.parking_spaces FOR DELETE TO authenticated
  USING (
    public.owns_listing(listing_id)
    OR public.has_facility_permission(listing_id, 'manage_facilities')
    OR public.has_scoped_admin_for_listing('facilities', 'edit', listing_id)
  );

DROP POLICY IF EXISTS "parking_facilities_manage_owner_or_admin" ON public.parking_facilities;
CREATE POLICY "parking_facilities_manage_owner_or_admin"
  ON public.parking_facilities FOR ALL TO authenticated
  USING (
    public.owns_listing(listing_id)
    OR public.has_facility_permission(listing_id, 'manage_facilities')
    OR public.has_scoped_admin_for_listing('facilities', 'edit', listing_id)
  )
  WITH CHECK (
    public.owns_listing(listing_id)
    OR public.has_facility_permission(listing_id, 'manage_facilities')
    OR public.has_scoped_admin_for_listing('facilities', 'edit', listing_id)
  );

DROP POLICY IF EXISTS "parking_pricing_select_active_or_owner" ON public.parking_pricing;
CREATE POLICY "parking_pricing_select_active_or_owner"
  ON public.parking_pricing FOR SELECT TO anon, authenticated
  USING (
    (is_active = TRUE AND EXISTS (SELECT 1 FROM public.parking_listings pl WHERE pl.id = listing_id AND pl.status = 'active'))
    OR (
      auth.role() = 'authenticated'
      AND (
        public.owns_listing(listing_id)
        OR public.has_any_facility_permission(listing_id)
        OR public.has_scoped_admin_for_listing('facilities', 'view', listing_id)
      )
    )
  );

DROP POLICY IF EXISTS "parking_pricing_manage_owner_or_admin" ON public.parking_pricing;
CREATE POLICY "parking_pricing_manage_owner_or_admin"
  ON public.parking_pricing FOR ALL TO authenticated
  USING (
    public.owns_listing(listing_id)
    OR public.has_facility_permission(listing_id, 'edit_pricing')
    OR public.has_scoped_admin_for_listing('facilities', 'edit', listing_id)
  )
  WITH CHECK (
    public.owns_listing(listing_id)
    OR public.has_facility_permission(listing_id, 'edit_pricing')
    OR public.has_scoped_admin_for_listing('facilities', 'edit', listing_id)
  );

DROP POLICY IF EXISTS "parking_availability_select_active_or_owner" ON public.parking_availability;
CREATE POLICY "parking_availability_select_active_or_owner"
  ON public.parking_availability FOR SELECT TO anon, authenticated
  USING (
    EXISTS (SELECT 1 FROM public.parking_listings pl WHERE pl.id = listing_id AND pl.status = 'active')
    OR (
      auth.role() = 'authenticated'
      AND (
        public.owns_listing(listing_id)
        OR public.has_any_facility_permission(listing_id)
        OR public.has_scoped_admin_for_listing('facilities', 'view', listing_id)
      )
    )
  );

DROP POLICY IF EXISTS "parking_availability_manage_owner_or_admin" ON public.parking_availability;
CREATE POLICY "parking_availability_manage_owner_or_admin"
  ON public.parking_availability FOR ALL TO authenticated
  USING (
    public.owns_listing(listing_id)
    OR public.has_facility_permission(listing_id, 'manage_availability')
    OR public.has_scoped_admin_for_listing('facilities', 'edit', listing_id)
  )
  WITH CHECK (
    public.owns_listing(listing_id)
    OR public.has_facility_permission(listing_id, 'manage_availability')
    OR public.has_scoped_admin_for_listing('facilities', 'edit', listing_id)
  );

DROP POLICY IF EXISTS "parking_blocked_dates_select_owner_or_admin" ON public.parking_blocked_dates;
CREATE POLICY "parking_blocked_dates_select_owner_or_admin"
  ON public.parking_blocked_dates FOR SELECT TO authenticated
  USING (
    public.owns_listing(listing_id)
    OR public.has_any_facility_permission(listing_id)
    OR public.has_scoped_admin_for_listing('facilities', 'view', listing_id)
  );

DROP POLICY IF EXISTS "parking_blocked_dates_manage_owner_or_admin" ON public.parking_blocked_dates;
CREATE POLICY "parking_blocked_dates_manage_owner_or_admin"
  ON public.parking_blocked_dates FOR ALL TO authenticated
  USING (
    public.owns_listing(listing_id)
    OR public.has_facility_permission(listing_id, 'manage_availability')
    OR public.has_scoped_admin_for_listing('facilities', 'edit', listing_id)
  )
  WITH CHECK (
    public.owns_listing(listing_id)
    OR public.has_facility_permission(listing_id, 'manage_availability')
    OR public.has_scoped_admin_for_listing('facilities', 'edit', listing_id)
  );

DROP POLICY IF EXISTS "parking_images_select_active_or_owner" ON public.parking_images;
CREATE POLICY "parking_images_select_active_or_owner"
  ON public.parking_images FOR SELECT TO anon, authenticated
  USING (
    EXISTS (SELECT 1 FROM public.parking_listings pl WHERE pl.id = listing_id AND pl.status = 'active')
    OR (
      auth.role() = 'authenticated'
      AND (
        public.owns_listing(listing_id)
        OR public.has_any_facility_permission(listing_id)
        OR public.has_scoped_admin_for_listing('facilities', 'view', listing_id)
      )
    )
  );

DROP POLICY IF EXISTS "parking_images_manage_owner_or_admin" ON public.parking_images;
CREATE POLICY "parking_images_manage_owner_or_admin"
  ON public.parking_images FOR ALL TO authenticated
  USING (
    public.owns_listing(listing_id)
    OR public.has_facility_permission(listing_id, 'manage_facilities')
    OR public.has_scoped_admin_for_listing('facilities', 'edit', listing_id)
  )
  WITH CHECK (
    public.owns_listing(listing_id)
    OR public.has_facility_permission(listing_id, 'manage_facilities')
    OR public.has_scoped_admin_for_listing('facilities', 'edit', listing_id)
  );

-- Bookings & holds & payments & financial breakdowns
DROP POLICY IF EXISTS "bookings_select_driver_owner_or_admin" ON public.bookings;
CREATE POLICY "bookings_select_driver_owner_or_admin"
  ON public.bookings FOR SELECT TO authenticated
  USING (
    driver_user_id = auth.uid()
    OR public.owns_listing(listing_id)
    OR public.has_facility_permission(listing_id, 'view_bookings')
    OR public.has_facility_permission(listing_id, 'manage_bookings')
    OR public.has_scoped_admin_for_listing('bookings', 'view', listing_id)
  );

DROP POLICY IF EXISTS "booking_holds_select_own_or_owner_or_admin" ON public.booking_holds;
CREATE POLICY "booking_holds_select_own_or_owner_or_admin"
  ON public.booking_holds FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR public.owns_listing(listing_id)
    OR public.has_scoped_admin_for_listing('bookings', 'view', listing_id)
  );

DROP POLICY IF EXISTS "booking_breakdowns_select_authorized" ON public.booking_breakdowns;
DROP POLICY IF EXISTS "booking_financial_breakdowns_select_authorized" ON public.booking_financial_breakdowns;
CREATE POLICY "booking_breakdowns_select_authorized"
  ON public.booking_financial_breakdowns FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.bookings b
      WHERE b.id = booking_id
        AND (
          b.driver_user_id = auth.uid()
          OR public.owns_listing(b.listing_id)
          OR public.has_facility_permission(b.listing_id, 'view_earnings')
          OR public.has_scoped_admin_for_listing('earnings', 'view', b.listing_id)
        )
    )
  );

DROP POLICY IF EXISTS "payments_select_driver_owner_or_admin" ON public.payments;
CREATE POLICY "payments_select_driver_owner_or_admin"
  ON public.payments FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.bookings b
      WHERE b.id = booking_id
        AND (
          b.driver_user_id = auth.uid()
          OR public.owns_listing(b.listing_id)
          OR public.has_scoped_admin_for_listing('earnings', 'view', b.listing_id)
        )
    )
  );

DROP POLICY IF EXISTS "refunds_select_driver_owner_or_admin" ON public.refunds;
CREATE POLICY "refunds_select_driver_owner_or_admin"
  ON public.refunds FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.bookings b
      WHERE b.id = booking_id
        AND (
          b.driver_user_id = auth.uid()
          OR public.owns_listing(b.listing_id)
          OR public.has_scoped_admin_for_listing('earnings', 'view', b.listing_id)
        )
    )
  );

DROP POLICY IF EXISTS "payment_webhook_events_admin_only" ON public.payment_webhook_events;
CREATE POLICY "payment_webhook_events_admin_only"
  ON public.payment_webhook_events FOR SELECT TO authenticated
  USING (public.has_admin_permission('monitoring', 'view') OR public.has_admin_permission('earnings', 'view'));

DROP POLICY IF EXISTS "payment_transactions_select_authorized" ON public.payment_transactions;
CREATE POLICY "payment_transactions_select_authorized"
  ON public.payment_transactions FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.bookings b
      WHERE b.id = booking_id
        AND (
          b.driver_user_id = auth.uid()
          OR public.owns_listing(b.listing_id)
          OR public.has_scoped_admin_for_listing('earnings', 'view', b.listing_id)
        )
    )
  );

-- Staff memberships & permissions
DROP POLICY IF EXISTS "operator_staff_memberships_select_authorized" ON public.operator_staff_memberships;
CREATE POLICY "operator_staff_memberships_select_authorized"
  ON public.operator_staff_memberships FOR SELECT TO authenticated
  USING (
    owner_user_id = auth.uid()
    OR staff_user_id = auth.uid()
    OR public.owns_listing(listing_id)
    OR public.has_scoped_admin_for_listing('users', 'view', listing_id)
  );

DROP POLICY IF EXISTS "operator_staff_memberships_insert_owner_or_admin" ON public.operator_staff_memberships;
CREATE POLICY "operator_staff_memberships_insert_owner_or_admin"
  ON public.operator_staff_memberships FOR INSERT TO authenticated
  WITH CHECK (
    (owner_user_id = auth.uid() AND public.owns_listing(listing_id))
    OR public.has_scoped_admin_for_listing('users', 'edit', listing_id)
  );

DROP POLICY IF EXISTS "operator_staff_memberships_update_owner_or_admin" ON public.operator_staff_memberships;
CREATE POLICY "operator_staff_memberships_update_owner_or_admin"
  ON public.operator_staff_memberships FOR UPDATE TO authenticated
  USING (
    owner_user_id = auth.uid()
    OR public.owns_listing(listing_id)
    OR public.has_scoped_admin_for_listing('users', 'edit', listing_id)
  )
  WITH CHECK (
    owner_user_id = auth.uid()
    OR public.owns_listing(listing_id)
    OR public.has_scoped_admin_for_listing('users', 'edit', listing_id)
  );

DROP POLICY IF EXISTS "operator_staff_memberships_delete_owner_or_admin" ON public.operator_staff_memberships;
CREATE POLICY "operator_staff_memberships_delete_owner_or_admin"
  ON public.operator_staff_memberships FOR DELETE TO authenticated
  USING (
    owner_user_id = auth.uid()
    OR public.owns_listing(listing_id)
    OR public.has_scoped_admin_for_listing('users', 'edit', listing_id)
  );

DROP POLICY IF EXISTS "operator_staff_perms_select_authorized" ON public.operator_staff_permissions;
CREATE POLICY "operator_staff_perms_select_authorized"
  ON public.operator_staff_permissions FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.operator_staff_memberships osm
      WHERE osm.id = membership_id
        AND (
          osm.owner_user_id = auth.uid()
          OR osm.staff_user_id = auth.uid()
          OR public.owns_listing(osm.listing_id)
          OR public.has_scoped_admin_for_listing('users', 'view', osm.listing_id)
        )
    )
  );

DROP POLICY IF EXISTS "operator_staff_perms_manage_owner_or_admin" ON public.operator_staff_permissions;
CREATE POLICY "operator_staff_perms_manage_owner_or_admin"
  ON public.operator_staff_permissions FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.operator_staff_memberships osm
      WHERE osm.id = membership_id
        AND (
          osm.owner_user_id = auth.uid()
          OR public.owns_listing(osm.listing_id)
          OR public.has_scoped_admin_for_listing('users', 'edit', osm.listing_id)
        )
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.operator_staff_memberships osm
      WHERE osm.id = membership_id
        AND (
          osm.owner_user_id = auth.uid()
          OR public.owns_listing(osm.listing_id)
          OR public.has_scoped_admin_for_listing('users', 'edit', osm.listing_id)
        )
    )
  );

-- Complaints & complaint responses
DROP POLICY IF EXISTS "facility_complaints_select_authorized" ON public.facility_complaints;
CREATE POLICY "facility_complaints_select_authorized"
  ON public.facility_complaints FOR SELECT TO authenticated
  USING (
    public.has_scoped_admin_for_listing('complaints', 'view', listing_id)
    OR submitted_by_user_id = auth.uid()
    OR public.owns_listing(listing_id)
    OR public.has_facility_permission(listing_id, 'view_complaints')
    OR public.has_facility_permission(listing_id, 'respond_complaints')
  );

DROP POLICY IF EXISTS "facility_complaints_insert_authorized" ON public.facility_complaints;
CREATE POLICY "facility_complaints_insert_authorized"
  ON public.facility_complaints FOR INSERT TO authenticated
  WITH CHECK (
    submitted_by_user_id = auth.uid()
    AND status = 'submitted'
    AND (
      public.has_scoped_admin_for_listing('complaints', 'create', listing_id)
      OR public.owns_listing(listing_id)
      OR public.has_facility_permission(listing_id, 'respond_complaints')
      OR (
        booking_id IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM public.bookings b
          WHERE b.id = booking_id AND b.driver_user_id = auth.uid() AND b.listing_id = listing_id
        )
      )
    )
  );

DROP POLICY IF EXISTS "facility_complaints_update_authorized" ON public.facility_complaints;
CREATE POLICY "facility_complaints_update_authorized"
  ON public.facility_complaints FOR UPDATE TO authenticated
  USING (
    public.has_scoped_admin_for_listing('complaints', 'edit', listing_id)
    OR public.owns_listing(listing_id)
    OR public.has_facility_permission(listing_id, 'respond_complaints')
  )
  WITH CHECK (
    public.has_scoped_admin_for_listing('complaints', 'edit', listing_id)
    OR (
      status IN ('response_submitted', 'escalated')
      AND (public.owns_listing(listing_id) OR public.has_facility_permission(listing_id, 'respond_complaints'))
    )
  );

DROP POLICY IF EXISTS "facility_complaints_delete_admin_only" ON public.facility_complaints;
CREATE POLICY "facility_complaints_delete_admin_only"
  ON public.facility_complaints FOR DELETE TO authenticated
  USING (public.has_scoped_admin_for_listing('complaints', 'edit', listing_id) AND public.is_principal_admin());

DROP POLICY IF EXISTS "facility_complaint_responses_select_authorized" ON public.facility_complaint_responses;
CREATE POLICY "facility_complaint_responses_select_authorized"
  ON public.facility_complaint_responses FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.facility_complaints fc
      WHERE fc.id = complaint_id
        AND (
          public.has_scoped_admin_for_listing('complaints', 'view', fc.listing_id)
          OR fc.submitted_by_user_id = auth.uid()
          OR public.owns_listing(fc.listing_id)
          OR public.has_facility_permission(fc.listing_id, 'view_complaints')
          OR public.has_facility_permission(fc.listing_id, 'respond_complaints')
        )
    )
  );

DROP POLICY IF EXISTS "facility_complaint_responses_insert_authorized" ON public.facility_complaint_responses;
CREATE POLICY "facility_complaint_responses_insert_authorized"
  ON public.facility_complaint_responses FOR INSERT TO authenticated
  WITH CHECK (
    responder_user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.facility_complaints fc
      WHERE fc.id = complaint_id
        AND fc.status NOT IN ('resolved', 'rejected', 'closed')
        AND (
          public.has_scoped_admin_for_listing('complaints', 'edit', fc.listing_id)
          OR fc.submitted_by_user_id = auth.uid()
          OR public.owns_listing(fc.listing_id)
          OR public.has_facility_permission(fc.listing_id, 'respond_complaints')
        )
    )
  );

-- Payouts, commission rules, cash ledger, platform settings, feature flags, enquiries, notifications
DROP POLICY IF EXISTS "payout_accounts_select_own_or_admin" ON public.payout_accounts;
CREATE POLICY "payout_accounts_select_own_or_admin"
  ON public.payout_accounts FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.has_admin_permission('earnings', 'view'));

DROP POLICY IF EXISTS "payout_accounts_update_own_or_admin" ON public.payout_accounts;
CREATE POLICY "payout_accounts_update_own_or_admin"
  ON public.payout_accounts FOR UPDATE TO authenticated
  USING (user_id = auth.uid() OR public.has_admin_permission('earnings', 'approve'))
  WITH CHECK (user_id = auth.uid() OR public.has_admin_permission('earnings', 'approve'));

DROP POLICY IF EXISTS "payout_accounts_delete_own_or_admin" ON public.payout_accounts;
CREATE POLICY "payout_accounts_delete_own_or_admin"
  ON public.payout_accounts FOR DELETE TO authenticated
  USING (user_id = auth.uid() OR public.has_admin_permission('earnings', 'edit'));

DROP POLICY IF EXISTS "payout_requests_select_own_or_admin" ON public.payout_requests;
CREATE POLICY "payout_requests_select_own_or_admin"
  ON public.payout_requests FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.has_admin_permission('earnings', 'view'));

DROP POLICY IF EXISTS "payout_requests_update_admin_only" ON public.payout_requests;
CREATE POLICY "payout_requests_update_admin_only"
  ON public.payout_requests FOR UPDATE TO authenticated
  USING (public.has_admin_permission('earnings', 'approve'))
  WITH CHECK (public.has_admin_permission('earnings', 'approve'));

DROP POLICY IF EXISTS "cash_ledger_select_owner_or_admin" ON public.cash_collection_ledger;
CREATE POLICY "cash_ledger_select_owner_or_admin"
  ON public.cash_collection_ledger FOR SELECT TO authenticated
  USING (
    owner_user_id = auth.uid()
    OR public.owns_listing(listing_id)
    OR public.has_facility_permission(listing_id, 'view_earnings')
    OR public.has_scoped_admin_for_listing('earnings', 'view', listing_id)
  );

DROP POLICY IF EXISTS "cash_ledger_manage_admin_only" ON public.cash_collection_ledger;
CREATE POLICY "cash_ledger_manage_admin_only"
  ON public.cash_collection_ledger FOR ALL TO authenticated
  USING (public.has_scoped_admin_for_listing('earnings', 'edit', listing_id))
  WITH CHECK (public.has_scoped_admin_for_listing('earnings', 'edit', listing_id));

DROP POLICY IF EXISTS "commission_rules_select_authenticated_or_admin" ON public.commission_rules;
CREATE POLICY "commission_rules_select_authenticated_or_admin"
  ON public.commission_rules FOR SELECT TO authenticated
  USING (is_active = TRUE OR public.has_admin_permission('earnings', 'view'));

DROP POLICY IF EXISTS "commission_rules_manage_admin_only" ON public.commission_rules;
CREATE POLICY "commission_rules_manage_admin_only"
  ON public.commission_rules FOR ALL TO authenticated
  USING (public.has_admin_permission('earnings', 'configure'))
  WITH CHECK (public.has_admin_permission('earnings', 'configure'));

DROP POLICY IF EXISTS "operator_agreements_select_owner_or_admin" ON public.operator_commission_agreements;
CREATE POLICY "operator_agreements_select_owner_or_admin"
  ON public.operator_commission_agreements FOR SELECT TO authenticated
  USING (
    owner_user_id = auth.uid()
    OR public.has_scoped_admin_for_partner('earnings', 'view', COALESCE(business_profile_id, owner_user_id))
  );

DROP POLICY IF EXISTS "operator_agreements_manage_admin_only" ON public.operator_commission_agreements;
CREATE POLICY "operator_agreements_manage_admin_only"
  ON public.operator_commission_agreements FOR ALL TO authenticated
  USING (public.has_scoped_admin_for_partner('earnings', 'configure', COALESCE(business_profile_id, owner_user_id)))
  WITH CHECK (public.has_scoped_admin_for_partner('earnings', 'configure', COALESCE(business_profile_id, owner_user_id)));

DROP POLICY IF EXISTS "business_enquiries_select_admin_only" ON public.business_enquiries;
CREATE POLICY "business_enquiries_select_admin_only"
  ON public.business_enquiries FOR SELECT TO authenticated
  USING (public.has_admin_permission('users', 'view') OR public.has_admin_permission('connect', 'view'));

DROP POLICY IF EXISTS "business_enquiries_update_admin_only" ON public.business_enquiries;
CREATE POLICY "business_enquiries_update_admin_only"
  ON public.business_enquiries FOR UPDATE TO authenticated
  USING (public.has_admin_permission('users', 'edit') OR public.has_admin_permission('connect', 'edit'))
  WITH CHECK (public.has_admin_permission('users', 'edit') OR public.has_admin_permission('connect', 'edit'));

DROP POLICY IF EXISTS "platform_settings_select_public_or_admin" ON public.platform_settings;
CREATE POLICY "platform_settings_select_public_or_admin"
  ON public.platform_settings FOR SELECT TO anon, authenticated
  USING (is_public = TRUE OR (auth.role() = 'authenticated' AND public.has_admin_permission('features', 'view')));

DROP POLICY IF EXISTS "platform_settings_manage_admin_only" ON public.platform_settings;
CREATE POLICY "platform_settings_manage_admin_only"
  ON public.platform_settings FOR ALL TO authenticated
  USING (public.has_admin_permission('features', 'configure'))
  WITH CHECK (public.has_admin_permission('features', 'configure'));

DROP POLICY IF EXISTS "feature_flags_manage_admin_only" ON public.feature_flags;
CREATE POLICY "feature_flags_manage_admin_only"
  ON public.feature_flags FOR ALL TO authenticated
  USING (public.has_admin_permission('features', 'configure'))
  WITH CHECK (public.has_admin_permission('features', 'configure'));

DROP POLICY IF EXISTS "notifications_select_own_or_admin" ON public.notifications;
CREATE POLICY "notifications_select_own_or_admin"
  ON public.notifications FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.has_admin_permission('monitoring', 'view'));

DROP POLICY IF EXISTS "notifications_insert_system_or_admin" ON public.notifications;
CREATE POLICY "notifications_insert_system_or_admin"
  ON public.notifications FOR INSERT TO authenticated
  WITH CHECK (public.has_admin_permission('monitoring', 'create') OR public.has_admin_permission('bookings', 'edit'));

DROP POLICY IF EXISTS "notifications_update_own" ON public.notifications;
CREATE POLICY "notifications_update_own"
  ON public.notifications FOR UPDATE TO authenticated
  USING (user_id = auth.uid() OR public.has_admin_permission('monitoring', 'edit'))
  WITH CHECK (user_id = auth.uid() OR public.has_admin_permission('monitoring', 'edit'));

DROP POLICY IF EXISTS "notifications_delete_own" ON public.notifications;
CREATE POLICY "notifications_delete_own"
  ON public.notifications FOR DELETE TO authenticated
  USING (user_id = auth.uid() OR public.has_admin_permission('monitoring', 'edit'));

DROP POLICY IF EXISTS "notification_preferences_select_own_or_admin" ON public.notification_preferences;
CREATE POLICY "notification_preferences_select_own_or_admin"
  ON public.notification_preferences FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.has_admin_permission('users', 'view'));

DROP POLICY IF EXISTS "notification_preferences_manage_own" ON public.notification_preferences;
CREATE POLICY "notification_preferences_manage_own"
  ON public.notification_preferences FOR ALL TO authenticated
  USING (user_id = auth.uid() OR public.has_admin_permission('users', 'edit'))
  WITH CHECK (user_id = auth.uid() OR public.has_admin_permission('users', 'edit'));

DROP POLICY IF EXISTS "notification_templates_manage_admin" ON public.notification_templates;
CREATE POLICY "notification_templates_manage_admin"
  ON public.notification_templates FOR ALL TO authenticated
  USING (public.has_admin_permission('features', 'configure'))
  WITH CHECK (public.has_admin_permission('features', 'configure'));

DROP POLICY IF EXISTS "notification_delivery_logs_admin_only" ON public.notification_delivery_logs;
CREATE POLICY "notification_delivery_logs_admin_only"
  ON public.notification_delivery_logs FOR ALL TO authenticated
  USING (public.has_admin_permission('monitoring', 'view'))
  WITH CHECK (public.has_admin_permission('monitoring', 'edit'));

-- EV charging tables
DROP POLICY IF EXISTS "ev_chargers_select_active_or_owner" ON public.ev_chargers;
CREATE POLICY "ev_chargers_select_active_or_owner"
  ON public.ev_chargers FOR SELECT TO anon, authenticated
  USING (
    (is_active = TRUE AND EXISTS (SELECT 1 FROM public.parking_listings pl WHERE pl.id = listing_id AND pl.status = 'active'))
    OR (auth.role() = 'authenticated' AND (public.owns_listing(listing_id) OR public.has_scoped_admin_for_listing('connect', 'view', listing_id)))
  );

DROP POLICY IF EXISTS "ev_chargers_manage_owner_or_admin" ON public.ev_chargers;
CREATE POLICY "ev_chargers_manage_owner_or_admin"
  ON public.ev_chargers FOR ALL TO authenticated
  USING (public.owns_listing(listing_id) OR public.has_scoped_admin_for_listing('connect', 'edit', listing_id))
  WITH CHECK (public.owns_listing(listing_id) OR public.has_scoped_admin_for_listing('connect', 'edit', listing_id));

DROP POLICY IF EXISTS "ev_tariffs_select_active_or_owner" ON public.ev_charging_tariffs;
CREATE POLICY "ev_tariffs_select_active_or_owner"
  ON public.ev_charging_tariffs FOR SELECT TO anon, authenticated
  USING (
    (is_active = TRUE AND EXISTS (SELECT 1 FROM public.parking_listings pl WHERE pl.id = listing_id AND pl.status = 'active'))
    OR (auth.role() = 'authenticated' AND (public.owns_listing(listing_id) OR public.has_scoped_admin_for_listing('connect', 'view', listing_id)))
  );

DROP POLICY IF EXISTS "ev_tariffs_manage_owner_or_admin" ON public.ev_charging_tariffs;
CREATE POLICY "ev_tariffs_manage_owner_or_admin"
  ON public.ev_charging_tariffs FOR ALL TO authenticated
  USING (public.owns_listing(listing_id) OR public.has_scoped_admin_for_listing('connect', 'edit', listing_id))
  WITH CHECK (public.owns_listing(listing_id) OR public.has_scoped_admin_for_listing('connect', 'edit', listing_id));

DROP POLICY IF EXISTS "ev_sessions_select_authorized" ON public.ev_charging_sessions;
CREATE POLICY "ev_sessions_select_authorized"
  ON public.ev_charging_sessions FOR SELECT TO authenticated
  USING (
    driver_user_id = auth.uid()
    OR public.owns_listing(listing_id)
    OR public.has_scoped_admin_for_listing('connect', 'view', listing_id)
  );

-- Storage bucket policies
DROP POLICY IF EXISTS "parking_images_bucket_select" ON storage.objects;
CREATE POLICY "parking_images_bucket_select"
  ON storage.objects FOR SELECT TO anon, authenticated
  USING (
    bucket_id = 'parking-images'
    AND (
      EXISTS (SELECT 1 FROM public.parking_listings pl WHERE pl.id::TEXT = (storage.foldername(name))[2] AND pl.status = 'active')
      OR (auth.role() = 'authenticated' AND ((storage.foldername(name))[1] = auth.uid()::TEXT OR public.has_admin_permission('storage', 'view')))
    )
  );

DROP POLICY IF EXISTS "parking_images_bucket_insert" ON storage.objects;
CREATE POLICY "parking_images_bucket_insert"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'parking-images'
    AND (
      (storage.foldername(name))[1] = auth.uid()::TEXT
      OR public.owns_listing(NULLIF((storage.foldername(name))[2], '')::UUID)
      OR public.has_facility_permission(NULLIF((storage.foldername(name))[2], '')::UUID, 'manage_facilities')
      OR public.has_admin_permission('storage', 'create')
    )
  );

DROP POLICY IF EXISTS "parking_images_bucket_update" ON storage.objects;
CREATE POLICY "parking_images_bucket_update"
  ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'parking-images' AND ((storage.foldername(name))[1] = auth.uid()::TEXT OR public.has_admin_permission('storage', 'edit')))
  WITH CHECK (bucket_id = 'parking-images' AND ((storage.foldername(name))[1] = auth.uid()::TEXT OR public.has_admin_permission('storage', 'edit')));

DROP POLICY IF EXISTS "parking_images_bucket_delete" ON storage.objects;
CREATE POLICY "parking_images_bucket_delete"
  ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'parking-images' AND ((storage.foldername(name))[1] = auth.uid()::TEXT OR public.has_admin_permission('storage', 'edit')));

DROP POLICY IF EXISTS "profile_images_bucket_select" ON storage.objects;
CREATE POLICY "profile_images_bucket_select"
  ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'profile-images' AND ((storage.foldername(name))[1] = auth.uid()::TEXT OR public.has_admin_permission('storage', 'view')));

DROP POLICY IF EXISTS "profile_images_bucket_delete" ON storage.objects;
CREATE POLICY "profile_images_bucket_delete"
  ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'profile-images' AND ((storage.foldername(name))[1] = auth.uid()::TEXT OR public.has_admin_permission('storage', 'edit')));

DROP POLICY IF EXISTS "business_documents_bucket_select" ON storage.objects;
CREATE POLICY "business_documents_bucket_select"
  ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'business-documents' AND ((storage.foldername(name))[1] = auth.uid()::TEXT OR public.has_admin_permission('storage', 'view')));

DROP POLICY IF EXISTS "business_documents_bucket_delete" ON storage.objects;
CREATE POLICY "business_documents_bucket_delete"
  ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'business-documents' AND ((storage.foldername(name))[1] = auth.uid()::TEXT OR public.has_admin_permission('storage', 'edit')));

DROP POLICY IF EXISTS "complaint_evidence_bucket_select" ON storage.objects;
CREATE POLICY "complaint_evidence_bucket_select"
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'complaint-evidence'
    AND (
      (storage.foldername(name))[1] = auth.uid()::TEXT
      OR public.has_admin_permission('complaints', 'view')
      OR public.has_admin_permission('storage', 'view')
      OR EXISTS (
        SELECT 1 FROM public.facility_complaints fc
        WHERE fc.id::TEXT = (storage.foldername(name))[2]
          AND (fc.submitted_by_user_id = auth.uid() OR public.owns_listing(fc.listing_id) OR public.has_facility_permission(fc.listing_id, 'view_complaints'))
      )
    )
  );

-- Harden 0016 tables without ANY flat global-admin bypass
DROP POLICY IF EXISTS "manual_bypass_audits_select_admin_or_facility_owner" ON public.manual_bypass_audits;
CREATE POLICY "manual_bypass_audits_select_admin_or_facility_owner"
  ON public.manual_bypass_audits FOR SELECT TO authenticated
  USING (
    public.has_scoped_admin_for_listing('bookings', 'view', facility_id)
    OR public.owns_listing(facility_id)
    OR public.has_facility_permission(facility_id, 'view_bookings')
    OR public.has_facility_permission(facility_id, 'manage_bookings')
  );

DROP POLICY IF EXISTS "manual_bypass_audits_insert_authorized_only" ON public.manual_bypass_audits;
CREATE POLICY "manual_bypass_audits_insert_authorized_only"
  ON public.manual_bypass_audits FOR INSERT TO authenticated
  WITH CHECK (
    public.has_scoped_admin_for_listing('bookings', 'edit', facility_id)
    OR (
      staff_user_id = auth.uid()
      AND (public.owns_listing(facility_id) OR public.has_facility_permission(facility_id, 'manage_bookings'))
    )
  );

DROP POLICY IF EXISTS "manual_bypass_audits_update_admin_only" ON public.manual_bypass_audits;
CREATE POLICY "manual_bypass_audits_update_admin_only"
  ON public.manual_bypass_audits FOR UPDATE TO authenticated
  USING (public.has_scoped_admin_for_listing('bookings', 'edit', facility_id))
  WITH CHECK (public.has_scoped_admin_for_listing('bookings', 'edit', facility_id));

DROP POLICY IF EXISTS "business_payout_settings_select_owner_or_admin" ON public.business_payout_settings;
CREATE POLICY "business_payout_settings_select_owner_or_admin"
  ON public.business_payout_settings FOR SELECT TO authenticated
  USING (
    public.has_scoped_admin_for_partner('earnings', 'view', partner_id)
    OR partner_id = auth.uid()
    OR EXISTS (SELECT 1 FROM public.business_profiles bp WHERE bp.id = partner_id AND bp.owner_user_id = auth.uid())
  );

DROP POLICY IF EXISTS "business_payout_settings_manage_admin_only" ON public.business_payout_settings;
CREATE POLICY "business_payout_settings_manage_admin_only"
  ON public.business_payout_settings FOR ALL TO authenticated
  USING (public.has_scoped_admin_for_partner('earnings', 'configure', partner_id))
  WITH CHECK (public.has_scoped_admin_for_partner('earnings', 'configure', partner_id));

DROP POLICY IF EXISTS "refund_requests_select_owner_user_or_admin" ON public.refund_requests;
CREATE POLICY "refund_requests_select_owner_user_or_admin"
  ON public.refund_requests FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.bookings b
      WHERE b.id = booking_id
        AND (
          public.owns_listing(b.listing_id)
          OR public.has_scoped_admin_for_listing('bookings', 'view', b.listing_id)
          OR public.has_scoped_admin_for_listing('earnings', 'view', b.listing_id)
        )
    )
  );

DROP POLICY IF EXISTS "refund_requests_insert_own" ON public.refund_requests;
CREATE POLICY "refund_requests_insert_own"
  ON public.refund_requests FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND refund_status = 'refund_requested'
    AND EXISTS (
      SELECT 1 FROM public.bookings b
      WHERE b.id = booking_id
        AND b.driver_user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "refund_requests_manage_admin_only" ON public.refund_requests;
CREATE POLICY "refund_requests_manage_admin_only"
  ON public.refund_requests FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.bookings b
      WHERE b.id = booking_id
        AND (
          public.has_scoped_admin_for_listing('earnings', 'approve', b.listing_id)
          OR public.has_scoped_admin_for_listing('bookings', 'approve', b.listing_id)
        )
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.bookings b
      WHERE b.id = booking_id
        AND (
          public.has_scoped_admin_for_listing('earnings', 'approve', b.listing_id)
          OR public.has_scoped_admin_for_listing('bookings', 'approve', b.listing_id)
        )
    )
  );
