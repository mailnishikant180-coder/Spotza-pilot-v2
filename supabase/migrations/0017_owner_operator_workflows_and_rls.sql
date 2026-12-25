-- =============================================================================
-- SPOTZA — Migration 0017: Owner & Operator Facility Lifecycle, Approval Gates,
-- Availability Conflict Guards, Multi-Facility Staff RBAC, and Complaints/Disputes
-- Run AFTER 0016_finalized_booking_otp_bypass_refunds.sql.
--
-- Scope (Chunk 2A):
-- 1. Extend `parking_listings` with approval & operational attributes
--    (`pending_approval`, `rejected`, re-approval triggers, self-parking, valet).
-- 2. Extend `parking_pricing` (`overnight` option, effective windows, atomic rate swap RPC).
-- 3. Add DB triggers preventing availability reductions / closures / blocked dates
--    from conflicting with active or confirmed bookings.
-- 4. Add `operator_staff_memberships` and `operator_staff_facility_permissions`
--    with strict organization + facility + least-privilege permission RLS.
-- 5. Add `facility_complaints`, `facility_complaint_responses`, and private
--    `complaint-evidence` storage bucket with non-admin resolution locks.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Facility Approval Workflow & Operational Columns on parking_listings
-- -----------------------------------------------------------------------------
ALTER TABLE public.parking_listings
  DROP CONSTRAINT IF EXISTS parking_listings_status_check;

ALTER TABLE public.parking_listings
  ADD CONSTRAINT parking_listings_status_check
  CHECK (status IN ('draft', 'pending_approval', 'active', 'rejected', 'paused', 'unavailable'));

ALTER TABLE public.parking_listings
  ALTER COLUMN status SET DEFAULT 'draft';

ALTER TABLE public.parking_listings
  ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS approved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS submitted_for_approval_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS rejected_reason TEXT,
  ADD COLUMN IF NOT EXISTS self_parking_available BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS valet_available BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS booking_conditions TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS supported_vehicle_categories TEXT[] NOT NULL DEFAULT ARRAY['car']::TEXT[];

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_parking_listings_vehicle_categories'
  ) THEN
    ALTER TABLE public.parking_listings
      ADD CONSTRAINT chk_parking_listings_vehicle_categories
      CHECK (
        array_length(supported_vehicle_categories, 1) >= 1
        AND supported_vehicle_categories <@ ARRAY['two_wheeler', 'car', 'suv', 'commercial']::TEXT[]
      );
  END IF;
END $$;

UPDATE public.parking_listings
SET approved_at = COALESCE(approved_at, updated_at, created_at)
WHERE status = 'active'
  AND approved_at IS NULL;

-- Enforce Admin approval gates and re-approval resets when sensitive fields change
CREATE OR REPLACE FUNCTION public.enforce_listing_approval_workflow()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_caller_uid UUID;
  v_is_admin BOOLEAN;
  v_sensitive_changed BOOLEAN := FALSE;
BEGIN
  v_caller_uid := auth.uid();

  -- Service role / migrations bypass auth checks safely while keeping timestamps coherent
  IF v_caller_uid IS NULL THEN
    IF NEW.status = 'active' AND NEW.approved_at IS NULL THEN
      NEW.approved_at := NOW();
    END IF;
    RETURN NEW;
  END IF;

  v_is_admin := public.is_admin();

  IF v_is_admin THEN
    IF NEW.status = 'active' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'active') THEN
      NEW.approved_at := COALESCE(NEW.approved_at, NOW());
      NEW.approved_by := COALESCE(NEW.approved_by, v_caller_uid);
      NEW.rejected_reason := NULL;
    ELSIF NEW.status = 'rejected' THEN
      NEW.approved_at := NULL;
      NEW.approved_by := NULL;
    END IF;
    RETURN NEW;
  END IF;

  -- Non-admin path (Owner / Operator / Authorized Staff)
  IF TG_OP = 'INSERT' THEN
    IF NEW.status NOT IN ('draft', 'pending_approval') THEN
      RAISE EXCEPTION 'LISTING_APPROVAL_REQUIRED: New facilities must start in draft or pending_approval status and await admin approval.';
    END IF;
    NEW.approved_at := NULL;
    NEW.approved_by := NULL;
    NEW.rejected_reason := NULL;
    IF NEW.status = 'pending_approval' THEN
      NEW.submitted_for_approval_at := COALESCE(NEW.submitted_for_approval_at, NOW());
    END IF;
    RETURN NEW;
  END IF;

  -- Non-admin UPDATE
  IF NEW.approved_by IS DISTINCT FROM OLD.approved_by
     OR NEW.rejected_reason IS DISTINCT FROM OLD.rejected_reason THEN
    RAISE EXCEPTION 'FORBIDDEN_APPROVAL_METADATA: Only administrators may modify listing approval or rejection records.';
  END IF;

  -- Sensitive changes require admin re-review if the listing was previously active or paused
  v_sensitive_changed := (
    NEW.property_id IS DISTINCT FROM OLD.property_id
    OR NEW.title IS DISTINCT FROM OLD.title
    OR NEW.parking_category IS DISTINCT FROM OLD.parking_category
    OR NEW.covered IS DISTINCT FROM OLD.covered
    OR NEW.total_capacity IS DISTINCT FROM OLD.total_capacity
    OR NEW.valet_available IS DISTINCT FROM OLD.valet_available
    OR NEW.supported_vehicle_categories IS DISTINCT FROM OLD.supported_vehicle_categories
  );

  IF NEW.status = 'rejected' AND OLD.status IS DISTINCT FROM 'rejected' THEN
    RAISE EXCEPTION 'FORBIDDEN_APPROVAL_STATUS: Only administrators may mark a facility as rejected.';
  END IF;

  IF NEW.status = 'unavailable' AND OLD.status IS DISTINCT FROM 'unavailable' THEN
    RAISE EXCEPTION 'FORBIDDEN_APPROVAL_STATUS: Only administrators may mark a facility unavailable.';
  END IF;

  IF NEW.status = 'active' THEN
    IF OLD.status = 'paused' AND OLD.approved_at IS NOT NULL AND NOT v_sensitive_changed THEN
      -- Resuming a previously admin-approved paused facility without sensitive edits is permitted
      NEW.approved_at := OLD.approved_at;
    ELSIF OLD.status = 'active' AND NOT v_sensitive_changed THEN
      -- Non-sensitive operational update (e.g. description or booking_conditions) keeps active state
      NEW.approved_at := OLD.approved_at;
    ELSIF OLD.status = 'active' AND v_sensitive_changed THEN
      -- Sensitive change on an active listing drops back to pending_approval
      NEW.status := 'pending_approval';
      NEW.approved_at := NULL;
      NEW.approved_by := NULL;
      NEW.submitted_for_approval_at := NOW();
    ELSE
      RAISE EXCEPTION 'LISTING_APPROVAL_REQUIRED: Unapproved, draft, or rejected facilities cannot self-activate to active without admin approval.';
    END IF;
  ELSIF NEW.status = 'paused' AND v_sensitive_changed AND OLD.approved_at IS NOT NULL THEN
    NEW.status := 'pending_approval';
    NEW.approved_at := NULL;
    NEW.approved_by := NULL;
    NEW.submitted_for_approval_at := NOW();
  ELSIF NEW.status = 'pending_approval' AND OLD.status IS DISTINCT FROM 'pending_approval' THEN
    NEW.submitted_for_approval_at := NOW();
    NEW.rejected_reason := NULL;
    NEW.approved_at := NULL;
    NEW.approved_by := NULL;
  ELSIF NEW.status = 'draft' AND OLD.status IN ('active', 'paused') THEN
    NEW.approved_at := NULL;
    NEW.approved_by := NULL;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_parking_listings_approval_workflow ON public.parking_listings;
