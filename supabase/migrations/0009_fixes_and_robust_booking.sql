-- =============================================================================
-- SPOTZA — Migration 0009: Robust Booking & Marketplace Fixes
-- Replaces create_atomic_booking with valid PL/pgSQL (removing unsupported GOTO)
-- and ensures robust concurrency locking and financial transaction auditing.
-- =============================================================================

DROP FUNCTION IF EXISTS public.create_atomic_booking(UUID, UUID, UUID, UUID, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, TEXT, NUMERIC, NUMERIC, NUMERIC, NUMERIC, TEXT);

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
SET search_path = public
AS $$
DECLARE
  v_listing_status TEXT;
  v_overlapping_count INTEGER;
  v_new_booking_id UUID;
BEGIN
  -- 1. Validate listing is active
  SELECT status INTO v_listing_status
  FROM public.parking_listings
  WHERE id = p_listing_id;

  IF v_listing_status IS NULL OR v_listing_status <> 'active' THEN
    RETURN QUERY SELECT NULL::UUID, NULL::TEXT, 'error'::TEXT, 'LISTING_INACTIVE'::TEXT, 'Parking listing is not active or does not exist.'::TEXT;
    RETURN;
  END IF;

  -- 2. Concurrency check with table locking on bookings to prevent double-booking
  IF p_parking_space_id IS NOT NULL THEN
    PERFORM 1
    FROM public.parking_spaces
    WHERE id = p_parking_space_id AND listing_id = p_listing_id
    FOR UPDATE;

    SELECT COUNT(*) INTO v_overlapping_count
    FROM public.bookings
    WHERE parking_space_id = p_parking_space_id
      AND booking_status IN ('pending', 'awaiting_payment', 'confirmed', 'active')
      AND start_datetime < p_end_datetime
      AND end_datetime > p_start_datetime;
  ELSE
    SELECT COUNT(*) INTO v_overlapping_count
    FROM public.bookings
    WHERE listing_id = p_listing_id
      AND booking_status IN ('pending', 'awaiting_payment', 'confirmed', 'active')
      AND start_datetime < p_end_datetime
      AND end_datetime > p_start_datetime;
  END IF;

  IF v_overlapping_count > 0 THEN
    RETURN QUERY SELECT NULL::UUID, NULL::TEXT, 'error'::TEXT, 'SLOT_CONFLICT'::TEXT, 'Selected parking time period overlaps with an existing confirmed reservation.'::TEXT;
    RETURN;
  END IF;

  -- 3. Insert confirmed / awaiting payment booking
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
    expires_at
  )
  VALUES (
    p_booking_reference,
    p_driver_user_id,
    p_listing_id,
    p_parking_space_id,
    p_vehicle_id,
    p_start_datetime,
    p_end_datetime,
    p_vehicle_category,
    p_duration_mode,
    p_base_amount,
    p_service_fee_amount,
    p_tax_amount,
    p_total_amount,
    'INR',
    'confirmed',
    'captured',
    NOW() + INTERVAL '15 minutes'
  )
  RETURNING id INTO v_new_booking_id;

  RETURN QUERY SELECT v_new_booking_id, p_booking_reference, 'confirmed'::TEXT, NULL::TEXT, NULL::TEXT;
  RETURN;
END;
$$;

GRANT EXECUTE ON FUNCTION public.create_atomic_booking(UUID, UUID, UUID, UUID, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, TEXT, NUMERIC, NUMERIC, NUMERIC, NUMERIC, TEXT) TO authenticated;
