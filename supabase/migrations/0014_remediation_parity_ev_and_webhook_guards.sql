-- =============================================================================
-- SPOTZA — Migration 0014: Audit Remediation Parity, Webhook Guards & EV RPC
-- Run AFTER 0013_ev_charging_architecture_and_discovery.sql.
--
-- Remediates remaining confirmed database & contract gaps:
-- 1. Pins `search_path = pg_catalog, public` on all remaining `0002`/`0004`
--    SECURITY DEFINER authorization, profile sync, and feature-flag helpers.
-- 2. Widens `bookings.payment_sub_status` CHECK constraint to include
--    `cash_pending` & `cash_collected` alongside `pending_collection`/`collected`.
-- 3. Blocks non-admin self-verification on `payout_accounts.is_verified` via
--    insert policy hardening and an immutable verification trigger.
-- 4. Enforces `SPACE_VEHICLE_MISMATCH` and persists `demand_multiplier` from the
--    matched commission rule inside `create_atomic_booking`.
-- 5. Syncs `payments`, `booking_holds`, and `ev_charging_sessions` cleanly on
--    booking cancellation / expiration.
-- 6. Rejects late `succeeded`/`captured`/`processing` webhooks against already
--    `cancelled` or `expired` bookings (`BOOKING_NOT_ACTIVE`) inside
--    `process_payment_webhook_event` to prevent stale capacity resurrection.
-- 7. Adds `attach_ev_charger_to_booking(...)` for concurrency-safe EV charger
--    reservation and server-side EV tariff recalculation during checkout.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Pin search_path on 0002 & 0004 SECURITY DEFINER helper/trigger functions
-- -----------------------------------------------------------------------------
ALTER FUNCTION public.has_role(TEXT) SET search_path = pg_catalog, public;
ALTER FUNCTION public.is_admin() SET search_path = pg_catalog, public;
ALTER FUNCTION public.owns_property(UUID) SET search_path = pg_catalog, public;
ALTER FUNCTION public.owns_listing(UUID) SET search_path = pg_catalog, public;
ALTER FUNCTION public.handle_new_auth_user() SET search_path = pg_catalog, public;
ALTER FUNCTION public.sync_auth_user_verification() SET search_path = pg_catalog, public;
ALTER FUNCTION public.prevent_profile_status_escalation() SET search_path = pg_catalog, public;
ALTER FUNCTION public.is_feature_enabled(TEXT) SET search_path = pg_catalog, public;

-- -----------------------------------------------------------------------------
-- 2. Align bookings.payment_sub_status CHECK constraint with paymentLifecycle
-- -----------------------------------------------------------------------------
ALTER TABLE public.bookings
  DROP CONSTRAINT IF EXISTS bookings_payment_sub_status_check;

ALTER TABLE public.bookings
  ADD CONSTRAINT bookings_payment_sub_status_check
  CHECK (payment_sub_status IN (
    'pending',
    'processing',
    'verified',
    'failed',
    'pending_collection',
    'collected',
    'cash_pending',
    'cash_collected'
  ));

-- -----------------------------------------------------------------------------
-- 3. Prevent non-admin self-verification or owner transfer on payout_accounts
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "payout_accounts_insert_own" ON public.payout_accounts;
CREATE POLICY "payout_accounts_insert_own"
  ON public.payout_accounts FOR INSERT
  TO authenticated
  WITH CHECK (
    (user_id = auth.uid() AND is_verified = FALSE)
    OR public.is_admin()
  );

CREATE OR REPLACE FUNCTION public.prevent_non_admin_payout_account_verification()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF (NEW.is_verified IS DISTINCT FROM OLD.is_verified OR NEW.user_id IS DISTINCT FROM OLD.user_id) THEN
    IF auth.uid() IS NOT NULL AND NOT public.is_admin() THEN
      RAISE EXCEPTION 'Only administrators may verify or reassign payout accounts.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_payout_accounts_prevent_self_verify ON public.payout_accounts;
CREATE TRIGGER trg_payout_accounts_prevent_self_verify
  BEFORE UPDATE ON public.payout_accounts
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_non_admin_payout_account_verification();

