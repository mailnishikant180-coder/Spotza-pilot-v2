-- =============================================================================
-- SPOTZA — Migration 0013: Integrated EV Charging Architecture & Discovery Upgrade
-- Run AFTER 0012_payment_lifecycle_and_webhook_idempotency.sql.
--
-- Preserves SPOTZA's integrated parking + EV charging marketplace model:
-- 1. Normalized `ev_chargers` inventory distinguishing facility presence from
--    operational status, charger availability (available/reserved/in_use/unavailable),
--    and future hardware telemetry integration (`unconnected_manual` by default).
-- 2. Normalized `ev_charging_tariffs` and `ev_charging_sessions` linked to
--    parking listings & bookings.
-- 3. Upgrades `public_parking_discovery` & `search_nearby_listings` to project
--    facilities (`has_ev_charging`, `facilities`), EV charger inventory summary,
--    and active base pricing without breaking non-EV parking discovery.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. EV Chargers Inventory Table
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ev_chargers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id UUID NOT NULL REFERENCES public.parking_listings(id) ON DELETE CASCADE,
  parking_space_id UUID REFERENCES public.parking_spaces(id) ON DELETE SET NULL,
  charger_identifier TEXT NOT NULL,
  charger_type TEXT NOT NULL CHECK (charger_type IN ('ac', 'dc')),
  connector_type TEXT NOT NULL CHECK (connector_type IN (
    'type_2',
    'ccs2',
    'chademo',
    'bharat_ac_001',
    'bharat_dc_001',
    'wall_socket_15a',
    'gb_t'
  )),
  max_power_kw NUMERIC(6, 2) NOT NULL CHECK (max_power_kw > 0),
  connector_count INTEGER NOT NULL DEFAULT 1 CHECK (connector_count > 0),
  operational_status TEXT NOT NULL DEFAULT 'operational'
    CHECK (operational_status IN ('operational', 'maintenance', 'offline', 'inactive')),
  availability_status TEXT NOT NULL DEFAULT 'available'
    CHECK (availability_status IN ('available', 'reserved', 'in_use', 'unavailable')),
  hardware_integration_status TEXT NOT NULL DEFAULT 'unconnected_manual'
    CHECK (hardware_integration_status IN ('unconnected_manual', 'ocpp_planned', 'ocpp_connected')),
  last_status_updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_ev_chargers_listing_identifier UNIQUE (listing_id, charger_identifier)
);

CREATE INDEX IF NOT EXISTS idx_ev_chargers_listing_id
  ON public.ev_chargers (listing_id);

CREATE INDEX IF NOT EXISTS idx_ev_chargers_availability
  ON public.ev_chargers (listing_id, operational_status, availability_status);

DROP TRIGGER IF EXISTS trg_ev_chargers_updated_at ON public.ev_chargers;
CREATE TRIGGER trg_ev_chargers_updated_at
  BEFORE UPDATE ON public.ev_chargers
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- Verify optional parking_space_id belongs to the same listing_id
CREATE OR REPLACE FUNCTION public.validate_ev_charger_space_listing()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.parking_space_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.parking_spaces ps
      WHERE ps.id = NEW.parking_space_id
        AND ps.listing_id = NEW.listing_id
    ) THEN
      RAISE EXCEPTION 'EV charger parking_space_id must belong to the same listing_id.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_ev_chargers_validate_space ON public.ev_chargers;
CREATE TRIGGER trg_ev_chargers_validate_space
  BEFORE INSERT OR UPDATE ON public.ev_chargers
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_ev_charger_space_listing();

ALTER TABLE public.ev_chargers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ev_chargers_select_active_or_owner" ON public.ev_chargers;
CREATE POLICY "ev_chargers_select_active_or_owner"
  ON public.ev_chargers FOR SELECT
  TO anon, authenticated
  USING (
    (
      operational_status <> 'inactive'
      AND EXISTS (
        SELECT 1 FROM public.parking_listings pl
        WHERE pl.id = listing_id AND pl.status = 'active'
      )
    )
    OR (auth.role() = 'authenticated' AND (public.owns_listing(listing_id) OR public.is_admin()))
  );

