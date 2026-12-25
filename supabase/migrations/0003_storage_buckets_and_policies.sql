-- =============================================================================
-- SPOTZA — Structure 06: Supabase Storage Buckets & Access Policies
-- Run AFTER 0002_rls_policies.sql.
--
-- Buckets Prepared:
-- 1. parking-images     (Max 5 MB, JPEG/PNG/WebP — public read ONLY for active listings)
-- 2. profile-images     (Max 2 MB, JPEG/PNG/WebP — owner & admin only)
-- 3. business-documents (Max 10 MB, PDF/JPEG/PNG — strictly private owner & admin)
--
-- Path Conventions:
-- - parking-images:     {owner_user_id}/{listing_id}/{filename}
-- - profile-images:     {user_id}/{filename}
-- - business-documents: {owner_user_id}/{business_profile_id}/{filename}
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Provision Storage Buckets with MIME & File Size Constraints
-- All buckets keep `public = false` so Storage object RLS policies enforce
-- listing approval status and private ownership before any object is served.
-- -----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  (
    'parking-images',
    'parking-images',
    false,
    5242880,
    ARRAY['image/jpeg', 'image/png', 'image/webp']
  ),
  (
    'profile-images',
    'profile-images',
    false,
    2097152,
    ARRAY['image/jpeg', 'image/png', 'image/webp']
  ),
  (
    'business-documents',
    'business-documents',
    false,
    10485760,
    ARRAY['application/pdf', 'image/jpeg', 'image/png']
  )
ON CONFLICT (id) DO UPDATE
SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- =============================================================================
-- 2. Storage RLS Policies: parking-images
-- =============================================================================

-- Read allowed only when the corresponding listing is active OR caller owns it / is admin
DROP POLICY IF EXISTS "parking_images_bucket_select" ON storage.objects;
CREATE POLICY "parking_images_bucket_select"
  ON storage.objects FOR SELECT
  TO anon, authenticated
  USING (
    bucket_id = 'parking-images'
    AND (
      EXISTS (
        SELECT 1
        FROM public.parking_images pi
        JOIN public.parking_listings pl ON pl.id = pi.listing_id
        WHERE pi.storage_path = name
          AND pl.status = 'active'
      )
      OR (
        auth.role() = 'authenticated'
        AND (
          (storage.foldername(name))[1] = auth.uid()::text
          OR public.is_admin()
        )
      )
    )
  );

-- Upload restricted to authenticated owner uploading under {auth.uid()}/{owned_listing_id}/...
DROP POLICY IF EXISTS "parking_images_bucket_insert" ON storage.objects;
CREATE POLICY "parking_images_bucket_insert"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'parking-images'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND EXISTS (
      SELECT 1
      FROM public.parking_listings pl
      WHERE pl.id::text = (storage.foldername(name))[2]
        AND public.owns_listing(pl.id)
    )
  );

DROP POLICY IF EXISTS "parking_images_bucket_update" ON storage.objects;
CREATE POLICY "parking_images_bucket_update"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'parking-images'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR public.is_admin()
    )
  )
  WITH CHECK (
    bucket_id = 'parking-images'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR public.is_admin()
    )
  );

DROP POLICY IF EXISTS "parking_images_bucket_delete" ON storage.objects;
CREATE POLICY "parking_images_bucket_delete"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'parking-images'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR public.is_admin()
    )
  );

-- =============================================================================
-- 3. Storage RLS Policies: profile-images
-- =============================================================================
DROP POLICY IF EXISTS "profile_images_bucket_select" ON storage.objects;
CREATE POLICY "profile_images_bucket_select"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'profile-images'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR public.is_admin()
    )
  );

DROP POLICY IF EXISTS "profile_images_bucket_insert" ON storage.objects;
CREATE POLICY "profile_images_bucket_insert"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'profile-images'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "profile_images_bucket_update" ON storage.objects;
CREATE POLICY "profile_images_bucket_update"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'profile-images'
    AND (storage.foldername(name))[1] = auth.uid()::text
  )
  WITH CHECK (
    bucket_id = 'profile-images'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "profile_images_bucket_delete" ON storage.objects;
CREATE POLICY "profile_images_bucket_delete"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'profile-images'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR public.is_admin()
    )
  );

-- =============================================================================
-- 4. Storage RLS Policies: business-documents (Future Use — Strictly Private)
-- =============================================================================
DROP POLICY IF EXISTS "business_documents_bucket_select" ON storage.objects;
CREATE POLICY "business_documents_bucket_select"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'business-documents'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR public.is_admin()
    )
  );

DROP POLICY IF EXISTS "business_documents_bucket_insert" ON storage.objects;
CREATE POLICY "business_documents_bucket_insert"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'business-documents'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND EXISTS (
      SELECT 1
      FROM public.business_profiles bp
      WHERE bp.id::text = (storage.foldername(name))[2]
        AND bp.owner_user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "business_documents_bucket_delete" ON storage.objects;
CREATE POLICY "business_documents_bucket_delete"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'business-documents'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR public.is_admin()
    )
  );
