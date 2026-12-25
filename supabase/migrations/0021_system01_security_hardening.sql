-- =============================================================================
-- MIGRATION 0021: SYSTEM 01 SECURITY HARDENING
-- Identity, Auth, MFA, Gate OTP HMAC Isolation, Role Governance,
-- Auth Event Logging, Audit Hash Chaining, Session Revocation & Machine Identity
-- Forward-only migration (preserves 0001-0020 intact).
-- =============================================================================

-- Ensure pgcrypto is available for SHA-256 audit hash chaining and CSPRNG helpers
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- -----------------------------------------------------------------------------
-- 1. ACCOUNT ACTIVE STATUS HELPER (Immediate suspension enforcement)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_account_active(p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = p_user_id
      AND p.account_status IN ('active', 'pending_verification')
  );
$$;

REVOKE ALL ON FUNCTION public.is_account_active(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_account_active(UUID) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 2. GATE OTP ISOLATION (Eliminate plaintext OTP storage in bookings)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.booking_gate_otps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL UNIQUE REFERENCES public.bookings(id) ON DELETE CASCADE,
  entry_otp_hmac TEXT,
  exit_otp_hmac TEXT,
  entry_salt TEXT,
  exit_salt TEXT,
  key_version TEXT NOT NULL DEFAULT 'v1',
  entry_expires_at TIMESTAMPTZ,
  exit_expires_at TIMESTAMPTZ,
  entry_used_at TIMESTAMPTZ,
  exit_used_at TIMESTAMPTZ,
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  locked_until TIMESTAMPTZ,
  reissue_count INTEGER NOT NULL DEFAULT 0 CHECK (reissue_count >= 0),
  last_reissued_at TIMESTAMPTZ,
  qr_entry_jti TEXT,
  qr_exit_jti TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.booking_gate_otps ENABLE ROW LEVEL SECURITY;

-- Deliberately NO SELECT/INSERT/UPDATE/DELETE policies for anon or authenticated.
-- Only service_role (backend server / Edge Function) may touch HMAC verifiers and salts.
REVOKE ALL ON TABLE public.booking_gate_otps FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.booking_gate_otps TO service_role;

CREATE INDEX IF NOT EXISTS idx_booking_gate_otps_locked
  ON public.booking_gate_otps (locked_until)
  WHERE locked_until IS NOT NULL;

DROP TRIGGER IF EXISTS trg_booking_gate_otps_updated_at ON public.booking_gate_otps;
CREATE TRIGGER trg_booking_gate_otps_updated_at
  BEFORE UPDATE ON public.booking_gate_otps
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Clear any legacy plaintext OTP values from bookings table
UPDATE public.bookings
SET entry_otp = NULL, exit_otp = NULL
WHERE entry_otp IS NOT NULL OR exit_otp IS NOT NULL;

-- Prevent future plaintext OTP writes onto public.bookings
CREATE OR REPLACE FUNCTION public.scrub_plaintext_booking_otps()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  NEW.entry_otp := NULL;
  NEW.exit_otp := NULL;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_bookings_scrub_plaintext_otps ON public.bookings;
CREATE TRIGGER trg_bookings_scrub_plaintext_otps
  BEFORE INSERT OR UPDATE OF entry_otp, exit_otp ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.scrub_plaintext_booking_otps();

-- Restrict legacy verify_gate_otp RPC from authenticated clients so plaintext path is closed
REVOKE ALL ON FUNCTION public.verify_gate_otp(UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_gate_otp(UUID, TEXT, TEXT) TO service_role;

-- Update confirm_pay_at_facility so it does NOT generate or return plaintext OTPs via DB RPC.
-- OTP issuance happens strictly through the server HMAC endpoint (/api/gate/otp/issue).
CREATE OR REPLACE FUNCTION public.confirm_pay_at_facility(p_booking_id UUID)
RETURNS TABLE(
  ok BOOLEAN,
  booking_status TEXT,
  payment_status TEXT,
  cash_payment_status TEXT,
  entry_otp TEXT,
  exit_otp TEXT,
  error_code TEXT,
  error_message TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_caller_uid UUID;
  v_booking public.bookings;
  v_listing public.parking_listings;
BEGIN
  v_caller_uid := auth.uid();
  IF v_caller_uid IS NULL THEN
    RETURN QUERY SELECT FALSE, NULL::TEXT, NULL::TEXT, NULL::TEXT, NULL::TEXT, NULL::TEXT, 'UNAUTHORIZED', 'Sign in required.';
    RETURN;
  END IF;

  IF NOT public.is_account_active(v_caller_uid) THEN
    RETURN QUERY SELECT FALSE, NULL::TEXT, NULL::TEXT, NULL::TEXT, NULL::TEXT, NULL::TEXT, 'ACCOUNT_SUSPENDED', 'Account is suspended or deactivated.';
    RETURN;
  END IF;

  SELECT * INTO v_booking
  FROM public.bookings
  WHERE id = p_booking_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, NULL::TEXT, NULL::TEXT, NULL::TEXT, NULL::TEXT, NULL::TEXT, 'NOT_FOUND', 'Booking not found.';
    RETURN;
  END IF;

  IF v_booking.driver_user_id <> v_caller_uid THEN
    RETURN QUERY SELECT FALSE, NULL::TEXT, NULL::TEXT, NULL::TEXT, NULL::TEXT, NULL::TEXT, 'FORBIDDEN', 'Only the booking driver may confirm pay-at-facility.';
    RETURN;
  END IF;

  IF v_booking.booking_status IN ('cancelled', 'expired', 'completed') THEN
    RETURN QUERY SELECT FALSE, v_booking.booking_status, v_booking.payment_status, v_booking.cash_payment_status, NULL::TEXT, NULL::TEXT, 'INVALID_BOOKING_STATE', 'Booking is no longer eligible for pay-at-facility.';
    RETURN;
  END IF;

  SELECT * INTO v_listing FROM public.parking_listings WHERE id = v_booking.listing_id;

  UPDATE public.bookings
  SET
    booking_status = 'confirmed',
    payment_status = 'cash_pending',
    payment_sub_status = 'cash_pending',
    cash_payment_status = 'cash_due',
    payment_method = 'cash',
    entry_otp = NULL,
    exit_otp = NULL,
    expires_at = NULL
  WHERE id = p_booking_id;

  UPDATE public.booking_holds
  SET hold_status = 'converted'
  WHERE booking_id = p_booking_id
    AND hold_status = 'active';

  INSERT INTO public.cash_collection_ledger (
    booking_id, listing_id, owner_user_id,
    collected_amount, commission_due_amount, net_owner_cash,
    collection_status
  )
  VALUES (
    p_booking_id,
    v_booking.listing_id,
    COALESCE(v_listing.owner_user_id, v_caller_uid),
    v_booking.total_amount,
    ROUND(v_booking.base_amount * 0.08, 2),
    ROUND(v_booking.total_amount - ROUND(v_booking.base_amount * 0.08, 2), 2),
    'pending_collection'
  )
  ON CONFLICT DO NOTHING;

  -- entry_otp and exit_otp are intentionally NULL; driver fetches CSPRNG OTP from server /api/gate/otp/issue
  RETURN QUERY SELECT
    TRUE,
    'confirmed'::TEXT,
    'cash_pending'::TEXT,
    'cash_due'::TEXT,
    NULL::TEXT,
    NULL::TEXT,
    NULL::TEXT,
    NULL::TEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.confirm_pay_at_facility(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_pay_at_facility(UUID) TO authenticated;

-- Service-role atomic transition helper called after server HMAC verification succeeds
CREATE OR REPLACE FUNCTION public.apply_verified_gate_action(
  p_booking_id UUID,
  p_action_type TEXT
)
RETURNS TABLE(
  ok BOOLEAN,
  booking_status TEXT,
  chargeable_overtime_minutes INTEGER,
  extra_time_charge NUMERIC,
  verified_at TIMESTAMPTZ,
  error_code TEXT,
  error_message TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_booking public.bookings;
  v_now TIMESTAMPTZ := NOW();
  v_overstay_mins INTEGER := 0;
  v_chargeable_mins INTEGER := 0;
  v_hourly_rate NUMERIC := 0;
  v_extra_charge NUMERIC := 0;
BEGIN
  IF p_action_type NOT IN ('entry', 'exit') THEN
    RETURN QUERY SELECT FALSE, NULL::TEXT, 0, 0::NUMERIC, NULL::TIMESTAMPTZ, 'INVALID_ACTION', 'Action must be entry or exit.';
    RETURN;
  END IF;

  SELECT * INTO v_booking
  FROM public.bookings
  WHERE id = p_booking_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, NULL::TEXT, 0, 0::NUMERIC, NULL::TIMESTAMPTZ, 'NOT_FOUND', 'Booking not found.';
    RETURN;
  END IF;

  IF p_action_type = 'entry' THEN
    IF v_booking.booking_status <> 'confirmed' OR v_booking.entry_verified_at IS NOT NULL THEN
      RETURN QUERY SELECT FALSE, v_booking.booking_status, 0, 0::NUMERIC, NULL::TIMESTAMPTZ, 'INVALID_ENTRY_STATE', 'Booking must be confirmed and not already entered.';
      RETURN;
    END IF;

    UPDATE public.bookings
    SET
      booking_status = 'active',
      entry_verified_at = v_now,
      otp_attempts = 0,
      otp_locked_until = NULL
    WHERE id = p_booking_id;

    UPDATE public.booking_gate_otps
    SET entry_used_at = v_now, attempt_count = 0, locked_until = NULL
    WHERE booking_id = p_booking_id;

    RETURN QUERY SELECT TRUE, 'active'::TEXT, 0, 0::NUMERIC, v_now, NULL::TEXT, NULL::TEXT;
    RETURN;
  END IF;

  IF v_booking.booking_status <> 'active' OR v_booking.exit_verified_at IS NOT NULL THEN
    RETURN QUERY SELECT FALSE, v_booking.booking_status, 0, 0::NUMERIC, NULL::TIMESTAMPTZ, 'INVALID_EXIT_STATE', 'Booking must be active inside facility to verify exit.';
    RETURN;
  END IF;

  v_overstay_mins := GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (v_now - v_booking.end_datetime)) / 60)::INT);
  IF v_overstay_mins > 10 THEN
    v_chargeable_mins := v_overstay_mins - 10;
    SELECT pp.amount INTO v_hourly_rate
    FROM public.parking_pricing pp
    WHERE pp.listing_id = v_booking.listing_id
      AND pp.vehicle_category = v_booking.vehicle_category
      AND pp.pricing_unit = 'hourly'
      AND pp.is_active = TRUE
    ORDER BY pp.created_at DESC
    LIMIT 1;

    IF v_hourly_rate IS NULL OR v_hourly_rate <= 0 THEN
      v_hourly_rate := ROUND(
        v_booking.base_amount / GREATEST(1::NUMERIC, (EXTRACT(EPOCH FROM (v_booking.end_datetime - v_booking.start_datetime)) / 3600.0)::NUMERIC),
        2
      );
    END IF;

    v_extra_charge := ROUND(((v_hourly_rate * 1.10) * v_chargeable_mins / 60.0)::NUMERIC, 2);
  END IF;

  UPDATE public.bookings
  SET
    booking_status = 'completed',
    exit_verified_at = v_now,
    chargeable_overtime_minutes = v_chargeable_mins,
    extra_time_charge = v_extra_charge,
    otp_attempts = 0,
    otp_locked_until = NULL
  WHERE id = p_booking_id;

  UPDATE public.booking_gate_otps
  SET exit_used_at = v_now, attempt_count = 0, locked_until = NULL
  WHERE booking_id = p_booking_id;

  RETURN QUERY SELECT TRUE, 'completed'::TEXT, v_chargeable_mins, v_extra_charge, v_now, NULL::TEXT, NULL::TEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.apply_verified_gate_action(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_verified_gate_action(UUID, TEXT) TO service_role;

-- -----------------------------------------------------------------------------
-- 3. MANDATORY ADMIN MFA METADATA & HASHED RECOVERY CODES
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admin_mfa_factors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_account_id UUID NOT NULL REFERENCES public.admin_accounts(id) ON DELETE CASCADE,
  factor_type TEXT NOT NULL DEFAULT 'totp' CHECK (factor_type IN ('totp', 'webauthn')),
  provider_factor_id TEXT,
  friendly_name TEXT NOT NULL DEFAULT 'Primary Authenticator',
  status TEXT NOT NULL DEFAULT 'unverified' CHECK (status IN ('unverified', 'verified', 'revoked')),
  verified_at TIMESTAMPTZ,
  last_reauth_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.admin_mfa_factors ENABLE ROW LEVEL SECURITY;

CREATE POLICY "admin_mfa_factors_select_own"
  ON public.admin_mfa_factors
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.admin_accounts a
      WHERE a.id = admin_mfa_factors.admin_account_id
        AND a.user_id = auth.uid()
        AND a.status = 'active'
    )
  );

REVOKE INSERT, UPDATE, DELETE ON TABLE public.admin_mfa_factors FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.admin_mfa_factors TO service_role;

DROP TRIGGER IF EXISTS trg_admin_mfa_factors_updated_at ON public.admin_mfa_factors;
CREATE TRIGGER trg_admin_mfa_factors_updated_at
  BEFORE UPDATE ON public.admin_mfa_factors
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.admin_mfa_recovery_codes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_account_id UUID NOT NULL REFERENCES public.admin_accounts(id) ON DELETE CASCADE,
  batch_id UUID NOT NULL,
  code_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.admin_mfa_recovery_codes ENABLE ROW LEVEL SECURITY;

-- Recovery code hashes are strictly server-only; never readable by clients.
REVOKE ALL ON TABLE public.admin_mfa_recovery_codes FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.admin_mfa_recovery_codes TO service_role;

CREATE INDEX IF NOT EXISTS idx_admin_mfa_recovery_codes_account
  ON public.admin_mfa_recovery_codes (admin_account_id, used_at);

-- -----------------------------------------------------------------------------
-- 4. ROLE ASSIGNMENT & APPROVAL GOVERNANCE
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.role_approval_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  requested_role TEXT NOT NULL CHECK (requested_role IN ('individual_owner', 'business_partner')),
  status TEXT NOT NULL DEFAULT 'pending_review' CHECK (status IN ('pending_review', 'approved', 'rejected', 'revoked')),
  organization_name TEXT,
  justification TEXT,
  supporting_metadata JSONB NOT NULL DEFAULT '{}'::JSONB,
  reviewed_by_admin_id UUID REFERENCES public.admin_accounts(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  review_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.role_approval_requests ENABLE ROW LEVEL SECURITY;

CREATE POLICY "role_approval_requests_select_own"
  ON public.role_approval_requests
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

CREATE POLICY "role_approval_requests_insert_own_pending"
  ON public.role_approval_requests
  FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND status = 'pending_review'
    AND public.is_account_active(auth.uid())
  );

REVOKE UPDATE, DELETE ON TABLE public.role_approval_requests FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.role_approval_requests TO service_role;

CREATE INDEX IF NOT EXISTS idx_role_approval_requests_status
  ON public.role_approval_requests (status, created_at DESC);

DROP TRIGGER IF EXISTS trg_role_approval_requests_updated_at ON public.role_approval_requests;
CREATE TRIGGER trg_role_approval_requests_updated_at
  BEFORE UPDATE ON public.role_approval_requests
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Prevent direct self-assignment of admin, individual_owner, or business_partner.
-- Must run SECURITY INVOKER so auth.role() / session_user cannot be spoofed by function ownership.
CREATE OR REPLACE FUNCTION public.enforce_role_assignment_governance()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
BEGIN
  -- Only trusted server/service_role or non-JWT database admin sessions bypass self-reg restriction
  IF COALESCE(auth.role(), '') = 'service_role'
     OR (auth.uid() IS NULL AND session_user IN ('postgres', 'supabase_admin')) THEN
    RETURN NEW;
  END IF;

  IF NOT public.is_account_active(auth.uid()) THEN
    RAISE EXCEPTION 'ACCOUNT_SUSPENDED: Suspended accounts cannot modify role assignments.';
  END IF;

  IF NEW.role = 'admin' THEN
    RAISE EXCEPTION 'FORBIDDEN: Admin role can only be granted through privileged IAM governance.';
  END IF;

  IF NEW.role IN ('individual_owner', 'business_partner') THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.role_approval_requests r
      WHERE r.user_id = NEW.user_id
        AND r.requested_role = NEW.role
        AND r.status = 'approved'
    ) THEN
      RAISE EXCEPTION 'APPROVAL_REQUIRED: % role requires administrator approval before activation.', NEW.role;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_user_roles_governance ON public.user_roles;