DROP POLICY IF EXISTS "ev_chargers_manage_owner_or_admin" ON public.ev_chargers;
CREATE POLICY "ev_chargers_manage_owner_or_admin"
  ON public.ev_chargers FOR ALL
  TO authenticated
  USING (public.owns_listing(listing_id) OR public.is_admin())
  WITH CHECK (public.owns_listing(listing_id) OR public.is_admin());

-- -----------------------------------------------------------------------------
-- 2. EV Charging Tariffs
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ev_charging_tariffs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id UUID NOT NULL REFERENCES public.parking_listings(id) ON DELETE CASCADE,
  ev_charger_id UUID REFERENCES public.ev_chargers(id) ON DELETE CASCADE,
  billing_mode TEXT NOT NULL CHECK (billing_mode IN ('per_kwh', 'per_hour', 'flat_session', 'included_in_parking')),
  rate_amount NUMERIC(10, 2) NOT NULL DEFAULT 0.00 CHECK (rate_amount >= 0),
  currency CHAR(3) NOT NULL DEFAULT 'INR' CHECK (currency ~ '^[A-Z]{3}$'),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ev_charging_tariffs_listing_id
  ON public.ev_charging_tariffs (listing_id, is_active);

DROP TRIGGER IF EXISTS trg_ev_charging_tariffs_updated_at ON public.ev_charging_tariffs;
CREATE TRIGGER trg_ev_charging_tariffs_updated_at
  BEFORE UPDATE ON public.ev_charging_tariffs
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.ev_charging_tariffs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ev_tariffs_select_active_or_owner" ON public.ev_charging_tariffs;
CREATE POLICY "ev_tariffs_select_active_or_owner"
  ON public.ev_charging_tariffs FOR SELECT
  TO anon, authenticated
  USING (
    (
      is_active = TRUE
      AND EXISTS (
        SELECT 1 FROM public.parking_listings pl
        WHERE pl.id = listing_id AND pl.status = 'active'
      )
    )
    OR (auth.role() = 'authenticated' AND (public.owns_listing(listing_id) OR public.is_admin()))
  );

DROP POLICY IF EXISTS "ev_tariffs_manage_owner_or_admin" ON public.ev_charging_tariffs;
CREATE POLICY "ev_tariffs_manage_owner_or_admin"
  ON public.ev_charging_tariffs FOR ALL
  TO authenticated
  USING (public.owns_listing(listing_id) OR public.is_admin())
  WITH CHECK (public.owns_listing(listing_id) OR public.is_admin());

-- -----------------------------------------------------------------------------
-- 3. EV Charging Sessions (Combined Parking + EV Reservation & Future Hardware Hook)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ev_charging_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL REFERENCES public.bookings(id) ON DELETE RESTRICT,
  listing_id UUID NOT NULL REFERENCES public.parking_listings(id) ON DELETE RESTRICT,
  ev_charger_id UUID NOT NULL REFERENCES public.ev_chargers(id) ON DELETE RESTRICT,
  session_status TEXT NOT NULL DEFAULT 'reserved'
    CHECK (session_status IN ('reserved', 'awaiting_plug_in', 'charging', 'completed', 'cancelled', 'unavailable')),
  reserved_start TIMESTAMPTZ NOT NULL,
  reserved_end TIMESTAMPTZ NOT NULL,
  estimated_kwh NUMERIC(8, 2) CHECK (estimated_kwh IS NULL OR estimated_kwh >= 0),
  meter_delivered_kwh NUMERIC(8, 2) CHECK (meter_delivered_kwh IS NULL OR meter_delivered_kwh >= 0),
  charging_amount NUMERIC(10, 2) NOT NULL DEFAULT 0.00 CHECK (charging_amount >= 0),
  currency CHAR(3) NOT NULL DEFAULT 'INR' CHECK (currency ~ '^[A-Z]{3}$'),
  external_session_ref TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_ev_session_window CHECK (reserved_end > reserved_start)
);

