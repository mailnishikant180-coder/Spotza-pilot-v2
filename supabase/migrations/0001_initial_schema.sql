-- =============================================================================
-- SPOTZA — Structure 06: Initial Normalized PostgreSQL Schema
-- Repeatable migration establishing core marketplace tables, relationships,
-- constraints, PostGIS spatial support, and query indexes.
--
-- Target Platform: Supabase PostgreSQL 15+
-- Auth integration (auth.users population) is deferred to Structure 07.
-- Booking creation, reservation locking, and payments are deferred to Structure 10.
-- =============================================================================

-- Required extensions
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "postgis";

-- -----------------------------------------------------------------------------
-- Shared Trigger Functions
-- -----------------------------------------------------------------------------

-- Automatically maintains updated_at timestamps on row updates
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

-- Keeps PostGIS geography point synchronized with separate latitude/longitude columns
CREATE OR REPLACE FUNCTION public.sync_property_location_point()
RETURNS TRIGGER
LANGUAGE plpgsql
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

-- =============================================================================
-- A. USER PROFILES
-- Prepared for 1:1 association with Supabase auth.users(id) in Structure 07.
-- Never stores passwords or authentication tokens.
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL DEFAULT '',
  email TEXT,
  phone TEXT,
  profile_photo_url TEXT,
  account_status TEXT NOT NULL DEFAULT 'pending_verification'
    CHECK (account_status IN ('pending_verification', 'active', 'suspended', 'deactivated')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_email_unique
  ON public.profiles (LOWER(email))
  WHERE email IS NOT NULL AND LENGTH(TRIM(email)) > 0;

CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_phone_unique
  ON public.profiles (phone)
  WHERE phone IS NOT NULL AND LENGTH(TRIM(phone)) > 0;

CREATE INDEX IF NOT EXISTS idx_profiles_created_at
  ON public.profiles (created_at DESC);

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- =============================================================================
-- B. USER ROLES
-- Supports multi-role customer accounts (driver, individual_owner, business_partner, admin).
-- Active selected role stays separate from granted permissions.
-- Admin role cannot be granted via public self-registration.
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.user_roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role TEXT NOT NULL
    CHECK (role IN ('driver', 'individual_owner', 'business_partner', 'admin')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_user_roles_user_role UNIQUE (user_id, role)
);

CREATE INDEX IF NOT EXISTS idx_user_roles_user_id
  ON public.user_roles (user_id);

CREATE INDEX IF NOT EXISTS idx_user_roles_created_at
  ON public.user_roles (created_at DESC);

-- =============================================================================
-- C. VEHICLES
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.vehicles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  vehicle_type TEXT NOT NULL
    CHECK (vehicle_type IN ('two_wheeler', 'car', 'suv', 'commercial')),
  registration_number TEXT NOT NULL,
  nickname TEXT,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_vehicles_reg_nonempty CHECK (LENGTH(TRIM(registration_number)) > 0),
  CONSTRAINT uq_vehicles_user_registration UNIQUE (user_id, registration_number)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_vehicles_one_default_per_user
  ON public.vehicles (user_id)
  WHERE is_default = TRUE;

CREATE INDEX IF NOT EXISTS idx_vehicles_user_id
  ON public.vehicles (user_id);

CREATE INDEX IF NOT EXISTS idx_vehicles_created_at
  ON public.vehicles (created_at DESC);

DROP TRIGGER IF EXISTS trg_vehicles_updated_at ON public.vehicles;
CREATE TRIGGER trg_vehicles_updated_at
  BEFORE UPDATE ON public.vehicles
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- =============================================================================
-- D. BUSINESS PROFILES
-- Separates commercial organization details from personal customer profiles.
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.business_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  business_name TEXT NOT NULL,
  business_type TEXT NOT NULL,
  contact_email TEXT NOT NULL,
  contact_phone TEXT NOT NULL,
  business_status TEXT NOT NULL DEFAULT 'pending_verification'
    CHECK (business_status IN ('pending_verification', 'active', 'suspended', 'inactive')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_business_name_nonempty CHECK (LENGTH(TRIM(business_name)) > 0)
);

CREATE INDEX IF NOT EXISTS idx_business_profiles_owner_user_id
  ON public.business_profiles (owner_user_id);

CREATE INDEX IF NOT EXISTS idx_business_profiles_created_at
  ON public.business_profiles (created_at DESC);

DROP TRIGGER IF EXISTS trg_business_profiles_updated_at ON public.business_profiles;
CREATE TRIGGER trg_business_profiles_updated_at
  BEFORE UPDATE ON public.business_profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- =============================================================================
-- E. PARKING PROPERTIES
-- Supports individual owners (business_profile_id IS NULL) and business partners.
-- Separates structured address fields from nullable GPS coordinates.
-- Prepared for Delhi NCR pilot (Nehru Place, Delhi, Gurugram, Noida, Faridabad, Ghaziabad).
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.parking_properties (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  business_profile_id UUID REFERENCES public.business_profiles(id) ON DELETE SET NULL,
  property_name TEXT NOT NULL,
  property_type TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL DEFAULT 'India',
  state TEXT NOT NULL,
  city TEXT NOT NULL,
  locality TEXT NOT NULL,
  street_address TEXT NOT NULL,
  building_name TEXT,
  landmark TEXT,
  pincode TEXT NOT NULL,
  parking_entrance_description TEXT,
  latitude DECIMAL(9, 6),
  longitude DECIMAL(9, 6),
  location_accuracy_meters NUMERIC(10, 2),
  location_source TEXT NOT NULL DEFAULT 'manual'
    CHECK (location_source IN ('manual', 'gps')),
  location_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  location_point GEOGRAPHY(POINT, 4326),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_property_coordinates_pair CHECK (
    (latitude IS NULL AND longitude IS NULL)
    OR (
      latitude IS NOT NULL
      AND longitude IS NOT NULL
      AND latitude BETWEEN -90 AND 90
      AND longitude BETWEEN -180 AND 180
    )
  ),
  CONSTRAINT chk_property_accuracy_nonnegative CHECK (
    location_accuracy_meters IS NULL OR location_accuracy_meters >= 0
  )
);

CREATE INDEX IF NOT EXISTS idx_parking_properties_owner_user_id
  ON public.parking_properties (owner_user_id);

CREATE INDEX IF NOT EXISTS idx_parking_properties_business_profile_id
  ON public.parking_properties (business_profile_id);

CREATE INDEX IF NOT EXISTS idx_parking_properties_city
  ON public.parking_properties (LOWER(city));

CREATE INDEX IF NOT EXISTS idx_parking_properties_locality
  ON public.parking_properties (LOWER(locality));

CREATE INDEX IF NOT EXISTS idx_parking_properties_lat_lng
  ON public.parking_properties (latitude, longitude)
  WHERE latitude IS NOT NULL AND longitude IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_parking_properties_location_point
  ON public.parking_properties USING GIST (location_point)
  WHERE location_point IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_parking_properties_created_at
  ON public.parking_properties (created_at DESC);

DROP TRIGGER IF EXISTS trg_parking_properties_updated_at ON public.parking_properties;
CREATE TRIGGER trg_parking_properties_updated_at
  BEFORE UPDATE ON public.parking_properties
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_parking_properties_location_point ON public.parking_properties;
CREATE TRIGGER trg_parking_properties_location_point
  BEFORE INSERT OR UPDATE OF latitude, longitude ON public.parking_properties
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_property_location_point();

-- =============================================================================
-- F. PARKING LISTINGS
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.parking_listings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id UUID NOT NULL REFERENCES public.parking_properties(id) ON DELETE CASCADE,
  owner_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  parking_category TEXT NOT NULL,
  covered BOOLEAN NOT NULL DEFAULT FALSE,
  total_capacity INTEGER NOT NULL CHECK (total_capacity > 0),
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'active', 'paused', 'unavailable')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_listing_title_nonempty CHECK (LENGTH(TRIM(title)) > 0)
);