-- -----------------------------------------------------------------------------
-- 4. Upgrade create_atomic_booking: check bay vehicle category & real demand_multiplier
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_atomic_booking(
  p_driver_user_id UUID,
  p_listing_id UUID,
  p_parking_space_id UUID,
  p_vehicle_id UUID,
  p_start_datetime TIMESTAMPTZ,
  p_end_datetime TIMESTAMPTZ,
  p_vehicle_category TEXT,
  p_duration_mode TEXT,
  p_base_amount NUMERIC,
  p_service_fee_amount NUMERIC,
  p_tax_amount NUMERIC,
  p_total_amount NUMERIC,
  p_booking_reference TEXT
)
RETURNS TABLE (
  booking_id UUID,
  booking_reference TEXT,
  booking_status TEXT,
  error_code TEXT,
  error_message TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_caller_uid UUID;
  v_account_status TEXT;
  v_listing RECORD;
  v_space RECORD;
  v_space_overlap INTEGER;
  v_blocked_overlap INTEGER;
  v_peak_occupancy INTEGER;
  v_effective_capacity INTEGER;
  v_quote RECORD;
  v_demand_multiplier NUMERIC(5, 2) := 1.00;
  v_new_booking_id UUID;
  v_safe_ref TEXT;
  v_day_avail RECORD;
BEGIN
  v_caller_uid := auth.uid();
  IF v_caller_uid IS NULL THEN
    RETURN QUERY SELECT NULL::UUID, NULL::TEXT, 'error'::TEXT, 'UNAUTHORIZED'::TEXT, 'Authentication is required to create a booking.'::TEXT;
    RETURN;
  END IF;

  IF p_driver_user_id IS NOT NULL AND p_driver_user_id <> v_caller_uid THEN
    RETURN QUERY SELECT NULL::UUID, NULL::TEXT, 'error'::TEXT, 'FORBIDDEN_USER_MISMATCH'::TEXT, 'Cannot create a booking on behalf of another user.'::TEXT;
    RETURN;
  END IF;

  SELECT account_status INTO v_account_status
  FROM public.profiles
  WHERE id = v_caller_uid;

  IF NOT FOUND OR v_account_status IN ('suspended', 'deactivated') THEN
    RETURN QUERY SELECT NULL::UUID, NULL::TEXT, 'error'::TEXT, 'ACCOUNT_RESTRICTED'::TEXT, 'Account is missing or restricted from creating bookings.'::TEXT;
    RETURN;
  END IF;

  IF p_start_datetime IS NULL OR p_end_datetime IS NULL OR p_end_datetime <= p_start_datetime THEN
    RETURN QUERY SELECT NULL::UUID, NULL::TEXT, 'error'::TEXT, 'INVALID_TIME_RANGE'::TEXT, 'Booking end time must be strictly after start time.'::TEXT;
    RETURN;
  END IF;

  IF p_start_datetime < NOW() - INTERVAL '10 minutes' THEN
    RETURN QUERY SELECT NULL::UUID, NULL::TEXT, 'error'::TEXT, 'PAST_BOOKING_NOT_ALLOWED'::TEXT, 'Booking start time cannot be in the past.'::TEXT;
    RETURN;
  END IF;

  IF p_vehicle_category NOT IN ('two_wheeler', 'car', 'suv', 'commercial') THEN
    RETURN QUERY SELECT NULL::UUID, NULL::TEXT, 'error'::TEXT, 'INVALID_VEHICLE_CATEGORY'::TEXT, 'Invalid vehicle category supplied.'::TEXT;
    RETURN;
  END IF;

  IF p_duration_mode NOT IN ('hourly', 'daily', 'weekly', 'monthly', 'custom') THEN
    RETURN QUERY SELECT NULL::UUID, NULL::TEXT, 'error'::TEXT, 'INVALID_DURATION_MODE'::TEXT, 'Invalid duration mode supplied.'::TEXT;
    RETURN;
  END IF;

  IF p_vehicle_id IS NOT NULL THEN
    PERFORM 1
    FROM public.vehicles v
    WHERE v.id = p_vehicle_id
      AND v.user_id = v_caller_uid;

    IF NOT FOUND THEN
      RETURN QUERY SELECT NULL::UUID, NULL::TEXT, 'error'::TEXT, 'INVALID_VEHICLE'::TEXT, 'Selected vehicle does not exist or does not belong to your account.'::TEXT;
      RETURN;
    END IF;
  END IF;

  SELECT id, status, total_capacity
  INTO v_listing
  FROM public.parking_listings
  WHERE id = p_listing_id
  FOR UPDATE;

  IF NOT FOUND OR v_listing.status <> 'active' THEN
    RETURN QUERY SELECT NULL::UUID, NULL::TEXT, 'error'::TEXT, 'LISTING_INACTIVE'::TEXT, 'Parking listing is not active or does not exist.'::TEXT;
    RETURN;
  END IF;

  SELECT COUNT(*) INTO v_blocked_overlap
  FROM public.parking_blocked_dates pbd
  WHERE pbd.listing_id = p_listing_id
    AND pbd.start_datetime < p_end_datetime
    AND pbd.end_datetime > p_start_datetime;

  IF v_blocked_overlap > 0 THEN
    RETURN QUERY SELECT NULL::UUID, NULL::TEXT, 'error'::TEXT, 'BLOCKED_DATE_CONFLICT'::TEXT, 'Selected parking period overlaps with host maintenance or blocked dates.'::TEXT;
    RETURN;
  END IF;

  SELECT is_available, available_capacity INTO v_day_avail
  FROM public.parking_availability
  WHERE listing_id = p_listing_id
    AND day_of_week = EXTRACT(DOW FROM p_start_datetime)::SMALLINT;

  IF FOUND AND v_day_avail.is_available = FALSE THEN
    RETURN QUERY SELECT NULL::UUID, NULL::TEXT, 'error'::TEXT, 'LISTING_CLOSED_ON_DAY'::TEXT, 'Parking listing is marked unavailable on the selected day.'::TEXT;
    RETURN;
  END IF;

  v_effective_capacity := LEAST(
    v_listing.total_capacity,
    COALESCE(v_day_avail.available_capacity, v_listing.total_capacity)
  );

  IF v_effective_capacity <= 0 THEN
    RETURN QUERY SELECT NULL::UUID, NULL::TEXT, 'error'::TEXT, 'CAPACITY_EXCEEDED'::TEXT, 'Listing has zero available capacity for the selected day.'::TEXT;
    RETURN;
  END IF;

  IF p_parking_space_id IS NOT NULL THEN
    SELECT id, status, vehicle_category INTO v_space
    FROM public.parking_spaces
    WHERE id = p_parking_space_id
      AND listing_id = p_listing_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RETURN QUERY SELECT NULL::UUID, NULL::TEXT, 'error'::TEXT, 'INVALID_SPACE'::TEXT, 'Selected parking space does not belong to this listing.'::TEXT;
      RETURN;
    END IF;

    IF v_space.status IN ('maintenance', 'inactive') THEN
      RETURN QUERY SELECT NULL::UUID, NULL::TEXT, 'error'::TEXT, 'SPACE_UNAVAILABLE'::TEXT, 'Selected parking bay is currently under maintenance or inactive.'::TEXT;
      RETURN;
    END IF;

    IF v_space.vehicle_category <> p_vehicle_category THEN
      RETURN QUERY SELECT NULL::UUID, NULL::TEXT, 'error'::TEXT, 'SPACE_VEHICLE_MISMATCH'::TEXT, 'Selected parking bay does not match the requested vehicle category.'::TEXT;
      RETURN;
    END IF;

    SELECT COUNT(*) INTO v_space_overlap
    FROM public.bookings b
    WHERE b.parking_space_id = p_parking_space_id
      AND b.start_datetime < p_end_datetime
      AND b.end_datetime > p_start_datetime
      AND (
        b.booking_status IN ('confirmed', 'active')
        OR (b.booking_status IN ('pending', 'awaiting_payment') AND (b.expires_at IS NULL OR b.expires_at > NOW()))
      );

    IF v_space_overlap > 0 THEN
      RETURN QUERY SELECT NULL::UUID, NULL::TEXT, 'error'::TEXT, 'SLOT_CONFLICT'::TEXT, 'Selected parking bay is already reserved during this window.'::TEXT;
      RETURN;
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.booking_holds h
      WHERE h.parking_space_id = p_parking_space_id
        AND h.hold_status = 'active'
        AND h.expires_at > NOW()
        AND h.start_datetime < p_end_datetime
        AND h.end_datetime > p_start_datetime
    ) THEN
      RETURN QUERY SELECT NULL::UUID, NULL::TEXT, 'error'::TEXT, 'SLOT_HELD'::TEXT, 'Selected parking bay is temporarily held by an active checkout session.'::TEXT;
      RETURN;
    END IF;
  END IF;

  v_peak_occupancy := public.get_peak_simultaneous_occupancy(
    p_listing_id,
    p_start_datetime,
    p_end_datetime,
    NULL
  );

  IF v_peak_occupancy >= v_effective_capacity THEN
    RETURN QUERY SELECT NULL::UUID, NULL::TEXT, 'error'::TEXT, 'CAPACITY_EXCEEDED'::TEXT, 'All bays are occupied during the requested booking interval.'::TEXT;
    RETURN;
  END IF;

  SELECT * INTO v_quote
  FROM public.calculate_booking_quote(
    p_listing_id,
    p_vehicle_category,
    p_duration_mode,
    p_start_datetime,
    p_end_datetime,
    0.00
  );

  IF NOT v_quote.ok THEN
    RETURN QUERY SELECT NULL::UUID, NULL::TEXT, 'error'::TEXT, v_quote.error_code, v_quote.error_message;
    RETURN;
  END IF;

  IF v_quote.commission_rule_id IS NOT NULL THEN
    SELECT COALESCE(cr.demand_multiplier, 1.00)
    INTO v_demand_multiplier
    FROM public.commission_rules cr
    WHERE cr.id = v_quote.commission_rule_id;
  END IF;

  v_safe_ref := COALESCE(
    NULLIF(TRIM(p_booking_reference), ''),
    'SPT-' || UPPER(SUBSTRING(REPLACE(gen_random_uuid()::TEXT, '-', '') FROM 1 FOR 8))
  );

  INSERT INTO public.bookings (
    booking_reference,
    driver_user_id,
    listing_id,
    parking_space_id,
    vehicle_id,
    start_datetime,
    end_datetime,
    vehicle_category,
    booking_duration_mode,
    base_amount,
    service_fee_amount,
    tax_amount,
    total_amount,
    currency,
    booking_status,
    payment_status,
    payment_sub_status,
    expires_at
  )
  VALUES (
    v_safe_ref,
    v_caller_uid,
    p_listing_id,
    p_parking_space_id,
    p_vehicle_id,
    p_start_datetime,
    p_end_datetime,
    p_vehicle_category,
    p_duration_mode,
    v_quote.base_amount,
    v_quote.driver_fee_amount,
    v_quote.tax_amount,
    v_quote.total_amount,
    v_quote.currency,
    'awaiting_payment',
    'pending',
    'pending',
    NOW() + INTERVAL '15 minutes'
  )
  RETURNING id INTO v_new_booking_id;

  INSERT INTO public.booking_financial_breakdowns (
    booking_id,
    commission_rule_id,
    operator_agreement_id,
    settlement_model,
    commission_payer,
    commission_percent,
    demand_multiplier,
    base_parking_amount,
    ev_charging_amount,
    discount_amount,
    commission_pool_amount,
    driver_fee_amount,
    owner_commission_amount,
    tax_amount,
    gross_total_amount,
    net_owner_payout_amount,
    currency
  )
  VALUES (
    v_new_booking_id,
    v_quote.commission_rule_id,
    v_quote.operator_agreement_id,
    v_quote.settlement_model,
    v_quote.commission_payer,
    v_quote.commission_percent,
    COALESCE(v_demand_multiplier, 1.00),
    v_quote.base_amount,
    v_quote.ev_charging_amount,
    v_quote.discount_amount,
    v_quote.commission_pool_amount,
    v_quote.driver_fee_amount,
    v_quote.owner_commission_amount,
    v_quote.tax_amount,
    v_quote.total_amount,
    v_quote.net_owner_payout_amount,
    v_quote.currency
  );

  INSERT INTO public.payments (
    booking_id,
    driver_user_id,
    gateway_provider,
    order_id,
    amount,
    currency,
    status
  )
  VALUES (
    v_new_booking_id,
    v_caller_uid,
    'provider_pending',
    'pending_' || REPLACE(v_new_booking_id::TEXT, '-', ''),
    v_quote.total_amount,
    v_quote.currency,
    'pending'
  );

  RETURN QUERY SELECT v_new_booking_id, v_safe_ref, 'awaiting_payment'::TEXT, NULL::TEXT, NULL::TEXT;
  RETURN;