CREATE INDEX IF NOT EXISTS idx_ev_sessions_charger_window
  ON public.ev_charging_sessions (ev_charger_id, reserved_start, reserved_end)
  WHERE session_status IN ('reserved', 'awaiting_plug_in', 'charging');

CREATE INDEX IF NOT EXISTS idx_ev_sessions_booking_id
  ON public.ev_charging_sessions (booking_id);

DROP TRIGGER IF EXISTS trg_ev_charging_sessions_updated_at ON public.ev_charging_sessions;
CREATE TRIGGER trg_ev_charging_sessions_updated_at
  BEFORE UPDATE ON public.ev_charging_sessions
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.ev_charging_sessions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ev_sessions_select_authorized" ON public.ev_charging_sessions;
CREATE POLICY "ev_sessions_select_authorized"
  ON public.ev_charging_sessions FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.bookings b
      WHERE b.id = booking_id
        AND (b.driver_user_id = auth.uid() OR public.owns_listing(b.listing_id))
    )
    OR public.is_admin()
  );

-- Extend bookings with optional EV charger linkage & EV charging fee
ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS ev_charger_id UUID REFERENCES public.ev_chargers(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS requires_ev_charging BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS ev_charging_amount NUMERIC(10, 2) NOT NULL DEFAULT 0.00
    CHECK (ev_charging_amount >= 0);

-- -----------------------------------------------------------------------------
-- 4. Upgrade `public_parking_discovery` & `search_nearby_listings` with
--    Facility Flags, EV Charger Inventory Summary, and Base Pricing
-- -----------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.public_parking_discovery AS
SELECT
  pl.id AS listing_id,
  pl.property_id,
  pl.title,
  pl.description,
  pl.parking_category,
  pl.covered,
  pl.total_capacity,
  pp.property_type,
  pp.country,
  pp.state,
  pp.city,
  pp.locality,
  pp.landmark,
  pp.parking_entrance_description,
  pp.latitude,
  pp.longitude,
  pp.location_confirmed,
  pl.created_at,
  COALESCE(
    (
      SELECT ARRAY_AGG(pf.facility_type ORDER BY pf.facility_type)
      FROM public.parking_facilities pf
      WHERE pf.listing_id = pl.id
    ),
    ARRAY[]::TEXT[]
  ) AS facilities,
  EXISTS (
    SELECT 1 FROM public.parking_facilities pf
    WHERE pf.listing_id = pl.id AND pf.facility_type = 'ev_charging'
  ) AS has_ev_charging,
  COALESCE(
    (
      SELECT COUNT(*)::INTEGER
      FROM public.ev_chargers ec
      WHERE ec.listing_id = pl.id
        AND ec.operational_status = 'operational'
    ),
    0
  ) AS ev_charger_count,
  COALESCE(
    (
      SELECT COUNT(*)::INTEGER
      FROM public.ev_chargers ec
      WHERE ec.listing_id = pl.id
        AND ec.operational_status = 'operational'
        AND ec.availability_status = 'available'
    ),
    0
  ) AS available_ev_charger_count,
  (
    SELECT MAX(ec.max_power_kw)
    FROM public.ev_chargers ec
    WHERE ec.listing_id = pl.id
      AND ec.operational_status = 'operational'
  ) AS max_ev_power_kw,
  COALESCE(
    (
      SELECT ARRAY_AGG(DISTINCT ec.connector_type ORDER BY ec.connector_type)
      FROM public.ev_chargers ec
      WHERE ec.listing_id = pl.id
        AND ec.operational_status = 'operational'
    ),
    ARRAY[]::TEXT[]
  ) AS ev_connector_types,
  (
    SELECT pr.amount
    FROM public.parking_pricing pr
    WHERE pr.listing_id = pl.id AND pr.pricing_unit = 'hourly' AND pr.is_active = TRUE
    ORDER BY (pr.vehicle_category = 'car') DESC, pr.amount ASC
    LIMIT 1
  ) AS hourly_base_rate,
  (
    SELECT pr.amount
    FROM public.parking_pricing pr
    WHERE pr.listing_id = pl.id AND pr.pricing_unit = 'daily' AND pr.is_active = TRUE
    ORDER BY (pr.vehicle_category = 'car') DESC, pr.amount ASC
    LIMIT 1
  ) AS daily_base_rate,
  COALESCE(
    (
      SELECT pr.currency
      FROM public.parking_pricing pr
      WHERE pr.listing_id = pl.id AND pr.is_active = TRUE
      LIMIT 1
    ),
    'INR'::CHAR(3)
  ) AS currency
FROM public.parking_listings pl
JOIN public.parking_properties pp ON pp.id = pl.property_id
WHERE pl.status = 'active';

GRANT SELECT ON public.public_parking_discovery TO anon, authenticated;

DROP FUNCTION IF EXISTS public.search_nearby_listings(DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION, TEXT, TEXT, INTEGER);

CREATE OR REPLACE FUNCTION public.search_nearby_listings(
  search_lat DOUBLE PRECISION DEFAULT NULL,
  search_lng DOUBLE PRECISION DEFAULT NULL,
  radius_km DOUBLE PRECISION DEFAULT 10.0,
  target_city TEXT DEFAULT NULL,
  target_locality TEXT DEFAULT NULL,
  limit_count INTEGER DEFAULT 50,
  require_ev_charging BOOLEAN DEFAULT FALSE,
  require_available_ev_charger BOOLEAN DEFAULT FALSE
)
RETURNS TABLE (
  listing_id UUID,
  property_id UUID,
  title TEXT,
  description TEXT,
  parking_category TEXT,
  covered BOOLEAN,
  total_capacity INTEGER,
  property_type TEXT,
  country TEXT,
  state TEXT,
  city TEXT,
  locality TEXT,
  landmark TEXT,
  parking_entrance_description TEXT,
  latitude DECIMAL(9, 6),
  longitude DECIMAL(9, 6),
  location_confirmed BOOLEAN,
  distance_km DOUBLE PRECISION,
  facilities TEXT[],
  has_ev_charging BOOLEAN,
  ev_charger_count INTEGER,
  available_ev_charger_count INTEGER,
  max_ev_power_kw NUMERIC(6, 2),
  ev_connector_types TEXT[],
  hourly_base_rate NUMERIC(10, 2),
  daily_base_rate NUMERIC(10, 2),
  currency CHAR(3)
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  WITH search_origin AS (
    SELECT
      CASE
        WHEN search_lat IS NOT NULL AND search_lng IS NOT NULL THEN
          ST_SetSRID(ST_MakePoint(search_lng, search_lat), 4326)::geography
        ELSE NULL
      END AS origin_point
  )
  SELECT
    pl.id AS listing_id,
    pl.property_id,
    pl.title,
    pl.description,
    pl.parking_category,
    pl.covered,
    pl.total_capacity,
    pp.property_type,
    pp.country,
    pp.state,
    pp.city,
    pp.locality,
    pp.landmark,
    pp.parking_entrance_description,
    pp.latitude,
    pp.longitude,
    pp.location_confirmed,
    CASE
      WHEN so.origin_point IS NOT NULL AND pp.location_point IS NOT NULL THEN
        ROUND((ST_Distance(pp.location_point, so.origin_point) / 1000.0)::numeric, 2)::double precision
      ELSE NULL
    END AS distance_km,
    COALESCE(
      (
        SELECT ARRAY_AGG(pf.facility_type ORDER BY pf.facility_type)
        FROM public.parking_facilities pf
        WHERE pf.listing_id = pl.id
      ),
      ARRAY[]::TEXT[]
    ) AS facilities,
    EXISTS (
      SELECT 1 FROM public.parking_facilities pf
      WHERE pf.listing_id = pl.id AND pf.facility_type = 'ev_charging'
    ) AS has_ev_charging,
    COALESCE(
      (
        SELECT COUNT(*)::INTEGER
        FROM public.ev_chargers ec
        WHERE ec.listing_id = pl.id AND ec.operational_status = 'operational'
      ),
      0
    ) AS ev_charger_count,
    COALESCE(
      (
        SELECT COUNT(*)::INTEGER
        FROM public.ev_chargers ec
        WHERE ec.listing_id = pl.id
          AND ec.operational_status = 'operational'
          AND ec.availability_status = 'available'
      ),
      0
    ) AS available_ev_charger_count,
    (
      SELECT MAX(ec.max_power_kw)
      FROM public.ev_chargers ec
      WHERE ec.listing_id = pl.id AND ec.operational_status = 'operational'
    ) AS max_ev_power_kw,
    COALESCE(
      (
        SELECT ARRAY_AGG(DISTINCT ec.connector_type ORDER BY ec.connector_type)
        FROM public.ev_chargers ec
        WHERE ec.listing_id = pl.id AND ec.operational_status = 'operational'
      ),
      ARRAY[]::TEXT[]
    ) AS ev_connector_types,
    (
      SELECT pr.amount
      FROM public.parking_pricing pr
      WHERE pr.listing_id = pl.id AND pr.pricing_unit = 'hourly' AND pr.is_active = TRUE
      ORDER BY (pr.vehicle_category = 'car') DESC, pr.amount ASC
      LIMIT 1
    ) AS hourly_base_rate,
    (
      SELECT pr.amount
      FROM public.parking_pricing pr
      WHERE pr.listing_id = pl.id AND pr.pricing_unit = 'daily' AND pr.is_active = TRUE
      ORDER BY (pr.vehicle_category = 'car') DESC, pr.amount ASC
      LIMIT 1
    ) AS daily_base_rate,
    COALESCE(
      (
        SELECT pr.currency
        FROM public.parking_pricing pr
        WHERE pr.listing_id = pl.id AND pr.is_active = TRUE
        LIMIT 1
      ),
      'INR'::CHAR(3)
    ) AS currency
  FROM public.parking_listings pl
  JOIN public.parking_properties pp ON pp.id = pl.property_id
  CROSS JOIN search_origin so
  WHERE pl.status = 'active'
    AND (
      target_city IS NULL
      OR LENGTH(TRIM(target_city)) = 0
      OR LOWER(pp.city) = LOWER(TRIM(target_city))
    )
    AND (
      target_locality IS NULL
      OR LENGTH(TRIM(target_locality)) = 0
      OR LOWER(pp.locality) LIKE '%' || LOWER(TRIM(target_locality)) || '%'
    )
    AND (
      so.origin_point IS NULL
      OR (
        pp.location_point IS NOT NULL
        AND ST_DWithin(
          pp.location_point,
          so.origin_point,
          GREATEST(radius_km, 0.1) * 1000.0
        )
      )
    )
    AND (
      NOT COALESCE(require_ev_charging, FALSE)
      OR EXISTS (
        SELECT 1 FROM public.parking_facilities pf
        WHERE pf.listing_id = pl.id AND pf.facility_type = 'ev_charging'
      )
    )
    AND (
      NOT COALESCE(require_available_ev_charger, FALSE)
      OR EXISTS (
        SELECT 1 FROM public.ev_chargers ec
        WHERE ec.listing_id = pl.id
          AND ec.operational_status = 'operational'
          AND ec.availability_status = 'available'
      )
    )
  ORDER BY
    distance_km ASC NULLS LAST,
    pl.created_at DESC
  LIMIT LEAST(GREATEST(COALESCE(limit_count, 50), 1), 100);
$$;

REVOKE ALL ON FUNCTION public.search_nearby_listings(DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION, TEXT, TEXT, INTEGER, BOOLEAN, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.search_nearby_listings(DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION, TEXT, TEXT, INTEGER, BOOLEAN, BOOLEAN) TO anon, authenticated;
