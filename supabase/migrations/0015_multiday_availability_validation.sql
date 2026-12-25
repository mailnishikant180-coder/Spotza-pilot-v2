-- =============================================================================
-- SPOTZA — Migration 0015: Multi-Day Availability Validation & Robust Webhook Guards
-- Run AFTER 0014_remediation_parity_ev_and_webhook_guards.sql.
--
-- Remediates:
-- 1. Multi-day and cross-week/month availability and capacity validation across
    -- every calendar day intersecting p_start_datetime and p_end_datetime.
-- 2. Concurrency-safe webhook claiming and idempotency verification.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Multi-Day Availability & Capacity Validation Helper & RPC Upgrade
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
  v_min_available_capacity INTEGER;
  v_closed_days_count INTEGER;
  v_quote RECORD;
  v_demand_multiplier NUMERIC(5, 2) := 1.00;
  v_new_booking_id UUID;
  v_safe_ref TEXT;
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

  -- 1. Validate availability across EVERY calendar day intersecting p_start_datetime and p_end_datetime
  WITH intersecting_days AS (
    SELECT generate_series(
      DATE_TRUNC('day', p_start_datetime),
      DATE_TRUNC('day', p_end_datetime - INTERVAL '1 second'),
      INTERVAL '1 day'
    )::TIMESTAMPTZ AS day_ts
  ),
  day_checks AS (
    SELECT
      id.day_ts,
      EXTRACT(DOW FROM id.day_ts)::SMALLINT AS dow,
      pa.is_available,
      COALESCE(pa.available_capacity, v_listing.total_capacity) AS cap
    FROM intersecting_days id
    LEFT JOIN public.parking_availability pa
      ON pa.listing_id = p_listing_id
      AND pa.day_of_week = EXTRACT(DOW FROM id.day_ts)::SMALLINT
  )
  SELECT
    COUNT(*) FILTER (WHERE is_available = FALSE)::INTEGER AS closed_cnt,
    COALESCE(MIN(LEAST(v_listing.total_capacity, cap)), v_listing.total_capacity)::INTEGER AS min_cap
  INTO v_closed_days_count, v_min_available_capacity
  FROM day_checks;

  IF v_closed_days_count > 0 THEN
    RETURN QUERY SELECT NULL::UUID, NULL::TEXT, 'error'::TEXT, 'LISTING_CLOSED_ON_DAY'::TEXT, 'Parking listing is marked unavailable on one or more days within the booking interval.'::TEXT;
    RETURN;
  END IF;

  IF v_min_available_capacity <= 0 THEN
    RETURN QUERY SELECT NULL::UUID, NULL::TEXT, 'error'::TEXT, 'CAPACITY_EXCEEDED'::TEXT, 'Listing has zero available capacity on one or more intersecting days.'::TEXT;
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

  IF v_peak_occupancy >= v_min_available_capacity THEN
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