CREATE TRIGGER trg_user_roles_governance
  BEFORE INSERT ON public.user_roles
  FOR EACH ROW EXECUTE FUNCTION public.enforce_role_assignment_governance();

-- -----------------------------------------------------------------------------
-- 5. DEDICATED AUTHENTICATION & SECURITY EVENT LOGS (Append-only)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.auth_event_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_type TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'warning', 'critical')),
  outcome TEXT NOT NULL CHECK (outcome IN ('success', 'failure', 'blocked')),
  actor_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_email TEXT,
  target_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  facility_id UUID REFERENCES public.parking_listings(id) ON DELETE SET NULL,
  ip_hash TEXT,
  user_agent_summary TEXT,
  reason_code TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.auth_event_logs ENABLE ROW LEVEL SECURITY;

-- Only active admins with audit_logs view permission or principal admin can read auth events
CREATE POLICY "auth_event_logs_select_admin"
  ON public.auth_event_logs
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.admin_accounts a
      WHERE a.user_id = auth.uid()
        AND a.status = 'active'
        AND (
          a.tier = 'principal_admin'
          OR EXISTS (
            SELECT 1 FROM public.admin_permission_assignments pa
            WHERE pa.admin_account_id = a.id
              AND pa.is_active = TRUE
              AND pa.module_key IN ('iam', 'monitoring')
              AND 'view' = ANY(pa.allowed_actions)
          )
        )
    )
  );

