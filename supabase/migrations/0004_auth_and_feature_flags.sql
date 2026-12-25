-- =============================================================================
-- SPOTZA — Structure 07: Supabase Auth Synchronization, Role Hardening &
-- Admin-Controlled Feature Availability Architecture
-- Run AFTER 0003_storage_buckets_and_policies.sql.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Automatic Profile & Baseline 'driver' Role Provisioning on Supabase Sign Up
-- Never stores passwords in public.profiles.
-- Never grants 'admin' through ordinary registration.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  derived_full_name TEXT;
  derived_status TEXT;
BEGIN
  derived_full_name := COALESCE(
    NULLIF(TRIM(NEW.raw_user_meta_data ->> 'full_name'), ''),
    ''
  );

  IF NEW.email_confirmed_at IS NOT NULL OR NEW.phone_confirmed_at IS NOT NULL THEN
    derived_status := 'active';
  ELSE
    derived_status := 'pending_verification';
  END IF;

  INSERT INTO public.profiles (
    id,
    full_name,
    email,
    phone,
    account_status
  )
  VALUES (
    NEW.id,
    derived_full_name,
    NEW.email,
    NEW.phone,
    derived_status
  )
  ON CONFLICT (id) DO UPDATE
  SET
    full_name = CASE
      WHEN LENGTH(TRIM(public.profiles.full_name)) = 0 THEN EXCLUDED.full_name
      ELSE public.profiles.full_name
    END,
    email = COALESCE(EXCLUDED.email, public.profiles.email),
    phone = COALESCE(EXCLUDED.phone, public.profiles.phone),
    account_status = CASE
      WHEN public.profiles.account_status = 'suspended' THEN 'suspended'
      WHEN public.profiles.account_status = 'deactivated' THEN 'deactivated'
      WHEN EXCLUDED.account_status = 'active' THEN 'active'
      ELSE public.profiles.account_status
    END;

  -- Every new customer starts with the baseline 'driver' role.
  INSERT INTO public.user_roles (user_id, role)
  VALUES (NEW.id, 'driver')
  ON CONFLICT (user_id, role) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_auth_user();

-- Keep profile email, phone, and verification status synced with auth.users
CREATE OR REPLACE FUNCTION public.sync_auth_user_verification()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.profiles
  SET
    email = NEW.email,
    phone = NEW.phone,
    account_status = CASE
      WHEN account_status IN ('suspended', 'deactivated') THEN account_status
      WHEN NEW.email_confirmed_at IS NOT NULL OR NEW.phone_confirmed_at IS NOT NULL THEN 'active'
      ELSE 'pending_verification'
    END
  WHERE id = NEW.id;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_updated ON auth.users;
CREATE TRIGGER on_auth_user_updated
  AFTER UPDATE OF email, phone, email_confirmed_at, phone_confirmed_at ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_auth_user_verification();

-- Prevent ordinary users from escalating their own account_status on profiles
CREATE OR REPLACE FUNCTION public.prevent_profile_status_escalation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.account_status IS DISTINCT FROM OLD.account_status THEN
    IF auth.uid() IS NOT NULL AND NOT public.is_admin() THEN
      RAISE EXCEPTION 'Only administrators or auth verification triggers may change account_status.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_prevent_status_escalation ON public.profiles;
CREATE TRIGGER trg_profiles_prevent_status_escalation
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_profile_status_escalation();

-- -----------------------------------------------------------------------------
-- 2. Admin-Controlled Future Feature Availability Architecture
-- Lightweight feature toggle table ensuring disabled features remain off
-- until explicitly enabled by an authorized administrator.
-- No paid features are activated or invented by default.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.feature_flags (
  feature_key TEXT PRIMARY KEY
    CHECK (feature_key ~ '^[a-z0-9_]{3,64}$'),
  feature_name TEXT NOT NULL
    CHECK (LENGTH(TRIM(feature_name)) > 0),
  description TEXT NOT NULL DEFAULT '',
  is_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_feature_flags_enabled
  ON public.feature_flags (is_enabled);

DROP TRIGGER IF EXISTS trg_feature_flags_updated_at ON public.feature_flags;
CREATE TRIGGER trg_feature_flags_updated_at
  BEFORE UPDATE ON public.feature_flags
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.feature_flags ENABLE ROW LEVEL SECURITY;

-- Anyone (or authenticated callers) may check whether a feature flag is enabled,
-- while ONLY trusted admins can create, update, or delete feature flags.
DROP POLICY IF EXISTS "feature_flags_select_all" ON public.feature_flags;
CREATE POLICY "feature_flags_select_all"
  ON public.feature_flags FOR SELECT
  TO anon, authenticated
  USING (TRUE);

DROP POLICY IF EXISTS "feature_flags_manage_admin_only" ON public.feature_flags;
CREATE POLICY "feature_flags_manage_admin_only"
  ON public.feature_flags FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- Server-side gate helper for future RPCs & Edge Functions:
-- Disabled or unregistered features always fail closed (FALSE).
CREATE OR REPLACE FUNCTION public.is_feature_enabled(target_feature_key TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (
      SELECT ff.is_enabled
      FROM public.feature_flags ff
      WHERE ff.feature_key = target_feature_key
      LIMIT 1
    ),
    FALSE
  );
$$;

GRANT EXECUTE ON FUNCTION public.is_feature_enabled(TEXT) TO anon, authenticated;
