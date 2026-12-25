-- =============================================================================
-- SPOTZA — Migration 0011: Configurable Commission, Server-Side Pricing &
-- Concurrency-Safe Atomic Booking / Cancellation / Expiration RPCs
-- Run AFTER 0010_security_rls_and_schema_remediation.sql.
--
-- Key Guarantees:
-- 1. Configurable commission rules (location, facility, vehicle category,
--    demand multiplier, operator/partner settlement arrangement, explicit payer).
-- 2. Initial 8-10% pilot commission stored as a configurable rule (default 8.0%)
--    without hardcoding whether the driver or owner pays (`commission_payer`).
-- 3. Authoritative server-side pricing (`calculate_booking_quote`) supporting
--    hourly, daily, weekly, monthly, and custom durations with fixed-point rounding.
-- 4. Peak simultaneous occupancy sweep-line calculation (`get_peak_simultaneous_occupancy`)
--    covering confirmed bookings + active unexpired holds + individual & pooled slots.
-- 5. Hardened `create_atomic_booking` deriving caller identity from `auth.uid()`,
--    rejecting caller-supplied price/commission/user overrides, validating space &
--    vehicle ownership, and never marking unpaid bookings as confirmed/captured.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Commission Rules & Operator Settlement Agreements
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.commission_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  rule_name TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  priority INTEGER NOT NULL DEFAULT 100,
  city TEXT,
  locality TEXT,
  facility_type TEXT
    CHECK (facility_type IS NULL OR facility_type IN (
      'cctv',
      'security_guard',
      'covered_parking',
      'lighting',
      'ev_charging',
      'twenty_four_hour_access',
      'accessible_parking',
      'controlled_entry'
    )),
  vehicle_category TEXT
    CHECK (vehicle_category IS NULL OR vehicle_category IN ('two_wheeler', 'car', 'suv', 'commercial')),
  listing_id UUID REFERENCES public.parking_listings(id) ON DELETE CASCADE,
  business_profile_id UUID REFERENCES public.business_profiles(id) ON DELETE CASCADE,
  commission_percent NUMERIC(5, 2) NOT NULL DEFAULT 8.00
    CHECK (commission_percent >= 0 AND commission_percent <= 100),
  flat_fee NUMERIC(10, 2) NOT NULL DEFAULT 0.00 CHECK (flat_fee >= 0),
  commission_payer TEXT NOT NULL DEFAULT 'unassigned_config'
    CHECK (commission_payer IN ('driver', 'owner', 'split', 'unassigned_config')),
  driver_share_percent NUMERIC(5, 2) NOT NULL DEFAULT 0.00
    CHECK (driver_share_percent >= 0 AND driver_share_percent <= 100),
  owner_share_percent NUMERIC(5, 2) NOT NULL DEFAULT 0.00
    CHECK (owner_share_percent >= 0 AND owner_share_percent <= 100),
  demand_multiplier NUMERIC(5, 2) NOT NULL DEFAULT 1.00
    CHECK (demand_multiplier >= 0.50 AND demand_multiplier <= 5.00),
  tax_percent NUMERIC(5, 2) NOT NULL DEFAULT 18.00
    CHECK (tax_percent >= 0 AND tax_percent <= 50),
  discount_percent NUMERIC(5, 2) NOT NULL DEFAULT 0.00
    CHECK (discount_percent >= 0 AND discount_percent <= 100),
  currency CHAR(3) NOT NULL DEFAULT 'INR' CHECK (currency ~ '^[A-Z]{3}$'),
  effective_from TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  effective_until TIMESTAMPTZ,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_split_shares CHECK (
    commission_payer <> 'split' OR ROUND(driver_share_percent + owner_share_percent, 2) = 100.00
  )
);

CREATE INDEX IF NOT EXISTS idx_commission_rules_lookup
  ON public.commission_rules (is_active, priority ASC, effective_from);

DROP TRIGGER IF EXISTS trg_commission_rules_updated_at ON public.commission_rules;
CREATE TRIGGER trg_commission_rules_updated_at
  BEFORE UPDATE ON public.commission_rules
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.commission_rules ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "commission_rules_select_authenticated_or_admin" ON public.commission_rules;
CREATE POLICY "commission_rules_select_authenticated_or_admin"
  ON public.commission_rules FOR SELECT
  TO authenticated
  USING (is_active = TRUE OR public.is_admin());

DROP POLICY IF EXISTS "commission_rules_manage_admin_only" ON public.commission_rules;
CREATE POLICY "commission_rules_manage_admin_only"
  ON public.commission_rules FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- Provisional pilot commission rule (configurable by admin; does not assume payer)
INSERT INTO public.commission_rules (
  rule_name,
  description,
  is_active,
  priority,
  commission_percent,
  commission_payer,
  driver_share_percent,
  owner_share_percent,
  tax_percent,
  currency
)
VALUES (
  'pilot_default_8pct_configurable',
  'Provisional 8% pilot commission rule. Payer remains explicitly configurable (driver, owner, split, or unassigned_config) by platform administration.',
  TRUE,
  1000,
  8.00,
  'unassigned_config',
  0.00,
  0.00,
  18.00,
  'INR'
)
ON CONFLICT (rule_name) DO NOTHING;

