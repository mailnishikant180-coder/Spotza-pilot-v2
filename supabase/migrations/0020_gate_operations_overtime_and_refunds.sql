-- =============================================================================
-- MIGRATION 0020: GATE ENTRY/EXIT 4-DIGIT OTP, 10-MIN GRACE & 1.10x OVERTIME,
-- PAY-AT-FACILITY CASH COLLECTION, MANUAL BYPASS AUDIT, REFUNDS & ADMIN REVIEW
-- Forward-only migration (no modifications to 0001-0019).
-- =============================================================================

-- Ensure booking_id indexes exist on 0016 tables
CREATE INDEX IF NOT EXISTS idx_manual_bypass_audits_facility
  ON public.manual_bypass_audits (facility_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_refund_requests_booking
  ON public.refund_requests (booking_id, refund_status, created_at DESC);

-- Helper: deterministic 4-digit distinct entry/exit OTP assignment on confirmed bookings
CREATE OR REPLACE FUNCTION public.assign_booking_gate_otps(p_booking_id UUID)
RETURNS TABLE(entry_otp VARCHAR(4), exit_otp VARCHAR(4))
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_booking public.bookings;
  v_entry VARCHAR(4);
  v_exit VARCHAR(4);
BEGIN
  SELECT * INTO v_booking
  FROM public.bookings
  WHERE id = p_booking_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Booking does not exist.';
  END IF;

  v_entry := COALESCE(
    NULLIF(TRIM(v_booking.entry_otp), ''),
    LPAD((FLOOR(1000 + RANDOM() * 9000))::INT::TEXT, 4, '0')
  );
  v_exit := COALESCE(
    NULLIF(TRIM(v_booking.exit_otp), ''),
    LPAD((FLOOR(1000 + RANDOM() * 9000))::INT::TEXT, 4, '0')
  );
  WHILE v_exit = v_entry LOOP
    v_exit := LPAD((FLOOR(1000 + RANDOM() * 9000))::INT::TEXT, 4, '0');
  END LOOP;

  UPDATE public.bookings
  SET
    entry_otp = v_entry,
    exit_otp = v_exit
  WHERE id = p_booking_id;

  RETURN QUERY SELECT v_entry, v_exit;
END;
$$;

REVOKE ALL ON FUNCTION public.assign_booking_gate_otps(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.assign_booking_gate_otps(UUID) TO service_role;

-- Driver selects Pay at Facility (cash_pending -> confirmed with 4-digit gate OTPs)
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
  v_otps RECORD;
BEGIN
  v_caller_uid := auth.uid();
  IF v_caller_uid IS NULL THEN
    RETURN QUERY SELECT FALSE, NULL::TEXT, NULL::TEXT, NULL::TEXT, NULL::TEXT, NULL::TEXT, 'UNAUTHORIZED', 'Sign in required.';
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

  SELECT * INTO v_otps FROM public.assign_booking_gate_otps(p_booking_id);

  UPDATE public.bookings
  SET
    booking_status = 'confirmed',
    payment_status = 'cash_pending',
    payment_sub_status = 'cash_pending',
    cash_payment_status = 'cash_due',
    payment_method = 'cash',
    expires_at = NULL
  WHERE id = p_booking_id;

  UPDATE public.booking_holds
  SET hold_status = 'converted'
  WHERE booking_id = p_booking_id
    AND hold_status = 'active';

  INSERT INTO public.cash_collection_ledger (
    booking_id, listing_id, owner_user_id, expected_cash_amount,
    collected_cash_amount, platform_commission_due, net_owner_cash,
    collection_status
  )
  VALUES (
    p_booking_id,
    v_booking.listing_id,
    COALESCE(v_listing.owner_user_id, v_caller_uid),
    v_booking.total_amount,
    0,
    ROUND(v_booking.base_amount * 0.08, 2),
    ROUND(v_booking.total_amount - ROUND(v_booking.base_amount * 0.08, 2), 2),
    'pending_collection'
  )
  ON CONFLICT DO NOTHING;

  RETURN QUERY SELECT
    TRUE,
    'confirmed'::TEXT,
    'cash_pending'::TEXT,
    'cash_due'::TEXT,
    v_otps.entry_otp::TEXT,
    v_otps.exit_otp::TEXT,
    NULL::TEXT,
    NULL::TEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.confirm_pay_at_facility(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_pay_at_facility(UUID) TO authenticated;

-- Gate Entry/Exit 4-digit OTP Verification + 5-attempt Lockout + 10-min Grace & 1.10x Overtime
CREATE OR REPLACE FUNCTION public.verify_gate_otp(
  p_booking_id UUID,
  p_action_type TEXT,
  p_otp TEXT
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
  v_caller_uid UUID;
  v_booking public.bookings;
  v_expected TEXT;
  v_now TIMESTAMPTZ := NOW();
  v_overstay_mins INTEGER := 0;
  v_chargeable_mins INTEGER := 0;
  v_hourly_rate NUMERIC := 0;
  v_extra_charge NUMERIC := 0;
  v_next_attempts INTEGER := 0;
BEGIN
  v_caller_uid := auth.uid();
  IF v_caller_uid IS NULL THEN
    RETURN QUERY SELECT FALSE, NULL::TEXT, 0, 0::NUMERIC, NULL::TIMESTAMPTZ, 'UNAUTHORIZED', 'Sign in required.';
    RETURN;
  END IF;

  IF p_action_type NOT IN ('entry', 'exit') THEN
    RETURN QUERY SELECT FALSE, NULL::TEXT, 0, 0::NUMERIC, NULL::TIMESTAMPTZ, 'INVALID_ACTION', 'Action must be entry or exit.';
    RETURN;
  END IF;

  IF p_otp IS NULL OR p_otp !~ '^\d{4}$' THEN
    RETURN QUERY SELECT FALSE, NULL::TEXT, 0, 0::NUMERIC, NULL::TIMESTAMPTZ, 'INVALID_OTP_FORMAT', 'OTP must be a 4-digit numeric code.';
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

  IF NOT (
    public.owns_listing(v_booking.listing_id)
    OR public.has_facility_permission(v_booking.listing_id, 'manage_bookings')
    OR public.has_scoped_admin_for_listing('bookings', 'edit', v_booking.listing_id)
  ) THEN
    RETURN QUERY SELECT FALSE, v_booking.booking_status, 0, 0::NUMERIC, NULL::TIMESTAMPTZ, 'FORBIDDEN', 'Only authorized facility owners, staff, or scoped admins can verify gate OTPs.';
    RETURN;
  END IF;

  IF v_booking.otp_locked_until IS NOT NULL AND v_booking.otp_locked_until > v_now THEN
    RETURN QUERY SELECT FALSE, v_booking.booking_status, 0, 0::NUMERIC, NULL::TIMESTAMPTZ, 'OTP_LOCKED', 'OTP verification temporarily locked after 5 failed attempts. Use audited manual bypass if needed.';
    RETURN;
  END IF;

  IF p_action_type = 'entry' THEN
    IF v_booking.booking_status <> 'confirmed' OR v_booking.entry_verified_at IS NOT NULL THEN
      RETURN QUERY SELECT FALSE, v_booking.booking_status, 0, 0::NUMERIC, NULL::TIMESTAMPTZ, 'INVALID_ENTRY_STATE', 'Booking must be confirmed and not already entered.';
      RETURN;
    END IF;
    v_expected := v_booking.entry_otp;
  ELSE
    IF v_booking.booking_status <> 'active' OR v_booking.exit_verified_at IS NOT NULL THEN
      RETURN QUERY SELECT FALSE, v_booking.booking_status, 0, 0::NUMERIC, NULL::TIMESTAMPTZ, 'INVALID_EXIT_STATE', 'Booking must be active inside facility to verify exit OTP.';
      RETURN;
    END IF;
    v_expected := v_booking.exit_otp;
  END IF;

  IF v_expected IS NULL OR v_expected <> p_otp THEN
    v_next_attempts := COALESCE(v_booking.otp_attempts, 0) + 1;
    UPDATE public.bookings
    SET
      otp_attempts = v_next_attempts,
      otp_locked_until = CASE WHEN v_next_attempts >= 5 THEN v_now + INTERVAL '15 minutes' ELSE NULL END
    WHERE id = p_booking_id;

    RETURN QUERY SELECT
      FALSE,
      v_booking.booking_status,
      0,
      0::NUMERIC,
      NULL::TIMESTAMPTZ,
      CASE WHEN v_next_attempts >= 5 THEN 'OTP_LOCKED' ELSE 'OTP_MISMATCH' END,
      CASE WHEN v_next_attempts >= 5
        THEN '5 failed OTP attempts reached. Gate OTP locked for 15 minutes.'
        ELSE FORMAT('Invalid 4-digit %s OTP. %s attempts remaining.', p_action_type, 5 - v_next_attempts)
      END;
    RETURN;
  END IF;

  IF p_action_type = 'entry' THEN
    UPDATE public.bookings
    SET
      booking_status = 'active',
      entry_verified_at = v_now,
      otp_attempts = 0,
      otp_locked_until = NULL
    WHERE id = p_booking_id;

    RETURN QUERY SELECT TRUE, 'active'::TEXT, 0, 0::NUMERIC, v_now, NULL::TEXT, NULL::TEXT;
    RETURN;
  END IF;

  -- Exit OTP verified: apply 10-minute grace period + 1.10x overtime billing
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

  RETURN QUERY SELECT TRUE, 'completed'::TEXT, v_chargeable_mins, v_extra_charge, v_now, NULL::TEXT, NULL::TEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.verify_gate_otp(UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.verify_gate_otp(UUID, TEXT, TEXT) TO authenticated;

-- Staff-Assisted Manual Gate Bypass with Mandatory Audit & Partner/Admin Flagging
CREATE OR REPLACE FUNCTION public.perform_manual_gate_bypass(
  p_booking_id UUID,
  p_action_type TEXT,
  p_vehicle_registration TEXT,
  p_coupon_reference TEXT,
  p_reason_category TEXT,
  p_written_explanation TEXT DEFAULT NULL
)
RETURNS TABLE(
  ok BOOLEAN,
  audit_id UUID,
  automated_verification_result TEXT,
  booking_status TEXT,
  extra_time_charge NUMERIC,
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
  v_vehicle_plate TEXT;
  v_audit_id UUID;
  v_verified BOOLEAN := TRUE;
  v_result_label TEXT := 'verified';
  v_fail_reason TEXT := NULL;
  v_now TIMESTAMPTZ := NOW();
  v_overstay_mins INTEGER := 0;
  v_chargeable_mins INTEGER := 0;
  v_hourly_rate NUMERIC := 0;
  v_extra_charge NUMERIC := 0;
  v_next_status TEXT;
BEGIN
  v_caller_uid := auth.uid();
  IF v_caller_uid IS NULL THEN
    RETURN QUERY SELECT FALSE, NULL::UUID, 'rejected'::TEXT, NULL::TEXT, 0::NUMERIC, 'UNAUTHORIZED', 'Sign in required.';
    RETURN;
  END IF;

  IF p_action_type NOT IN ('entry', 'exit') THEN
    RETURN QUERY SELECT FALSE, NULL::UUID, 'rejected'::TEXT, NULL::TEXT, 0::NUMERIC, 'INVALID_ACTION', 'Bypass action must be entry or exit.';
    RETURN;
  END IF;

  IF p_reason_category NOT IN ('phone_unavailable', 'otp_not_received', 'network_failure', 'service_failure', 'device_malfunction', 'other') THEN
    RETURN QUERY SELECT FALSE, NULL::UUID, 'rejected'::TEXT, NULL::TEXT, 0::NUMERIC, 'INVALID_REASON', 'Invalid bypass reason category.';
    RETURN;
  END IF;

  IF p_reason_category = 'other' AND LENGTH(TRIM(COALESCE(p_written_explanation, ''))) < 5 THEN
    RETURN QUERY SELECT FALSE, NULL::UUID, 'rejected'::TEXT, NULL::TEXT, 0::NUMERIC, 'EXPLANATION_REQUIRED', 'Written explanation is mandatory when reason is other.';
    RETURN;
  END IF;

  SELECT * INTO v_booking
  FROM public.bookings
  WHERE id = p_booking_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, NULL::UUID, 'rejected'::TEXT, NULL::TEXT, 0::NUMERIC, 'NOT_FOUND', 'Booking record not found.';
    RETURN;
  END IF;

  IF NOT (
    public.owns_listing(v_booking.listing_id)
    OR public.has_facility_permission(v_booking.listing_id, 'manage_bookings')
    OR public.has_scoped_admin_for_listing('bookings', 'edit', v_booking.listing_id)
  ) THEN
    RETURN QUERY SELECT FALSE, NULL::UUID, 'rejected'::TEXT, v_booking.booking_status, 0::NUMERIC, 'FORBIDDEN', 'Only authorized facility owners, staff, or scoped admins can execute manual bypass.';
    RETURN;
  END IF;

  IF UPPER(TRIM(COALESCE(p_coupon_reference, ''))) <> UPPER(TRIM(v_booking.booking_reference)) THEN
    v_verified := FALSE;
    v_result_label := 'rejected';
    v_fail_reason := 'Booking coupon/reference mismatch.';
  END IF;

  IF v_verified AND v_booking.vehicle_id IS NOT NULL THEN
    SELECT v.registration_number INTO v_vehicle_plate
    FROM public.vehicles v WHERE v.id = v_booking.vehicle_id;
    IF v_vehicle_plate IS NOT NULL AND UPPER(REGEXP_REPLACE(v_vehicle_plate, '\s+', '', 'g')) <> UPPER(REGEXP_REPLACE(COALESCE(p_vehicle_registration, ''), '\s+', '', 'g')) THEN
      v_verified := FALSE;
      v_result_label := 'requires_review';
      v_fail_reason := 'Vehicle registration does not match booked vehicle.';
    END IF;
  END IF;

  IF v_verified AND p_action_type = 'entry' AND v_booking.booking_status <> 'confirmed' THEN
    v_verified := FALSE;
    v_result_label := 'rejected';
    v_fail_reason := 'Entry bypass requires confirmed booking state.';
  ELSIF v_verified AND p_action_type = 'exit' AND v_booking.booking_status <> 'active' THEN
    v_verified := FALSE;
    v_result_label := 'rejected';
    v_fail_reason := 'Exit bypass requires active booking state.';
  END IF;

  INSERT INTO public.manual_bypass_audits (
    booking_id,
    facility_id,
    vehicle_registration,
    coupon_reference,
    staff_user_id,
    action_type,
    reason_category,
    written_explanation,
    automated_verification_result,
    business_partner_flagged,
    central_admin_flagged,
    investigation_status
  )
  VALUES (
    v_booking.id,
    v_booking.listing_id,
    UPPER(TRIM(COALESCE(p_vehicle_registration, ''))),
    UPPER(TRIM(COALESCE(p_coupon_reference, ''))),
    v_caller_uid,
    p_action_type,
    p_reason_category,
    NULLIF(TRIM(COALESCE(p_written_explanation, '')), ''),
    v_result_label,
    TRUE,
    TRUE,
    'pending'
  )
  RETURNING manual_bypass_audits.audit_id INTO v_audit_id;

  IF NOT v_verified THEN
    RETURN QUERY SELECT FALSE, v_audit_id, v_result_label, v_booking.booking_status, 0::NUMERIC, 'BYPASS_VERIFICATION_FAILED', COALESCE(v_fail_reason, 'Bypass rejected.');
    RETURN;
  END IF;

  IF p_action_type = 'entry' THEN
    v_next_status := 'active';
    UPDATE public.bookings
    SET booking_status = 'active', entry_verified_at = v_now, otp_attempts = 0, otp_locked_until = NULL
    WHERE id = p_booking_id;
  ELSE
    v_next_status := 'completed';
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
        v_hourly_rate := ROUND(v_booking.base_amount / GREATEST(1::NUMERIC, (EXTRACT(EPOCH FROM (v_booking.end_datetime - v_booking.start_datetime)) / 3600.0)::NUMERIC), 2);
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
  END IF;

  RETURN QUERY SELECT TRUE, v_audit_id, v_result_label, v_next_status, v_extra_charge, NULL::TEXT, NULL::TEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.perform_manual_gate_bypass(UUID, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.perform_manual_gate_bypass(UUID, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;

-- Mark Pay-at-Facility Cash Collected
CREATE OR REPLACE FUNCTION public.mark_cash_payment_collected(p_booking_id UUID)
RETURNS TABLE(ok BOOLEAN, payment_status TEXT, cash_payment_status TEXT, error_code TEXT, error_message TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_caller_uid UUID;
  v_booking public.bookings;
BEGIN
  v_caller_uid := auth.uid();
  IF v_caller_uid IS NULL THEN
    RETURN QUERY SELECT FALSE, NULL::TEXT, NULL::TEXT, 'UNAUTHORIZED', 'Sign in required.';
    RETURN;
  END IF;

  SELECT * INTO v_booking FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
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

  UPDATE public.cash_collection_ledger
  SET
    collected_cash_amount = expected_cash_amount + COALESCE(v_booking.extra_time_charge, 0),
    collection_status = 'collected',
    collected_at = NOW(),
    collected_by = v_caller_uid
  WHERE booking_id = p_booking_id;

  RETURN QUERY SELECT TRUE, 'cash_collected'::TEXT, 'paid_cash'::TEXT, NULL::TEXT, NULL::TEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.mark_cash_payment_collected(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_cash_payment_collected(UUID) TO authenticated;

-- Admin Listing Approval / Rejection RPC (Scoped & Audited)
CREATE OR REPLACE FUNCTION public.admin_review_listing(
  p_listing_id UUID,
  p_decision TEXT,
  p_notes TEXT DEFAULT NULL
)
RETURNS TABLE(ok BOOLEAN, status TEXT, error_code TEXT, error_message TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_caller_uid UUID;
  v_next_status TEXT;
BEGIN
  v_caller_uid := auth.uid();
  IF v_caller_uid IS NULL THEN
    RETURN QUERY SELECT FALSE, NULL::TEXT, 'UNAUTHORIZED', 'Sign in required.';
    RETURN;
  END IF;

  IF p_decision NOT IN ('approve', 'reject', 'suspend') THEN
    RETURN QUERY SELECT FALSE, NULL::TEXT, 'INVALID_DECISION', 'Decision must be approve, reject, or suspend.';
    RETURN;
  END IF;

  IF NOT public.has_scoped_admin_for_listing('facilities', CASE WHEN p_decision = 'approve' THEN 'approve' ELSE 'reject' END, p_listing_id) THEN
    RETURN QUERY SELECT FALSE, NULL::TEXT, 'FORBIDDEN', 'Insufficient facility approval permission for this scope.';
    RETURN;
  END IF;

  v_next_status := CASE
    WHEN p_decision = 'approve' THEN 'active'
    WHEN p_decision = 'suspend' THEN 'suspended'
    ELSE 'rejected'
  END;

  UPDATE public.parking_listings
  SET
    status = v_next_status,
    approved_at = CASE WHEN v_next_status = 'active' THEN NOW() ELSE approved_at END,
    approved_by = CASE WHEN v_next_status = 'active' THEN v_caller_uid ELSE approved_by END,
    paused_at = CASE WHEN v_next_status = 'active' THEN NULL ELSE paused_at END,
    requires_reapproval = FALSE
  WHERE id = p_listing_id;

  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, NULL::TEXT, 'NOT_FOUND', 'Parking listing not found.';
    RETURN;
  END IF;

  RETURN QUERY SELECT TRUE, v_next_status, NULL::TEXT, NULL::TEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_review_listing(UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_review_listing(UUID, TEXT, TEXT) TO authenticated;

-- Admin Refund Review RPC
CREATE OR REPLACE FUNCTION public.admin_review_refund_request(
  p_refund_id UUID,
  p_decision TEXT,
  p_rejection_reason TEXT DEFAULT NULL
)
RETURNS TABLE(ok BOOLEAN, refund_status TEXT, error_code TEXT, error_message TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_caller_uid UUID;
  v_req public.refund_requests;
  v_booking public.bookings;
  v_next_status TEXT;
BEGIN
  v_caller_uid := auth.uid();
  IF v_caller_uid IS NULL THEN
    RETURN QUERY SELECT FALSE, NULL::TEXT, 'UNAUTHORIZED', 'Sign in required.';
    RETURN;
  END IF;

  IF p_decision NOT IN ('approve', 'reject', 'complete') THEN
    RETURN QUERY SELECT FALSE, NULL::TEXT, 'INVALID_DECISION', 'Decision must be approve, reject, or complete.';
    RETURN;
  END IF;

  SELECT * INTO v_req FROM public.refund_requests WHERE refund_id = p_refund_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, NULL::TEXT, 'NOT_FOUND', 'Refund request not found.';
    RETURN;
  END IF;

  SELECT * INTO v_booking FROM public.bookings WHERE id = v_req.booking_id;
  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, NULL::TEXT, 'NOT_FOUND', 'Linked booking not found.';
    RETURN;
  END IF;

  IF NOT (
    public.has_scoped_admin_for_listing('earnings', 'approve', v_booking.listing_id)
    OR public.has_scoped_admin_for_listing('bookings', 'approve', v_booking.listing_id)
  ) THEN
    RETURN QUERY SELECT FALSE, v_req.refund_status, 'FORBIDDEN', 'Insufficient earnings/bookings approval permission.';
    RETURN;
  END IF;

  v_next_status := CASE
    WHEN p_decision = 'approve' THEN 'admin_approved'
    WHEN p_decision = 'complete' THEN 'refund_completed'
    ELSE 'admin_rejected'
  END;

  UPDATE public.refund_requests
  SET
    refund_status = v_next_status,
    admin_rejection_reason = CASE WHEN p_decision = 'reject' THEN NULLIF(TRIM(COALESCE(p_rejection_reason, '')), '') ELSE admin_rejection_reason END,
    resolved_at = CASE WHEN p_decision IN ('reject', 'complete') THEN NOW() ELSE resolved_at END
  WHERE refund_id = p_refund_id;

  IF p_decision = 'complete' THEN
    UPDATE public.bookings
    SET
      booking_status = 'cancelled',
      payment_status = 'refunded',
      refund_status = 'completed'
    WHERE id = v_booking.id;
  ELSIF p_decision = 'approve' THEN
    UPDATE public.bookings
    SET
      payment_status = CASE WHEN payment_status IN ('succeeded', 'captured', 'cash_collected') THEN 'refund_pending' ELSE payment_status END,
      refund_status = 'processing'
    WHERE id = v_booking.id;
  END IF;

  RETURN QUERY SELECT TRUE, v_next_status, NULL::TEXT, NULL::TEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_review_refund_request(UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_review_refund_request(UUID, TEXT, TEXT) TO authenticated;
