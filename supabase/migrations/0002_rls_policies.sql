-- =============================================================================
-- SPOTZA — Structure 06: Row Level Security (RLS), Safe Discovery View & Geosearch
-- Run AFTER 0001_initial_schema.sql.
--
-- Security Notes:
-- 1. All tables containing user, host, booking, enquiry, or config data enforce RLS.
-- 2. Authentication (`auth.uid()`) will be connected in Structure 07. Until a user
--    is authenticated via Supabase Auth, all owner/driver private queries fail closed.
-- 3. Public discovery reads ONLY safe, non-PII listing & area attributes via
--    `public.public_parking_discovery` and `public.search_nearby_listings(...)`.
-- 4. Booking mutations (INSERT/UPDATE/DELETE) are intentionally denied from client
--    calls until Structure 10 server-side reservation & payment workflows exist.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Authorization Helper Functions (SECURITY DEFINER with pinned search_path)
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.has_role(target_role TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    WHERE ur.user_id = auth.uid()
      AND ur.role = target_role
  );
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.has_role('admin');
$$;

CREATE OR REPLACE FUNCTION public.owns_property(target_property_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.parking_properties pp
    LEFT JOIN public.business_profiles bp ON bp.id = pp.business_profile_id
    WHERE pp.id = target_property_id
      AND (
        pp.owner_user_id = auth.uid()
        OR bp.owner_user_id = auth.uid()
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.owns_listing(target_listing_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.parking_listings pl
    JOIN public.parking_properties pp ON pp.id = pl.property_id
    LEFT JOIN public.business_profiles bp ON bp.id = pp.business_profile_id
    WHERE pl.id = target_listing_id
      AND (
        pl.owner_user_id = auth.uid()
        OR pp.owner_user_id = auth.uid()
        OR bp.owner_user_id = auth.uid()
      )
  );
$$;

-- =============================================================================
-- Enable Row Level Security on All Tables
-- =============================================================================
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vehicles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.parking_properties ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.parking_listings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.parking_spaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.parking_facilities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.parking_pricing ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.parking_images ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.parking_availability ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.parking_blocked_dates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.saved_parking ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_enquiries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_settings ENABLE ROW LEVEL SECURITY;

-- =============================================================================
-- A. profiles
-- =============================================================================
DROP POLICY IF EXISTS "profiles_select_own_or_admin" ON public.profiles;
CREATE POLICY "profiles_select_own_or_admin"
  ON public.profiles FOR SELECT
  TO authenticated
  USING (id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "profiles_insert_self" ON public.profiles;
CREATE POLICY "profiles_insert_self"
  ON public.profiles FOR INSERT
  TO authenticated
  WITH CHECK (
    id = auth.uid()
    AND account_status = 'pending_verification'
  );

DROP POLICY IF EXISTS "profiles_update_own_or_admin" ON public.profiles;
CREATE POLICY "profiles_update_own_or_admin"
  ON public.profiles FOR UPDATE
  TO authenticated
  USING (id = auth.uid() OR public.is_admin())
  WITH CHECK (id = auth.uid() OR public.is_admin());

-- =============================================================================
-- B. user_roles (Blocks self-granting 'admin')
-- =============================================================================
DROP POLICY IF EXISTS "user_roles_select_own_or_admin" ON public.user_roles;
CREATE POLICY "user_roles_select_own_or_admin"
  ON public.user_roles FOR SELECT
  TO authenticated
  USING (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "user_roles_insert_non_admin" ON public.user_roles;
CREATE POLICY "user_roles_insert_non_admin"
  ON public.user_roles FOR INSERT
  TO authenticated
  WITH CHECK (
    (
      user_id = auth.uid()
      AND role IN ('driver', 'individual_owner', 'business_partner')
    )
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "user_roles_delete_non_admin" ON public.user_roles;
CREATE POLICY "user_roles_delete_non_admin"
  ON public.user_roles FOR DELETE
  TO authenticated
  USING (
    (user_id = auth.uid() AND role <> 'admin')
    OR public.is_admin()
  );

-- =============================================================================
-- C. vehicles
-- =============================================================================
DROP POLICY IF EXISTS "vehicles_select_own_or_admin" ON public.vehicles;
CREATE POLICY "vehicles_select_own_or_admin"
  ON public.vehicles FOR SELECT
  TO authenticated
  USING (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "vehicles_insert_own" ON public.vehicles;
CREATE POLICY "vehicles_insert_own"
  ON public.vehicles FOR INSERT
  TO authenticated
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "vehicles_update_own" ON public.vehicles;
CREATE POLICY "vehicles_update_own"
  ON public.vehicles FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "vehicles_delete_own" ON public.vehicles;
CREATE POLICY "vehicles_delete_own"
  ON public.vehicles FOR DELETE
  TO authenticated
  USING (user_id = auth.uid());

-- =============================================================================
-- D. business_profiles
-- =============================================================================
DROP POLICY IF EXISTS "business_profiles_select_own_or_admin" ON public.business_profiles;
CREATE POLICY "business_profiles_select_own_or_admin"
  ON public.business_profiles FOR SELECT
  TO authenticated
  USING (owner_user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "business_profiles_insert_own" ON public.business_profiles;
CREATE POLICY "business_profiles_insert_own"
  ON public.business_profiles FOR INSERT
  TO authenticated
  WITH CHECK (
    owner_user_id = auth.uid()
    AND business_status = 'pending_verification'
  );

DROP POLICY IF EXISTS "business_profiles_update_own_or_admin" ON public.business_profiles;
CREATE POLICY "business_profiles_update_own_or_admin"
  ON public.business_profiles FOR UPDATE
  TO authenticated
  USING (owner_user_id = auth.uid() OR public.is_admin())
  WITH CHECK (owner_user_id = auth.uid() OR public.is_admin());

-- =============================================================================
-- E. parking_properties
-- Direct table access restricted to owning user / owning business partner / admin
-- so private residential street addresses & owner metadata stay protected.
-- Public discovery uses `public.public_parking_discovery`.
-- =============================================================================
DROP POLICY IF EXISTS "parking_properties_select_owner_or_admin" ON public.parking_properties;
CREATE POLICY "parking_properties_select_owner_or_admin"
  ON public.parking_properties FOR SELECT
  TO authenticated
  USING (public.owns_property(id) OR public.is_admin());

DROP POLICY IF EXISTS "parking_properties_insert_owner" ON public.parking_properties;
CREATE POLICY "parking_properties_insert_owner"
  ON public.parking_properties FOR INSERT
  TO authenticated
  WITH CHECK (
    owner_user_id = auth.uid()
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

DROP POLICY IF EXISTS "parking_properties_update_owner_or_admin" ON public.parking_properties;
CREATE POLICY "parking_properties_update_owner_or_admin"
  ON public.parking_properties FOR UPDATE
  TO authenticated
  USING (public.owns_property(id) OR public.is_admin())
  WITH CHECK (public.owns_property(id) OR public.is_admin());

DROP POLICY IF EXISTS "parking_properties_delete_owner_or_admin" ON public.parking_properties;
CREATE POLICY "parking_properties_delete_owner_or_admin"
  ON public.parking_properties FOR DELETE
  TO authenticated
  USING (public.owns_property(id) OR public.is_admin());

-- =============================================================================
-- F. parking_listings
-- =============================================================================
DROP POLICY IF EXISTS "parking_listings_select_active_or_owner" ON public.parking_listings;
CREATE POLICY "parking_listings_select_active_or_owner"
  ON public.parking_listings FOR SELECT
  TO anon, authenticated
  USING (
    status = 'active'
    OR (auth.role() = 'authenticated' AND (public.owns_listing(id) OR public.is_admin()))
  );

DROP POLICY IF EXISTS "parking_listings_insert_owner" ON public.parking_listings;
CREATE POLICY "parking_listings_insert_owner"
  ON public.parking_listings FOR INSERT
  TO authenticated
  WITH CHECK (
    owner_user_id = auth.uid()
    AND public.owns_property(property_id)
  );

DROP POLICY IF EXISTS "parking_listings_update_owner_or_admin" ON public.parking_listings;
CREATE POLICY "parking_listings_update_owner_or_admin"
  ON public.parking_listings FOR UPDATE
  TO authenticated
  USING (public.owns_listing(id) OR public.is_admin())
  WITH CHECK (public.owns_listing(id) OR public.is_admin());

DROP POLICY IF EXISTS "parking_listings_delete_owner_or_admin" ON public.parking_listings;
CREATE POLICY "parking_listings_delete_owner_or_admin"
  ON public.parking_listings FOR DELETE
  TO authenticated
  USING (public.owns_listing(id) OR public.is_admin());

-- =============================================================================
-- G. parking_spaces
-- =============================================================================
DROP POLICY IF EXISTS "parking_spaces_select_owner_or_admin" ON public.parking_spaces;
CREATE POLICY "parking_spaces_select_owner_or_admin"
  ON public.parking_spaces FOR SELECT
  TO authenticated
  USING (public.owns_listing(listing_id) OR public.is_admin());

DROP POLICY IF EXISTS "parking_spaces_insert_owner_or_admin" ON public.parking_spaces;
CREATE POLICY "parking_spaces_insert_owner_or_admin"
  ON public.parking_spaces FOR INSERT
  TO authenticated
  WITH CHECK (public.owns_listing(listing_id) OR public.is_admin());

DROP POLICY IF EXISTS "parking_spaces_update_owner_or_admin" ON public.parking_spaces;
CREATE POLICY "parking_spaces_update_owner_or_admin"
  ON public.parking_spaces FOR UPDATE
  TO authenticated
  USING (public.owns_listing(listing_id) OR public.is_admin())
  WITH CHECK (public.owns_listing(listing_id) OR public.is_admin());

DROP POLICY IF EXISTS "parking_spaces_delete_owner_or_admin" ON public.parking_spaces;
CREATE POLICY "parking_spaces_delete_owner_or_admin"
  ON public.parking_spaces FOR DELETE
  TO authenticated
  USING (public.owns_listing(listing_id) OR public.is_admin());

-- =============================================================================
-- H. parking_facilities
-- =============================================================================
DROP POLICY IF EXISTS "parking_facilities_select_active_or_owner" ON public.parking_facilities;
CREATE POLICY "parking_facilities_select_active_or_owner"
  ON public.parking_facilities FOR SELECT
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.parking_listings pl
      WHERE pl.id = listing_id AND pl.status = 'active'
    )
    OR (auth.role() = 'authenticated' AND (public.owns_listing(listing_id) OR public.is_admin()))
  );

DROP POLICY IF EXISTS "parking_facilities_manage_owner_or_admin" ON public.parking_facilities;
CREATE POLICY "parking_facilities_manage_owner_or_admin"
  ON public.parking_facilities FOR ALL
  TO authenticated
  USING (public.owns_listing(listing_id) OR public.is_admin())
  WITH CHECK (public.owns_listing(listing_id) OR public.is_admin());

-- =============================================================================
-- I. parking_pricing
-- =============================================================================
DROP POLICY IF EXISTS "parking_pricing_select_active_or_owner" ON public.parking_pricing;
CREATE POLICY "parking_pricing_select_active_or_owner"
  ON public.parking_pricing FOR SELECT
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

DROP POLICY IF EXISTS "parking_pricing_manage_owner_or_admin" ON public.parking_pricing;
CREATE POLICY "parking_pricing_manage_owner_or_admin"
  ON public.parking_pricing FOR ALL
  TO authenticated
  USING (public.owns_listing(listing_id) OR public.is_admin())
  WITH CHECK (public.owns_listing(listing_id) OR public.is_admin());

-- =============================================================================
-- J. parking_images
-- =============================================================================
DROP POLICY IF EXISTS "parking_images_select_active_or_owner" ON public.parking_images;
CREATE POLICY "parking_images_select_active_or_owner"
  ON public.parking_images FOR SELECT
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.parking_listings pl
      WHERE pl.id = listing_id AND pl.status = 'active'
    )
    OR (auth.role() = 'authenticated' AND (public.owns_listing(listing_id) OR public.is_admin()))
  );

DROP POLICY IF EXISTS "parking_images_manage_owner_or_admin" ON public.parking_images;
CREATE POLICY "parking_images_manage_owner_or_admin"
  ON public.parking_images FOR ALL
  TO authenticated
  USING (public.owns_listing(listing_id) OR public.is_admin())
  WITH CHECK (public.owns_listing(listing_id) OR public.is_admin());

-- =============================================================================
-- K. parking_availability & parking_blocked_dates
-- =============================================================================
DROP POLICY IF EXISTS "parking_availability_select_active_or_owner" ON public.parking_availability;
CREATE POLICY "parking_availability_select_active_or_owner"
  ON public.parking_availability FOR SELECT
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.parking_listings pl
      WHERE pl.id = listing_id AND pl.status = 'active'
    )
    OR (auth.role() = 'authenticated' AND (public.owns_listing(listing_id) OR public.is_admin()))
  );

DROP POLICY IF EXISTS "parking_availability_manage_owner_or_admin" ON public.parking_availability;
CREATE POLICY "parking_availability_manage_owner_or_admin"
  ON public.parking_availability FOR ALL
  TO authenticated
  USING (public.owns_listing(listing_id) OR public.is_admin())
  WITH CHECK (public.owns_listing(listing_id) OR public.is_admin());

DROP POLICY IF EXISTS "parking_blocked_dates_select_owner_or_admin" ON public.parking_blocked_dates;
CREATE POLICY "parking_blocked_dates_select_owner_or_admin"
  ON public.parking_blocked_dates FOR SELECT
  TO authenticated
  USING (public.owns_listing(listing_id) OR public.is_admin());

DROP POLICY IF EXISTS "parking_blocked_dates_manage_owner_or_admin" ON public.parking_blocked_dates;
CREATE POLICY "parking_blocked_dates_manage_owner_or_admin"
  ON public.parking_blocked_dates FOR ALL
  TO authenticated
  USING (public.owns_listing(listing_id) OR public.is_admin())
  WITH CHECK (public.owns_listing(listing_id) OR public.is_admin());

-- =============================================================================
-- L. saved_parking
-- =============================================================================
DROP POLICY IF EXISTS "saved_parking_select_own" ON public.saved_parking;
CREATE POLICY "saved_parking_select_own"
  ON public.saved_parking FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS "saved_parking_insert_own_active" ON public.saved_parking;
CREATE POLICY "saved_parking_insert_own_active"
  ON public.saved_parking FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.parking_listings pl
      WHERE pl.id = listing_id AND pl.status = 'active'
    )
  );

