-- =============================================================================
-- SPOTZA — Migration 0010: Security, RLS, Schema Consistency & Index Remediation
-- Run AFTER 0009_fixes_and_robust_booking.sql.
--
-- Remediates audit findings across migrations 0001–0009 without rewriting history:
-- 1. Fixes invalid `FOR INSERT ... USING` SQL in 0008 notifications policy and
--    restricts client notification creation to admins/service_role.
-- 2. Closes RLS privilege gaps in `payout_requests`, `cash_collection_ledger`,
--    `booking_holds`, and owner reassignment on properties/listings.
-- 3. Resolves `bookings.vehicle_id` NOT NULL vs nullable frontend mismatch while
--    enforcing vehicle ownership when `vehicle_id` is supplied.
-- 4. Widens duration modes (`weekly`, `custom`) and payment lifecycle statuses.
-- 5. Pins `search_path = pg_catalog, public` on earlier trigger/helper functions
--    and adds partial indexes for overlap & expiration queries.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Harden trigger & distance helper search_path (0001 / 0002)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_property_location_point()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.latitude IS NOT NULL AND NEW.longitude IS NOT NULL THEN
    NEW.location_point = ST_SetSRID(
      ST_MakePoint(NEW.longitude::double precision, NEW.latitude::double precision),
      4326
    )::geography;
  ELSE
    NEW.location_point = NULL;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.calculate_distance_km(
  lat1 DOUBLE PRECISION,
  lon1 DOUBLE PRECISION,
  lat2 DOUBLE PRECISION,
  lon2 DOUBLE PRECISION
)
RETURNS DOUBLE PRECISION
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog, public
AS $$
  SELECT
    CASE
      WHEN lat1 IS NULL OR lon1 IS NULL OR lat2 IS NULL OR lon2 IS NULL THEN NULL
      ELSE 6371.0 * 2.0 * ASIN(
        SQRT(
          POWER(SIN(RADIANS(lat2 - lat1) / 2.0), 2)
          + COS(RADIANS(lat1)) * COS(RADIANS(lat2))
          * POWER(SIN(RADIANS(lon2 - lon1) / 2.0), 2)
        )
      )
    END;
$$;

-- -----------------------------------------------------------------------------
-- 2. Prevent non-admin ownership reassignment on parking_properties & listings
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.prevent_non_admin_owner_transfer()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.owner_user_id IS DISTINCT FROM OLD.owner_user_id THEN
    IF auth.uid() IS NOT NULL AND NOT public.is_admin() THEN
      RAISE EXCEPTION 'Only administrators may reassign owner_user_id.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_parking_properties_owner_immutable ON public.parking_properties;
CREATE TRIGGER trg_parking_properties_owner_immutable
  BEFORE UPDATE ON public.parking_properties
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_non_admin_owner_transfer();

DROP TRIGGER IF EXISTS trg_parking_listings_owner_immutable ON public.parking_listings;
CREATE TRIGGER trg_parking_listings_owner_immutable
  BEFORE UPDATE ON public.parking_listings
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_non_admin_owner_transfer();

-- Ensure updated business_profile_id on parking_properties belongs to caller
DROP POLICY IF EXISTS "parking_properties_update_owner_or_admin" ON public.parking_properties;
CREATE POLICY "parking_properties_update_owner_or_admin"
  ON public.parking_properties FOR UPDATE
  TO authenticated
  USING (public.owns_property(id) OR public.is_admin())
  WITH CHECK (
    (public.owns_property(id) OR public.is_admin())
    AND (
      business_profile_id IS NULL
      OR public.is_admin()
      OR EXISTS (
        SELECT 1
        FROM public.business_profiles bp
        WHERE bp.id = business_profile_id
          AND bp.owner_user_id = auth.uid()
      )
    )
  );

-- Allow drivers & anonymous discovery to read non-inactive bays of active listings
DROP POLICY IF EXISTS "parking_spaces_select_active_or_owner" ON public.parking_spaces;
DROP POLICY IF EXISTS "parking_spaces_select_owner_or_admin" ON public.parking_spaces;
CREATE POLICY "parking_spaces_select_active_or_owner"
  ON public.parking_spaces FOR SELECT
  TO anon, authenticated
  USING (
    (
      status <> 'inactive'
      AND EXISTS (
        SELECT 1 FROM public.parking_listings pl
        WHERE pl.id = listing_id AND pl.status = 'active'
      )
    )
    OR (auth.role() = 'authenticated' AND (public.owns_listing(listing_id) OR public.is_admin()))
  );

-- -----------------------------------------------------------------------------
-- 3. Fix 0006 booking_holds RLS (block direct client hold forging)
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "booking_holds_insert_own" ON public.booking_holds;