END;
$$;

REVOKE ALL ON FUNCTION public.create_atomic_booking(UUID, UUID, UUID, UUID, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, TEXT, NUMERIC, NUMERIC, NUMERIC, NUMERIC, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_atomic_booking(UUID, UUID, UUID, UUID, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, TEXT, NUMERIC, NUMERIC, NUMERIC, NUMERIC, TEXT) TO authenticated;

-- -----------------------------------------------------------------------------
-- 5. Sync payments, booking_holds & EV sessions on cancellation and expiration
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.cancel_user_booking(
  p_booking_id UUID,
  p_reason TEXT DEFAULT NULL
)
RETURNS TABLE (
  ok BOOLEAN,
  booking_status TEXT,
  payment_status TEXT,
  error_code TEXT,
  error_message TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_caller_uid UUID;
  v_booking RECORD;
  v_next_payment_status TEXT;
  v_next_refund_status TEXT;
BEGIN
  v_caller_uid := auth.uid();
  IF v_caller_uid IS NULL THEN
    RETURN QUERY SELECT FALSE, NULL::TEXT, NULL::TEXT, 'UNAUTHORIZED'::TEXT, 'Authentication is required.'::TEXT;
    RETURN;
  END IF;

  SELECT * INTO v_booking
  FROM public.bookings
  WHERE id = p_booking_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, NULL::TEXT, NULL::TEXT, 'NOT_FOUND'::TEXT, 'Booking not found.'::TEXT;
    RETURN;
  END IF;

  IF v_booking.driver_user_id <> v_caller_uid
     AND NOT public.owns_listing(v_booking.listing_id)
     AND NOT public.is_admin() THEN
    RETURN QUERY SELECT FALSE, v_booking.booking_status, v_booking.payment_status, 'FORBIDDEN'::TEXT, 'Not authorized to cancel this booking.'::TEXT;
    RETURN;
  END IF;

  IF v_booking.booking_status IN ('completed', 'cancelled', 'expired') THEN
    RETURN QUERY SELECT FALSE, v_booking.booking_status, v_booking.payment_status, 'INVALID_TRANSITION'::TEXT, 'Booking cannot be cancelled in its current state.'::TEXT;
    RETURN;
  END IF;

  IF v_booking.payment_status IN ('succeeded', 'captured', 'authorized') THEN
    v_next_payment_status := 'refund_pending';
    v_next_refund_status := 'requested';
  ELSE
    v_next_payment_status := CASE
      WHEN v_booking.payment_status IN ('pending', 'processing', 'unpaid') THEN 'expired'
      ELSE v_booking.payment_status
    END;
    v_next_refund_status := 'none';
  END IF;

  UPDATE public.bookings
  SET
    booking_status = 'cancelled',
    payment_status = v_next_payment_status,
    refund_status = v_next_refund_status,
    cancellation_reason = COALESCE(NULLIF(TRIM(p_reason), ''), 'Cancelled by authorized user'),
    expires_at = NULL
  WHERE id = p_booking_id;

  IF v_next_payment_status = 'expired' THEN
    UPDATE public.payments
    SET status = 'expired'
    WHERE booking_id = p_booking_id
      AND status IN ('created', 'pending', 'processing');
  END IF;

  UPDATE public.booking_holds
  SET hold_status = 'released'
  WHERE hold_status = 'active'
    AND (
      booking_id = p_booking_id
      OR (
        listing_id = v_booking.listing_id
        AND driver_user_id = v_booking.driver_user_id
        AND start_datetime = v_booking.start_datetime
        AND end_datetime = v_booking.end_datetime
      )
    );

  UPDATE public.ev_charging_sessions
  SET session_status = 'cancelled'
  WHERE booking_id = p_booking_id
    AND session_status IN ('reserved', 'awaiting_plug_in');

  RETURN QUERY SELECT TRUE, 'cancelled'::TEXT, v_next_payment_status, NULL::TEXT, NULL::TEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.cancel_user_booking(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cancel_user_booking(UUID, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.expire_stale_bookings_and_holds()
RETURNS TABLE (
  expired_bookings_count INTEGER,
  expired_holds_count INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_expired_ids UUID[];
  v_bookings_cnt INTEGER := 0;
  v_holds_cnt INTEGER := 0;
BEGIN
  WITH expired_rows AS (
    UPDATE public.bookings
    SET
      booking_status = 'expired',
      payment_status = CASE
        WHEN payment_status IN ('pending', 'processing', 'unpaid') THEN 'expired'
        ELSE payment_status
      END
    WHERE booking_status IN ('pending', 'awaiting_payment')
      AND expires_at IS NOT NULL
      AND expires_at <= NOW()
    RETURNING id
  )
  SELECT COALESCE(ARRAY_AGG(id), ARRAY[]::UUID[]) INTO v_expired_ids
  FROM expired_rows;

  v_bookings_cnt := COALESCE(ARRAY_LENGTH(v_expired_ids, 1), 0);

  IF v_bookings_cnt > 0 THEN
    UPDATE public.payments
    SET status = 'expired'
    WHERE booking_id = ANY(v_expired_ids)
      AND status IN ('created', 'pending', 'processing');

    UPDATE public.ev_charging_sessions
    SET session_status = 'cancelled'
    WHERE booking_id = ANY(v_expired_ids)
      AND session_status IN ('reserved', 'awaiting_plug_in');
  END IF;

  UPDATE public.booking_holds
  SET hold_status = 'expired'
  WHERE hold_status = 'active'
    AND (
      expires_at <= NOW()
      OR (v_bookings_cnt > 0 AND booking_id = ANY(v_expired_ids))
    );

  GET DIAGNOSTICS v_holds_cnt = ROW_COUNT;

  RETURN QUERY SELECT v_bookings_cnt, v_holds_cnt;
END;
$$;

REVOKE ALL ON FUNCTION public.expire_stale_bookings_and_holds() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.expire_stale_bookings_and_holds() TO service_role;

-- -----------------------------------------------------------------------------
-- 6. Harden process_payment_webhook_event against late captures on inactive bookings
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.process_payment_webhook_event(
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
RETURNS TABLE (
  ok BOOLEAN,
  processing_status TEXT,
  booking_id UUID,
  payment_status TEXT,
  booking_status TEXT,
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
  v_payment RECORD;
  v_booking RECORD;
  v_next_booking_status TEXT;
  v_next_payment_sub_status TEXT;
BEGIN
  IF p_provider NOT IN ('razorpay', 'stripe', 'custom_partner') THEN
    RETURN QUERY SELECT FALSE, 'failed'::TEXT, NULL::UUID, NULL::TEXT, NULL::TEXT, 'INVALID_PROVIDER'::TEXT, 'Unsupported payment provider.'::TEXT;
    RETURN;
  END IF;

  SELECT * INTO v_existing_event
  FROM public.payment_webhook_events
  WHERE provider = p_provider
    AND event_id = p_event_id;

  IF FOUND AND v_existing_event.processing_status = 'processed' THEN
    RETURN QUERY SELECT TRUE, 'ignored_duplicate'::TEXT, NULL::UUID, NULL::TEXT, NULL::TEXT, NULL::TEXT, 'Webhook event already processed.'::TEXT;
    RETURN;
  END IF;

  INSERT INTO public.payment_webhook_events (
    provider,
    event_id,
    event_type,
    order_id,
    provider_payment_id,
    signature_verified,
    payload_sha256,
    processing_status,
    raw_payload
  )
  VALUES (
    p_provider,
    p_event_id,
    p_event_type,
    p_order_id,
    p_provider_payment_id,
    COALESCE(p_signature_verified, FALSE),
    p_payload_sha256,
    CASE WHEN COALESCE(p_signature_verified, FALSE) THEN 'received' ELSE 'rejected_signature' END,
    COALESCE(p_raw_payload, '{}'::jsonb)
  )
  ON CONFLICT (provider, event_id) DO UPDATE
  SET
    signature_verified = EXCLUDED.signature_verified,
    payload_sha256 = EXCLUDED.payload_sha256
  RETURNING id INTO v_webhook_id;

  IF p_signature_verified IS NOT TRUE THEN
    RETURN QUERY SELECT FALSE, 'rejected_signature'::TEXT, NULL::UUID, NULL::TEXT, NULL::TEXT, 'INVALID_SIGNATURE'::TEXT, 'Webhook signature verification failed.'::TEXT;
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
    RETURN QUERY SELECT FALSE, 'failed'::TEXT, NULL::UUID, NULL::TEXT, NULL::TEXT, 'ORDER_NOT_FOUND'::TEXT, 'No payment record matches order_id.'::TEXT;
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

      RETURN QUERY SELECT FALSE, 'rejected_mismatch'::TEXT, v_booking.id, v_payment.status, v_booking.booking_status, 'AMOUNT_MISMATCH'::TEXT, 'Webhook amount or currency does not match payment record.'::TEXT;
      RETURN;
    END IF;
  END IF;

  IF v_payment.status IN ('refunded', 'expired')
     OR (v_payment.status IN ('succeeded', 'captured') AND p_target_payment_status IN ('pending', 'processing', 'failed', 'expired')) THEN
    UPDATE public.payment_webhook_events
    SET processing_status = 'ignored_duplicate', processed_at = NOW()
    WHERE id = v_webhook_id;
    RETURN QUERY SELECT TRUE, 'ignored_duplicate'::TEXT, v_booking.id, v_payment.status, v_booking.booking_status, NULL::TEXT, 'Payment already in terminal/higher state.'::TEXT;
    RETURN;
  END IF;

  -- Never resurrect cancelled or expired bookings upon late payment capture
  IF p_target_payment_status IN ('succeeded', 'captured', 'processing')
     AND v_booking.booking_status IN ('cancelled', 'expired') THEN
    UPDATE public.payment_webhook_events
    SET
      processing_status = 'failed',
      error_reason = 'Late payment capture received for cancelled/expired booking; manual refund review required.',
      processed_at = NOW()
    WHERE id = v_webhook_id;

    RETURN QUERY SELECT
      FALSE,
      'failed'::TEXT,
      v_booking.id,
      v_payment.status,
      v_booking.booking_status,
      'BOOKING_NOT_ACTIVE'::TEXT,
      'Booking is already cancelled or expired; payment requires manual reconciliation or refund.'::TEXT;
    RETURN;
  END IF;

  UPDATE public.payments
  SET
    status = p_target_payment_status,
    payment_id = COALESCE(NULLIF(TRIM(p_provider_payment_id), ''), public.payments.payment_id)
  WHERE id = v_payment.id;

  IF p_target_payment_status IN ('succeeded', 'captured') THEN
    v_next_booking_status := 'confirmed';
    v_next_payment_sub_status := 'verified';

    UPDATE public.booking_holds
    SET hold_status = 'converted'
    WHERE hold_status = 'active'
      AND (
        booking_id = v_booking.id
        OR (
          listing_id = v_booking.listing_id
          AND driver_user_id = v_booking.driver_user_id
          AND start_datetime = v_booking.start_datetime
          AND end_datetime = v_booking.end_datetime
        )
      );
  ELSIF p_target_payment_status = 'processing' THEN
    v_next_booking_status := v_booking.booking_status;
    v_next_payment_sub_status := 'processing';
  ELSIF p_target_payment_status = 'failed' THEN
    v_next_booking_status := 'payment_failed';
    v_next_payment_sub_status := 'failed';

    UPDATE public.booking_holds
    SET hold_status = 'released'
    WHERE hold_status = 'active'
      AND (
        booking_id = v_booking.id
        OR (
          listing_id = v_booking.listing_id
          AND driver_user_id = v_booking.driver_user_id
          AND start_datetime = v_booking.start_datetime
          AND end_datetime = v_booking.end_datetime
        )
      );

    UPDATE public.ev_charging_sessions
    SET session_status = 'cancelled'
    WHERE booking_id = v_booking.id
      AND session_status IN ('reserved', 'awaiting_plug_in');
  ELSIF p_target_payment_status = 'expired' THEN
    v_next_booking_status := 'expired';
    v_next_payment_sub_status := 'failed';

    UPDATE public.booking_holds
    SET hold_status = 'expired'
    WHERE hold_status = 'active'
      AND (
        booking_id = v_booking.id
        OR (
          listing_id = v_booking.listing_id
          AND driver_user_id = v_booking.driver_user_id
          AND start_datetime = v_booking.start_datetime
          AND end_datetime = v_booking.end_datetime
        )
      );

    UPDATE public.ev_charging_sessions
    SET session_status = 'cancelled'
    WHERE booking_id = v_booking.id
      AND session_status IN ('reserved', 'awaiting_plug_in');
  ELSIF p_target_payment_status IN ('refund_pending', 'refunded') THEN
    v_next_booking_status := 'cancelled';
    v_next_payment_sub_status := v_booking.payment_sub_status;
  ELSE
    v_next_booking_status := v_booking.booking_status;
    v_next_payment_sub_status := 'pending';
  END IF;

  UPDATE public.bookings
  SET
    booking_status = v_next_booking_status,
    payment_status = p_target_payment_status,
    payment_sub_status = v_next_payment_sub_status,
    refund_status = CASE
      WHEN p_target_payment_status = 'refund_pending' THEN 'processing'
      WHEN p_target_payment_status = 'refunded' THEN 'completed'
      ELSE refund_status
    END,
    expires_at = CASE
      WHEN v_next_booking_status IN ('confirmed', 'cancelled', 'expired', 'payment_failed') THEN NULL
      ELSE expires_at
    END
  WHERE id = v_booking.id;

  INSERT INTO public.payment_transactions (
    payment_id,
    booking_id,
    webhook_event_id,
    provider,
    provider_reference,
    previous_status,
    new_status,
    amount,
    currency,
    notes,
    metadata
  )
  VALUES (
    v_payment.id,
    v_booking.id,
    v_webhook_id,
    p_provider,
    p_provider_payment_id,
    v_payment.status,
    p_target_payment_status,
    v_payment.amount,
    v_payment.currency,
    'Processed via verified webhook ' || p_event_type,
    COALESCE(p_raw_payload, '{}'::jsonb)
  );

  UPDATE public.payment_webhook_events
  SET processing_status = 'processed', processed_at = NOW()
  WHERE id = v_webhook_id;

  RETURN QUERY SELECT
    TRUE,
    'processed'::TEXT,
    v_booking.id,
    p_target_payment_status,
    v_next_booking_status,
    NULL::TEXT,
    NULL::TEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.process_payment_webhook_event(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, CHAR, BOOLEAN, TEXT, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.process_payment_webhook_event(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, CHAR, BOOLEAN, TEXT, JSONB) TO service_role;

-- -----------------------------------------------------------------------------
-- 7. Concurrency-Safe Optional EV Charger Reservation & Quote Recalculation RPC
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.attach_ev_charger_to_booking(
  p_booking_id UUID,
  p_ev_charger_id UUID,
  p_estimated_kwh NUMERIC DEFAULT NULL
)
RETURNS TABLE (
  ok BOOLEAN,
  ev_session_id UUID,
  ev_charging_amount NUMERIC(10, 2),
  total_amount NUMERIC(10, 2),
  currency CHAR(3),
  error_code TEXT,
  error_message TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_caller_uid UUID;
  v_booking RECORD;
  v_charger RECORD;
  v_active_sessions INTEGER;
  v_tariff RECORD;
  v_hours INTEGER;
  v_ev_amount NUMERIC(10, 2) := 0.00;
  v_quote RECORD;
  v_session_id UUID;
BEGIN
  v_caller_uid := auth.uid();
  IF v_caller_uid IS NULL THEN
    RETURN QUERY SELECT FALSE, NULL::UUID, 0.00::NUMERIC(10,2), 0.00::NUMERIC(10,2), 'INR'::CHAR(3), 'UNAUTHORIZED'::TEXT, 'Authentication is required.'::TEXT;
    RETURN;
  END IF;

  IF p_estimated_kwh IS NOT NULL AND p_estimated_kwh < 0 THEN
    RETURN QUERY SELECT FALSE, NULL::UUID, 0.00::NUMERIC(10,2), 0.00::NUMERIC(10,2), 'INR'::CHAR(3), 'INVALID_KWH'::TEXT, 'Estimated kWh cannot be negative.'::TEXT;
    RETURN;
  END IF;

  SELECT * INTO v_booking
  FROM public.bookings
  WHERE id = p_booking_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, NULL::UUID, 0.00::NUMERIC(10,2), 0.00::NUMERIC(10,2), 'INR'::CHAR(3), 'BOOKING_NOT_FOUND'::TEXT, 'Booking not found.'::TEXT;
    RETURN;
  END IF;

  IF v_booking.driver_user_id <> v_caller_uid THEN
    RETURN QUERY SELECT FALSE, NULL::UUID, 0.00::NUMERIC(10,2), v_booking.total_amount, v_booking.currency, 'FORBIDDEN'::TEXT, 'Not authorized to modify this booking.'::TEXT;
    RETURN;
  END IF;

  IF v_booking.booking_status NOT IN ('pending', 'awaiting_payment') THEN
    RETURN QUERY SELECT FALSE, NULL::UUID, 0.00::NUMERIC(10,2), v_booking.total_amount, v_booking.currency, 'INVALID_BOOKING_STATE'::TEXT, 'EV charger can only be attached while booking is awaiting payment.'::TEXT;
    RETURN;
  END IF;

  SELECT * INTO v_charger
  FROM public.ev_chargers
  WHERE id = p_ev_charger_id
    AND listing_id = v_booking.listing_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, NULL::UUID, 0.00::NUMERIC(10,2), v_booking.total_amount, v_booking.currency, 'INVALID_EV_CHARGER'::TEXT, 'Selected EV charger does not belong to this listing.'::TEXT;
    RETURN;
  END IF;

  IF v_charger.operational_status <> 'operational' OR v_charger.availability_status = 'unavailable' THEN
    RETURN QUERY SELECT FALSE, NULL::UUID, 0.00::NUMERIC(10,2), v_booking.total_amount, v_booking.currency, 'EV_CHARGER_UNAVAILABLE'::TEXT, 'Selected EV charger is currently offline, under maintenance, or unavailable.'::TEXT;
    RETURN;
  END IF;

  SELECT COUNT(*) INTO v_active_sessions
  FROM public.ev_charging_sessions ecs
  JOIN public.bookings b ON b.id = ecs.booking_id
  WHERE ecs.ev_charger_id = p_ev_charger_id
    AND ecs.booking_id <> p_booking_id
    AND ecs.session_status IN ('reserved', 'awaiting_plug_in', 'charging')
    AND ecs.reserved_start < v_booking.end_datetime
    AND ecs.reserved_end > v_booking.start_datetime
    AND (
      b.booking_status IN ('confirmed', 'active')
      OR (b.booking_status IN ('pending', 'awaiting_payment') AND (b.expires_at IS NULL OR b.expires_at > NOW()))
    );

  IF v_active_sessions >= v_charger.connector_count THEN
    RETURN QUERY SELECT FALSE, NULL::UUID, 0.00::NUMERIC(10,2), v_booking.total_amount, v_booking.currency, 'EV_CHARGER_CONFLICT'::TEXT, 'Selected EV charger connectors are already reserved during this window.'::TEXT;
    RETURN;
  END IF;

  SELECT * INTO v_tariff
  FROM public.ev_charging_tariffs t
  WHERE t.listing_id = v_booking.listing_id
    AND t.is_active = TRUE
    AND (t.ev_charger_id = p_ev_charger_id OR t.ev_charger_id IS NULL)
  ORDER BY (t.ev_charger_id IS NOT NULL) DESC, t.created_at DESC
  LIMIT 1;

  v_hours := GREATEST(1, CEIL(EXTRACT(EPOCH FROM (v_booking.end_datetime - v_booking.start_datetime)) / 3600.0)::INTEGER);

  IF FOUND THEN
    IF v_tariff.billing_mode = 'included_in_parking' THEN
      v_ev_amount := 0.00;
    ELSIF v_tariff.billing_mode = 'flat_session' THEN
      v_ev_amount := ROUND(v_tariff.rate_amount, 2);
    ELSIF v_tariff.billing_mode = 'per_hour' THEN
      v_ev_amount := ROUND(v_tariff.rate_amount * v_hours, 2);
    ELSIF v_tariff.billing_mode = 'per_kwh' THEN
      v_ev_amount := ROUND(v_tariff.rate_amount * GREATEST(COALESCE(p_estimated_kwh, 0.00), 0.00), 2);
    END IF;
  END IF;

  SELECT * INTO v_quote
  FROM public.calculate_booking_quote(
    v_booking.listing_id,
    v_booking.vehicle_category,
    v_booking.booking_duration_mode,
    v_booking.start_datetime,
    v_booking.end_datetime,
    v_ev_amount
  );

  IF NOT v_quote.ok THEN
    RETURN QUERY SELECT FALSE, NULL::UUID, 0.00::NUMERIC(10,2), v_booking.total_amount, v_booking.currency, v_quote.error_code, v_quote.error_message;
    RETURN;
  END IF;

  UPDATE public.bookings
  SET
    ev_charger_id = p_ev_charger_id,
    requires_ev_charging = TRUE,
    ev_charging_amount = v_quote.ev_charging_amount,
    service_fee_amount = v_quote.driver_fee_amount,
    tax_amount = v_quote.tax_amount,
    total_amount = v_quote.total_amount
  WHERE id = p_booking_id;

  UPDATE public.booking_financial_breakdowns
  SET
    ev_charging_amount = v_quote.ev_charging_amount,
    commission_pool_amount = v_quote.commission_pool_amount,
    driver_fee_amount = v_quote.driver_fee_amount,
    owner_commission_amount = v_quote.owner_commission_amount,
    tax_amount = v_quote.tax_amount,
    gross_total_amount = v_quote.total_amount,
    net_owner_payout_amount = v_quote.net_owner_payout_amount
  WHERE booking_id = p_booking_id;

  UPDATE public.payments
  SET amount = v_quote.total_amount
  WHERE booking_id = p_booking_id
    AND status IN ('created', 'pending', 'processing');

  UPDATE public.ev_charging_sessions
  SET session_status = 'cancelled'
  WHERE booking_id = p_booking_id
    AND session_status IN ('reserved', 'awaiting_plug_in');

  INSERT INTO public.ev_charging_sessions (
    booking_id,
    listing_id,
    ev_charger_id,
    session_status,
    reserved_start,
    reserved_end,
    estimated_kwh,
    charging_amount,
    currency
  )
  VALUES (
    p_booking_id,
    v_booking.listing_id,
    p_ev_charger_id,
    'reserved',
    v_booking.start_datetime,
    v_booking.end_datetime,
    p_estimated_kwh,
    v_quote.ev_charging_amount,
    v_quote.currency
  )
  RETURNING id INTO v_session_id;

  RETURN QUERY SELECT
    TRUE,
    v_session_id,
    v_quote.ev_charging_amount,
    v_quote.total_amount,
    v_quote.currency,
    NULL::TEXT,
    NULL::TEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.attach_ev_charger_to_booking(UUID, UUID, NUMERIC) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.attach_ev_charger_to_booking(UUID, UUID, NUMERIC) TO authenticated;