DROP POLICY IF EXISTS "saved_parking_delete_own" ON public.saved_parking;
CREATE POLICY "saved_parking_delete_own"
  ON public.saved_parking FOR DELETE
  TO authenticated
  USING (user_id = auth.uid());

-- =============================================================================
-- M. bookings
-- Read access scoped to the booking driver, listing owner, or admin.
-- Direct client INSERT/UPDATE/DELETE intentionally omitted until Structure 10.
-- =============================================================================
DROP POLICY IF EXISTS "bookings_select_driver_owner_or_admin" ON public.bookings;
CREATE POLICY "bookings_select_driver_owner_or_admin"
  ON public.bookings FOR SELECT
  TO authenticated
  USING (
    driver_user_id = auth.uid()
    OR public.owns_listing(listing_id)
    OR public.is_admin()
  );

-- =============================================================================
-- N. business_enquiries
-- Write-only public intake; reads/updates restricted strictly to admins.
-- =============================================================================
DROP POLICY IF EXISTS "business_enquiries_insert_public_intake" ON public.business_enquiries;
CREATE POLICY "business_enquiries_insert_public_intake"
  ON public.business_enquiries FOR INSERT
  TO anon, authenticated
  WITH CHECK (enquiry_status = 'new');

DROP POLICY IF EXISTS "business_enquiries_select_admin_only" ON public.business_enquiries;
CREATE POLICY "business_enquiries_select_admin_only"
  ON public.business_enquiries FOR SELECT
  TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "business_enquiries_update_admin_only" ON public.business_enquiries;
