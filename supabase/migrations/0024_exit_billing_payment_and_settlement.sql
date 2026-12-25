-- =============================================================================
-- MIGRATION 0024: EXIT BILLING, PAYMENT ORDER BINDING, CASH SETTLEMENT LEDGER
-- AND DUAL-INTERFACE EXIT STATE MANAGEMENT
-- Forward-only migration (preserves historical migrations 0001-0023 intact).
--
-- Financial Guarantees Preserved:
--   - 10-minute grace period on exit overtime.
--   - 1.10x hourly base-rate multiplier on chargeable overtime minutes.
--   - Server-authoritative final billing; frontend success claims are never trusted.
--   - Exit completion requires settlement (amount_due = 0) before EXIT_COMPLETED.
--   - Duplicate payment callbacks and duplicate cash settlements are rejected/idempotent.
--   - Cash corrections and refunds are recorded in an append-only audit ledger.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. EXTEND public.bookings WITH NON-CONFLICTING EXIT SETTLEMENT STATE & TOTALS
-- -----------------------------------------------------------------------------
ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS billing_mode TEXT NOT NULL DEFAULT 'postpaid',
  ADD COLUMN IF NOT EXISTS exit_settlement_status TEXT NOT NULL DEFAULT 'not_started',
  ADD COLUMN IF NOT EXISTS amount_already_paid NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS final_parking_amount NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS amount_due NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS exit_settled_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS exit_settlement_reference TEXT,
  ADD COLUMN IF NOT EXISTS exit_settlement_method TEXT;

ALTER TABLE public.bookings
  DROP CONSTRAINT IF EXISTS bookings_billing_mode_check;
ALTER TABLE public.bookings
  ADD CONSTRAINT bookings_billing_mode_check
  CHECK (billing_mode IN ('prepaid', 'postpaid'));

ALTER TABLE public.bookings
  DROP CONSTRAINT IF EXISTS bookings_exit_settlement_status_check;
ALTER TABLE public.bookings
  ADD CONSTRAINT bookings_exit_settlement_status_check
  CHECK (exit_settlement_status IN (
    'not_started',
    'EXIT_OTP_VERIFIED',
    'EXIT_CHARGE_CALCULATED',
    'PAYMENT_PENDING',
    'PAYMENT_SUCCESSFUL',
    'CASH_SETTLED',
    'EXIT_COMPLETED'
  ));

ALTER TABLE public.bookings
  DROP CONSTRAINT IF EXISTS bookings_exit_settlement_method_check;
ALTER TABLE public.bookings
  ADD CONSTRAINT bookings_exit_settlement_method_check
  CHECK (exit_settlement_method IS NULL OR exit_settlement_method IN ('prepaid_covered', 'online', 'cash', 'mixed'));

-- Backfill billing_mode conservatively for existing rows
UPDATE public.bookings
SET
  billing_mode = CASE
    WHEN payment_status IN ('succeeded', 'captured') AND COALESCE(payment_method, '') <> 'cash' THEN 'prepaid'
    ELSE 'postpaid'
  END,
  final_parking_amount = CASE
    WHEN COALESCE(final_parking_amount, 0) = 0 THEN ROUND(COALESCE(total_amount, 0) + COALESCE(extra_time_charge, 0), 2)
    ELSE final_parking_amount
  END
WHERE TRUE;

CREATE INDEX IF NOT EXISTS idx_bookings_exit_settlement_status
  ON public.bookings (exit_settlement_status, listing_id);

-- -----------------------------------------------------------------------------
-- 2. EXTEND public.payments FOR EXIT BALANCE ORDERS & IDEMPOTENCY
-- -----------------------------------------------------------------------------
ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS payment_purpose TEXT NOT NULL DEFAULT 'booking',
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT;

ALTER TABLE public.payments
  DROP CONSTRAINT IF EXISTS payments_payment_purpose_check;
ALTER TABLE public.payments
  ADD CONSTRAINT payments_payment_purpose_check
  CHECK (payment_purpose IN ('booking', 'exit_balance', 'overtime'));

CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_idempotency_key
  ON public.payments (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_payments_booking_purpose
  ON public.payments (booking_id, payment_purpose, status);

-- -----------------------------------------------------------------------------
-- 3. EXTEND public.cash_collection_ledger (PRESERVING 0007 COLUMNS)
-- -----------------------------------------------------------------------------
ALTER TABLE public.cash_collection_ledger
  ADD COLUMN IF NOT EXISTS transaction_reference TEXT,
  ADD COLUMN IF NOT EXISTS payment_method TEXT NOT NULL DEFAULT 'cash',
  ADD COLUMN IF NOT EXISTS refund_amount NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS correction_reason TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS uq_cash_ledger_tx_ref
  ON public.cash_collection_ledger (transaction_reference)
  WHERE transaction_reference IS NOT NULL;

-- Tighten RLS: disallow direct client writes to cash_collection_ledger;
-- cash settlement and adjustments must go through server-verified RPCs.
DROP POLICY IF EXISTS "cash_ledger_manage_owner_or_admin" ON public.cash_collection_ledger;
DROP POLICY IF EXISTS "cash_ledger_select_owner_or_admin" ON public.cash_collection_ledger;
CREATE POLICY "cash_ledger_select_scoped"
  ON public.cash_collection_ledger FOR SELECT
  TO authenticated
  USING (
    owner_user_id = auth.uid()
    OR public.owns_listing(listing_id)
    OR public.has_facility_permission(listing_id, 'manage_bookings')
    OR public.has_facility_permission(listing_id, 'view_performance')
    OR EXISTS (
      SELECT 1 FROM public.bookings b
      WHERE b.id = booking_id AND b.driver_user_id = auth.uid()
    )
    OR public.is_admin()
  );

REVOKE INSERT, UPDATE, DELETE ON TABLE public.cash_collection_ledger FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.cash_collection_ledger TO service_role;

-- -----------------------------------------------------------------------------
-- 4. APPEND-ONLY CASH LEDGER ADJUSTMENTS & REFUNDS
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.cash_ledger_adjustments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL REFERENCES public.bookings(id) ON DELETE RESTRICT,
  cash_ledger_id UUID REFERENCES public.cash_collection_ledger(id) ON DELETE RESTRICT,
  facility_id UUID NOT NULL REFERENCES public.parking_listings(id) ON DELETE RESTRICT,
  adjustment_type TEXT NOT NULL
    CHECK (adjustment_type IN ('correction', 'partial_refund', 'refund', 'dispute')),
  previous_amount NUMERIC(10, 2) NOT NULL CHECK (previous_amount >= 0),
  adjusted_amount NUMERIC(10, 2) NOT NULL CHECK (adjusted_amount >= 0),
  delta_amount NUMERIC(10, 2) NOT NULL,
  reason TEXT NOT NULL,
  transaction_reference TEXT NOT NULL UNIQUE,
  performed_by_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_cash_adjustments_booking
  ON public.cash_ledger_adjustments (booking_id, created_at DESC);

ALTER TABLE public.cash_ledger_adjustments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "cash_adjustments_select_scoped" ON public.cash_ledger_adjustments;
CREATE POLICY "cash_adjustments_select_scoped"
  ON public.cash_ledger_adjustments FOR SELECT
  TO authenticated
  USING (
    public.owns_listing(facility_id)
    OR public.has_facility_permission(facility_id, 'manage_bookings')
    OR public.has_facility_permission(facility_id, 'view_performance')
    OR EXISTS (
      SELECT 1 FROM public.bookings b
      WHERE b.id = booking_id AND b.driver_user_id = auth.uid()
    )
    OR public.is_admin()
  );

REVOKE INSERT, UPDATE, DELETE ON TABLE public.cash_ledger_adjustments FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.cash_ledger_adjustments TO service_role;

-- -----------------------------------------------------------------------------
-- 5. APPEND-ONLY EXIT SETTLEMENT AUDIT EVENTS
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.exit_settlement_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  facility_id UUID NOT NULL REFERENCES public.parking_listings(id) ON DELETE CASCADE,
  previous_state TEXT,
  new_state TEXT NOT NULL
    CHECK (new_state IN (
      'EXIT_OTP_VERIFIED',
      'EXIT_CHARGE_CALCULATED',
      'PAYMENT_PENDING',
      'PAYMENT_SUCCESSFUL',
      'CASH_SETTLED',
      'EXIT_COMPLETED'
    )),
  amount_already_paid NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
  final_parking_amount NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
  amount_due NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
  payment_method TEXT,
  reference TEXT,
  actor_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_role TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_exit_settlement_events_booking
  ON public.exit_settlement_events (booking_id, created_at ASC);

ALTER TABLE public.exit_settlement_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "exit_settlement_events_select_scoped" ON public.exit_settlement_events;
CREATE POLICY "exit_settlement_events_select_scoped"
  ON public.exit_settlement_events FOR SELECT
  TO authenticated
  USING (
    public.owns_listing(facility_id)
    OR public.has_facility_permission(facility_id, 'view_bookings')
    OR public.has_facility_permission(facility_id, 'manage_bookings')
    OR EXISTS (
      SELECT 1 FROM public.bookings b
      WHERE b.id = booking_id AND b.driver_user_id = auth.uid()
    )
    OR public.is_admin()
  );

REVOKE INSERT, UPDATE, DELETE ON TABLE public.exit_settlement_events FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.exit_settlement_events TO service_role;

-- -----------------------------------------------------------------------------
-- 6. INTERNAL HELPER: AUTHORITATIVE AMOUNT ALREADY PAID (service_role only)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.compute_booking_verified_paid(p_booking_id UUID)
RETURNS NUMERIC(10, 2)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_online_paid NUMERIC(10, 2) := 0.00;
  v_cash_paid NUMERIC(10, 2) := 0.00;
  v_cash_refund NUMERIC(10, 2) := 0.00;
BEGIN
  SELECT COALESCE(SUM(amount), 0.00) INTO v_online_paid
  FROM public.payments
  WHERE booking_id = p_booking_id
    AND status IN ('succeeded', 'captured');

  SELECT
    COALESCE(SUM(CASE WHEN collection_status IN ('collected', 'settled') THEN collected_amount ELSE 0 END), 0.00),
    COALESCE(SUM(COALESCE(refund_amount, 0)), 0.00)
  INTO v_cash_paid, v_cash_refund
  FROM public.cash_collection_ledger
  WHERE booking_id = p_booking_id;

  RETURN ROUND(GREATEST(0.00::NUMERIC, v_online_paid + v_cash_paid - v_cash_refund), 2);
END;
$$;

REVOKE ALL ON FUNCTION public.compute_booking_verified_paid(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.compute_booking_verified_paid(UUID) TO service_role;

-- -----------------------------------------------------------------------------
-- 7. FORWARD-ONLY UPDATE TO apply_verified_gate_action_cas (EXIT BILLING GATE)
-- Preserves exact signature and return shape while enforcing payment before
-- EXIT_COMPLETED when amount_due > 0.
-- -----------------------------------------------------------------------------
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
  v_extra_charge NUMERIC(10, 2) := 0;
  v_already_paid NUMERIC(10, 2) := 0;
  v_final_amount NUMERIC(10, 2) := 0;
  v_amount_due NUMERIC(10, 2) := 0;
  v_billing_mode TEXT;
  v_next_booking_status TEXT;
  v_next_exit_status TEXT;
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

  -- Authoritative 10-minute grace period + 1.10x hourly overtime multiplier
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

  v_already_paid := public.compute_booking_verified_paid(p_booking_id);
  IF v_already_paid = 0 AND v_booking.payment_status IN ('succeeded', 'captured') THEN
    v_already_paid := ROUND(COALESCE(v_booking.total_amount, 0), 2);
  END IF;

  v_billing_mode := CASE
    WHEN v_booking.payment_method = 'cash' OR v_booking.payment_status = 'cash_pending' THEN 'postpaid'
    WHEN v_already_paid > 0 THEN 'prepaid'
    ELSE 'postpaid'
  END;

  v_final_amount := ROUND(COALESCE(v_booking.total_amount, 0) + v_extra_charge, 2);
  v_amount_due := ROUND(GREATEST(0.00::NUMERIC, v_final_amount - v_already_paid), 2);

  IF v_amount_due = 0 THEN
    v_next_booking_status := 'completed';
    v_next_exit_status := 'EXIT_COMPLETED';
  ELSE
    v_next_booking_status := 'active';
    v_next_exit_status := 'PAYMENT_PENDING';
  END IF;

  UPDATE public.bookings
  SET
    booking_status = v_next_booking_status,
    billing_mode = v_billing_mode,
    exit_verified_at = v_now,
    chargeable_overtime_minutes = v_chargeable_mins,
    extra_time_charge = v_extra_charge,
    amount_already_paid = v_already_paid,
    final_parking_amount = v_final_amount,
    amount_due = v_amount_due,
    exit_settlement_status = v_next_exit_status,
    exit_settled_at = CASE WHEN v_amount_due = 0 THEN v_now ELSE NULL END,
    exit_settlement_method = CASE WHEN v_amount_due = 0 THEN 'prepaid_covered' ELSE exit_settlement_method END,
    exit_settlement_reference = CASE WHEN v_amount_due = 0 THEN 'PREPAID-' || v_booking.booking_reference ELSE exit_settlement_reference END,
    otp_attempts = 0,
    otp_locked_until = NULL
  WHERE id = p_booking_id;

  UPDATE public.booking_gate_otps
  SET exit_used_at = v_now,
      qr_exit_consumed_at = v_now,
      attempt_count = 0,
      locked_until = NULL
  WHERE booking_id = p_booking_id;

  INSERT INTO public.exit_settlement_events (
    booking_id, facility_id, previous_state, new_state,
    amount_already_paid, final_parking_amount, amount_due, payment_method, metadata
  )
  VALUES
    (p_booking_id, v_booking.listing_id, v_booking.exit_settlement_status, 'EXIT_OTP_VERIFIED',
      v_already_paid, v_final_amount, v_amount_due, v_booking.payment_method, jsonb_build_object('source', 'otp')),
    (p_booking_id, v_booking.listing_id, 'EXIT_OTP_VERIFIED', 'EXIT_CHARGE_CALCULATED',
      v_already_paid, v_final_amount, v_amount_due, v_booking.payment_method,
      jsonb_build_object('overstayMinutes', v_overstay_mins, 'chargeableMinutes', v_chargeable_mins, 'extraCharge', v_extra_charge, 'multiplier', 1.10, 'graceMinutes', 10)),
    (p_booking_id, v_booking.listing_id, 'EXIT_CHARGE_CALCULATED', v_next_exit_status,
      v_already_paid, v_final_amount, v_amount_due, CASE WHEN v_amount_due = 0 THEN 'prepaid_covered' ELSE v_booking.payment_method END,
      jsonb_build_object('billingMode', v_billing_mode));

  RETURN QUERY SELECT TRUE, v_booking.booking_reference, v_next_booking_status, v_chargeable_mins, v_extra_charge, v_now, NULL::TEXT, NULL::TEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.apply_verified_gate_action_cas(UUID, UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_verified_gate_action_cas(UUID, UUID, TEXT, TEXT, TEXT) TO service_role;

-- -----------------------------------------------------------------------------
-- 8. FORWARD-ONLY UPDATE TO consume_gate_qr_and_transition (EXIT BILLING GATE)
-- -----------------------------------------------------------------------------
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
  v_extra_charge NUMERIC(10, 2) := 0;
  v_already_paid NUMERIC(10, 2) := 0;
  v_final_amount NUMERIC(10, 2) := 0;
  v_amount_due NUMERIC(10, 2) := 0;
  v_billing_mode TEXT;
  v_next_booking_status TEXT;
  v_next_exit_status TEXT;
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

  v_already_paid := public.compute_booking_verified_paid(p_booking_id);
  IF v_already_paid = 0 AND v_booking.payment_status IN ('succeeded', 'captured') THEN
    v_already_paid := ROUND(COALESCE(v_booking.total_amount, 0), 2);
  END IF;

  v_billing_mode := CASE
    WHEN v_booking.payment_method = 'cash' OR v_booking.payment_status = 'cash_pending' THEN 'postpaid'
    WHEN v_already_paid > 0 THEN 'prepaid'
    ELSE 'postpaid'
  END;

  v_final_amount := ROUND(COALESCE(v_booking.total_amount, 0) + v_extra_charge, 2);
  v_amount_due := ROUND(GREATEST(0.00::NUMERIC, v_final_amount - v_already_paid), 2);

  IF v_amount_due = 0 THEN
    v_next_booking_status := 'completed';
    v_next_exit_status := 'EXIT_COMPLETED';
  ELSE
    v_next_booking_status := 'active';
    v_next_exit_status := 'PAYMENT_PENDING';
  END IF;

  UPDATE public.bookings
  SET booking_status = v_next_booking_status,
      billing_mode = v_billing_mode,
      exit_verified_at = v_now,
      chargeable_overtime_minutes = v_chargeable_mins,
      extra_time_charge = v_extra_charge,
      amount_already_paid = v_already_paid,
      final_parking_amount = v_final_amount,
      amount_due = v_amount_due,
      exit_settlement_status = v_next_exit_status,
      exit_settled_at = CASE WHEN v_amount_due = 0 THEN v_now ELSE NULL END,
      exit_settlement_method = CASE WHEN v_amount_due = 0 THEN 'prepaid_covered' ELSE exit_settlement_method END,
      exit_settlement_reference = CASE WHEN v_amount_due = 0 THEN 'PREPAID-' || v_booking.booking_reference ELSE exit_settlement_reference END,
      otp_attempts = 0,
      otp_locked_until = NULL
  WHERE id = p_booking_id;

  UPDATE public.booking_gate_otps
  SET qr_exit_consumed_at = v_now,
      exit_used_at = v_now,
      attempt_count = 0,
      locked_until = NULL
  WHERE booking_id = p_booking_id;

  INSERT INTO public.exit_settlement_events (
    booking_id, facility_id, previous_state, new_state,
    amount_already_paid, final_parking_amount, amount_due, payment_method, metadata
  )
  VALUES
    (p_booking_id, v_booking.listing_id, v_booking.exit_settlement_status, 'EXIT_OTP_VERIFIED',
      v_already_paid, v_final_amount, v_amount_due, v_booking.payment_method, jsonb_build_object('source', 'qr')),
    (p_booking_id, v_booking.listing_id, 'EXIT_OTP_VERIFIED', 'EXIT_CHARGE_CALCULATED',
      v_already_paid, v_final_amount, v_amount_due, v_booking.payment_method,
      jsonb_build_object('overstayMinutes', v_overstay_mins, 'chargeableMinutes', v_chargeable_mins, 'extraCharge', v_extra_charge, 'multiplier', 1.10, 'graceMinutes', 10)),
    (p_booking_id, v_booking.listing_id, 'EXIT_CHARGE_CALCULATED', v_next_exit_status,
      v_already_paid, v_final_amount, v_amount_due, CASE WHEN v_amount_due = 0 THEN 'prepaid_covered' ELSE v_booking.payment_method END,
      jsonb_build_object('billingMode', v_billing_mode));

  RETURN QUERY SELECT TRUE, v_next_booking_status, v_chargeable_mins, v_extra_charge, v_now, NULL::TEXT, NULL::TEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.consume_gate_qr_and_transition(UUID, UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_gate_qr_and_transition(UUID, UUID, TEXT, TEXT) TO service_role;

-- -----------------------------------------------------------------------------
-- 9. SERVER-AUTHORIZED EXIT PAYMENT ORDER CREATION (service_role only)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_exit_payment_order_atomic(
  p_booking_id UUID,
  p_gateway_provider TEXT,
  p_order_id TEXT,
  p_currency CHAR(3),
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS TABLE(
  ok BOOLEAN,
  payment_id UUID,
  order_id TEXT,
  amount NUMERIC,
  currency TEXT,
  status TEXT,
  error_code TEXT,
  error_message TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_booking public.bookings;
  v_existing public.payments;
  v_due NUMERIC(10, 2);
  v_paid NUMERIC(10, 2);
  v_final NUMERIC(10, 2);
  v_new_id UUID;
BEGIN
  IF p_gateway_provider NOT IN ('razorpay', 'stripe', 'custom_partner') THEN
    RETURN QUERY SELECT FALSE, NULL::UUID, NULL::TEXT, 0::NUMERIC, NULL::TEXT, NULL::TEXT, 'INVALID_PROVIDER', 'Unsupported payment provider.';
    RETURN;
  END IF;

  IF NULLIF(TRIM(COALESCE(p_idempotency_key, '')), '') IS NOT NULL THEN
    SELECT * INTO v_existing
    FROM public.payments
    WHERE idempotency_key = TRIM(p_idempotency_key)
    LIMIT 1;
    IF FOUND THEN
      RETURN QUERY SELECT TRUE, v_existing.id, v_existing.order_id, v_existing.amount, v_existing.currency::TEXT, v_existing.status, NULL::TEXT, NULL::TEXT;
      RETURN;
    END IF;
  END IF;

  SELECT * INTO v_booking
  FROM public.bookings
  WHERE id = p_booking_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, NULL::UUID, NULL::TEXT, 0::NUMERIC, NULL::TEXT, NULL::TEXT, 'NOT_FOUND', 'Booking not found.';
    RETURN;
  END IF;

  IF v_booking.exit_verified_at IS NULL THEN
    RETURN QUERY SELECT FALSE, NULL::UUID, NULL::TEXT, 0::NUMERIC, NULL::TEXT, NULL::TEXT, 'EXIT_NOT_VERIFIED', 'Exit OTP or QR must be verified before creating an exit balance order.';
    RETURN;
  END IF;

  IF v_booking.exit_settlement_status = 'EXIT_COMPLETED' THEN
    RETURN QUERY SELECT FALSE, NULL::UUID, NULL::TEXT, 0::NUMERIC, NULL::TEXT, NULL::TEXT, 'ALREADY_SETTLED', 'Exit settlement is already completed.';
    RETURN;
  END IF;

  v_paid := public.compute_booking_verified_paid(p_booking_id);
  IF v_paid = 0 AND v_booking.payment_status IN ('succeeded', 'captured') THEN
    v_paid := ROUND(COALESCE(v_booking.total_amount, 0), 2);
  END IF;
  v_final := ROUND(COALESCE(v_booking.total_amount, 0) + COALESCE(v_booking.extra_time_charge, 0), 2);
  v_due := ROUND(GREATEST(0.00::NUMERIC, v_final - v_paid), 2);

  IF v_due <= 0 THEN
    RETURN QUERY SELECT FALSE, NULL::UUID, NULL::TEXT, 0::NUMERIC, NULL::TEXT, NULL::TEXT, 'NO_BALANCE_DUE', 'No outstanding balance remains on this booking.';
    RETURN;
  END IF;

  INSERT INTO public.payments (
    booking_id, driver_user_id, gateway_provider, order_id,
    amount, currency, status, payment_purpose, idempotency_key, metadata
  )
  VALUES (
    v_booking.id,
    v_booking.driver_user_id,
    p_gateway_provider,
    TRIM(p_order_id),
    v_due,
    UPPER(COALESCE(NULLIF(TRIM(p_currency), ''), v_booking.currency, 'INR')),
    'pending',
    'exit_balance',
    NULLIF(TRIM(COALESCE(p_idempotency_key, '')), ''),
    jsonb_build_object('bookingReference', v_booking.booking_reference, 'purpose', 'exit_balance')
  )
  RETURNING id INTO v_new_id;

  UPDATE public.bookings
  SET amount_already_paid = v_paid,
      final_parking_amount = v_final,
      amount_due = v_due,
      exit_settlement_status = 'PAYMENT_PENDING'
  WHERE id = v_booking.id;

  RETURN QUERY SELECT TRUE, v_new_id, TRIM(p_order_id), v_due, UPPER(COALESCE(NULLIF(TRIM(p_currency), ''), v_booking.currency, 'INR'))::TEXT, 'pending'::TEXT, NULL::TEXT, NULL::TEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.create_exit_payment_order_atomic(UUID, TEXT, TEXT, CHAR, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_exit_payment_order_atomic(UUID, TEXT, TEXT, CHAR, TEXT) TO service_role;

-- -----------------------------------------------------------------------------
-- 10. IDEMPOTENT ONLINE EXIT PAYMENT VERIFICATION & SETTLEMENT (service_role)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.settle_exit_online_payment_atomic(
  p_provider TEXT,
  p_event_id TEXT,
  p_event_type TEXT,
  p_order_id TEXT,
  p_provider_payment_id TEXT,
  p_target_payment_status TEXT,
  p_amount NUMERIC,
  p_currency CHAR(3),
  p_signature_verified BOOLEAN,
  p_payload_sha256 TEXT,
  p_raw_payload JSONB DEFAULT '{}'::jsonb
)
RETURNS TABLE(
  ok BOOLEAN,
  processing_status TEXT,
  booking_id UUID,
  exit_settlement_status TEXT,
  amount_due NUMERIC,
  amount_already_paid NUMERIC,
  error_code TEXT,
  error_message TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_existing_event RECORD;
  v_webhook_id UUID;
  v_payment public.payments;
  v_booking public.bookings;
  v_paid NUMERIC(10, 2);
  v_final NUMERIC(10, 2);
  v_due NUMERIC(10, 2);
  v_next_exit_status TEXT;
  v_next_booking_status TEXT;
  v_now TIMESTAMPTZ := NOW();
BEGIN
  IF p_provider NOT IN ('razorpay', 'stripe', 'custom_partner') THEN
    RETURN QUERY SELECT FALSE, 'failed'::TEXT, NULL::UUID, NULL::TEXT, 0::NUMERIC, 0::NUMERIC, 'INVALID_PROVIDER', 'Unsupported payment provider.';
    RETURN;
  END IF;

  SELECT * INTO v_existing_event
  FROM public.payment_webhook_events
  WHERE provider = p_provider AND event_id = p_event_id;

  IF FOUND AND v_existing_event.processing_status = 'processed' THEN
    RETURN QUERY SELECT TRUE, 'ignored_duplicate'::TEXT, NULL::UUID, NULL::TEXT, 0::NUMERIC, 0::NUMERIC, NULL::TEXT, 'Callback already processed.';
    RETURN;
  END IF;

  INSERT INTO public.payment_webhook_events (
    provider, event_id, event_type, order_id, provider_payment_id,
    signature_verified, payload_sha256, processing_status, raw_payload
  )
  VALUES (
    p_provider, p_event_id, p_event_type, p_order_id, p_provider_payment_id,
    COALESCE(p_signature_verified, FALSE), p_payload_sha256,
    CASE WHEN COALESCE(p_signature_verified, FALSE) THEN 'received' ELSE 'rejected_signature' END,
    COALESCE(p_raw_payload, '{}'::jsonb)
  )
  ON CONFLICT (provider, event_id) DO UPDATE
  SET signature_verified = EXCLUDED.signature_verified,
      payload_sha256 = EXCLUDED.payload_sha256
  RETURNING id INTO v_webhook_id;

  IF p_signature_verified IS NOT TRUE THEN
    RETURN QUERY SELECT FALSE, 'rejected_signature'::TEXT, NULL::UUID, NULL::TEXT, 0::NUMERIC, 0::NUMERIC, 'INVALID_SIGNATURE', 'Payment signature verification failed.';
    RETURN;
  END IF;

  SELECT * INTO v_payment
  FROM public.payments
  WHERE order_id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    UPDATE public.payment_webhook_events
    SET processing_status = 'failed', error_reason = 'Order not found'
    WHERE id = v_webhook_id;
    RETURN QUERY SELECT FALSE, 'failed'::TEXT, NULL::UUID, NULL::TEXT, 0::NUMERIC, 0::NUMERIC, 'ORDER_NOT_FOUND', 'No payment order matches order_id.';
    RETURN;
  END IF;

  SELECT * INTO v_booking
  FROM public.bookings
  WHERE id = v_payment.booking_id
  FOR UPDATE;

  IF p_target_payment_status IN ('succeeded', 'captured', 'processing') THEN
    IF ROUND(COALESCE(p_amount, -1), 2) <> ROUND(v_payment.amount, 2)
       OR UPPER(COALESCE(p_currency, '')) <> UPPER(v_payment.currency) THEN
      UPDATE public.payment_webhook_events
      SET processing_status = 'rejected_mismatch', error_reason = 'Amount or currency mismatch'
      WHERE id = v_webhook_id;
      RETURN QUERY SELECT FALSE, 'rejected_mismatch'::TEXT, v_booking.id, v_booking.exit_settlement_status, v_booking.amount_due, v_booking.amount_already_paid, 'AMOUNT_MISMATCH', 'Callback amount or currency does not match server order.';
      RETURN;
    END IF;
  END IF;

  IF v_payment.status IN ('succeeded', 'captured', 'refunded')
     AND p_target_payment_status IN ('pending', 'processing', 'failed', 'expired', 'succeeded', 'captured') THEN
    UPDATE public.payment_webhook_events
    SET processing_status = 'ignored_duplicate', processed_at = v_now
    WHERE id = v_webhook_id;
    RETURN QUERY SELECT TRUE, 'ignored_duplicate'::TEXT, v_booking.id, v_booking.exit_settlement_status, v_booking.amount_due, v_booking.amount_already_paid, NULL::TEXT, 'Payment already in terminal/verified state.';
    RETURN;
  END IF;

  UPDATE public.payments
  SET status = p_target_payment_status,
      payment_id = COALESCE(NULLIF(TRIM(p_provider_payment_id), ''), public.payments.payment_id)
  WHERE id = v_payment.id;

  INSERT INTO public.payment_transactions (
    payment_id, booking_id, webhook_event_id, provider, provider_reference,
    previous_status, new_status, amount, currency, notes, metadata
  )
  VALUES (
    v_payment.id, v_booking.id, v_webhook_id, p_provider, p_provider_payment_id,
    v_payment.status, p_target_payment_status, v_payment.amount, v_payment.currency,
    'Exit settlement verified callback ' || p_event_type,
    COALESCE(p_raw_payload, '{}'::jsonb)
  );

  v_paid := public.compute_booking_verified_paid(v_booking.id);
  v_final := ROUND(COALESCE(v_booking.total_amount, 0) + COALESCE(v_booking.extra_time_charge, 0), 2);
  v_due := ROUND(GREATEST(0.00::NUMERIC, v_final - v_paid), 2);

  IF p_target_payment_status IN ('succeeded', 'captured') THEN
    IF v_due = 0 THEN
      v_next_exit_status := 'EXIT_COMPLETED';
      v_next_booking_status := 'completed';
    ELSE
      v_next_exit_status := 'PAYMENT_PENDING';
      v_next_booking_status := v_booking.booking_status;
    END IF;

    UPDATE public.bookings
    SET amount_already_paid = v_paid,
        final_parking_amount = v_final,
        amount_due = v_due,
        booking_status = v_next_booking_status,
        payment_status = CASE WHEN v_due = 0 THEN 'captured' ELSE payment_status END,
        payment_sub_status = CASE WHEN v_due = 0 THEN 'verified' ELSE 'processing' END,
        exit_settlement_status = v_next_exit_status,
        exit_settled_at = CASE WHEN v_due = 0 THEN v_now ELSE NULL END,
        exit_settlement_method = CASE WHEN v_due = 0 THEN 'online' ELSE exit_settlement_method END,
        exit_settlement_reference = CASE WHEN v_due = 0 THEN COALESCE(NULLIF(TRIM(p_provider_payment_id), ''), p_order_id) ELSE exit_settlement_reference END
    WHERE id = v_booking.id;

    INSERT INTO public.exit_settlement_events (
      booking_id, facility_id, previous_state, new_state,
      amount_already_paid, final_parking_amount, amount_due, payment_method, reference, metadata
    )
    VALUES
      (v_booking.id, v_booking.listing_id, v_booking.exit_settlement_status, 'PAYMENT_SUCCESSFUL',
        v_paid, v_final, v_due, 'online', COALESCE(p_provider_payment_id, p_order_id), jsonb_build_object('provider', p_provider)),
      (v_booking.id, v_booking.listing_id, 'PAYMENT_SUCCESSFUL', v_next_exit_status,
        v_paid, v_final, v_due, 'online', COALESCE(p_provider_payment_id, p_order_id), jsonb_build_object('provider', p_provider));
  ELSE
    -- pending/processing/failed remain distinguishable and NEVER complete exit
    v_next_exit_status := 'PAYMENT_PENDING';
    UPDATE public.bookings
    SET amount_already_paid = v_paid,
        final_parking_amount = v_final,
        amount_due = v_due,
        payment_sub_status = CASE WHEN p_target_payment_status = 'failed' THEN 'failed' ELSE 'processing' END,
        exit_settlement_status = 'PAYMENT_PENDING'
    WHERE id = v_booking.id;
  END IF;

  UPDATE public.payment_webhook_events
  SET processing_status = 'processed', processed_at = v_now
  WHERE id = v_webhook_id;

  RETURN QUERY SELECT TRUE, 'processed'::TEXT, v_booking.id, v_next_exit_status, v_due, v_paid, NULL::TEXT, NULL::TEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.settle_exit_online_payment_atomic(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, CHAR, BOOLEAN, TEXT, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.settle_exit_online_payment_atomic(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, CHAR, BOOLEAN, TEXT, JSONB) TO service_role;

-- -----------------------------------------------------------------------------
-- 11. AUTHORITATIVE EXIT CASH SETTLEMENT (service_role only, called after RBAC)
-- Rejects incorrect cash amounts and duplicate cash settlements atomically.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_exit_cash_settlement(
  p_booking_id UUID,
  p_received_amount NUMERIC,
  p_transaction_reference TEXT,
  p_actor_user_id UUID,
  p_notes TEXT DEFAULT NULL
)
RETURNS TABLE(
  ok BOOLEAN,
  booking_reference TEXT,
  exit_settlement_status TEXT,
  collected_amount NUMERIC,
  amount_due NUMERIC,
  transaction_reference TEXT,
  settled_at TIMESTAMPTZ,
  error_code TEXT,
  error_message TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_booking public.bookings;
  v_listing public.parking_listings;
  v_ledger public.cash_collection_ledger;
  v_paid NUMERIC(10, 2);
  v_final NUMERIC(10, 2);
  v_due NUMERIC(10, 2);
  v_received NUMERIC(10, 2);
  v_commission NUMERIC(10, 2);
  v_net_owner NUMERIC(10, 2);
  v_tx_ref TEXT;
  v_now TIMESTAMPTZ := NOW();
BEGIN
  v_received := ROUND(COALESCE(p_received_amount, 0), 2);
  IF v_received <= 0 THEN
    RETURN QUERY SELECT FALSE, NULL::TEXT, NULL::TEXT, 0::NUMERIC, 0::NUMERIC, NULL::TEXT, NULL::TIMESTAMPTZ, 'INCORRECT_CASH_AMOUNT', 'Received cash amount must be greater than zero.';
    RETURN;
  END IF;

  SELECT * INTO v_booking
  FROM public.bookings
  WHERE id = p_booking_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, NULL::TEXT, NULL::TEXT, 0::NUMERIC, 0::NUMERIC, NULL::TEXT, NULL::TIMESTAMPTZ, 'NOT_FOUND', 'Booking not found.';
    RETURN;
  END IF;

  IF v_booking.exit_settlement_status IN ('CASH_SETTLED', 'EXIT_COMPLETED') OR v_booking.cash_payment_status = 'paid_cash' THEN
    RETURN QUERY SELECT FALSE, v_booking.booking_reference, v_booking.exit_settlement_status, 0::NUMERIC, 0::NUMERIC, v_booking.exit_settlement_reference, v_booking.exit_settled_at, 'CASH_ALREADY_SETTLED', 'Cash settlement has already been recorded for this booking.';
    RETURN;
  END IF;

  SELECT * INTO v_ledger
  FROM public.cash_collection_ledger
  WHERE booking_id = p_booking_id
  FOR UPDATE;

  IF FOUND AND v_ledger.collection_status IN ('collected', 'settled') THEN
    RETURN QUERY SELECT FALSE, v_booking.booking_reference, v_booking.exit_settlement_status, v_ledger.collected_amount, 0::NUMERIC, v_ledger.transaction_reference, v_ledger.collected_at, 'CASH_ALREADY_SETTLED', 'Cash ledger is already settled for this booking.';
    RETURN;
  END IF;

  v_paid := public.compute_booking_verified_paid(p_booking_id);
  IF v_paid = 0 AND v_booking.payment_status IN ('succeeded', 'captured') THEN
    v_paid := ROUND(COALESCE(v_booking.total_amount, 0), 2);
  END IF;
  v_final := ROUND(COALESCE(v_booking.total_amount, 0) + COALESCE(v_booking.extra_time_charge, 0), 2);
  v_due := ROUND(GREATEST(0.00::NUMERIC, v_final - v_paid), 2);

  IF v_due <= 0 THEN
    RETURN QUERY SELECT FALSE, v_booking.booking_reference, v_booking.exit_settlement_status, 0::NUMERIC, 0::NUMERIC, NULL::TEXT, NULL::TIMESTAMPTZ, 'NO_BALANCE_DUE', 'No cash balance is currently due on this booking.';
    RETURN;
  END IF;

  IF v_received <> v_due THEN
    RETURN QUERY SELECT FALSE, v_booking.booking_reference, v_booking.exit_settlement_status, v_received, v_due, NULL::TEXT, NULL::TIMESTAMPTZ, 'INCORRECT_CASH_AMOUNT', FORMAT('Received amount (%s) must exactly match outstanding balance (%s).', v_received, v_due);
    RETURN;
  END IF;

  SELECT * INTO v_listing FROM public.parking_listings WHERE id = v_booking.listing_id;
  v_tx_ref := COALESCE(NULLIF(TRIM(COALESCE(p_transaction_reference, '')), ''), 'CASH-' || v_booking.booking_reference || '-' || TO_CHAR(v_now, 'YYYYMMDDHH24MISS'));
  v_commission := CASE
    WHEN v_ledger.commission_due_amount IS NOT NULL AND v_ledger.commission_due_amount >= 0 THEN v_ledger.commission_due_amount
    ELSE ROUND(COALESCE(v_booking.base_amount, 0) * 0.08, 2)
  END;
  v_net_owner := ROUND(GREATEST(0.00::NUMERIC, v_received - v_commission), 2);

  INSERT INTO public.cash_collection_ledger (
    booking_id, listing_id, owner_user_id, collected_amount, commission_due_amount,
    net_owner_cash, collection_status, collector_user_id, collected_at,
    transaction_reference, payment_method, notes
  )
  VALUES (
    v_booking.id, v_booking.listing_id, COALESCE(v_listing.owner_user_id, p_actor_user_id),
    v_received, v_commission, v_net_owner, 'collected', p_actor_user_id, v_now,
    v_tx_ref, 'cash', NULLIF(TRIM(COALESCE(p_notes, '')), '')
  )
  ON CONFLICT (booking_id) DO UPDATE
  SET collected_amount = EXCLUDED.collected_amount,
      commission_due_amount = EXCLUDED.commission_due_amount,
      net_owner_cash = EXCLUDED.net_owner_cash,
      collection_status = 'collected',
      collector_user_id = EXCLUDED.collector_user_id,
      collected_at = EXCLUDED.collected_at,
      transaction_reference = EXCLUDED.transaction_reference,
      payment_method = 'cash',
      notes = COALESCE(EXCLUDED.notes, public.cash_collection_ledger.notes);

  UPDATE public.bookings
  SET payment_status = 'cash_collected',
      payment_sub_status = 'cash_collected',
      cash_payment_status = 'paid_cash',
      cash_collected_at = v_now,
      cash_collector_user_id = p_actor_user_id,
      amount_already_paid = ROUND(v_paid + v_received, 2),
      final_parking_amount = v_final,
      amount_due = 0.00,
      booking_status = CASE WHEN exit_verified_at IS NOT NULL THEN 'completed' ELSE booking_status END,
      exit_settlement_status = CASE WHEN exit_verified_at IS NOT NULL THEN 'EXIT_COMPLETED' ELSE 'CASH_SETTLED' END,
      exit_settled_at = v_now,
      exit_settlement_method = CASE WHEN v_paid > 0 THEN 'mixed' ELSE 'cash' END,
      exit_settlement_reference = v_tx_ref
  WHERE id = p_booking_id;

  INSERT INTO public.exit_settlement_events (
    booking_id, facility_id, previous_state, new_state,
    amount_already_paid, final_parking_amount, amount_due, payment_method, reference,
    actor_user_id, actor_role, metadata
  )
  VALUES
    (v_booking.id, v_booking.listing_id, v_booking.exit_settlement_status, 'CASH_SETTLED',
      ROUND(v_paid + v_received, 2), v_final, 0.00, 'cash', v_tx_ref,
      p_actor_user_id, 'operator_or_owner', jsonb_build_object('receivedAmount', v_received, 'notes', NULLIF(TRIM(COALESCE(p_notes, '')), ''))),
    (v_booking.id, v_booking.listing_id, 'CASH_SETTLED',
      CASE WHEN v_booking.exit_verified_at IS NOT NULL THEN 'EXIT_COMPLETED' ELSE 'CASH_SETTLED' END,
      ROUND(v_paid + v_received, 2), v_final, 0.00, 'cash', v_tx_ref,
      p_actor_user_id, 'operator_or_owner', jsonb_build_object('receivedAmount', v_received));

  RETURN QUERY SELECT TRUE, v_booking.booking_reference,
    CASE WHEN v_booking.exit_verified_at IS NOT NULL THEN 'EXIT_COMPLETED' ELSE 'CASH_SETTLED' END,
    v_received, 0.00::NUMERIC, v_tx_ref, v_now, NULL::TEXT, NULL::TEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.record_exit_cash_settlement(UUID, NUMERIC, TEXT, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_exit_cash_settlement(UUID, NUMERIC, TEXT, UUID, TEXT) TO service_role;

-- -----------------------------------------------------------------------------
-- 12. AUDITABLE CASH CORRECTION / REFUND LEDGER RPC (service_role only)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_cash_ledger_adjustment(
  p_booking_id UUID,
  p_adjustment_type TEXT,
  p_adjusted_amount NUMERIC,
  p_reason TEXT,
  p_actor_user_id UUID,
  p_transaction_reference TEXT
)
RETURNS TABLE(
  ok BOOLEAN,
  adjustment_id UUID,
  delta_amount NUMERIC,
  error_code TEXT,
  error_message TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_ledger public.cash_collection_ledger;
  v_booking public.bookings;
  v_prev NUMERIC(10, 2);
  v_next NUMERIC(10, 2);
  v_delta NUMERIC(10, 2);
  v_adj_id UUID;
BEGIN
  IF p_adjustment_type NOT IN ('correction', 'partial_refund', 'refund', 'dispute') THEN
    RETURN QUERY SELECT FALSE, NULL::UUID, 0::NUMERIC, 'INVALID_TYPE', 'Unsupported cash adjustment type.';
    RETURN;
  END IF;

  IF LENGTH(TRIM(COALESCE(p_reason, ''))) < 5 THEN
    RETURN QUERY SELECT FALSE, NULL::UUID, 0::NUMERIC, 'REASON_REQUIRED', 'A written reason (minimum 5 characters) is required.';
    RETURN;
  END IF;

  SELECT * INTO v_booking FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, NULL::UUID, 0::NUMERIC, 'NOT_FOUND', 'Booking not found.';
    RETURN;
  END IF;

  SELECT * INTO v_ledger FROM public.cash_collection_ledger WHERE booking_id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, NULL::UUID, 0::NUMERIC, 'NO_CASH_LEDGER', 'No cash ledger record exists for this booking.';
    RETURN;
  END IF;

  v_prev := ROUND(COALESCE(v_ledger.collected_amount, 0), 2);
  v_next := ROUND(GREATEST(0.00::NUMERIC, COALESCE(p_adjusted_amount, 0)), 2);
  IF (COALESCE(v_ledger.refund_amount, 0) + v_next) > v_prev AND p_adjustment_type IN ('refund', 'partial_refund') THEN
    RETURN QUERY SELECT FALSE, NULL::UUID, 0::NUMERIC, 'INVALID_REFUND_AMOUNT', 'Cumulative refund cannot exceed collected cash amount.';
    RETURN;
  END IF;
  v_delta := ROUND(v_next - v_prev, 2);

  INSERT INTO public.cash_ledger_adjustments (
    booking_id, cash_ledger_id, facility_id, adjustment_type,
    previous_amount, adjusted_amount, delta_amount, reason,
    transaction_reference, performed_by_user_id
  )
  VALUES (
    p_booking_id, v_ledger.id, v_booking.listing_id, p_adjustment_type,
    v_prev, v_next, v_delta, TRIM(p_reason),
    TRIM(p_transaction_reference), p_actor_user_id
  )
  RETURNING id INTO v_adj_id;

  UPDATE public.cash_collection_ledger
  SET refund_amount = CASE
        WHEN p_adjustment_type IN ('refund', 'partial_refund') THEN ROUND(COALESCE(refund_amount, 0) + v_next, 2)
        ELSE refund_amount
      END,
      collection_status = CASE
        WHEN p_adjustment_type = 'dispute' THEN 'disputed'
        ELSE collection_status
      END,
      correction_reason = TRIM(p_reason)
  WHERE id = v_ledger.id;

  RETURN QUERY SELECT TRUE, v_adj_id, v_delta, NULL::TEXT, NULL::TEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.record_cash_ledger_adjustment(UUID, TEXT, NUMERIC, TEXT, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_cash_ledger_adjustment(UUID, TEXT, NUMERIC, TEXT, UUID, TEXT) TO service_role;

-- -----------------------------------------------------------------------------
-- 13. HARDEN mark_cash_payment_collected TO REJECT DUPLICATE CASH SETTLEMENT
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

  IF v_booking.cash_payment_status = 'paid_cash' OR v_booking.payment_status = 'cash_collected' THEN
    RETURN QUERY SELECT FALSE, v_booking.payment_status, v_booking.cash_payment_status, 'CASH_ALREADY_SETTLED', 'Cash payment has already been collected for this booking.';
    RETURN;
  END IF;

  SELECT * INTO v_ledger
  FROM public.cash_collection_ledger
  WHERE booking_id = p_booking_id
  FOR UPDATE;

  IF FOUND AND v_ledger.collection_status IN ('collected', 'settled') THEN
    RETURN QUERY SELECT FALSE, v_booking.payment_status, v_booking.cash_payment_status, 'CASH_ALREADY_SETTLED', 'Cash ledger is already marked collected.';
    RETURN;
  END IF;

  v_final_amount := ROUND(GREATEST(0.01::NUMERIC, COALESCE(v_booking.total_amount, 0) + COALESCE(v_booking.extra_time_charge, 0)), 2);

  UPDATE public.bookings
  SET
    payment_status = 'cash_collected',
    payment_sub_status = 'cash_collected',
    cash_payment_status = 'paid_cash',
    cash_collected_at = NOW(),
    cash_collector_user_id = v_caller_uid,
    amount_already_paid = v_final_amount,
    final_parking_amount = v_final_amount,
    amount_due = 0.00,
    exit_settlement_status = CASE WHEN exit_verified_at IS NOT NULL THEN 'EXIT_COMPLETED' ELSE 'CASH_SETTLED' END,
    booking_status = CASE WHEN exit_verified_at IS NOT NULL THEN 'completed' ELSE booking_status END,
    exit_settled_at = NOW(),
    exit_settlement_method = 'cash'
  WHERE id = p_booking_id;

  IF v_ledger.id IS NOT NULL THEN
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
