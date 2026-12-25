-- =============================================================================
-- MIGRATION 0023: SYSTEM 01 — FACILITY-BOUND OTP CAS & CONCURRENT VERIFY SAFETY
-- Forward-only migration (preserves historical migrations 0001-0022 intact).
--
-- Purpose:
--   Eliminate the TOCTOU window between server-side HMAC OTP verification and
--   the atomic PostgreSQL gate-state transition. If a concurrent reissue
--   rotates the OTP verifier or key_version between read and commit, the CAS
--   check fails closed with OTP_ROTATED_RETRY instead of committing a stale
--   verification.
--
-- Official SPOTZA Workflow Supported:
--   Driver shares 4-digit OTP -> Authorized operator enters OTP in staff app ->
--   Server verifies HMAC against booking_gate_otps -> Calls this service_role
--   RPC atomically -> Returns operational status ONLY (never OTP or verifier).
-- =============================================================================

CREATE OR REPLACE FUNCTION public.apply_verified_gate_action_cas(
  p_booking_id UUID,
  p_facility_id UUID,
  p_action_type TEXT,
  p_expected_hmac TEXT,
  p_expected_key_version TEXT
)
RETURNS TABLE(
  ok BOOLEAN,
  booking_reference TEXT,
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
  v_stored_hmac TEXT;
  v_now TIMESTAMPTZ := NOW();
  v_overstay_mins INTEGER := 0;
  v_chargeable_mins INTEGER := 0;
  v_hourly_rate NUMERIC := 0;
  v_extra_charge NUMERIC := 0;
BEGIN
  IF p_action_type NOT IN ('entry', 'exit') THEN
    RETURN QUERY SELECT FALSE, NULL::TEXT, NULL::TEXT, 0, 0::NUMERIC, NULL::TIMESTAMPTZ, 'INVALID_ACTION', 'Action must be entry or exit.';
    RETURN;
  END IF;

  IF NULLIF(TRIM(COALESCE(p_expected_hmac, '')), '') IS NULL THEN
    RETURN QUERY SELECT FALSE, NULL::TEXT, NULL::TEXT, 0, 0::NUMERIC, NULL::TIMESTAMPTZ, 'INVALID_VERIFIER', 'Expected verifier digest is required.';
    RETURN;
  END IF;

  SELECT * INTO v_booking
  FROM public.bookings
  WHERE id = p_booking_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, NULL::TEXT, NULL::TEXT, 0, 0::NUMERIC, NULL::TIMESTAMPTZ, 'NOT_FOUND', 'Booking not found.';
    RETURN;
  END IF;

  IF p_facility_id IS NOT NULL AND v_booking.listing_id <> p_facility_id THEN
    RETURN QUERY SELECT FALSE, v_booking.booking_reference, v_booking.booking_status, 0, 0::NUMERIC, NULL::TIMESTAMPTZ, 'OTP_FACILITY_MISMATCH', 'OTP verification does not match this parking facility.';
    RETURN;
  END IF;

  IF v_booking.booking_status IN ('cancelled', 'expired', 'completed') THEN
    RETURN QUERY SELECT FALSE, v_booking.booking_reference, v_booking.booking_status, 0, 0::NUMERIC, NULL::TIMESTAMPTZ, 'INVALID_BOOKING_STATE', 'Booking is no longer eligible for gate verification.';
    RETURN;
  END IF;

  SELECT * INTO v_otp
  FROM public.booking_gate_otps
  WHERE booking_id = p_booking_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, v_booking.booking_reference, v_booking.booking_status, 0, 0::NUMERIC, NULL::TIMESTAMPTZ, 'OTP_NOT_ISSUED', 'No active gate credentials found for this booking.';
    RETURN;
  END IF;

  IF v_otp.facility_id IS NOT NULL AND v_otp.facility_id <> v_booking.listing_id THEN
    RETURN QUERY SELECT FALSE, v_booking.booking_reference, v_booking.booking_status, 0, 0::NUMERIC, NULL::TIMESTAMPTZ, 'OTP_FACILITY_MISMATCH', 'Stored gate credential facility binding mismatch.';
    RETURN;
  END IF;

  IF v_otp.locked_until IS NOT NULL AND v_otp.locked_until > v_now THEN
    RETURN QUERY SELECT FALSE, v_booking.booking_reference, v_booking.booking_status, 0, 0::NUMERIC, NULL::TIMESTAMPTZ, 'OTP_LOCKED', 'OTP verification is temporarily locked.';
    RETURN;
  END IF;

  -- Compare-and-swap against concurrent OTP reissue or key rotation
  v_stored_hmac := CASE WHEN p_action_type = 'entry' THEN v_otp.entry_otp_hmac ELSE v_otp.exit_otp_hmac END;
  IF v_stored_hmac IS DISTINCT FROM p_expected_hmac
     OR v_otp.key_version IS DISTINCT FROM p_expected_key_version THEN
    RETURN QUERY SELECT FALSE, v_booking.booking_reference, v_booking.booking_status, 0, 0::NUMERIC, NULL::TIMESTAMPTZ, 'OTP_ROTATED_RETRY', 'Gate OTP was reissued concurrently. Ask the driver for the latest code.';
    RETURN;
  END IF;

  IF p_action_type = 'entry' THEN
    IF v_otp.entry_used_at IS NOT NULL OR v_otp.qr_entry_consumed_at IS NOT NULL THEN
      RETURN QUERY SELECT FALSE, v_booking.booking_reference, v_booking.booking_status, 0, 0::NUMERIC, NULL::TIMESTAMPTZ, 'OTP_ALREADY_USED', 'This entry credential has already been consumed.';
      RETURN;
    END IF;
    IF v_booking.booking_status <> 'confirmed' OR v_booking.entry_verified_at IS NOT NULL THEN
      RETURN QUERY SELECT FALSE, v_booking.booking_reference, v_booking.booking_status, 0, 0::NUMERIC, NULL::TIMESTAMPTZ, 'INVALID_ENTRY_STATE', 'Booking must be confirmed and not already entered.';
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

    RETURN QUERY SELECT TRUE, v_booking.booking_reference, 'active'::TEXT, 0, 0::NUMERIC, v_now, NULL::TEXT, NULL::TEXT;
    RETURN;
  END IF;

  IF v_otp.exit_used_at IS NOT NULL OR v_otp.qr_exit_consumed_at IS NOT NULL THEN
    RETURN QUERY SELECT FALSE, v_booking.booking_reference, v_booking.booking_status, 0, 0::NUMERIC, NULL::TIMESTAMPTZ, 'OTP_ALREADY_USED', 'This exit credential has already been consumed.';
    RETURN;
  END IF;
  IF v_booking.booking_status <> 'active' OR v_booking.exit_verified_at IS NOT NULL THEN
    RETURN QUERY SELECT FALSE, v_booking.booking_reference, v_booking.booking_status, 0, 0::NUMERIC, NULL::TIMESTAMPTZ, 'INVALID_EXIT_STATE', 'Booking must be active inside facility to verify exit.';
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

  RETURN QUERY SELECT TRUE, v_booking.booking_reference, 'completed'::TEXT, v_chargeable_mins, v_extra_charge, v_now, NULL::TEXT, NULL::TEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.apply_verified_gate_action_cas(UUID, UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_verified_gate_action_cas(UUID, UUID, TEXT, TEXT, TEXT) TO service_role;