CREATE TRIGGER trg_parking_listings_approval_workflow
  BEFORE INSERT OR UPDATE ON public.parking_listings
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_listing_approval_workflow();

-- Reset live listing approvals if an owner/partner changes core property address or map pin coordinates
CREATE OR REPLACE FUNCTION public.reset_listing_approval_on_property_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF auth.uid() IS NULL OR public.is_admin() THEN
    RETURN NEW;
  END IF;

  IF (
    NEW.city IS DISTINCT FROM OLD.city
    OR NEW.locality IS DISTINCT FROM OLD.locality
    OR NEW.street_address IS DISTINCT FROM OLD.street_address
    OR NEW.pincode IS DISTINCT FROM OLD.pincode
    OR NEW.latitude IS DISTINCT FROM OLD.latitude
    OR NEW.longitude IS DISTINCT FROM OLD.longitude
    OR (OLD.location_confirmed = TRUE AND NEW.location_confirmed = FALSE)
  ) THEN
    UPDATE public.parking_listings
    SET
      status = 'pending_approval',
      approved_at = NULL,
      approved_by = NULL,
      submitted_for_approval_at = NOW()
    WHERE property_id = NEW.id
      AND status IN ('active', 'paused');
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_parking_properties_reapproval_reset ON public.parking_properties;
CREATE TRIGGER trg_parking_properties_reapproval_reset
  AFTER UPDATE ON public.parking_properties
  FOR EACH ROW
  EXECUTE FUNCTION public.reset_listing_approval_on_property_change();

-- -----------------------------------------------------------------------------
-- 2. Pricing Rule Enhancements & Atomic Pricing Update RPC
-- -----------------------------------------------------------------------------
ALTER TABLE public.parking_pricing
  DROP CONSTRAINT IF EXISTS parking_pricing_pricing_unit_check;

ALTER TABLE public.parking_pricing
  ADD CONSTRAINT parking_pricing_pricing_unit_check
  CHECK (pricing_unit IN ('hourly', 'daily', 'overnight', 'weekly', 'monthly'));

ALTER TABLE public.parking_pricing
  ADD COLUMN IF NOT EXISTS effective_from TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS effective_until TIMESTAMPTZ;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_parking_pricing_effective_window'
  ) THEN
    ALTER TABLE public.parking_pricing
      ADD CONSTRAINT chk_parking_pricing_effective_window
      CHECK (effective_until IS NULL OR effective_until > effective_from);
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 3. Availability & Blocked Dates Booking-Conflict Guards
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.validate_parking_availability_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_total_capacity INTEGER;
  v_conflict_count INTEGER := 0;
  v_peak_on_dow INTEGER := 0;
  v_window RECORD;
