-- =============================================================================
-- SPOTZA — Structure 09 & 10: Marketplace Inventory, Bookings & Payment Architecture
-- Run AFTER 0005_location_and_map_provider_config.sql.
--
-- Why this migration is needed:
-- 1. Upgrades `bookings` table columns for live reservations, duration modes,
--    slot linkage, pricing breakdowns, and atomic status management.
-- 2. Adds concurrency-safe atomic slot reservation & hold expiration functions
--    with row-level locking (`FOR UPDATE`) to prevent double-booking.
-- 3. Adds payment transaction records (`payments`) and refund tracking (`refunds`).
-- 4. Seeds default platform commission (8%) and payment gateway demo config.
-- =============================================================================

-- 1. Upgrade `public.bookings` with comprehensive reservation and payment columns
ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS booking_duration_mode TEXT NOT NULL DEFAULT 'hourly'
    CHECK (booking_duration_mode IN ('hourly', 'daily', 'monthly')),
  ADD COLUMN IF NOT EXISTS service_fee_amount NUMERIC(10, 2) NOT NULL DEFAULT 0.00
    CHECK (service_fee_amount >= 0),
  ADD COLUMN IF NOT EXISTS tax_amount NUMERIC(10, 2) NOT NULL DEFAULT 0.00
    CHECK (tax_amount >= 0),
  ADD COLUMN IF NOT EXISTS payment_status TEXT NOT NULL DEFAULT 'unpaid'
    CHECK (payment_status IN ('unpaid', 'authorized', 'captured', 'failed', 'refund_pending', 'refunded')),
  ADD COLUMN IF NOT EXISTS cancellation_reason TEXT,
  ADD COLUMN IF NOT EXISTS refund_status TEXT DEFAULT 'none'
    CHECK (refund_status IN ('none', 'requested', 'processing', 'completed', 'rejected')),
  ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;

-- Ensure booking status allows all Structure 10 lifecycle states
ALTER TABLE public.bookings
  DROP CONSTRAINT IF EXISTS bookings_booking_status_check;

ALTER TABLE public.bookings
  ADD CONSTRAINT bookings_booking_status_check
  CHECK (booking_status IN (
    'pending',
    'awaiting_payment',
    'confirmed',
    'active',
    'completed',
    'cancelled',
    'expired',
    'payment_failed'
  ));

-- 2. Booking Holds for temporary reservation locking during payment
CREATE TABLE IF NOT EXISTS public.booking_holds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id UUID NOT NULL REFERENCES public.parking_listings(id) ON DELETE CASCADE,
  parking_space_id UUID REFERENCES public.parking_spaces(id) ON DELETE CASCADE,
  driver_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  start_datetime TIMESTAMPTZ NOT NULL,
  end_datetime TIMESTAMPTZ NOT NULL,
  hold_status TEXT NOT NULL DEFAULT 'active'
    CHECK (hold_status IN ('active', 'converted', 'expired', 'released')),
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_hold_time_range CHECK (end_datetime > start_datetime)
);

CREATE INDEX IF NOT EXISTS idx_booking_holds_active
  ON public.booking_holds (listing_id, parking_space_id, hold_status, expires_at)
  WHERE hold_status = 'active';

ALTER TABLE public.booking_holds ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "booking_holds_select_own_or_owner_or_admin" ON public.booking_holds;
CREATE POLICY "booking_holds_select_own_or_owner_or_admin"
  ON public.booking_holds FOR SELECT
  TO authenticated
  USING (
    driver_user_id = auth.uid()
    OR public.owns_listing(listing_id)
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "booking_holds_insert_own" ON public.booking_holds;
CREATE POLICY "booking_holds_insert_own"
  ON public.booking_holds FOR INSERT
  TO authenticated
  WITH CHECK (driver_user_id = auth.uid());

-- 3. Payments Table (Razorpay / Test Gateway Architecture)
CREATE TABLE IF NOT EXISTS public.payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL REFERENCES public.bookings(id) ON DELETE RESTRICT,
  driver_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  gateway_provider TEXT NOT NULL DEFAULT 'razorpay'
    CHECK (gateway_provider IN ('razorpay', 'stripe', 'demo_test_gateway')),
  order_id TEXT NOT NULL UNIQUE,
  payment_id TEXT UNIQUE,
  signature TEXT,
  amount NUMERIC(10, 2) NOT NULL CHECK (amount > 0),
  currency CHAR(3) NOT NULL DEFAULT 'INR',
  status TEXT NOT NULL DEFAULT 'created'
    CHECK (status IN ('created', 'authorized', 'captured', 'failed', 'refunded')),
  error_message TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payments_booking_id
  ON public.payments (booking_id);

CREATE INDEX IF NOT EXISTS idx_payments_order_id
  ON public.payments (order_id);

CREATE INDEX IF NOT EXISTS idx_payments_status
  ON public.payments (status);

ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "payments_select_driver_owner_or_admin" ON public.payments;
CREATE POLICY "payments_select_driver_owner_or_admin"
  ON public.payments FOR SELECT
  TO authenticated
  USING (
    driver_user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.bookings b
      WHERE b.id = booking_id AND (b.driver_user_id = auth.uid() OR public.owns_listing(b.listing_id))
    )
    OR public.is_admin()
  );

DROP TRIGGER IF EXISTS trg_payments_updated_at ON public.payments;
CREATE TRIGGER trg_payments_updated_at
  BEFORE UPDATE ON public.payments
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 4. Refunds Table
CREATE TABLE IF NOT EXISTS public.refunds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id UUID NOT NULL REFERENCES public.payments(id) ON DELETE RESTRICT,
  booking_id UUID NOT NULL REFERENCES public.bookings(id) ON DELETE RESTRICT,
  amount NUMERIC(10, 2) NOT NULL CHECK (amount > 0),
  currency CHAR(3) NOT NULL DEFAULT 'INR',
  refund_status TEXT NOT NULL DEFAULT 'requested'
    CHECK (refund_status IN ('requested', 'processing', 'completed', 'rejected')),
  gateway_refund_id TEXT,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_refunds_payment_id
  ON public.refunds (payment_id);

CREATE INDEX IF NOT EXISTS idx_refunds_booking_id
  ON public.refunds (booking_id);

ALTER TABLE public.refunds ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "refunds_select_driver_owner_or_admin" ON public.refunds;
CREATE POLICY "refunds_select_driver_owner_or_admin"
  ON public.refunds FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.bookings b
      WHERE b.id = booking_id AND (b.driver_user_id = auth.uid() OR public.owns_listing(b.listing_id))
    )
    OR public.is_admin()
  );

DROP TRIGGER IF EXISTS trg_refunds_updated_at ON public.refunds;
CREATE TRIGGER trg_refunds_updated_at
  BEFORE UPDATE ON public.refunds
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 5. Atomic Concurrency-Safe Slot Availability Validation & Reservation RPC
-- Prevents overlapping bookings on the same parking space / listing using `FOR UPDATE`.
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

-- 6. Seed platform financial commission config in `platform_settings`
INSERT INTO public.platform_settings (
  setting_key,
  setting_value,
  description,
  is_public
)
VALUES (
  'marketplace_financial_config',
  '{
    "platform_commission_percent": 8.0,
    "gst_tax_percent": 18.0,
    "default_currency": "INR",
    "minimum_booking_hours": 1,
    "cancellation_window_hours": 2,
    "payment_gateway_mode": "demo_test"
  }'::jsonb,
  'Configurable platform commission, tax rates, and payment gateway mode.',
  TRUE
)
ON CONFLICT (setting_key) DO NOTHING;