REVOKE INSERT, UPDATE, DELETE ON TABLE public.auth_event_logs FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.auth_event_logs TO service_role;

CREATE INDEX IF NOT EXISTS idx_auth_event_logs_type_created
  ON public.auth_event_logs (event_type, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_auth_event_logs_actor_created
  ON public.auth_event_logs (actor_user_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.prevent_auth_event_log_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  RAISE EXCEPTION 'IMMUTABLE_RECORD: auth_event_logs records cannot be modified or deleted.';
END;
$$;

DROP TRIGGER IF EXISTS trg_auth_event_logs_immutable ON public.auth_event_logs;
CREATE TRIGGER trg_auth_event_logs_immutable
  BEFORE UPDATE OR DELETE ON public.auth_event_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_auth_event_log_mutation();

-- -----------------------------------------------------------------------------
-- 6. AUDIT LOG INTEGRITY — SHA-256 HASH CHAINING
-- Note: An in-database hash chain detects tampering by standard application roles
-- or partial row edits, but does NOT by itself defeat a compromised PostgreSQL
-- superuser who can rewrite the entire chain. Pair with external anchor export.
-- -----------------------------------------------------------------------------
ALTER TABLE public.admin_audit_logs
  ADD COLUMN IF NOT EXISTS sequence_no BIGSERIAL,
  ADD COLUMN IF NOT EXISTS prev_hash TEXT,
  ADD COLUMN IF NOT EXISTS entry_hash TEXT;

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_seq
  ON public.admin_audit_logs (sequence_no ASC);

CREATE OR REPLACE FUNCTION public.chain_admin_audit_log_hash()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, extensions
AS $$
DECLARE
  v_prev_hash TEXT;
  v_payload TEXT;
BEGIN
  -- Serialize chain appends to preserve linear ordering
  PERFORM pg_advisory_xact_lock(724918201);

  SELECT l.entry_hash INTO v_prev_hash
  FROM public.admin_audit_logs l
  WHERE l.entry_hash IS NOT NULL
  ORDER BY l.sequence_no DESC
  LIMIT 1;

  NEW.prev_hash := COALESCE(v_prev_hash, 'GENESIS');
  v_payload := CONCAT_WS(
    '|',
    NEW.prev_hash,
    COALESCE(NEW.id::TEXT, ''),
    COALESCE(NEW.actor_admin_id::TEXT, ''),
    COALESCE(NEW.actor_user_id::TEXT, ''),
    COALESCE(NEW.action_type, ''),
    COALESCE(NEW.target_admin_id::TEXT, ''),
    COALESCE(NEW.target_user_id::TEXT, ''),
    COALESCE(NEW.reason, ''),
    COALESCE(NEW.before_state::TEXT, ''),
    COALESCE(NEW.after_state::TEXT, ''),
    COALESCE(to_char(NEW.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), '')
  );
  NEW.entry_hash := encode(digest(v_payload, 'sha256'), 'hex');
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_admin_audit_logs_hash_chain ON public.admin_audit_logs;
CREATE TRIGGER trg_admin_audit_logs_hash_chain
  BEFORE INSERT ON public.admin_audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.chain_admin_audit_log_hash();

CREATE OR REPLACE FUNCTION public.verify_admin_audit_chain()
RETURNS TABLE(
  ok BOOLEAN,
  checked_count BIGINT,
  broken_at_id UUID,
  latest_sequence_no BIGINT,
  latest_entry_hash TEXT,
  reason TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, extensions
AS $$
DECLARE
  v_row RECORD;
  v_expected_prev TEXT := 'GENESIS';
  v_expected_hash TEXT;
  v_payload TEXT;
  v_count BIGINT := 0;
  v_latest_seq BIGINT := NULL;
  v_latest_hash TEXT := NULL;
BEGIN
  FOR v_row IN
    SELECT *
    FROM public.admin_audit_logs
    WHERE entry_hash IS NOT NULL
    ORDER BY sequence_no ASC
  LOOP
    v_count := v_count + 1;
    IF v_row.prev_hash IS DISTINCT FROM v_expected_prev THEN
      RETURN QUERY SELECT FALSE, v_count, v_row.id, v_row.sequence_no, v_row.entry_hash, 'PREV_HASH_MISMATCH';
      RETURN;
    END IF;

    v_payload := CONCAT_WS(
      '|',
      v_row.prev_hash,
      COALESCE(v_row.id::TEXT, ''),
      COALESCE(v_row.actor_admin_id::TEXT, ''),
      COALESCE(v_row.actor_user_id::TEXT, ''),
      COALESCE(v_row.action_type, ''),
      COALESCE(v_row.target_admin_id::TEXT, ''),
      COALESCE(v_row.target_user_id::TEXT, ''),
      COALESCE(v_row.reason, ''),
      COALESCE(v_row.before_state::TEXT, ''),
      COALESCE(v_row.after_state::TEXT, ''),
      COALESCE(to_char(v_row.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), '')
    );
    v_expected_hash := encode(digest(v_payload, 'sha256'), 'hex');

    IF v_row.entry_hash IS DISTINCT FROM v_expected_hash THEN
      RETURN QUERY SELECT FALSE, v_count, v_row.id, v_row.sequence_no, v_row.entry_hash, 'ENTRY_HASH_MISMATCH';
      RETURN;
    END IF;

    v_expected_prev := v_row.entry_hash;
    v_latest_seq := v_row.sequence_no;
    v_latest_hash := v_row.entry_hash;
  END LOOP;

  RETURN QUERY SELECT TRUE, v_count, NULL::UUID, v_latest_seq, v_latest_hash, NULL::TEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.verify_admin_audit_chain() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_admin_audit_chain() TO service_role;

-- -----------------------------------------------------------------------------
-- 7. MACHINE & PARTNER IDENTITY FOUNDATION (Scoped, non-admin, revocable)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.machine_identities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id UUID REFERENCES public.parking_listings(id) ON DELETE CASCADE,
  identity_name TEXT NOT NULL,
  identity_type TEXT NOT NULL CHECK (identity_type IN ('anpr_camera', 'boom_barrier', 'ev_charger', 'partner_api', 'edge_gateway')),
  client_id TEXT NOT NULL UNIQUE,
  credential_hash TEXT NOT NULL,
  credential_salt TEXT NOT NULL,
  public_key_pem TEXT,
  allowed_scopes TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'revoked', 'expired')),
  key_version INTEGER NOT NULL DEFAULT 1,
  expires_at TIMESTAMPTZ,
  rotated_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  created_by_admin_id UUID REFERENCES public.admin_accounts(id) ON DELETE SET NULL,
  last_used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_machine_no_admin_scope CHECK (NOT ('admin' = ANY(allowed_scopes)) AND NOT ('*' = ANY(allowed_scopes)))
);

ALTER TABLE public.machine_identities ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.machine_identities FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.machine_identities TO service_role;

DROP TRIGGER IF EXISTS trg_machine_identities_updated_at ON public.machine_identities;
CREATE TRIGGER trg_machine_identities_updated_at
  BEFORE UPDATE ON public.machine_identities
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.machine_integration_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  machine_identity_id UUID REFERENCES public.machine_identities(id) ON DELETE SET NULL,
  client_id TEXT NOT NULL,
  facility_id UUID REFERENCES public.parking_listings(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  scope_used TEXT,
  outcome TEXT NOT NULL CHECK (outcome IN ('success', 'denied', 'error')),
  ip_hash TEXT,
  details JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.machine_integration_audit_logs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.machine_integration_audit_logs FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.machine_integration_audit_logs TO service_role;

CREATE INDEX IF NOT EXISTS idx_machine_audit_logs_identity_created
  ON public.machine_integration_audit_logs (machine_identity_id, created_at DESC);