BEGIN
  SELECT total_capacity
  INTO v_total_capacity
  FROM public.parking_listings
  WHERE id = NEW.listing_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'LISTING_NOT_FOUND: Target parking listing does not exist.';
  END IF;

  IF NEW.available_capacity < 0 THEN
    RAISE EXCEPTION 'INVALID_CAPACITY: Available capacity cannot be negative.';
  END IF;

  IF NEW.available_capacity > v_total_capacity THEN
    RAISE EXCEPTION 'CAPACITY_EXCEEDS_LISTING_TOTAL: Daily available capacity (%) cannot exceed listing total capacity (%).', NEW.available_capacity, v_total_capacity;
  END IF;

  IF NEW.closing_time <= NEW.opening_time THEN
    RAISE EXCEPTION 'INVALID_OPERATING_HOURS: Closing time must be after opening time.';
  END IF;

  -- Check upcoming active/confirmed/unexpired-pending bookings intersecting this day_of_week
  SELECT COUNT(*)
  INTO v_conflict_count
  FROM public.bookings b
  WHERE b.listing_id = NEW.listing_id
    AND b.end_datetime > NOW()
    AND (
      b.booking_status IN ('confirmed', 'active')
      OR (
        b.booking_status IN ('pending', 'awaiting_payment')
        AND (b.expires_at IS NULL OR b.expires_at > NOW())
      )
    )
    AND EXISTS (
      SELECT 1
      FROM generate_series(
        DATE_TRUNC('day', GREATEST(b.start_datetime, NOW())),
        DATE_TRUNC('day', b.end_datetime - INTERVAL '1 second'),
        INTERVAL '1 day'
      ) AS d(day_ts)
      WHERE EXTRACT(DOW FROM d.day_ts)::SMALLINT = NEW.day_of_week
    );

  IF NEW.is_available = FALSE AND v_conflict_count > 0 THEN
    RAISE EXCEPTION 'AVAILABILITY_CONFLICT_WITH_BOOKINGS: Cannot disable availability on a weekday that has % active or confirmed upcoming booking(s).', v_conflict_count;
  END IF;

  IF v_conflict_count > 0 THEN
    FOR v_window IN
      SELECT b.start_datetime, b.end_datetime
      FROM public.bookings b
      WHERE b.listing_id = NEW.listing_id
        AND b.end_datetime > NOW()
        AND (
          b.booking_status IN ('confirmed', 'active')
          OR (
            b.booking_status IN ('pending', 'awaiting_payment')
            AND (b.expires_at IS NULL OR b.expires_at > NOW())
          )
        )
        AND EXISTS (
          SELECT 1
          FROM generate_series(
            DATE_TRUNC('day', GREATEST(b.start_datetime, NOW())),
            DATE_TRUNC('day', b.end_datetime - INTERVAL '1 second'),
            INTERVAL '1 day'
          ) AS d(day_ts)
          WHERE EXTRACT(DOW FROM d.day_ts)::SMALLINT = NEW.day_of_week
        )
    LOOP
      v_peak_on_dow := GREATEST(
        v_peak_on_dow,
        public.get_peak_simultaneous_occupancy(
          NEW.listing_id,
          v_window.start_datetime,
          v_window.end_datetime,
          NULL
        )
      );
    END LOOP;

    IF NEW.available_capacity < v_peak_on_dow THEN
      RAISE EXCEPTION 'AVAILABILITY_CONFLICT_WITH_BOOKINGS: Cannot reduce available capacity to % because % bay(s) are already booked on this weekday.', NEW.available_capacity, v_peak_on_dow;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_parking_availability ON public.parking_availability;
CREATE TRIGGER trg_validate_parking_availability
  BEFORE INSERT OR UPDATE ON public.parking_availability
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_parking_availability_mutation();

CREATE OR REPLACE FUNCTION public.validate_parking_blocked_date_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_overlap_count INTEGER := 0;
BEGIN
  IF NEW.end_datetime <= NEW.start_datetime THEN
    RAISE EXCEPTION 'INVALID_TIME_RANGE: Blocked period end_datetime must be after start_datetime.';
  END IF;

  SELECT COUNT(*)
  INTO v_overlap_count
  FROM public.bookings b
  WHERE b.listing_id = NEW.listing_id
    AND b.start_datetime < NEW.end_datetime
    AND b.end_datetime > NEW.start_datetime
    AND (
      b.booking_status IN ('confirmed', 'active')
      OR (
        b.booking_status IN ('pending', 'awaiting_payment')
        AND (b.expires_at IS NULL OR b.expires_at > NOW())
      )
    );

  IF v_overlap_count > 0 THEN
    RAISE EXCEPTION 'BLOCKED_DATE_CONFLICT_WITH_BOOKINGS: Cannot block date range overlapping % active or confirmed booking(s).', v_overlap_count;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_parking_blocked_dates ON public.parking_blocked_dates;
CREATE TRIGGER trg_validate_parking_blocked_dates
  BEFORE INSERT OR UPDATE ON public.parking_blocked_dates
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_parking_blocked_date_mutation();

-- -----------------------------------------------------------------------------
-- 4. Operator Staff Management & Granular Facility-Level Permissions
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.operator_staff_memberships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_profile_id UUID NOT NULL REFERENCES public.business_profiles(id) ON DELETE CASCADE,
  owner_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  staff_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  invited_email TEXT NOT NULL,
  staff_name TEXT NOT NULL DEFAULT '',
  role_label TEXT NOT NULL DEFAULT 'Facility Staff',
  status TEXT NOT NULL DEFAULT 'invited'
    CHECK (status IN ('invited', 'active', 'suspended', 'revoked')),
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  accepted_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_operator_staff_email_nonempty CHECK (LENGTH(TRIM(invited_email)) > 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_operator_staff_org_email_unique
  ON public.operator_staff_memberships (business_profile_id, LOWER(TRIM(invited_email)));

CREATE INDEX IF NOT EXISTS idx_operator_staff_user_status
  ON public.operator_staff_memberships (staff_user_id, status)
  WHERE staff_user_id IS NOT NULL;

DROP TRIGGER IF EXISTS trg_operator_staff_memberships_updated_at ON public.operator_staff_memberships;
CREATE TRIGGER trg_operator_staff_memberships_updated_at
  BEFORE UPDATE ON public.operator_staff_memberships
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.operator_staff_facility_permissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  membership_id UUID NOT NULL REFERENCES public.operator_staff_memberships(id) ON DELETE CASCADE,
  listing_id UUID NOT NULL REFERENCES public.parking_listings(id) ON DELETE CASCADE,
  permissions TEXT[] NOT NULL DEFAULT ARRAY['view_facility']::TEXT[],
  granted_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_staff_membership_listing UNIQUE (membership_id, listing_id),
  CONSTRAINT chk_staff_facility_permissions_valid CHECK (
    array_length(permissions, 1) >= 1
    AND permissions <@ ARRAY[
      'view_facility',
      'edit_facility',
      'view_bookings',
      'manage_bookings',
      'view_pricing',
      'edit_pricing',
      'manage_availability',
      'view_complaints',
      'respond_complaints',
      'view_performance'
    ]::TEXT[]
  )
);