CREATE INDEX IF NOT EXISTS idx_parking_listings_property_id
  ON public.parking_listings (property_id);

CREATE INDEX IF NOT EXISTS idx_parking_listings_owner_user_id
  ON public.parking_listings (owner_user_id);

CREATE INDEX IF NOT EXISTS idx_parking_listings_status
  ON public.parking_listings (status);

CREATE INDEX IF NOT EXISTS idx_parking_listings_created_at
  ON public.parking_listings (created_at DESC);

DROP TRIGGER IF EXISTS trg_parking_listings_updated_at ON public.parking_listings;
CREATE TRIGGER trg_parking_listings_updated_at
  BEFORE UPDATE ON public.parking_listings
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- =============================================================================
-- G. PARKING SPACE INVENTORY
-- Supports individual spaces and multi-bay capacities under a single listing.
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.parking_spaces (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id UUID NOT NULL REFERENCES public.parking_listings(id) ON DELETE CASCADE,
  space_identifier TEXT NOT NULL,
  vehicle_category TEXT NOT NULL
    CHECK (vehicle_category IN ('two_wheeler', 'car', 'suv', 'commercial')),
  status TEXT NOT NULL DEFAULT 'available'
    CHECK (status IN ('available', 'occupied', 'maintenance', 'inactive')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_parking_spaces_listing_identifier UNIQUE (listing_id, space_identifier)
);

CREATE INDEX IF NOT EXISTS idx_parking_spaces_listing_id
  ON public.parking_spaces (listing_id);

CREATE INDEX IF NOT EXISTS idx_parking_spaces_created_at
  ON public.parking_spaces (created_at DESC);

DROP TRIGGER IF EXISTS trg_parking_spaces_updated_at ON public.parking_spaces;
CREATE TRIGGER trg_parking_spaces_updated_at
  BEFORE UPDATE ON public.parking_spaces
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- =============================================================================
-- H. PARKING FACILITIES
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.parking_facilities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id UUID NOT NULL REFERENCES public.parking_listings(id) ON DELETE CASCADE,
  facility_type TEXT NOT NULL
    CHECK (facility_type IN (
      'cctv',
      'security_guard',
      'covered_parking',
      'lighting',
      'ev_charging',
      'twenty_four_hour_access',
      'accessible_parking',
      'controlled_entry'
    )),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_parking_facilities_listing_type UNIQUE (listing_id, facility_type)
);