CREATE POLICY "business_enquiries_update_admin_only"
  ON public.business_enquiries FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- =============================================================================
-- O. platform_settings
-- Privileged settings remain hidden from public/anonymous access.
-- =============================================================================
DROP POLICY IF EXISTS "platform_settings_select_public_or_admin" ON public.platform_settings;
CREATE POLICY "platform_settings_select_public_or_admin"
  ON public.platform_settings FOR SELECT
  TO anon, authenticated
  USING (
    is_public = TRUE
    OR (auth.role() = 'authenticated' AND public.is_admin())
  );

DROP POLICY IF EXISTS "platform_settings_manage_admin_only" ON public.platform_settings;
CREATE POLICY "platform_settings_manage_admin_only"
  ON public.platform_settings FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- =============================================================================
-- Safe Public Parking Discovery View & NCR Geosearch Preparation (Structure 08/09)
-- Projects only approved active listings and public area fields without exposing
-- private street addresses, building numbers, or owner contact PII.
-- =============================================================================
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
  pl.created_at
FROM public.parking_listings pl
JOIN public.parking_properties pp ON pp.id = pl.property_id
WHERE pl.status = 'active';

GRANT SELECT ON public.public_parking_discovery TO anon, authenticated;

-- Haversine distance utility (kilometers) for coordinates validation & fallback queries
CREATE OR REPLACE FUNCTION public.calculate_distance_km(
  lat1 DOUBLE PRECISION,
  lon1 DOUBLE PRECISION,
  lat2 DOUBLE PRECISION,
  lon2 DOUBLE PRECISION
)
RETURNS DOUBLE PRECISION
LANGUAGE sql
IMMUTABLE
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

-- Prepared PostGIS nearby-search RPC for Structure 08/09 (Delhi NCR pilot & wider NCR)
CREATE OR REPLACE FUNCTION public.search_nearby_listings(
  search_lat DOUBLE PRECISION DEFAULT NULL,
  search_lng DOUBLE PRECISION DEFAULT NULL,
  radius_km DOUBLE PRECISION DEFAULT 10.0,
  target_city TEXT DEFAULT NULL,
  target_locality TEXT DEFAULT NULL,
  limit_count INTEGER DEFAULT 50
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
  distance_km DOUBLE PRECISION
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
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
    END AS distance_km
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
  ORDER BY
    distance_km ASC NULLS LAST,
    pl.created_at DESC
  LIMIT LEAST(GREATEST(COALESCE(limit_count, 50), 1), 100);
$$;

GRANT EXECUTE ON FUNCTION public.calculate_distance_km(DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.search_nearby_listings(DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION, TEXT, TEXT, INTEGER) TO anon, authenticated;