CREATE INDEX IF NOT EXISTS idx_staff_facility_perms_listing
  ON public.operator_staff_facility_permissions (listing_id, membership_id);

DROP TRIGGER IF EXISTS trg_operator_staff_facility_perms_updated_at ON public.operator_staff_facility_permissions;
CREATE TRIGGER trg_operator_staff_facility_perms_updated_at
  BEFORE UPDATE ON public.operator_staff_facility_permissions
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- Guarantee staff memberships & facility assignments stay strictly inside one Operator organization
CREATE OR REPLACE FUNCTION public.enforce_staff_membership_org_integrity()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_bp_owner UUID;
BEGIN
  SELECT owner_user_id INTO v_bp_owner
  FROM public.business_profiles
  WHERE id = NEW.business_profile_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'BUSINESS_PROFILE_NOT_FOUND: Target operator organization does not exist.';
  END IF;

  NEW.owner_user_id := v_bp_owner;
  NEW.invited_email := LOWER(TRIM(NEW.invited_email));

  IF NEW.status = 'revoked' AND NEW.revoked_at IS NULL THEN
    NEW.revoked_at := NOW();
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_staff_membership_org ON public.operator_staff_memberships;
CREATE TRIGGER trg_enforce_staff_membership_org
  BEFORE INSERT OR UPDATE ON public.operator_staff_memberships
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_staff_membership_org_integrity();

CREATE OR REPLACE FUNCTION public.enforce_staff_facility_org_match()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_membership_bp UUID;
  v_listing_bp UUID;
BEGIN
  SELECT osm.business_profile_id
  INTO v_membership_bp
  FROM public.operator_staff_memberships osm
  WHERE osm.id = NEW.membership_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'MEMBERSHIP_NOT_FOUND: Staff membership record does not exist.';
  END IF;

  SELECT pp.business_profile_id
  INTO v_listing_bp
  FROM public.parking_listings pl
  JOIN public.parking_properties pp ON pp.id = pl.property_id
  WHERE pl.id = NEW.listing_id;

  IF NOT FOUND OR v_listing_bp IS NULL OR v_listing_bp IS DISTINCT FROM v_membership_bp THEN
    RAISE EXCEPTION 'CROSS_OPERATOR_ASSIGNMENT_FORBIDDEN: Staff may only be assigned to facilities belonging to the same operator business profile.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_staff_facility_org ON public.operator_staff_facility_permissions;
CREATE TRIGGER trg_enforce_staff_facility_org
  BEFORE INSERT OR UPDATE ON public.operator_staff_facility_permissions
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_staff_facility_org_match();

-- Least-privilege facility permission evaluator
CREATE OR REPLACE FUNCTION public.has_facility_permission(
  target_listing_id UUID,
  required_permission TEXT DEFAULT 'view_facility'
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT
    public.owns_listing(target_listing_id)
    OR public.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.operator_staff_facility_permissions osfp
      JOIN public.operator_staff_memberships osm ON osm.id = osfp.membership_id
      JOIN public.parking_listings pl ON pl.id = osfp.listing_id
      JOIN public.parking_properties pp ON pp.id = pl.property_id
      WHERE osfp.listing_id = target_listing_id
        AND osm.staff_user_id = auth.uid()
        AND osm.status = 'active'
        AND pp.business_profile_id = osm.business_profile_id
        AND required_permission = ANY(osfp.permissions)
    );
$$;

REVOKE ALL ON FUNCTION public.has_facility_permission(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.has_facility_permission(UUID, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.has_any_facility_permission(target_listing_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT
    public.owns_listing(target_listing_id)
    OR public.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.operator_staff_facility_permissions osfp
      JOIN public.operator_staff_memberships osm ON osm.id = osfp.membership_id
      JOIN public.parking_listings pl ON pl.id = osfp.listing_id
      JOIN public.parking_properties pp ON pp.id = pl.property_id
      WHERE osfp.listing_id = target_listing_id
        AND osm.staff_user_id = auth.uid()
        AND osm.status = 'active'
        AND pp.business_profile_id = osm.business_profile_id
    );
$$;

REVOKE ALL ON FUNCTION public.has_any_facility_permission(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.has_any_facility_permission(UUID) TO authenticated;

-- RLS for operator_staff_memberships & operator_staff_facility_permissions
ALTER TABLE public.operator_staff_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.operator_staff_facility_permissions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "operator_staff_memberships_select_authorized" ON public.operator_staff_memberships;
CREATE POLICY "operator_staff_memberships_select_authorized"
  ON public.operator_staff_memberships FOR SELECT
  TO authenticated
  USING (
    owner_user_id = auth.uid()
    OR staff_user_id = auth.uid()
    OR LOWER(invited_email) = LOWER(COALESCE(auth.jwt() ->> 'email', ''))
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "operator_staff_memberships_insert_owner_or_admin" ON public.operator_staff_memberships;
CREATE POLICY "operator_staff_memberships_insert_owner_or_admin"
  ON public.operator_staff_memberships FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.business_profiles bp
      WHERE bp.id = business_profile_id
        AND bp.owner_user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "operator_staff_memberships_update_owner_or_admin" ON public.operator_staff_memberships;
CREATE POLICY "operator_staff_memberships_update_owner_or_admin"
  ON public.operator_staff_memberships FOR UPDATE
  TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.business_profiles bp
      WHERE bp.id = business_profile_id
        AND bp.owner_user_id = auth.uid()
    )
  )
  WITH CHECK (
    public.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.business_profiles bp
      WHERE bp.id = business_profile_id
        AND bp.owner_user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "operator_staff_memberships_delete_owner_or_admin" ON public.operator_staff_memberships;
CREATE POLICY "operator_staff_memberships_delete_owner_or_admin"
  ON public.operator_staff_memberships FOR DELETE
  TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.business_profiles bp
      WHERE bp.id = business_profile_id
        AND bp.owner_user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "operator_staff_perms_select_authorized" ON public.operator_staff_facility_permissions;
CREATE POLICY "operator_staff_perms_select_authorized"
  ON public.operator_staff_facility_permissions FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.operator_staff_memberships osm
      WHERE osm.id = membership_id
        AND (osm.owner_user_id = auth.uid() OR osm.staff_user_id = auth.uid())
    )
  );

DROP POLICY IF EXISTS "operator_staff_perms_manage_owner_or_admin" ON public.operator_staff_facility_permissions;
CREATE POLICY "operator_staff_perms_manage_owner_or_admin"
  ON public.operator_staff_facility_permissions FOR ALL
  TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.operator_staff_memberships osm
      JOIN public.business_profiles bp ON bp.id = osm.business_profile_id
      WHERE osm.id = membership_id
        AND bp.owner_user_id = auth.uid()
    )
  )
  WITH CHECK (
    public.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.operator_staff_memberships osm
      JOIN public.business_profiles bp ON bp.id = osm.business_profile_id
      WHERE osm.id = membership_id
        AND bp.owner_user_id = auth.uid()
    )
  );

