-- =============================================================================
-- MIGRATION 0022: SYSTEM 01 RELEASE 1 — CRITICAL SECURITY REMEDIATION
-- Forward-only migration (preserves historical migrations 0001-0021 intact).
--
-- Remediations:
--   1. Fix public.mark_cash_payment_collected(UUID) to use real 0007
--      cash_collection_ledger columns (collected_amount, commission_due_amount,
--      net_owner_cash, collection_status, collector_user_id).
--   2. Extend trg_user_roles_governance to BEFORE INSERT OR UPDATE so role
--      escalation via UPDATE is also blocked.
--   3. Extend public.booking_gate_otps with facility_id, qr_entry_consumed_at,
--      qr_exit_consumed_at, and qr_revoked_at for strict single-use QR binding.
--   4. Add atomic FOR UPDATE RPCs (service_role only):
--        - public.upsert_gate_otp_atomic (separates issue vs reissue, enforces
--          reissue limit atomically, preserves active lockout on reissue)
--        - public.record_gate_otp_failure_atomic (atomic +1 attempt & lockout)
--        - public.consume_gate_qr_and_transition (atomic jti + facility check,
--          single-use QR consumption, 10-min grace + 1.10x overtime billing)
--      and harden public.apply_verified_gate_action to check locked_until and
--      single-use flags under FOR UPDATE lock.
--   5. Add public.gate_verification_challenges for driver-private OTP
--      verification without ever exposing driver OTPs to facility staff.
--   6. Add public.audit_anchor_exports for honest external WORM/SIEM anchor
--      delivery tracking and failure alerting.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. FIX mark_cash_payment_collected TO MATCH 0007 cash_collection_ledger SCHEMA
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.mark_cash_payment_collected(p_booking_id UUID)
RETURNS TABLE(ok BOOLEAN, payment_status TEXT, cash_payment_status TEXT, error_code TEXT, error_message TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_caller_uid UUID;
  v_booking public.bookings;
  v_ledger public.cash_collection_ledger;
  v_final_amount NUMERIC(10, 2);
  v_commission NUMERIC(10, 2);
  v_net_owner NUMERIC(10, 2);
BEGIN
  v_caller_uid := auth.uid();
  IF v_caller_uid IS NULL THEN
    RETURN QUERY SELECT FALSE, NULL::TEXT, NULL::TEXT, 'UNAUTHORIZED', 'Sign in required.';
    RETURN;
  END IF;

  IF NOT public.is_account_active(v_caller_uid) THEN
    RETURN QUERY SELECT FALSE, NULL::TEXT, NULL::TEXT, 'ACCOUNT_SUSPENDED', 'Account is suspended or deactivated.';
    RETURN;
  END IF;

  SELECT * INTO v_booking
  FROM public.bookings
  WHERE id = p_booking_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, NULL::TEXT, NULL::TEXT, 'NOT_FOUND', 'Booking not found.';
    RETURN;
  END IF;

  IF NOT (
    public.owns_listing(v_booking.listing_id)
    OR public.has_facility_permission(v_booking.listing_id, 'manage_bookings')
    OR public.has_scoped_admin_for_listing('earnings', 'edit', v_booking.listing_id)
  ) THEN
    RETURN QUERY SELECT FALSE, v_booking.payment_status, v_booking.cash_payment_status, 'FORBIDDEN', 'Unauthorized to settle cash ledger.';
    RETURN;
  END IF;

  UPDATE public.bookings
  SET
    payment_status = 'cash_collected',
    payment_sub_status = 'cash_collected',
    cash_payment_status = 'paid_cash'
  WHERE id = p_booking_id;

  SELECT * INTO v_ledger
  FROM public.cash_collection_ledger
  WHERE booking_id = p_booking_id
  FOR UPDATE;

  v_final_amount := ROUND(GREATEST(0.01::NUMERIC, COALESCE(v_booking.total_amount, 0) + COALESCE(v_booking.extra_time_charge, 0)), 2);

  IF FOUND THEN
    v_commission := GREATEST(0::NUMERIC, COALESCE(v_ledger.commission_due_amount, 0));
    v_net_owner := ROUND(GREATEST(0::NUMERIC, v_final_amount - v_commission), 2);

    UPDATE public.cash_collection_ledger
    SET
      collected_amount = v_final_amount,
      net_owner_cash = v_net_owner,
      collection_status = 'collected',
      collector_user_id = v_caller_uid,
      collected_at = NOW()
    WHERE booking_id = p_booking_id;
  END IF;

  RETURN QUERY SELECT TRUE, 'cash_collected'::TEXT, 'paid_cash'::TEXT, NULL::TEXT, NULL::TEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.mark_cash_payment_collected(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_cash_payment_collected(UUID) TO authenticated;

-- -----------------------------------------------------------------------------
-- 2. EXTEND ROLE GOVERNANCE TRIGGER TO COVER BOTH INSERT AND UPDATE
-- -----------------------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_user_roles_governance ON public.user_roles;
CREATE TRIGGER trg_user_roles_governance
  BEFORE INSERT OR UPDATE ON public.user_roles
  FOR EACH ROW EXECUTE FUNCTION public.enforce_role_assignment_governance();

-- -----------------------------------------------------------------------------
-- 3. EXTEND booking_gate_otps FOR FACILITY BINDING & SINGLE-USE QR CONSUMPTION
-- -----------------------------------------------------------------------------
ALTER TABLE public.booking_gate_otps
  ADD COLUMN IF NOT EXISTS facility_id UUID REFERENCES public.parking_listings(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS qr_entry_consumed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS qr_exit_consumed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS qr_revoked_at TIMESTAMPTZ;

UPDATE public.booking_gate_otps o
SET facility_id = b.listing_id
FROM public.bookings b
WHERE o.booking_id = b.id
  AND o.facility_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_booking_gate_otps_facility
  ON public.booking_gate_otps (facility_id);

CREATE INDEX IF NOT EXISTS idx_booking_gate_otps_qr_entry_jti
  ON public.booking_gate_otps (qr_entry_jti)
  WHERE qr_entry_jti IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_booking_gate_otps_qr_exit_jti
  ON public.booking_gate_otps (qr_exit_jti)
  WHERE qr_exit_jti IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 4. ATOMIC GATE OTP & QR RPCs (service_role ONLY, FOR UPDATE LOCKING)
-- -----------------------------------------------------------------------------

-- 4a. Separate initial issue vs explicit reissue atomically; never clear active lockout on reissue
CREATE OR REPLACE FUNCTION public.upsert_gate_otp_atomic(
  p_booking_id UUID,
  p_facility_id UUID,
  p_entry_otp_hmac TEXT,
  p_exit_otp_hmac TEXT,
  p_entry_salt TEXT,
  p_exit_salt TEXT,
  p_key_version TEXT,
  p_entry_expires_at TIMESTAMPTZ,
  p_exit_expires_at TIMESTAMPTZ,
  p_qr_entry_jti TEXT,
  p_qr_exit_jti TEXT,
  p_is_reissue BOOLEAN DEFAULT FALSE,
  p_max_reissues INTEGER DEFAULT 3
)
RETURNS TABLE(
  ok BOOLEAN,
  reissue_count INTEGER,
  locked_until TIMESTAMPTZ,
  error_code TEXT,
  error_message TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_booking public.bookings;
  v_existing public.booking_gate_otps;
  v_now TIMESTAMPTZ := NOW();
  v_next_reissues INTEGER := 0;
  v_preserved_lock TIMESTAMPTZ := NULL;
BEGIN
  SELECT * INTO v_booking
  FROM public.bookings
  WHERE id = p_booking_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, 0, NULL::TIMESTAMPTZ, 'NOT_FOUND', 'Booking not found.';
    RETURN;
  END IF;

  IF v_booking.booking_status NOT IN ('confirmed', 'active') THEN
    RETURN QUERY SELECT FALSE, 0, NULL::TIMESTAMPTZ, 'INVALID_BOOKING_STATE', 'Gate OTPs are only active for confirmed or active bookings.';
    RETURN;
  END IF;

  SELECT * INTO v_existing
  FROM public.booking_gate_otps
  WHERE booking_id = p_booking_id
  FOR UPDATE;

  IF FOUND THEN
    -- Preserve active brute-force lockout even on reissue so reissue cannot bypass lockout
    IF v_existing.locked_until IS NOT NULL AND v_existing.locked_until > v_now THEN
      v_preserved_lock := v_existing.locked_until;
    END IF;

    IF NOT p_is_reissue THEN
      IF v_existing.entry_otp_hmac IS NOT NULL OR v_existing.exit_otp_hmac IS NOT NULL THEN
        RETURN QUERY SELECT
          FALSE,
          v_existing.reissue_count,
          v_preserved_lock,
          'ALREADY_ISSUED',
          'Gate OTPs have already been issued for this booking. Use explicit reissue to rotate.';
        RETURN;
      END IF;
      v_next_reissues := v_existing.reissue_count;
    ELSE
      IF v_preserved_lock IS NOT NULL THEN
        RETURN QUERY SELECT
          FALSE,
          v_existing.reissue_count,
          v_preserved_lock,
          'OTP_LOCKED',
          'Gate OTP is temporarily locked. Reissue is blocked until the lockout expires.';
        RETURN;
      END IF;

      IF v_existing.reissue_count >= GREATEST(1, p_max_reissues) THEN
        RETURN QUERY SELECT
          FALSE,
          v_existing.reissue_count,
          v_preserved_lock,
          'REISSUE_LIMIT_REACHED',
          'Maximum OTP reissue limit reached for this booking.';
        RETURN;
      END IF;
      v_next_reissues := v_existing.reissue_count + 1;
    END IF;

    UPDATE public.booking_gate_otps
    SET
      facility_id = COALESCE(p_facility_id, v_booking.listing_id),
      entry_otp_hmac = p_entry_otp_hmac,
      exit_otp_hmac = p_exit_otp_hmac,
      entry_salt = p_entry_salt,
      exit_salt = p_exit_salt,
      key_version = p_key_version,
      entry_expires_at = p_entry_expires_at,
      exit_expires_at = p_exit_expires_at,
      entry_used_at = CASE WHEN v_booking.booking_status = 'confirmed' THEN v_existing.entry_used_at ELSE v_existing.entry_used_at END,
      exit_used_at = v_existing.exit_used_at,
      attempt_count = CASE WHEN v_preserved_lock IS NOT NULL THEN v_existing.attempt_count ELSE 0 END,
      locked_until = v_preserved_lock,
      reissue_count = v_next_reissues,
      last_reissued_at = CASE WHEN p_is_reissue THEN v_now ELSE v_existing.last_reissued_at END,
      qr_entry_jti = p_qr_entry_jti,
      qr_exit_jti = p_qr_exit_jti,
      qr_entry_consumed_at = CASE WHEN v_existing.entry_used_at IS NOT NULL THEN v_existing.qr_entry_consumed_at ELSE NULL END,
      qr_exit_consumed_at = CASE WHEN v_existing.exit_used_at IS NOT NULL THEN v_existing.qr_exit_consumed_at ELSE NULL END,
      qr_revoked_at = CASE WHEN p_is_reissue THEN v_now ELSE v_existing.qr_revoked_at END
    WHERE booking_id = p_booking_id;

    RETURN QUERY SELECT TRUE, v_next_reissues, v_preserved_lock, NULL::TEXT, NULL::TEXT;
    RETURN;
  END IF;

  IF p_is_reissue THEN
    RETURN QUERY SELECT FALSE, 0, NULL::TIMESTAMPTZ, 'OTP_NOT_ISSUED', 'Cannot reissue before initial gate OTP issuance.';
    RETURN;
  END IF;

  INSERT INTO public.booking_gate_otps (
    booking_id,
    facility_id,
    entry_otp_hmac,
    exit_otp_hmac,
    entry_salt,
    exit_salt,
    key_version,
    entry_expires_at,
    exit_expires_at,
    entry_used_at,
    exit_used_at,
    attempt_count,
    locked_until,
    reissue_count,
    last_reissued_at,
    qr_entry_jti,
    qr_exit_jti,
    qr_entry_consumed_at,
    qr_exit_consumed_at,
    qr_revoked_at
  )
  VALUES (
    p_booking_id,
    COALESCE(p_facility_id, v_booking.listing_id),
    p_entry_otp_hmac,
    p_exit_otp_hmac,
    p_entry_salt,
    p_exit_salt,
    p_key_version,
    p_entry_expires_at,
    p_exit_expires_at,
    NULL,
    NULL,
    0,
    NULL,
    0,
    NULL,
    p_qr_entry_jti,
    p_qr_exit_jti,
    NULL,
    NULL,
    NULL
  );

  RETURN QUERY SELECT TRUE, 0, NULL::TIMESTAMPTZ, NULL::TEXT, NULL::TEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.upsert_gate_otp_atomic(UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, TEXT, BOOLEAN, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_gate_otp_atomic(UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, TEXT, BOOLEAN, INTEGER) TO service_role;

-- 4b. Atomic OTP failed-attempt counter & 15-minute lockout
CREATE OR REPLACE FUNCTION public.record_gate_otp_failure_atomic(
  p_booking_id UUID,
  p_max_attempts INTEGER DEFAULT 5,
  p_lockout_minutes INTEGER DEFAULT 15
)
RETURNS TABLE(
  attempt_count INTEGER,
  locked_until TIMESTAMPTZ,
  is_locked BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_row public.booking_gate_otps;
  v_now TIMESTAMPTZ := NOW();
  v_next_attempts INTEGER;
  v_next_lock TIMESTAMPTZ;
BEGIN
  SELECT * INTO v_row
  FROM public.booking_gate_otps
  WHERE booking_id = p_booking_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN QUERY SELECT 0, NULL::TIMESTAMPTZ, FALSE;
    RETURN;
  END IF;

  IF v_row.locked_until IS NOT NULL AND v_row.locked_until > v_now THEN
    RETURN QUERY SELECT v_row.attempt_count, v_row.locked_until, TRUE;
    RETURN;
  END IF;

  v_next_attempts := COALESCE(v_row.attempt_count, 0) + 1;
  IF v_next_attempts >= GREATEST(1, p_max_attempts) THEN
    v_next_lock := v_now + make_interval(mins => GREATEST(1, p_lockout_minutes));
  ELSE
    v_next_lock := NULL;
  END IF;

  UPDATE public.booking_gate_otps
  SET attempt_count = v_next_attempts,
      locked_until = v_next_lock
  WHERE booking_id = p_booking_id;

  UPDATE public.bookings
  SET otp_attempts = v_next_attempts,
      otp_locked_until = v_next_lock
  WHERE id = p_booking_id;

  RETURN QUERY SELECT v_next_attempts, v_next_lock, (v_next_lock IS NOT NULL);
END;
$$;

REVOKE ALL ON FUNCTION public.record_gate_otp_failure_atomic(UUID, INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_gate_otp_failure_atomic(UUID, INTEGER, INTEGER) TO service_role;

-- 4c. Harden apply_verified_gate_action with locked_until & single-use OTP/QR checks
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
  v_otp public.booking_gate_otps;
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

  SELECT * INTO v_otp
  FROM public.booking_gate_otps
  WHERE booking_id = p_booking_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, v_booking.booking_status, 0, 0::NUMERIC, NULL::TIMESTAMPTZ, 'OTP_NOT_ISSUED', 'No active gate credentials found for this booking.';
    RETURN;
  END IF;

  IF v_otp.locked_until IS NOT NULL AND v_otp.locked_until > v_now THEN
    RETURN QUERY SELECT FALSE, v_booking.booking_status, 0, 0::NUMERIC, NULL::TIMESTAMPTZ, 'OTP_LOCKED', 'OTP verification is temporarily locked.';
    RETURN;
  END IF;

  IF p_action_type = 'entry' THEN
    IF v_otp.entry_used_at IS NOT NULL OR v_otp.qr_entry_consumed_at IS NOT NULL THEN
      RETURN QUERY SELECT FALSE, v_booking.booking_status, 0, 0::NUMERIC, NULL::TIMESTAMPTZ, 'OTP_ALREADY_USED', 'This entry credential has already been consumed.';
      RETURN;
    END IF;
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
    SET entry_used_at = v_now,
        qr_entry_consumed_at = v_now,
        attempt_count = 0,
        locked_until = NULL
    WHERE booking_id = p_booking_id;

    RETURN QUERY SELECT TRUE, 'active'::TEXT, 0, 0::NUMERIC, v_now, NULL::TEXT, NULL::TEXT;
    RETURN;
  END IF;

  IF v_otp.exit_used_at IS NOT NULL OR v_otp.qr_exit_consumed_at IS NOT NULL THEN
    RETURN QUERY SELECT FALSE, v_booking.booking_status, 0, 0::NUMERIC, NULL::TIMESTAMPTZ, 'OTP_ALREADY_USED', 'This exit credential has already been consumed.';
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
  SET exit_used_at = v_now,
      qr_exit_consumed_at = v_now,
      attempt_count = 0,
      locked_until = NULL
  WHERE booking_id = p_booking_id;

  RETURN QUERY SELECT TRUE, 'completed'::TEXT, v_chargeable_mins, v_extra_charge, v_now, NULL::TEXT, NULL::TEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.apply_verified_gate_action(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_verified_gate_action(UUID, TEXT) TO service_role;

-- 4d. Atomic signed QR token consumption + facility check + gate state transition
CREATE OR REPLACE FUNCTION public.consume_gate_qr_and_transition(
  p_booking_id UUID,
  p_facility_id UUID,
  p_action_type TEXT,
  p_jti TEXT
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
  v_otp public.booking_gate_otps;
  v_expected_jti TEXT;
  v_now TIMESTAMPTZ := NOW();
  v_overstay_mins INTEGER := 0;
  v_chargeable_mins INTEGER := 0;
  v_hourly_rate NUMERIC := 0;
  v_extra_charge NUMERIC := 0;
BEGIN
  IF p_action_type NOT IN ('entry', 'exit') OR NULLIF(TRIM(COALESCE(p_jti, '')), '') IS NULL THEN
    RETURN QUERY SELECT FALSE, NULL::TEXT, 0, 0::NUMERIC, NULL::TIMESTAMPTZ, 'INVALID_QR_PAYLOAD', 'Valid actionType and jti are required.';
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

  IF p_facility_id IS NOT NULL AND v_booking.listing_id <> p_facility_id THEN
    RETURN QUERY SELECT FALSE, v_booking.booking_status, 0, 0::NUMERIC, NULL::TIMESTAMPTZ, 'QR_FACILITY_MISMATCH', 'QR token does not match this parking facility.';
    RETURN;
  END IF;

  SELECT * INTO v_otp
  FROM public.booking_gate_otps
  WHERE booking_id = p_booking_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, v_booking.booking_status, 0, 0::NUMERIC, NULL::TIMESTAMPTZ, 'QR_REVOKED', 'No active gate QR credentials found for this booking.';
    RETURN;
  END IF;

  IF v_otp.facility_id IS NOT NULL AND v_otp.facility_id <> v_booking.listing_id THEN
    RETURN QUERY SELECT FALSE, v_booking.booking_status, 0, 0::NUMERIC, NULL::TIMESTAMPTZ, 'QR_FACILITY_MISMATCH', 'Gate QR binding mismatch for facility.';
    RETURN;
  END IF;

  v_expected_jti := CASE WHEN p_action_type = 'entry' THEN v_otp.qr_entry_jti ELSE v_otp.qr_exit_jti END;
  IF v_expected_jti IS NULL OR v_expected_jti <> TRIM(p_jti) THEN
    RETURN QUERY SELECT FALSE, v_booking.booking_status, 0, 0::NUMERIC, NULL::TIMESTAMPTZ, 'QR_REVOKED', 'QR token has been revoked or rotated.';
    RETURN;
  END IF;

  IF p_action_type = 'entry' THEN
    IF v_otp.qr_entry_consumed_at IS NOT NULL OR v_otp.entry_used_at IS NOT NULL THEN
      RETURN QUERY SELECT FALSE, v_booking.booking_status, 0, 0::NUMERIC, NULL::TIMESTAMPTZ, 'QR_ALREADY_USED', 'Entry QR token has already been consumed.';
      RETURN;
    END IF;
    IF v_booking.booking_status <> 'confirmed' OR v_booking.entry_verified_at IS NOT NULL THEN
      RETURN QUERY SELECT FALSE, v_booking.booking_status, 0, 0::NUMERIC, NULL::TIMESTAMPTZ, 'INVALID_ENTRY_STATE', 'Booking must be confirmed and not already entered.';
      RETURN;
    END IF;

    UPDATE public.bookings
    SET booking_status = 'active',
        entry_verified_at = v_now,
        otp_attempts = 0,
        otp_locked_until = NULL
    WHERE id = p_booking_id;

    UPDATE public.booking_gate_otps
    SET qr_entry_consumed_at = v_now,
        entry_used_at = v_now,
        attempt_count = 0,
        locked_until = NULL
    WHERE booking_id = p_booking_id;

    RETURN QUERY SELECT TRUE, 'active'::TEXT, 0, 0::NUMERIC, v_now, NULL::TEXT, NULL::TEXT;
    RETURN;
  END IF;

  IF v_otp.qr_exit_consumed_at IS NOT NULL OR v_otp.exit_used_at IS NOT NULL THEN
    RETURN QUERY SELECT FALSE, v_booking.booking_status, 0, 0::NUMERIC, NULL::TIMESTAMPTZ, 'QR_ALREADY_USED', 'Exit QR token has already been consumed.';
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
  SET booking_status = 'completed',
      exit_verified_at = v_now,
      chargeable_overtime_minutes = v_chargeable_mins,
      extra_time_charge = v_extra_charge,
      otp_attempts = 0,
      otp_locked_until = NULL
  WHERE id = p_booking_id;

  UPDATE public.booking_gate_otps
  SET qr_exit_consumed_at = v_now,
      exit_used_at = v_now,
      attempt_count = 0,
      locked_until = NULL
  WHERE booking_id = p_booking_id;

  RETURN QUERY SELECT TRUE, 'completed'::TEXT, v_chargeable_mins, v_extra_charge, v_now, NULL::TEXT, NULL::TEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.consume_gate_qr_and_transition(UUID, UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_gate_qr_and_transition(UUID, UUID, TEXT, TEXT) TO service_role;

-- -----------------------------------------------------------------------------
-- 5. DRIVER-PRIVATE GATE VERIFICATION CHALLENGES (Staff never handles driver OTP)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.gate_verification_challenges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  facility_id UUID NOT NULL REFERENCES public.parking_listings(id) ON DELETE CASCADE,
  action_type TEXT NOT NULL CHECK (action_type IN ('entry', 'exit')),
  initiated_by_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  driver_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'verified', 'rejected', 'locked', 'expired', 'cancelled')),
  failure_reason TEXT,
  chargeable_overtime_minutes INTEGER NOT NULL DEFAULT 0,
  extra_time_charge NUMERIC(10, 2) NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ NOT NULL,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.gate_verification_challenges ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "gate_challenges_select_scoped" ON public.gate_verification_challenges;
CREATE POLICY "gate_challenges_select_scoped"
  ON public.gate_verification_challenges
  FOR SELECT
  TO authenticated
  USING (
    driver_user_id = auth.uid()
    OR initiated_by_user_id = auth.uid()
    OR public.owns_listing(facility_id)
    OR public.has_facility_permission(facility_id, 'manage_bookings')
  );

REVOKE INSERT, UPDATE, DELETE ON TABLE public.gate_verification_challenges FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.gate_verification_challenges TO service_role;

CREATE INDEX IF NOT EXISTS idx_gate_challenges_booking_status
  ON public.gate_verification_challenges (booking_id, status, expires_at DESC);

CREATE INDEX IF NOT EXISTS idx_gate_challenges_driver_pending
  ON public.gate_verification_challenges (driver_user_id, status)
  WHERE status = 'pending';

DROP TRIGGER IF EXISTS trg_gate_verification_challenges_updated_at ON public.gate_verification_challenges;
CREATE TRIGGER trg_gate_verification_challenges_updated_at
  BEFORE UPDATE ON public.gate_verification_challenges
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 6. EXTERNAL AUDIT ANCHOR EXPORT LOG (Tracks honest delivery & failures)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.audit_anchor_exports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  latest_sequence_no BIGINT,
  latest_entry_hash TEXT,
  anchor_digest TEXT NOT NULL,
  destination_host TEXT,
  delivery_status TEXT NOT NULL CHECK (delivery_status IN ('delivered', 'failed', 'unconfigured')),
  http_status INTEGER,
  error_message TEXT,
  triggered_by_admin_id UUID REFERENCES public.admin_accounts(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.audit_anchor_exports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "audit_anchor_exports_select_admin" ON public.audit_anchor_exports;
CREATE POLICY "audit_anchor_exports_select_admin"
  ON public.audit_anchor_exports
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

REVOKE INSERT, UPDATE, DELETE ON TABLE public.audit_anchor_exports FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.audit_anchor_exports TO service_role;

CREATE INDEX IF NOT EXISTS idx_audit_anchor_exports_created
  ON public.audit_anchor_exports (created_at DESC);

-- Prevent duplicate sequence numbers in admin audit chain when absent
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM public.admin_audit_logs
    GROUP BY sequence_no
    HAVING COUNT(*) > 1
  ) THEN
    CREATE UNIQUE INDEX IF NOT EXISTS uq_admin_audit_logs_seq
      ON public.admin_audit_logs (sequence_no);
  END IF;
END;
$$;
