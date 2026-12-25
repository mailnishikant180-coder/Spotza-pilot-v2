-- =============================================================================
-- SPOTZA — Optional Development Seed Data (DEMO / REFERENCE ONLY)
--
-- IMPORTANT:
-- - Contains ONLY non-personal platform structural settings and NCR pilot zone
--   references for local development.
-- - Never seeds fake real customers, fake `auth.users` rows, fake commercial
--   partnerships, or invented financial/commission policies.
-- - Safe to re-run (uses ON CONFLICT DO NOTHING / DO UPDATE).
-- =============================================================================

INSERT INTO public.platform_settings (
  setting_key,
  setting_value,
  description,
  is_public
)
VALUES
  (
    'default_currency',
    '{"code": "INR", "symbol": "₹", "decimal_places": 2}'::jsonb,
    'Initial marketplace currency configuration (configurable per listing).',
    TRUE
  ),
  (
    'ncr_service_coverage',
    '{
      "pilot_locality": "Nehru Place",
      "pilot_city": "Delhi",
      "region": "Delhi NCR",
      "supported_cities": ["Delhi", "Gurugram", "Noida", "Faridabad", "Ghaziabad"],
      "demo_mode_marker": true
    }'::jsonb,
    'Initial NCR service coverage reference; platform supports wider NCR beyond Nehru Place.',
    TRUE
  ),
  (
    'storage_upload_limits',
    '{
      "parking_images_max_bytes": 5242880,
      "profile_images_max_bytes": 2097152,
      "business_documents_max_bytes": 10485760
    }'::jsonb,
    'Operational file size thresholds mirroring Supabase Storage bucket limits.',
    FALSE
  )
ON CONFLICT (setting_key) DO UPDATE
SET
  setting_value = EXCLUDED.setting_value,
  description = EXCLUDED.description,
  is_public = EXCLUDED.is_public;