-- Extend select/update RLS on facility resources for active authorized staff (least privilege)
DROP POLICY IF EXISTS "parking_properties_select_owner_or_admin" ON public.parking_properties;
CREATE POLICY "parking_properties_select_owner_or_admin"
  ON public.parking_properties FOR SELECT
  TO authenticated
  USING (
    public.owns_property(id)
    OR public.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.parking_listings pl
      WHERE pl.property_id = id
        AND public.has_any_facility_permission(pl.id)
    )
  );

DROP POLICY IF EXISTS "parking_listings_select_active_or_owner" ON public.parking_listings;
CREATE POLICY "parking_listings_select_active_or_owner"
  ON public.parking_listings FOR SELECT
  TO anon, authenticated
  USING (
    status = 'active'
    OR (
      auth.role() = 'authenticated'
      AND (public.owns_listing(id) OR public.has_any_facility_permission(id) OR public.is_admin())
    )
  );

DROP POLICY IF EXISTS "parking_listings_update_owner_or_admin" ON public.parking_listings;
CREATE POLICY "parking_listings_update_owner_or_admin"
  ON public.parking_listings FOR UPDATE
  TO authenticated
  USING (
    public.owns_listing(id)
    OR public.has_facility_permission(id, 'edit_facility')
    OR public.is_admin()
  )
  WITH CHECK (
    public.owns_listing(id)
    OR public.has_facility_permission(id, 'edit_facility')
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "parking_facilities_manage_owner_or_admin" ON public.parking_facilities;
CREATE POLICY "parking_facilities_manage_owner_or_admin"
  ON public.parking_facilities FOR ALL
  TO authenticated
  USING (
    public.owns_listing(listing_id)
    OR public.has_facility_permission(listing_id, 'edit_facility')
    OR public.is_admin()
  )
  WITH CHECK (
    public.owns_listing(listing_id)
    OR public.has_facility_permission(listing_id, 'edit_facility')
    OR public.is_admin()
  );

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
    OR (
      auth.role() = 'authenticated'
      AND (
        public.owns_listing(listing_id)
        OR public.has_facility_permission(listing_id, 'view_pricing')
        OR public.has_facility_permission(listing_id, 'edit_pricing')
        OR public.is_admin()
      )
    )
  );

DROP POLICY IF EXISTS "parking_pricing_manage_owner_or_admin" ON public.parking_pricing;
CREATE POLICY "parking_pricing_manage_owner_or_admin"
  ON public.parking_pricing FOR ALL
  TO authenticated
  USING (
    public.owns_listing(listing_id)
    OR public.has_facility_permission(listing_id, 'edit_pricing')
    OR public.is_admin()
  )
  WITH CHECK (
    public.owns_listing(listing_id)
    OR public.has_facility_permission(listing_id, 'edit_pricing')
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "parking_availability_select_active_or_owner" ON public.parking_availability;
CREATE POLICY "parking_availability_select_active_or_owner"
  ON public.parking_availability FOR SELECT
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.parking_listings pl
      WHERE pl.id = listing_id AND pl.status = 'active'
    )
    OR (
      auth.role() = 'authenticated'
      AND (
        public.owns_listing(listing_id)
        OR public.has_any_facility_permission(listing_id)
        OR public.is_admin()
      )
    )
  );