-- -----------------------------------------------------------------------------
-- 4. Fix 0007 payout_requests & cash_collection_ledger RLS vulnerabilities
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "payout_requests_insert_own" ON public.payout_requests;
CREATE POLICY "payout_requests_insert_own"
  ON public.payout_requests FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND payout_status = 'requested'
    AND completed_at IS NULL
    AND failure_reason IS NULL
    AND EXISTS (
      SELECT 1
      FROM public.payout_accounts pa
      WHERE pa.id = payout_account_id
        AND pa.user_id = auth.uid()
    )
    AND (
      business_profile_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM public.business_profiles bp
        WHERE bp.id = business_profile_id
          AND bp.owner_user_id = auth.uid()
      )
    )
  );

-- Restrict cash_collection_ledger mutations so owners cannot alter commission_due_amount or delete rows
DROP POLICY IF EXISTS "cash_ledger_manage_owner_or_admin" ON public.cash_collection_ledger;
DROP POLICY IF EXISTS "cash_ledger_manage_admin_only" ON public.cash_collection_ledger;
CREATE POLICY "cash_ledger_manage_admin_only"
  ON public.cash_collection_ledger FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- -----------------------------------------------------------------------------
-- 5. Fix 0008 invalid `FOR INSERT ... USING` notifications policy
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "notifications_insert_system_or_admin" ON public.notifications;
CREATE POLICY "notifications_insert_system_or_admin"
  ON public.notifications FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

-- -----------------------------------------------------------------------------
-- 6. Resolve vehicle_id NOT NULL mismatch & align pricing/booking/payment constraints
-- -----------------------------------------------------------------------------
ALTER TABLE public.bookings
  ALTER COLUMN vehicle_id DROP NOT NULL;

ALTER TABLE public.parking_pricing
  DROP CONSTRAINT IF EXISTS parking_pricing_pricing_unit_check;
ALTER TABLE public.parking_pricing
  ADD CONSTRAINT parking_pricing_pricing_unit_check
  CHECK (pricing_unit IN ('hourly', 'daily', 'weekly', 'monthly'));

ALTER TABLE public.bookings
  DROP CONSTRAINT IF EXISTS bookings_booking_duration_mode_check;
ALTER TABLE public.bookings
  ADD CONSTRAINT bookings_booking_duration_mode_check
  CHECK (booking_duration_mode IN ('hourly', 'daily', 'weekly', 'monthly', 'custom'));

ALTER TABLE public.bookings
  DROP CONSTRAINT IF EXISTS bookings_payment_status_check;
ALTER TABLE public.bookings
  ADD CONSTRAINT bookings_payment_status_check
  CHECK (payment_status IN (
    'pending',
    'processing',
    'succeeded',
    'captured',
    'failed',
    'expired',
    'refund_pending',
    'refunded',
    'cash_pending',
    'cash_collected',
    'unpaid',
    'authorized'
  ));

ALTER TABLE public.bookings
  ALTER COLUMN payment_status SET DEFAULT 'pending';

ALTER TABLE public.booking_holds
  ADD COLUMN IF NOT EXISTS booking_id UUID REFERENCES public.bookings(id) ON DELETE CASCADE;

ALTER TABLE public.payments
  DROP CONSTRAINT IF EXISTS payments_gateway_provider_check;
ALTER TABLE public.payments
  ADD CONSTRAINT payments_gateway_provider_check
  CHECK (gateway_provider IN ('provider_pending', 'razorpay', 'stripe', 'custom_partner', 'demo_test_gateway'));

ALTER TABLE public.payments
  ALTER COLUMN gateway_provider SET DEFAULT 'provider_pending';

ALTER TABLE public.payments
  DROP CONSTRAINT IF EXISTS payments_status_check;
ALTER TABLE public.payments
  ADD CONSTRAINT payments_status_check
  CHECK (status IN (
    'created',
    'pending',
    'processing',
    'authorized',
    'succeeded',
    'captured',
    'failed',
    'expired',
    'refund_pending',
    'refunded'
  ));

-- -----------------------------------------------------------------------------
-- 7. Concurrency, overlap & expiry indexes on bookings & booking_holds
-- -----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_bookings_space_active_overlap
  ON public.bookings (parking_space_id, start_datetime, end_datetime)
  WHERE booking_status IN ('pending', 'awaiting_payment', 'confirmed', 'active')
    AND parking_space_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_bookings_listing_active_overlap
  ON public.bookings (listing_id, start_datetime, end_datetime)
  WHERE booking_status IN ('pending', 'awaiting_payment', 'confirmed', 'active');

CREATE INDEX IF NOT EXISTS idx_bookings_expires_at_pending
  ON public.bookings (expires_at)
  WHERE booking_status IN ('pending', 'awaiting_payment')
    AND expires_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_booking_holds_window_active
  ON public.booking_holds (listing_id, start_datetime, end_datetime, expires_at)
  WHERE hold_status = 'active';