CREATE INDEX IF NOT EXISTS idx_parking_facilities_listing_id
  ON public.parking_facilities (listing_id);

CREATE INDEX IF NOT EXISTS idx_parking_facilities_created_at
  ON public.parking_facilities (created_at DESC);

-- =============================================================================
-- I. PARKING PRICING
-- Uses fixed-point NUMERIC(10, 2) for monetary amounts; never floats.
-- Initial default currency is INR, configurable per record.
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.parking_pricing (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id UUID NOT NULL REFERENCES public.parking_listings(id) ON DELETE CASCADE,
  vehicle_category TEXT NOT NULL
    CHECK (vehicle_category IN ('two_wheeler', 'car', 'suv', 'commercial')),
  pricing_unit TEXT NOT NULL
    CHECK (pricing_unit IN ('hourly', 'daily', 'monthly')),
  amount NUMERIC(10, 2) NOT NULL CHECK (amount >= 0),
  currency CHAR(3) NOT NULL DEFAULT 'INR'
    CHECK (currency ~ '^[A-Z]{3}$'),
  minimum_duration INTEGER NOT NULL DEFAULT 1 CHECK (minimum_duration >= 1),
  maximum_duration INTEGER CHECK (maximum_duration IS NULL OR maximum_duration >= minimum_duration),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_parking_pricing_active_unique
  ON public.parking_pricing (listing_id, vehicle_category, pricing_unit)
  WHERE is_active = TRUE;

CREATE INDEX IF NOT EXISTS idx_parking_pricing_listing_id
  ON public.parking_pricing (listing_id);

CREATE INDEX IF NOT EXISTS idx_parking_pricing_created_at
  ON public.parking_pricing (created_at DESC);

DROP TRIGGER IF EXISTS trg_parking_pricing_updated_at ON public.parking_pricing;
CREATE TRIGGER trg_parking_pricing_updated_at
  BEFORE UPDATE ON public.parking_pricing
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- =============================================================================
-- J. PARKING IMAGES
-- References objects stored in Supabase Storage (`parking-images` bucket).
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.parking_images (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id UUID NOT NULL REFERENCES public.parking_listings(id) ON DELETE CASCADE,
  storage_path TEXT NOT NULL,
  image_url TEXT,
  display_order INTEGER NOT NULL DEFAULT 0 CHECK (display_order >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_parking_images_listing_path UNIQUE (listing_id, storage_path)
);

CREATE INDEX IF NOT EXISTS idx_parking_images_listing_id
  ON public.parking_images (listing_id);

CREATE INDEX IF NOT EXISTS idx_parking_images_created_at
  ON public.parking_images (created_at DESC);

-- =============================================================================
-- K. PARKING AVAILABILITY & BLOCKED DATES
-- Structural preparation for future Structure 09/10 availability validation.
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.parking_availability (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id UUID NOT NULL REFERENCES public.parking_listings(id) ON DELETE CASCADE,
  day_of_week SMALLINT NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
  opening_time TIME NOT NULL,
  closing_time TIME NOT NULL,
  available_capacity INTEGER NOT NULL CHECK (available_capacity >= 0),
  is_available BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_parking_availability_hours CHECK (closing_time > opening_time),
  CONSTRAINT uq_parking_availability_listing_day UNIQUE (listing_id, day_of_week)
);

CREATE INDEX IF NOT EXISTS idx_parking_availability_listing_id
  ON public.parking_availability (listing_id);

CREATE INDEX IF NOT EXISTS idx_parking_availability_created_at
  ON public.parking_availability (created_at DESC);

DROP TRIGGER IF EXISTS trg_parking_availability_updated_at ON public.parking_availability;
CREATE TRIGGER trg_parking_availability_updated_at
  BEFORE UPDATE ON public.parking_availability
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.parking_blocked_dates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id UUID NOT NULL REFERENCES public.parking_listings(id) ON DELETE CASCADE,
  start_datetime TIMESTAMPTZ NOT NULL,
  end_datetime TIMESTAMPTZ NOT NULL,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_blocked_dates_range CHECK (end_datetime > start_datetime)
);

CREATE INDEX IF NOT EXISTS idx_parking_blocked_dates_listing_id
  ON public.parking_blocked_dates (listing_id);

CREATE INDEX IF NOT EXISTS idx_parking_blocked_dates_window
  ON public.parking_blocked_dates (listing_id, start_datetime, end_datetime);

CREATE INDEX IF NOT EXISTS idx_parking_blocked_dates_created_at
  ON public.parking_blocked_dates (created_at DESC);

-- =============================================================================
-- L. SAVED PARKING
-- Prevents duplicate saved listings per user.
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.saved_parking (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  listing_id UUID NOT NULL REFERENCES public.parking_listings(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_saved_parking_user_listing UNIQUE (user_id, listing_id)
);

CREATE INDEX IF NOT EXISTS idx_saved_parking_user_id
  ON public.saved_parking (user_id);

CREATE INDEX IF NOT EXISTS idx_saved_parking_listing_id
  ON public.saved_parking (listing_id);

CREATE INDEX IF NOT EXISTS idx_saved_parking_created_at
  ON public.saved_parking (created_at DESC);

-- =============================================================================
-- M. BOOKINGS (Schema Prepared Only — Implementation in Structure 10)
-- Foreign keys use ON DELETE RESTRICT to prevent accidental history loss.
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.bookings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_reference TEXT NOT NULL UNIQUE,
  driver_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  listing_id UUID NOT NULL REFERENCES public.parking_listings(id) ON DELETE RESTRICT,
  parking_space_id UUID REFERENCES public.parking_spaces(id) ON DELETE RESTRICT,
  vehicle_id UUID NOT NULL REFERENCES public.vehicles(id) ON DELETE RESTRICT,
  start_datetime TIMESTAMPTZ NOT NULL,
  end_datetime TIMESTAMPTZ NOT NULL,
  vehicle_category TEXT NOT NULL
    CHECK (vehicle_category IN ('two_wheeler', 'car', 'suv', 'commercial')),
  base_amount NUMERIC(10, 2) NOT NULL CHECK (base_amount >= 0),
  total_amount NUMERIC(10, 2) NOT NULL CHECK (total_amount >= base_amount),
  currency CHAR(3) NOT NULL DEFAULT 'INR'
    CHECK (currency ~ '^[A-Z]{3}$'),
  booking_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (booking_status IN ('pending', 'confirmed', 'active', 'completed', 'cancelled', 'expired')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_bookings_time_range CHECK (end_datetime > start_datetime)
);

CREATE INDEX IF NOT EXISTS idx_bookings_driver_user_id
  ON public.bookings (driver_user_id);

CREATE INDEX IF NOT EXISTS idx_bookings_listing_id
  ON public.bookings (listing_id);

CREATE INDEX IF NOT EXISTS idx_bookings_status
  ON public.bookings (booking_status);

CREATE INDEX IF NOT EXISTS idx_bookings_created_at
  ON public.bookings (created_at DESC);

DROP TRIGGER IF EXISTS trg_bookings_updated_at ON public.bookings;
CREATE TRIGGER trg_bookings_updated_at
  BEFORE UPDATE ON public.bookings
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- =============================================================================
-- N. BUSINESS ENQUIRIES
-- Private administrative intake; never publicly readable.
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.business_enquiries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contact_name TEXT NOT NULL,
  organization_name TEXT NOT NULL,
  work_email TEXT NOT NULL,
  phone TEXT,
  property_type TEXT NOT NULL,
  city TEXT NOT NULL,
  approximate_capacity INTEGER CHECK (approximate_capacity IS NULL OR approximate_capacity > 0),
  message TEXT,
  enquiry_status TEXT NOT NULL DEFAULT 'new'
    CHECK (enquiry_status IN ('new', 'reviewing', 'contacted', 'archived')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_enquiry_contact_nonempty CHECK (
    LENGTH(TRIM(contact_name)) > 0
    AND LENGTH(TRIM(organization_name)) > 0
    AND LENGTH(TRIM(work_email)) > 3
  )
);

CREATE INDEX IF NOT EXISTS idx_business_enquiries_city
  ON public.business_enquiries (LOWER(city));

CREATE INDEX IF NOT EXISTS idx_business_enquiries_status
  ON public.business_enquiries (enquiry_status);

CREATE INDEX IF NOT EXISTS idx_business_enquiries_created_at
  ON public.business_enquiries (created_at DESC);

-- =============================================================================
-- O. PLATFORM CONFIGURATION
-- Controlled operational settings; privileged settings remain hidden from public.
-- Does not invent commission rates or financial policies.
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.platform_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  setting_key TEXT NOT NULL UNIQUE,
  setting_value JSONB NOT NULL DEFAULT '{}'::jsonb,
  description TEXT,
  is_public BOOLEAN NOT NULL DEFAULT FALSE,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_platform_settings_public
  ON public.platform_settings (is_public);

CREATE INDEX IF NOT EXISTS idx_platform_settings_created_at
  ON public.platform_settings (created_at DESC);

DROP TRIGGER IF EXISTS trg_platform_settings_updated_at ON public.platform_settings;
CREATE TRIGGER trg_platform_settings_updated_at
  BEFORE UPDATE ON public.platform_settings
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();