DROP POLICY IF EXISTS "parking_availability_manage_owner_or_admin" ON public.parking_availability;
CREATE POLICY "parking_availability_manage_owner_or_admin"
  ON public.parking_availability FOR ALL
  TO authenticated
  USING (
    public.owns_listing(listing_id)
    OR public.has_facility_permission(listing_id, 'manage_availability')
    OR public.is_admin()
  )
  WITH CHECK (
    public.owns_listing(listing_id)
    OR public.has_facility_permission(listing_id, 'manage_availability')
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "parking_blocked_dates_select_owner_or_admin" ON public.parking_blocked_dates;
CREATE POLICY "parking_blocked_dates_select_owner_or_admin"
  ON public.parking_blocked_dates FOR SELECT
  TO authenticated
  USING (
    public.owns_listing(listing_id)
    OR public.has_any_facility_permission(listing_id)
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "parking_blocked_dates_manage_owner_or_admin" ON public.parking_blocked_dates;
CREATE POLICY "parking_blocked_dates_manage_owner_or_admin"
  ON public.parking_blocked_dates FOR ALL
  TO authenticated
  USING (
    public.owns_listing(listing_id)
    OR public.has_facility_permission(listing_id, 'manage_availability')
    OR public.is_admin()
  )
  WITH CHECK (
    public.owns_listing(listing_id)
    OR public.has_facility_permission(listing_id, 'manage_availability')
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "bookings_select_driver_owner_or_admin" ON public.bookings;
CREATE POLICY "bookings_select_driver_owner_or_admin"
  ON public.bookings FOR SELECT
  TO authenticated
  USING (
    driver_user_id = auth.uid()
    OR public.owns_listing(listing_id)
    OR public.has_facility_permission(listing_id, 'view_bookings')
    OR public.has_facility_permission(listing_id, 'manage_bookings')
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "booking_breakdowns_select_authorized" ON public.booking_financial_breakdowns;
CREATE POLICY "booking_breakdowns_select_authorized"
  ON public.booking_financial_breakdowns FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.bookings b
      WHERE b.id = booking_id
        AND (
          b.driver_user_id = auth.uid()
          OR public.owns_listing(b.listing_id)
          OR public.has_facility_permission(b.listing_id, 'view_performance')
        )
    )
    OR public.is_admin()
  );

-- Atomic Pricing Rate Swap RPC (preserves historical inactive pricing records; never touches existing bookings)
CREATE OR REPLACE FUNCTION public.upsert_listing_pricing_rate(
  p_listing_id UUID,
  p_vehicle_category TEXT,
  p_pricing_unit TEXT,
  p_amount NUMERIC,
  p_currency CHAR(3) DEFAULT 'INR',
  p_minimum_duration INTEGER DEFAULT 1,
  p_maximum_duration INTEGER DEFAULT NULL,
  p_effective_from TIMESTAMPTZ DEFAULT NOW(),
  p_effective_until TIMESTAMPTZ DEFAULT NULL
)
RETURNS public.parking_pricing
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_caller_uid UUID;
  v_inserted public.parking_pricing;
BEGIN
  v_caller_uid := auth.uid();
  IF v_caller_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Sign in is required.';
  END IF;

  IF NOT (
    public.owns_listing(p_listing_id)
    OR public.has_facility_permission(p_listing_id, 'edit_pricing')
    OR public.is_admin()
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN: Not authorized to manage pricing for this facility.';
  END IF;

  IF p_amount IS NULL OR p_amount < 0 THEN
    RAISE EXCEPTION 'INVALID_AMOUNT: Rate amount cannot be negative.';
  END IF;

  IF p_minimum_duration IS NULL OR p_minimum_duration < 1 THEN
    RAISE EXCEPTION 'INVALID_DURATION: minimum_duration must be at least 1.';
  END IF;

  IF p_maximum_duration IS NOT NULL AND p_maximum_duration < p_minimum_duration THEN
    RAISE EXCEPTION 'INVALID_DURATION: maximum_duration cannot be less than minimum_duration.';
  END IF;

  IF p_effective_until IS NOT NULL AND p_effective_until <= COALESCE(p_effective_from, NOW()) THEN
    RAISE EXCEPTION 'INVALID_EFFECTIVE_WINDOW: effective_until must be after effective_from.';
  END IF;

  -- Archive previous active pricing row rather than mutating bookings
  UPDATE public.parking_pricing
  SET is_active = FALSE
  WHERE listing_id = p_listing_id
    AND vehicle_category = p_vehicle_category
    AND pricing_unit = p_pricing_unit
    AND is_active = TRUE;

  INSERT INTO public.parking_pricing (
    listing_id,
    vehicle_category,
    pricing_unit,
    amount,
    currency,
    minimum_duration,
    maximum_duration,
    effective_from,
    effective_until,
    is_active
  )
  VALUES (
    p_listing_id,
    p_vehicle_category,
    p_pricing_unit,
    ROUND(p_amount, 2),
    UPPER(COALESCE(p_currency, 'INR')),
    p_minimum_duration,
    p_maximum_duration,
    COALESCE(p_effective_from, NOW()),
    p_effective_until,
    TRUE
  )
  RETURNING * INTO v_inserted;

  RETURN v_inserted;
END;
$$;

REVOKE ALL ON FUNCTION public.upsert_listing_pricing_rate(UUID, TEXT, TEXT, NUMERIC, CHAR, INTEGER, INTEGER, TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.upsert_listing_pricing_rate(UUID, TEXT, TEXT, NUMERIC, CHAR, INTEGER, INTEGER, TIMESTAMPTZ, TIMESTAMPTZ) TO authenticated;

-- Safe Staff Invitation Acceptance RPC (invited user claims their own email-matched invite only)
CREATE OR REPLACE FUNCTION public.accept_staff_invitation(p_membership_id UUID)
RETURNS public.operator_staff_memberships
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_caller_uid UUID;
  v_caller_email TEXT;
  v_row public.operator_staff_memberships;
BEGIN
  v_caller_uid := auth.uid();
  IF v_caller_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Sign in is required.';
  END IF;

  v_caller_email := LOWER(TRIM(COALESCE(auth.jwt() ->> 'email', '')));

  SELECT * INTO v_row
  FROM public.operator_staff_memberships
  WHERE id = p_membership_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Staff invitation does not exist.';
  END IF;

  IF v_row.status <> 'invited' THEN
    RAISE EXCEPTION 'INVALID_INVITE_STATE: Staff invitation is no longer pending.';
  END IF;

  IF v_caller_email = '' OR LOWER(TRIM(v_row.invited_email)) <> v_caller_email THEN
    RAISE EXCEPTION 'FORBIDDEN_EMAIL_MISMATCH: Signed-in email does not match staff invitation email.';
  END IF;

  UPDATE public.operator_staff_memberships
  SET
    staff_user_id = v_caller_uid,
    status = 'active',
    accepted_at = NOW()
  WHERE id = p_membership_id
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.accept_staff_invitation(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.accept_staff_invitation(UUID) TO authenticated;

-- -----------------------------------------------------------------------------
-- 5. Complaints & Disputes Tables + Immutable Response Log + Non-Admin Resolution Lock
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.facility_complaints (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  complaint_reference TEXT NOT NULL UNIQUE,
  listing_id UUID NOT NULL REFERENCES public.parking_listings(id) ON DELETE CASCADE,
  booking_id UUID REFERENCES public.bookings(id) ON DELETE SET NULL,
  submitted_by_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  submitted_by_role TEXT NOT NULL DEFAULT 'driver'
    CHECK (submitted_by_role IN ('driver', 'owner', 'operator', 'gatekeeper', 'admin')),
  category TEXT NOT NULL
    CHECK (category IN ('access_issue', 'billing_dispute', 'facility_condition', 'damage_claim', 'overstay_dispute', 'staff_conduct', 'other')),
  subject TEXT NOT NULL CHECK (LENGTH(TRIM(subject)) > 0),
  description TEXT NOT NULL CHECK (LENGTH(TRIM(description)) > 0),
  evidence_paths TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  status TEXT NOT NULL DEFAULT 'submitted'
    CHECK (status IN ('submitted', 'under_review', 'response_submitted', 'escalated', 'resolved', 'rejected', 'closed')),
  resolution_notes TEXT,
  resolved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_facility_complaints_listing_status
  ON public.facility_complaints (listing_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_facility_complaints_booking
  ON public.facility_complaints (booking_id)
  WHERE booking_id IS NOT NULL;

DROP TRIGGER IF EXISTS trg_facility_complaints_updated_at ON public.facility_complaints;
CREATE TRIGGER trg_facility_complaints_updated_at
  BEFORE UPDATE ON public.facility_complaints
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.facility_complaint_responses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  complaint_id UUID NOT NULL REFERENCES public.facility_complaints(id) ON DELETE CASCADE,
  responder_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  responder_role TEXT NOT NULL
    CHECK (responder_role IN ('driver', 'owner', 'operator', 'staff', 'admin')),
  message TEXT NOT NULL CHECK (LENGTH(TRIM(message)) > 0),
  attachment_paths TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_facility_complaint_responses_complaint
  ON public.facility_complaint_responses (complaint_id, created_at ASC);

-- Prevent Owners, Operators, or Staff from resolving/closing/deleting complaints or editing admin resolution notes
CREATE OR REPLACE FUNCTION public.enforce_complaint_governance()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF auth.uid() IS NULL OR public.is_admin() THEN
    IF NEW.status IN ('resolved', 'rejected', 'closed') AND NEW.resolved_at IS NULL THEN
      NEW.resolved_at := NOW();
      NEW.resolved_by := COALESCE(NEW.resolved_by, auth.uid());
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'submitted'
       OR NEW.resolved_by IS NOT NULL
       OR NEW.resolved_at IS NOT NULL
       OR NEW.resolution_notes IS NOT NULL THEN
      RAISE EXCEPTION 'FORBIDDEN_COMPLAINT_STATE: New complaints must start in submitted status without admin resolution fields.';
    END IF;
    RETURN NEW;
  END IF;

  -- Non-admin UPDATE
  IF NEW.listing_id IS DISTINCT FROM OLD.listing_id
     OR NEW.booking_id IS DISTINCT FROM OLD.booking_id
     OR NEW.submitted_by_user_id IS DISTINCT FROM OLD.submitted_by_user_id
     OR NEW.resolved_by IS DISTINCT FROM OLD.resolved_by
     OR NEW.resolved_at IS DISTINCT FROM OLD.resolved_at
     OR NEW.resolution_notes IS DISTINCT FROM OLD.resolution_notes THEN
    RAISE EXCEPTION 'FORBIDDEN_COMPLAINT_FIELD: Owners and staff cannot alter complaint ownership or official admin resolution fields.';
  END IF;

  IF OLD.status IN ('resolved', 'rejected', 'closed') THEN
    RAISE EXCEPTION 'COMPLAINT_LOCKED: Closed or resolved complaints cannot be reopened or altered by non-admin users.';
  END IF;

  IF NEW.status NOT IN ('response_submitted', 'escalated') THEN
    RAISE EXCEPTION 'FORBIDDEN_ADMIN_RESOLUTION_ONLY: Only platform administrators may mark a complaint as under_review, resolved, rejected, or closed.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_complaint_governance ON public.facility_complaints;
CREATE TRIGGER trg_enforce_complaint_governance
  BEFORE INSERT OR UPDATE ON public.facility_complaints
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_complaint_governance();

ALTER TABLE public.facility_complaints ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facility_complaint_responses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "facility_complaints_select_authorized" ON public.facility_complaints;
CREATE POLICY "facility_complaints_select_authorized"
  ON public.facility_complaints FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR submitted_by_user_id = auth.uid()
    OR public.owns_listing(listing_id)
    OR public.has_facility_permission(listing_id, 'view_complaints')
    OR public.has_facility_permission(listing_id, 'respond_complaints')
  );

DROP POLICY IF EXISTS "facility_complaints_insert_authorized" ON public.facility_complaints;
CREATE POLICY "facility_complaints_insert_authorized"
  ON public.facility_complaints FOR INSERT
  TO authenticated
  WITH CHECK (
    submitted_by_user_id = auth.uid()
    AND status = 'submitted'
    AND (
      public.is_admin()
      OR public.owns_listing(listing_id)
      OR public.has_facility_permission(listing_id, 'respond_complaints')
      OR (
        booking_id IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM public.bookings b
          WHERE b.id = booking_id
            AND b.driver_user_id = auth.uid()
            AND b.listing_id = listing_id
        )
      )
    )
  );

DROP POLICY IF EXISTS "facility_complaints_update_authorized" ON public.facility_complaints;
CREATE POLICY "facility_complaints_update_authorized"
  ON public.facility_complaints FOR UPDATE
  TO authenticated
  USING (
    public.is_admin()
    OR public.owns_listing(listing_id)
    OR public.has_facility_permission(listing_id, 'respond_complaints')
  )
  WITH CHECK (
    public.is_admin()
    OR (
      status IN ('response_submitted', 'escalated')
      AND (
        public.owns_listing(listing_id)
        OR public.has_facility_permission(listing_id, 'respond_complaints')
      )
    )
  );

DROP POLICY IF EXISTS "facility_complaints_delete_admin_only" ON public.facility_complaints;
CREATE POLICY "facility_complaints_delete_admin_only"
  ON public.facility_complaints FOR DELETE
  TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "facility_complaint_responses_select_authorized" ON public.facility_complaint_responses;
CREATE POLICY "facility_complaint_responses_select_authorized"
  ON public.facility_complaint_responses FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.facility_complaints fc
      WHERE fc.id = complaint_id
        AND (
          fc.submitted_by_user_id = auth.uid()
          OR public.owns_listing(fc.listing_id)
          OR public.has_facility_permission(fc.listing_id, 'view_complaints')
          OR public.has_facility_permission(fc.listing_id, 'respond_complaints')
        )
    )
  );

DROP POLICY IF EXISTS "facility_complaint_responses_insert_authorized" ON public.facility_complaint_responses;
CREATE POLICY "facility_complaint_responses_insert_authorized"
  ON public.facility_complaint_responses FOR INSERT
  TO authenticated
  WITH CHECK (
    responder_user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.facility_complaints fc
      WHERE fc.id = complaint_id
        AND fc.status NOT IN ('resolved', 'rejected', 'closed')
        AND (
          public.is_admin()
          OR fc.submitted_by_user_id = auth.uid()
          OR public.owns_listing(fc.listing_id)
          OR public.has_facility_permission(fc.listing_id, 'respond_complaints')
        )
    )
  );

-- Private storage bucket for complaint evidence attachments
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'complaint-evidence',
  'complaint-evidence',
  false,
  10485760,
  ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "complaint_evidence_bucket_select" ON storage.objects;
CREATE POLICY "complaint_evidence_bucket_select"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'complaint-evidence'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR public.is_admin()
      OR EXISTS (
        SELECT 1
        FROM public.facility_complaints fc
        WHERE fc.listing_id::text = (storage.foldername(name))[2]
          AND (
            public.owns_listing(fc.listing_id)
            OR public.has_facility_permission(fc.listing_id, 'view_complaints')
            OR public.has_facility_permission(fc.listing_id, 'respond_complaints')
          )
      )
    )
  );

