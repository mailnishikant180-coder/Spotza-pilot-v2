-- =============================================================================
-- SPOTZA — Structure 08: Location, GPS & Map Provider Cost-Control Migration
-- Run AFTER 0004_auth_and_feature_flags.sql.
--
-- Why this migration is needed:
-- 1. Allows `parking_properties.location_source` to record `'map_pin'` in
--    addition to `'manual'` and `'gps'` when an owner drags/places a pin.
-- 2. Seeds disabled-by-default (`is_enabled = FALSE`) paid map/geocoding flags
--    in `public.feature_flags` so paid providers never run until an admin
--    explicitly enables them.
-- 3. Seeds non-secret public map provider configuration (`active_provider = 'none'`)
--    in `public.platform_settings` without creating duplicate tables.
-- =============================================================================

-- 1. Widen `location_source` check constraint on `public.parking_properties`
ALTER TABLE public.parking_properties
  DROP CONSTRAINT IF EXISTS parking_properties_location_source_check;

ALTER TABLE public.parking_properties
  ADD CONSTRAINT parking_properties_location_source_check
  CHECK (location_source IN ('manual', 'gps', 'map_pin'));

-- 2. Register paid map & geocoding feature flags (strictly disabled by default)
INSERT INTO public.feature_flags (
  feature_key,
  feature_name,
  description,
  is_enabled
)
VALUES
  (
    'paid_maps_provider',
    'Live Paid Map Tiles & Interactive SDK',
    'Enables external paid map provider rendering (Google Maps / Mapbox) when a public browser key is configured. Disabled by default for cost control.',
    FALSE
  ),
  (
    'paid_geocoding_api',
    'Live Paid Address Search & Reverse Geocoding',
    'Enables server-proxied external geocoding and address autocomplete requests. Disabled by default for cost control; manual entry remains active.',
    FALSE
  )
ON CONFLICT (feature_key) DO NOTHING;

-- 3. Seed non-secret public map provider selector in `public.platform_settings`
INSERT INTO public.platform_settings (
  setting_key,
  setting_value,
  description,
  is_public
)
VALUES (
  'map_provider_config',
  '{
    "active_provider": "none",
    "pilot_focus": "Nehru Place, Delhi",
    "pilot_region": "Delhi NCR",
    "default_center": { "latitude": 28.5494, "longitude": 77.2519 },
    "manual_fallback_enabled": true,
    "allow_client_geocode_cache": false
  }'::jsonb,
  'Admin-controlled active map provider selection (never stores API keys or secrets).',
  TRUE
)
ON CONFLICT (setting_key) DO NOTHING;