-- Institutional / Individual operator settlement arrangements (supports partner gateways)
CREATE TABLE IF NOT EXISTS public.operator_commission_agreements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  business_profile_id UUID REFERENCES public.business_profiles(id) ON DELETE CASCADE,
  settlement_model TEXT NOT NULL DEFAULT 'platform_managed'
    CHECK (settlement_model IN ('platform_managed', 'partner_gateway_direct', 'hybrid_split')),
  external_payment_partner TEXT,
  agreed_commission_percent NUMERIC(5, 2) CHECK (agreed_commission_percent IS NULL OR (agreed_commission_percent >= 0 AND agreed_commission_percent <= 100)),
  commission_payer TEXT CHECK (commission_payer IS NULL OR commission_payer IN ('driver', 'owner', 'split', 'unassigned_config')),
  contract_reference TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_operator_agreements_owner
  ON public.operator_commission_agreements (owner_user_id, business_profile_id, is_active);

DROP TRIGGER IF EXISTS trg_operator_agreements_updated_at ON public.operator_commission_agreements;
CREATE TRIGGER trg_operator_agreements_updated_at
  BEFORE UPDATE ON public.operator_commission_agreements
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.operator_commission_agreements ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "operator_agreements_select_owner_or_admin" ON public.operator_commission_agreements;
CREATE POLICY "operator_agreements_select_owner_or_admin"
  ON public.operator_commission_agreements FOR SELECT
  TO authenticated
  USING (
    owner_user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.business_profiles bp
      WHERE bp.id = business_profile_id AND bp.owner_user_id = auth.uid()
    )
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "operator_agreements_manage_admin_only" ON public.operator_commission_agreements;
CREATE POLICY "operator_agreements_manage_admin_only"
  ON public.operator_commission_agreements FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- Immutable financial breakdown recorded per booking
CREATE TABLE IF NOT EXISTS public.booking_financial_breakdowns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL UNIQUE REFERENCES public.bookings(id) ON DELETE RESTRICT,
  commission_rule_id UUID REFERENCES public.commission_rules(id) ON DELETE SET NULL,
  operator_agreement_id UUID REFERENCES public.operator_commission_agreements(id) ON DELETE SET NULL,
  settlement_model TEXT NOT NULL DEFAULT 'platform_managed'
    CHECK (settlement_model IN ('platform_managed', 'partner_gateway_direct', 'hybrid_split')),
  commission_payer TEXT NOT NULL DEFAULT 'unassigned_config'
    CHECK (commission_payer IN ('driver', 'owner', 'split', 'unassigned_config')),
  commission_percent NUMERIC(5, 2) NOT NULL DEFAULT 0.00,
  demand_multiplier NUMERIC(5, 2) NOT NULL DEFAULT 1.00,
  base_parking_amount NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
  ev_charging_amount NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
  discount_amount NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
  commission_pool_amount NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
  driver_fee_amount NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
  owner_commission_amount NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
  tax_amount NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
  gross_total_amount NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
  net_owner_payout_amount NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
  currency CHAR(3) NOT NULL DEFAULT 'INR' CHECK (currency ~ '^[A-Z]{3}$'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.booking_financial_breakdowns ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "booking_breakdowns_select_authorized" ON public.booking_financial_breakdowns;
CREATE POLICY "booking_breakdowns_select_authorized"
  ON public.booking_financial_breakdowns FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.bookings b
      WHERE b.id = booking_id
        AND (b.driver_user_id = auth.uid() OR public.owns_listing(b.listing_id))
    )
    OR public.is_admin()
  );