DROP POLICY IF EXISTS "complaint_evidence_bucket_insert" ON storage.objects;
CREATE POLICY "complaint_evidence_bucket_insert"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'complaint-evidence'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND EXISTS (
      SELECT 1
      FROM public.parking_listings pl
      WHERE pl.id::text = (storage.foldername(name))[2]
        AND (
          public.owns_listing(pl.id)
          OR public.has_facility_permission(pl.id, 'respond_complaints')
          OR EXISTS (
            SELECT 1 FROM public.bookings b
            WHERE b.listing_id = pl.id AND b.driver_user_id = auth.uid()
          )
        )
    )
  );

-- Extend parking_spaces & parking_images RLS for authorized edit_facility staff
DROP POLICY IF EXISTS "parking_spaces_select_active_or_owner" ON public.parking_spaces;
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
    OR (
      auth.role() = 'authenticated'
      AND (
        public.owns_listing(listing_id)
        OR public.has_any_facility_permission(listing_id)
        OR public.is_admin()
      )
    )
  );

DROP POLICY IF EXISTS "parking_spaces_insert_owner_or_admin" ON public.parking_spaces;
CREATE POLICY "parking_spaces_insert_owner_or_admin"
  ON public.parking_spaces FOR INSERT
  TO authenticated
  WITH CHECK (
    public.owns_listing(listing_id)
    OR public.has_facility_permission(listing_id, 'edit_facility')
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "parking_spaces_update_owner_or_admin" ON public.parking_spaces;
CREATE POLICY "parking_spaces_update_owner_or_admin"
  ON public.parking_spaces FOR UPDATE
  TO authenticated
  USING (
    public.owns_listing(listing_id)
    OR public.has_facility_permission(listing_id, 'edit_facility')
    OR public.is_admin()
  )
  WITH CHECK (
    public.owns_listing(listing_id)
    OR public.has_facility_permission(listing_id, 'edit_facility')
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "parking_spaces_delete_owner_or_admin" ON public.parking_spaces;
CREATE POLICY "parking_spaces_delete_owner_or_admin"
  ON public.parking_spaces FOR DELETE
  TO authenticated
  USING (
    public.owns_listing(listing_id)
    OR public.has_facility_permission(listing_id, 'edit_facility')
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "parking_images_select_active_or_owner" ON public.parking_images;
CREATE POLICY "parking_images_select_active_or_owner"
  ON public.parking_images FOR SELECT
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.parking_listings pl
      WHERE pl.id = listing_id AND pl.status = 'active'
    )
    OR (
      auth.role() = 'authenticated'
      AND (
        public.owns_listing(listing_id)
        OR public.has_any_facility_permission(listing_id)
        OR public.is_admin()
      )
    )
  );

DROP POLICY IF EXISTS "parking_images_manage_owner_or_admin" ON public.parking_images;
CREATE POLICY "parking_images_manage_owner_or_admin"
  ON public.parking_images FOR ALL
  TO authenticated
  USING (
    public.owns_listing(listing_id)
    OR public.has_facility_permission(listing_id, 'edit_facility')
    OR public.is_admin()
  )
  WITH CHECK (
    public.owns_listing(listing_id)
    OR public.has_facility_permission(listing_id, 'edit_facility')
    OR public.is_admin()
  );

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
        AND (
          public.owns_listing(pl.id)
          OR public.has_facility_permission(pl.id, 'edit_facility')
          OR public.is_admin()
        )
    )
  );