-- -----------------------------------------------------------------------------
-- 2. Peak Simultaneous Occupancy (Sweep-Line) Across Bookings + Active Holds
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_peak_simultaneous_occupancy(
  p_listing_id UUID,
  p_start_datetime TIMESTAMPTZ,
  p_end_datetime TIMESTAMPTZ,
  p_exclude_booking_id UUID DEFAULT NULL
)
RETURNS INTEGER
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  WITH active_intervals AS (
    -- Active confirmed/in-progress bookings and unexpired pending/awaiting_payment bookings
    SELECT
      GREATEST(b.start_datetime, p_start_datetime) AS iv_start,
      LEAST(b.end_datetime, p_end_datetime) AS iv_end
    FROM public.bookings b
    WHERE b.listing_id = p_listing_id
      AND (p_exclude_booking_id IS NULL OR b.id <> p_exclude_booking_id)
      AND b.start_datetime < p_end_datetime
      AND b.end_datetime > p_start_datetime
      AND (
        b.booking_status IN ('confirmed', 'active')
        OR (
          b.booking_status IN ('pending', 'awaiting_payment')
          AND (b.expires_at IS NULL OR b.expires_at > NOW())
        )
      )
    UNION ALL
    -- Active unexpired reservation holds not yet represented by an active booking row
    SELECT
      GREATEST(h.start_datetime, p_start_datetime) AS iv_start,
      LEAST(h.end_datetime, p_end_datetime) AS iv_end
    FROM public.booking_holds h
    WHERE h.listing_id = p_listing_id
      AND h.hold_status = 'active'
      AND h.expires_at > NOW()
      AND h.start_datetime < p_end_datetime
      AND h.end_datetime > p_start_datetime
      AND (
        h.booking_id IS NULL
        OR NOT EXISTS (
          SELECT 1 FROM public.bookings b2
          WHERE b2.id = h.booking_id
            AND b2.booking_status IN ('pending', 'awaiting_payment', 'confirmed', 'active')
        )
      )
  ),
  events AS (
    SELECT iv_start AS event_time, 1 AS delta FROM active_intervals WHERE iv_end > iv_start
    UNION ALL
    SELECT iv_end AS event_time, -1 AS delta FROM active_intervals WHERE iv_end > iv_start
  ),
  -- Process -1 departures before +1 arrivals at identical timestamps so back-to-back bookings do not double-count
  running AS (
    SELECT
      SUM(delta) OVER (ORDER BY event_time ASC, delta ASC ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS simultaneous_count
    FROM events
  )
  SELECT COALESCE(MAX(simultaneous_count), 0)::INTEGER FROM running;
$$;

REVOKE ALL ON FUNCTION public.get_peak_simultaneous_occupancy(UUID, TIMESTAMPTZ, TIMESTAMPTZ, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_peak_simultaneous_occupancy(UUID, TIMESTAMPTZ, TIMESTAMPTZ, UUID) TO authenticated;

-- -----------------------------------------------------------------------------
-- 3. Authoritative Server-Side Pricing & Commission Calculation
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.calculate_booking_quote(
  p_listing_id UUID,
  p_vehicle_category TEXT,
  p_duration_mode TEXT,
  p_start_datetime TIMESTAMPTZ,
  p_end_datetime TIMESTAMPTZ,
  p_ev_charging_amount NUMERIC DEFAULT 0.00
)
RETURNS TABLE (
  ok BOOLEAN,
  error_code TEXT,
  error_message TEXT,
  currency CHAR(3),
  duration_hours INTEGER,
  base_amount NUMERIC(10, 2),
  ev_charging_amount NUMERIC(10, 2),
  discount_amount NUMERIC(10, 2),
  commission_pool_amount NUMERIC(10, 2),
  driver_fee_amount NUMERIC(10, 2),
  owner_commission_amount NUMERIC(10, 2),
  tax_amount NUMERIC(10, 2),
  total_amount NUMERIC(10, 2),
  net_owner_payout_amount NUMERIC(10, 2),
  commission_percent NUMERIC(5, 2),
  commission_payer TEXT,
  settlement_model TEXT,
  commission_rule_id UUID,
  operator_agreement_id UUID
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_listing RECORD;
  v_hours INTEGER;
  v_pricing RECORD;
  v_hourly_rate NUMERIC(10, 2);
  v_daily_rate NUMERIC(10, 2);
  v_weekly_rate NUMERIC(10, 2);
  v_monthly_rate NUMERIC(10, 2);
  v_currency CHAR(3) := 'INR';
  v_base NUMERIC(10, 2);
  v_ev NUMERIC(10, 2);
  v_rule RECORD;
  v_agreement RECORD;
  v_discount NUMERIC(10, 2) := 0.00;
  v_net_parking NUMERIC(10, 2);
  v_comm_percent NUMERIC(5, 2) := 8.00;
  v_comm_payer TEXT := 'unassigned_config';
  v_settlement TEXT := 'platform_managed';
  v_multiplier NUMERIC(5, 2) := 1.00;
  v_tax_pct NUMERIC(5, 2) := 18.00;
  v_comm_pool NUMERIC(10, 2);
  v_driver_fee NUMERIC(10, 2) := 0.00;
  v_owner_comm NUMERIC(10, 2) := 0.00;
  v_tax NUMERIC(10, 2);
  v_total NUMERIC(10, 2);
  v_owner_net NUMERIC(10, 2);
  v_has_ev BOOLEAN := FALSE;
BEGIN
  IF p_end_datetime <= p_start_datetime THEN
    RETURN QUERY SELECT FALSE, 'INVALID_TIME_RANGE'::TEXT, 'End time must be after start time.'::TEXT,
      'INR'::CHAR(3), 0, 0.00::NUMERIC(10,2), 0.00::NUMERIC(10,2), 0.00::NUMERIC(10,2), 0.00::NUMERIC(10,2),
      0.00::NUMERIC(10,2), 0.00::NUMERIC(10,2), 0.00::NUMERIC(10,2), 0.00::NUMERIC(10,2), 0.00::NUMERIC(10,2),
      0.00::NUMERIC(5,2), 'unassigned_config'::TEXT, 'platform_managed'::TEXT, NULL::UUID, NULL::UUID;
    RETURN;
  END IF;

  SELECT
    pl.id,
    pl.owner_user_id,
    pl.status,
    pp.city,
    pp.locality,
    pp.business_profile_id
  INTO v_listing
  FROM public.parking_listings pl
  JOIN public.parking_properties pp ON pp.id = pl.property_id
  WHERE pl.id = p_listing_id;

  IF NOT FOUND OR v_listing.status <> 'active' THEN
    RETURN QUERY SELECT FALSE, 'LISTING_INACTIVE'::TEXT, 'Parking listing is not active or does not exist.'::TEXT,
      'INR'::CHAR(3), 0, 0.00::NUMERIC(10,2), 0.00::NUMERIC(10,2), 0.00::NUMERIC(10,2), 0.00::NUMERIC(10,2),
      0.00::NUMERIC(10,2), 0.00::NUMERIC(10,2), 0.00::NUMERIC(10,2), 0.00::NUMERIC(10,2), 0.00::NUMERIC(10,2),
      0.00::NUMERIC(5,2), 'unassigned_config'::TEXT, 'platform_managed'::TEXT, NULL::UUID, NULL::UUID;
    RETURN;
  END IF;

  v_hours := GREATEST(1, CEIL(EXTRACT(EPOCH FROM (p_end_datetime - p_start_datetime)) / 3600.0)::INTEGER);

  SELECT amount, currency INTO v_pricing
  FROM public.parking_pricing
  WHERE listing_id = p_listing_id
    AND vehicle_category = p_vehicle_category
    AND pricing_unit = 'hourly'
    AND is_active = TRUE
  LIMIT 1;
  IF FOUND THEN
    v_hourly_rate := v_pricing.amount;
    v_currency := v_pricing.currency;
  END IF;

  SELECT amount, currency INTO v_pricing
  FROM public.parking_pricing
  WHERE listing_id = p_listing_id
    AND vehicle_category = p_vehicle_category
    AND pricing_unit = 'daily'
    AND is_active = TRUE
  LIMIT 1;
  IF FOUND THEN
    v_daily_rate := v_pricing.amount;
    v_currency := COALESCE(v_currency, v_pricing.currency);
  END IF;

  SELECT amount, currency INTO v_pricing
  FROM public.parking_pricing
  WHERE listing_id = p_listing_id
    AND vehicle_category = p_vehicle_category
    AND pricing_unit = 'weekly'
    AND is_active = TRUE
  LIMIT 1;
  IF FOUND THEN
    v_weekly_rate := v_pricing.amount;
    v_currency := COALESCE(v_currency, v_pricing.currency);
  END IF;

  SELECT amount, currency INTO v_pricing
  FROM public.parking_pricing
  WHERE listing_id = p_listing_id
    AND vehicle_category = p_vehicle_category
    AND pricing_unit = 'monthly'
    AND is_active = TRUE
  LIMIT 1;
  IF FOUND THEN
    v_monthly_rate := v_pricing.amount;
    v_currency := COALESCE(v_currency, v_pricing.currency);
  END IF;

  IF p_duration_mode = 'monthly' THEN
    IF v_monthly_rate IS NOT NULL THEN
      v_base := ROUND(v_monthly_rate * GREATEST(1, CEIL(v_hours / 720.0)), 2);
    ELSIF v_daily_rate IS NOT NULL THEN
      v_base := ROUND(v_daily_rate * 30 * GREATEST(1, CEIL(v_hours / 720.0)), 2);
    ELSIF v_hourly_rate IS NOT NULL THEN
      v_base := ROUND(v_hourly_rate * GREATEST(720, v_hours), 2);
    ELSE
      RETURN QUERY SELECT FALSE, 'PRICING_NOT_CONFIGURED'::TEXT, 'No active pricing rate configured for this vehicle category.'::TEXT,
        v_currency, v_hours, 0.00::NUMERIC(10,2), 0.00::NUMERIC(10,2), 0.00::NUMERIC(10,2), 0.00::NUMERIC(10,2),
        0.00::NUMERIC(10,2), 0.00::NUMERIC(10,2), 0.00::NUMERIC(10,2), 0.00::NUMERIC(10,2), 0.00::NUMERIC(10,2),
        0.00::NUMERIC(5,2), 'unassigned_config'::TEXT, 'platform_managed'::TEXT, NULL::UUID, NULL::UUID;
      RETURN;
    END IF;
  ELSIF p_duration_mode = 'weekly' THEN
    IF v_weekly_rate IS NOT NULL THEN
      v_base := ROUND(v_weekly_rate * GREATEST(1, CEIL(v_hours / 168.0)), 2);
    ELSIF v_daily_rate IS NOT NULL THEN
      v_base := ROUND(v_daily_rate * 7 * GREATEST(1, CEIL(v_hours / 168.0)), 2);
    ELSIF v_hourly_rate IS NOT NULL THEN
      v_base := ROUND(v_hourly_rate * GREATEST(168, v_hours), 2);
    ELSE
      RETURN QUERY SELECT FALSE, 'PRICING_NOT_CONFIGURED'::TEXT, 'No active pricing rate configured for this vehicle category.'::TEXT,
        v_currency, v_hours, 0.00::NUMERIC(10,2), 0.00::NUMERIC(10,2), 0.00::NUMERIC(10,2), 0.00::NUMERIC(10,2),
        0.00::NUMERIC(10,2), 0.00::NUMERIC(10,2), 0.00::NUMERIC(10,2), 0.00::NUMERIC(10,2), 0.00::NUMERIC(10,2),
        0.00::NUMERIC(5,2), 'unassigned_config'::TEXT, 'platform_managed'::TEXT, NULL::UUID, NULL::UUID;
      RETURN;
    END IF;
  ELSIF p_duration_mode = 'daily' THEN
    IF v_daily_rate IS NOT NULL THEN
      v_base := ROUND(v_daily_rate * GREATEST(1, CEIL(v_hours / 24.0)), 2);
    ELSIF v_hourly_rate IS NOT NULL THEN
      v_base := ROUND(v_hourly_rate * GREATEST(24, v_hours), 2);
    ELSE
      RETURN QUERY SELECT FALSE, 'PRICING_NOT_CONFIGURED'::TEXT, 'No active daily/hourly rate configured for this vehicle category.'::TEXT,
        v_currency, v_hours, 0.00::NUMERIC(10,2), 0.00::NUMERIC(10,2), 0.00::NUMERIC(10,2), 0.00::NUMERIC(10,2),
        0.00::NUMERIC(10,2), 0.00::NUMERIC(10,2), 0.00::NUMERIC(10,2), 0.00::NUMERIC(10,2), 0.00::NUMERIC(10,2),
        0.00::NUMERIC(5,2), 'unassigned_config'::TEXT, 'platform_managed'::TEXT, NULL::UUID, NULL::UUID;
      RETURN;
    END IF;
  ELSE
    -- 'hourly' or 'custom' duration
    IF v_hourly_rate IS NULL THEN
      RETURN QUERY SELECT FALSE, 'PRICING_NOT_CONFIGURED'::TEXT, 'No active hourly rate configured for this vehicle category.'::TEXT,
        v_currency, v_hours, 0.00::NUMERIC(10,2), 0.00::NUMERIC(10,2), 0.00::NUMERIC(10,2), 0.00::NUMERIC(10,2),
        0.00::NUMERIC(10,2), 0.00::NUMERIC(10,2), 0.00::NUMERIC(10,2), 0.00::NUMERIC(10,2), 0.00::NUMERIC(10,2),
        0.00::NUMERIC(5,2), 'unassigned_config'::TEXT, 'platform_managed'::TEXT, NULL::UUID, NULL::UUID;
      RETURN;
    END IF;
    v_base := ROUND(v_hourly_rate * v_hours, 2);
    IF p_duration_mode = 'hourly' AND v_hours >= 6 AND v_daily_rate IS NOT NULL AND v_base > v_daily_rate AND v_hours <= 24 THEN
      v_base := v_daily_rate;
    END IF;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.parking_facilities pf
    WHERE pf.listing_id = p_listing_id AND pf.facility_type = 'ev_charging'
  ) INTO v_has_ev;

  SELECT * INTO v_rule
  FROM public.commission_rules cr
  WHERE cr.is_active = TRUE
    AND cr.effective_from <= NOW()
    AND (cr.effective_until IS NULL OR cr.effective_until > NOW())
    AND (cr.listing_id IS NULL OR cr.listing_id = p_listing_id)
    AND (cr.business_profile_id IS NULL OR cr.business_profile_id = v_listing.business_profile_id)
    AND (cr.city IS NULL OR LOWER(cr.city) = LOWER(v_listing.city))
    AND (cr.locality IS NULL OR LOWER(cr.locality) = LOWER(v_listing.locality))
    AND (cr.vehicle_category IS NULL OR cr.vehicle_category = p_vehicle_category)
    AND (cr.facility_type IS NULL OR (cr.facility_type = 'ev_charging' AND v_has_ev))
  ORDER BY cr.priority ASC, cr.created_at DESC
  LIMIT 1;

  SELECT * INTO v_agreement
  FROM public.operator_commission_agreements oca
  WHERE oca.is_active = TRUE
    AND oca.owner_user_id = v_listing.owner_user_id
    AND (oca.business_profile_id IS NULL OR oca.business_profile_id = v_listing.business_profile_id)
  ORDER BY (oca.business_profile_id IS NOT NULL) DESC, oca.created_at DESC
  LIMIT 1;

  IF v_rule.id IS NOT NULL THEN
    v_comm_percent := v_rule.commission_percent;
    v_comm_payer := v_rule.commission_payer;
    v_multiplier := COALESCE(v_rule.demand_multiplier, 1.00);
    v_tax_pct := COALESCE(v_rule.tax_percent, 18.00);
    IF COALESCE(v_rule.discount_percent, 0) > 0 THEN
      v_discount := ROUND(v_base * (v_rule.discount_percent / 100.0), 2);
    END IF;
  END IF;

  IF v_agreement.id IS NOT NULL THEN
    v_settlement := v_agreement.settlement_model;
    IF v_agreement.agreed_commission_percent IS NOT NULL THEN
      v_comm_percent := v_agreement.agreed_commission_percent;
    END IF;
    IF v_agreement.commission_payer IS NOT NULL THEN
      v_comm_payer := v_agreement.commission_payer;
    END IF;
  END IF;

  v_ev := ROUND(GREATEST(COALESCE(p_ev_charging_amount, 0.00), 0.00), 2);
  v_net_parking := GREATEST(ROUND((v_base * v_multiplier) - v_discount, 2), 0.00);
  v_comm_pool := ROUND(((v_net_parking + v_ev) * (v_comm_percent / 100.0)) + COALESCE(v_rule.flat_fee, 0.00), 2);

  IF v_comm_payer = 'driver' THEN
    v_driver_fee := v_comm_pool;
    v_owner_comm := 0.00;
  ELSIF v_comm_payer = 'owner' THEN
    v_driver_fee := 0.00;
    v_owner_comm := v_comm_pool;
  ELSIF v_comm_payer = 'split' THEN
    v_driver_fee := ROUND(v_comm_pool * (COALESCE(v_rule.driver_share_percent, 50.00) / 100.0), 2);
    v_owner_comm := ROUND(v_comm_pool - v_driver_fee, 2);
  ELSE
    -- unassigned_config: preserve commission pool visibility without charging unapproved party
    v_driver_fee := 0.00;
    v_owner_comm := 0.00;
  END IF;

  v_tax := ROUND((v_net_parking + v_ev + v_driver_fee) * (v_tax_pct / 100.0), 2);
  v_total := ROUND(v_net_parking + v_ev + v_driver_fee + v_tax, 2);
  v_owner_net := GREATEST(ROUND((v_net_parking + v_ev) - v_owner_comm, 2), 0.00);

  RETURN QUERY SELECT
    TRUE,
    NULL::TEXT,
    NULL::TEXT,
    v_currency,
    v_hours,
    v_net_parking,
    v_ev,
    v_discount,
    v_comm_pool,
    v_driver_fee,
    v_owner_comm,
    v_tax,
    v_total,
    v_owner_net,
    v_comm_percent,
    v_comm_payer,
    v_settlement,
    v_rule.id,
    v_agreement.id;
END;
$$;

REVOKE ALL ON FUNCTION public.calculate_booking_quote(UUID, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, NUMERIC) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.calculate_booking_quote(UUID, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, NUMERIC) TO authenticated;

-- -----------------------------------------------------------------------------
-- 4. Remediated Security-Hardened Atomic Booking RPC
-- Preserves exact parameter signature for backward call compatibility while
-- deriving driver identity strictly from auth.uid(), ignoring client prices,
-- checking space/vehicle ownership, blocking concurrent overflows, and never
-- marking unverified online checkouts as paid/confirmed.
-- -----------------------------------------------------------------------------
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
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_caller_uid UUID;
  v_account_status TEXT;
  v_listing RECORD;
  v_space RECORD;
  v_space_overlap INTEGER;
  v_blocked_overlap INTEGER;
  v_peak_occupancy INTEGER;
  v_effective_capacity INTEGER;
  v_quote RECORD;
  v_new_booking_id UUID;
  v_safe_ref TEXT;
  v_day_avail RECORD;
BEGIN
  -- 1. Enforce server-derived authenticated caller identity
  v_caller_uid := auth.uid();
  IF v_caller_uid IS NULL THEN
    RETURN QUERY SELECT NULL::UUID, NULL::TEXT, 'error'::TEXT, 'UNAUTHORIZED'::TEXT, 'Authentication is required to create a booking.'::TEXT;
    RETURN;
  END IF;

  IF p_driver_user_id IS NOT NULL AND p_driver_user_id <> v_caller_uid THEN
    RETURN QUERY SELECT NULL::UUID, NULL::TEXT, 'error'::TEXT, 'FORBIDDEN_USER_MISMATCH'::TEXT, 'Cannot create a booking on behalf of another user.'::TEXT;
    RETURN;
  END IF;

  SELECT account_status INTO v_account_status
  FROM public.profiles
  WHERE id = v_caller_uid;

  IF NOT FOUND OR v_account_status IN ('suspended', 'deactivated') THEN
    RETURN QUERY SELECT NULL::UUID, NULL::TEXT, 'error'::TEXT, 'ACCOUNT_RESTRICTED'::TEXT, 'Account is missing or restricted from creating bookings.'::TEXT;
    RETURN;
  END IF;

  -- 2. Validate time window & enum parameters
  IF p_start_datetime IS NULL OR p_end_datetime IS NULL OR p_end_datetime <= p_start_datetime THEN
    RETURN QUERY SELECT NULL::UUID, NULL::TEXT, 'error'::TEXT, 'INVALID_TIME_RANGE'::TEXT, 'Booking end time must be strictly after start time.'::TEXT;
    RETURN;
  END IF;

  IF p_start_datetime < NOW() - INTERVAL '10 minutes' THEN
    RETURN QUERY SELECT NULL::UUID, NULL::TEXT, 'error'::TEXT, 'PAST_BOOKING_NOT_ALLOWED'::TEXT, 'Booking start time cannot be in the past.'::TEXT;
    RETURN;
  END IF;

  IF p_vehicle_category NOT IN ('two_wheeler', 'car', 'suv', 'commercial') THEN
    RETURN QUERY SELECT NULL::UUID, NULL::TEXT, 'error'::TEXT, 'INVALID_VEHICLE_CATEGORY'::TEXT, 'Invalid vehicle category supplied.'::TEXT;
    RETURN;
  END IF;

  IF p_duration_mode NOT IN ('hourly', 'daily', 'weekly', 'monthly', 'custom') THEN
    RETURN QUERY SELECT NULL::UUID, NULL::TEXT, 'error'::TEXT, 'INVALID_DURATION_MODE'::TEXT, 'Invalid duration mode supplied.'::TEXT;
    RETURN;
  END IF;

  -- 3. Validate vehicle ownership if vehicle_id is provided
  IF p_vehicle_id IS NOT NULL THEN
    PERFORM 1
    FROM public.vehicles v
    WHERE v.id = p_vehicle_id
      AND v.user_id = v_caller_uid;

    IF NOT FOUND THEN
      RETURN QUERY SELECT NULL::UUID, NULL::TEXT, 'error'::TEXT, 'INVALID_VEHICLE'::TEXT, 'Selected vehicle does not exist or does not belong to your account.'::TEXT;
      RETURN;
    END IF;
  END IF;

  -- 4. Lock listing row FOR UPDATE to serialize pooled & individual capacity checks
  SELECT id, status, total_capacity
  INTO v_listing
  FROM public.parking_listings
  WHERE id = p_listing_id
  FOR UPDATE;

  IF NOT FOUND OR v_listing.status <> 'active' THEN
    RETURN QUERY SELECT NULL::UUID, NULL::TEXT, 'error'::TEXT, 'LISTING_INACTIVE'::TEXT, 'Parking listing is not active or does not exist.'::TEXT;
    RETURN;
  END IF;

  -- 5. Validate blocked dates and weekly schedule constraints
  SELECT COUNT(*) INTO v_blocked_overlap
  FROM public.parking_blocked_dates pbd
  WHERE pbd.listing_id = p_listing_id
    AND pbd.start_datetime < p_end_datetime
    AND pbd.end_datetime > p_start_datetime;

  IF v_blocked_overlap > 0 THEN
    RETURN QUERY SELECT NULL::UUID, NULL::TEXT, 'error'::TEXT, 'BLOCKED_DATE_CONFLICT'::TEXT, 'Selected parking period overlaps with host maintenance or blocked dates.'::TEXT;
    RETURN;
  END IF;

  SELECT is_available, available_capacity INTO v_day_avail
  FROM public.parking_availability
  WHERE listing_id = p_listing_id
    AND day_of_week = EXTRACT(DOW FROM p_start_datetime)::SMALLINT;

  IF FOUND AND v_day_avail.is_available = FALSE THEN
    RETURN QUERY SELECT NULL::UUID, NULL::TEXT, 'error'::TEXT, 'LISTING_CLOSED_ON_DAY'::TEXT, 'Parking listing is marked unavailable on the selected day.'::TEXT;
    RETURN;
  END IF;

  v_effective_capacity := LEAST(
    v_listing.total_capacity,
    COALESCE(v_day_avail.available_capacity, v_listing.total_capacity)
  );

  IF v_effective_capacity <= 0 THEN
    RETURN QUERY SELECT NULL::UUID, NULL::TEXT, 'error'::TEXT, 'CAPACITY_EXCEEDED'::TEXT, 'Listing has zero available capacity for the selected day.'::TEXT;
    RETURN;
  END IF;

  -- 6. Validate & lock specific parking space when supplied
  IF p_parking_space_id IS NOT NULL THEN
    SELECT id, status, vehicle_category INTO v_space
    FROM public.parking_spaces
    WHERE id = p_parking_space_id
      AND listing_id = p_listing_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RETURN QUERY SELECT NULL::UUID, NULL::TEXT, 'error'::TEXT, 'INVALID_SPACE'::TEXT, 'Selected parking space does not belong to this listing.'::TEXT;
      RETURN;
    END IF;

    IF v_space.status IN ('maintenance', 'inactive') THEN
      RETURN QUERY SELECT NULL::UUID, NULL::TEXT, 'error'::TEXT, 'SPACE_UNAVAILABLE'::TEXT, 'Selected parking bay is currently under maintenance or inactive.'::TEXT;
      RETURN;
    END IF;

    SELECT COUNT(*) INTO v_space_overlap
    FROM public.bookings b
    WHERE b.parking_space_id = p_parking_space_id
      AND b.start_datetime < p_end_datetime
      AND b.end_datetime > p_start_datetime
      AND (
        b.booking_status IN ('confirmed', 'active')
        OR (b.booking_status IN ('pending', 'awaiting_payment') AND (b.expires_at IS NULL OR b.expires_at > NOW()))
      );

    IF v_space_overlap > 0 THEN
      RETURN QUERY SELECT NULL::UUID, NULL::TEXT, 'error'::TEXT, 'SLOT_CONFLICT'::TEXT, 'Selected parking bay is already reserved during this window.'::TEXT;
      RETURN;
    END IF;

    -- Also check active unexpired holds on the same space
    IF EXISTS (
      SELECT 1 FROM public.booking_holds h
      WHERE h.parking_space_id = p_parking_space_id
        AND h.hold_status = 'active'
        AND h.expires_at > NOW()
        AND h.start_datetime < p_end_datetime
        AND h.end_datetime > p_start_datetime
    ) THEN
      RETURN QUERY SELECT NULL::UUID, NULL::TEXT, 'error'::TEXT, 'SLOT_HELD'::TEXT, 'Selected parking bay is temporarily held by an active checkout session.'::TEXT;
      RETURN;
    END IF;
  END IF;

  -- 7. Unified Peak Simultaneous Occupancy Check (assigned + pooled + holds)
  v_peak_occupancy := public.get_peak_simultaneous_occupancy(
    p_listing_id,
    p_start_datetime,
    p_end_datetime,
    NULL
  );

  IF v_peak_occupancy >= v_effective_capacity THEN
    RETURN QUERY SELECT NULL::UUID, NULL::TEXT, 'error'::TEXT, 'CAPACITY_EXCEEDED'::TEXT, 'All bays are occupied during the requested booking interval.'::TEXT;
    RETURN;
  END IF;

  -- 8. Authoritative Server-Side Pricing Calculation (ignores client price parameters)
  SELECT * INTO v_quote
  FROM public.calculate_booking_quote(
    p_listing_id,
    p_vehicle_category,
    p_duration_mode,
    p_start_datetime,
    p_end_datetime,
    0.00
  );

  IF NOT v_quote.ok THEN
    RETURN QUERY SELECT NULL::UUID, NULL::TEXT, 'error'::TEXT, v_quote.error_code, v_quote.error_message;
    RETURN;
  END IF;

  v_safe_ref := COALESCE(
    NULLIF(TRIM(p_booking_reference), ''),
    'SPT-' || UPPER(SUBSTRING(REPLACE(gen_random_uuid()::TEXT, '-', '') FROM 1 FOR 8))
  );

  -- 9. Insert booking in safe awaiting_payment / pending payment state (NEVER pre-confirmed/captured!)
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
    payment_sub_status,
    expires_at
  )
  VALUES (
    v_safe_ref,
    v_caller_uid,
    p_listing_id,
    p_parking_space_id,
    p_vehicle_id,
    p_start_datetime,
    p_end_datetime,
    p_vehicle_category,
    p_duration_mode,
    v_quote.base_amount,
    v_quote.driver_fee_amount,
    v_quote.tax_amount,
    v_quote.total_amount,
    v_quote.currency,
    'awaiting_payment',
    'pending',
    'pending',
    NOW() + INTERVAL '15 minutes'
  )
  RETURNING id INTO v_new_booking_id;

  -- 10. Record immutable financial breakdown
  INSERT INTO public.booking_financial_breakdowns (
    booking_id,
    commission_rule_id,
    operator_agreement_id,
    settlement_model,
    commission_payer,
    commission_percent,
    demand_multiplier,
    base_parking_amount,
    ev_charging_amount,
    discount_amount,
    commission_pool_amount,
    driver_fee_amount,
    owner_commission_amount,
    tax_amount,
    gross_total_amount,
    net_owner_payout_amount,
    currency
  )
  VALUES (
    v_new_booking_id,
    v_quote.commission_rule_id,
    v_quote.operator_agreement_id,
    v_quote.settlement_model,
    v_quote.commission_payer,
    v_quote.commission_percent,
    1.00,
    v_quote.base_amount,
    v_quote.ev_charging_amount,
    v_quote.discount_amount,
    v_quote.commission_pool_amount,
    v_quote.driver_fee_amount,
    v_quote.owner_commission_amount,
    v_quote.tax_amount,
    v_quote.total_amount,
    v_quote.net_owner_payout_amount,
    v_quote.currency
  );

  -- 11. Create pending payment record awaiting verified gateway selection & confirmation
  INSERT INTO public.payments (
    booking_id,
    driver_user_id,
    gateway_provider,
    order_id,
    amount,
    currency,
    status
  )
  VALUES (
    v_new_booking_id,
    v_caller_uid,
    'provider_pending',
    'pending_' || REPLACE(v_new_booking_id::TEXT, '-', ''),
    v_quote.total_amount,
    v_quote.currency,
    'pending'
  );

  RETURN QUERY SELECT v_new_booking_id, v_safe_ref, 'awaiting_payment'::TEXT, NULL::TEXT, NULL::TEXT;
  RETURN;
END;
$$;

REVOKE ALL ON FUNCTION public.create_atomic_booking(UUID, UUID, UUID, UUID, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, TEXT, NUMERIC, NUMERIC, NUMERIC, NUMERIC, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_atomic_booking(UUID, UUID, UUID, UUID, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, TEXT, NUMERIC, NUMERIC, NUMERIC, NUMERIC, TEXT) TO authenticated;

-- -----------------------------------------------------------------------------
-- 5. Safe Booking Cancellation & Stale Hold/Booking Expiration RPCs
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.cancel_user_booking(
  p_booking_id UUID,
  p_reason TEXT DEFAULT NULL
)
RETURNS TABLE (
  ok BOOLEAN,
  booking_status TEXT,
  payment_status TEXT,
  error_code TEXT,
  error_message TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_caller_uid UUID;
  v_booking RECORD;
  v_next_payment_status TEXT;
  v_next_refund_status TEXT;
BEGIN
  v_caller_uid := auth.uid();
  IF v_caller_uid IS NULL THEN
    RETURN QUERY SELECT FALSE, NULL::TEXT, NULL::TEXT, 'UNAUTHORIZED'::TEXT, 'Authentication is required.'::TEXT;
    RETURN;
  END IF;

  SELECT * INTO v_booking
  FROM public.bookings
  WHERE id = p_booking_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, NULL::TEXT, NULL::TEXT, 'NOT_FOUND'::TEXT, 'Booking not found.'::TEXT;
    RETURN;
  END IF;

  IF v_booking.driver_user_id <> v_caller_uid
     AND NOT public.owns_listing(v_booking.listing_id)
     AND NOT public.is_admin() THEN
    RETURN QUERY SELECT FALSE, v_booking.booking_status, v_booking.payment_status, 'FORBIDDEN'::TEXT, 'Not authorized to cancel this booking.'::TEXT;
    RETURN;
  END IF;

  IF v_booking.booking_status IN ('completed', 'cancelled', 'expired') THEN
    RETURN QUERY SELECT FALSE, v_booking.booking_status, v_booking.payment_status, 'INVALID_TRANSITION'::TEXT, 'Booking cannot be cancelled in its current state.'::TEXT;
    RETURN;
  END IF;

  IF v_booking.payment_status IN ('succeeded', 'captured', 'authorized') THEN
    v_next_payment_status := 'refund_pending';
    v_next_refund_status := 'requested';
  ELSE
    v_next_payment_status := CASE
      WHEN v_booking.payment_status IN ('pending', 'processing', 'unpaid') THEN 'expired'
      ELSE v_booking.payment_status
    END;
    v_next_refund_status := 'none';
  END IF;

  UPDATE public.bookings
  SET
    booking_status = 'cancelled',
    payment_status = v_next_payment_status,
    refund_status = v_next_refund_status,
    cancellation_reason = COALESCE(NULLIF(TRIM(p_reason), ''), 'Cancelled by authorized user'),
    expires_at = NULL
  WHERE id = p_booking_id;

  -- Release any active holds belonging to the driver & listing window
  UPDATE public.booking_holds
  SET hold_status = 'released'
  WHERE listing_id = v_booking.listing_id
    AND driver_user_id = v_booking.driver_user_id
    AND hold_status = 'active'
    AND start_datetime = v_booking.start_datetime
    AND end_datetime = v_booking.end_datetime;

  RETURN QUERY SELECT TRUE, 'cancelled'::TEXT, v_next_payment_status, NULL::TEXT, NULL::TEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.cancel_user_booking(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cancel_user_booking(UUID, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.expire_stale_bookings_and_holds()
RETURNS TABLE (
  expired_bookings_count INTEGER,
  expired_holds_count INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_bookings_cnt INTEGER := 0;
  v_holds_cnt INTEGER := 0;
BEGIN
  UPDATE public.bookings
  SET
    booking_status = 'expired',
    payment_status = CASE
      WHEN payment_status IN ('pending', 'processing', 'unpaid') THEN 'expired'
      ELSE payment_status
    END
  WHERE booking_status IN ('pending', 'awaiting_payment')
    AND expires_at IS NOT NULL
    AND expires_at <= NOW();

  GET DIAGNOSTICS v_bookings_cnt = ROW_COUNT;

  UPDATE public.booking_holds
  SET hold_status = 'expired'
  WHERE hold_status = 'active'
    AND expires_at <= NOW();

  GET DIAGNOSTICS v_holds_cnt = ROW_COUNT;

  RETURN QUERY SELECT v_bookings_cnt, v_holds_cnt;
END;
$$;

REVOKE ALL ON FUNCTION public.expire_stale_bookings_and_holds() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.expire_stale_bookings_and_holds() TO service_role;
