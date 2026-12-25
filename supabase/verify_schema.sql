-- =============================================================================
-- SPOTZA — Read-Only Post-Migration Verification Script (0001 .. 0024)
-- Safe to run in Supabase Dashboard -> SQL Editor (read-only; modifies nothing).
-- =============================================================================

-- 1. Confirm Row Level Security is enabled on every public table
SELECT
  tablename,
  rowsecurity
FROM pg_tables
WHERE schemaname = 'public'
ORDER BY rowsecurity ASC, tablename ASC;

-- 2. Confirm every SECURITY DEFINER function pins search_path
SELECT
  p.proname AS function_name,
  p.prosecdef AS is_security_definer,
  p.proconfig AS function_config
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.prosecdef = TRUE
ORDER BY p.proname;

-- 3. Confirm required System 01 & Exit Billing (0021-0024) tables exist
SELECT
  expected.table_name,
  EXISTS (
    SELECT 1
    FROM information_schema.tables t
    WHERE t.table_schema = 'public'
      AND t.table_name = expected.table_name
  ) AS exists_in_db
FROM (
  VALUES
    ('booking_gate_otps'),
    ('admin_mfa_factors'),
    ('admin_mfa_recovery_codes'),
    ('role_approval_requests'),
    ('auth_event_logs'),
    ('machine_identities'),
    ('machine_integration_audit_logs'),
    ('gate_verification_challenges'),
    ('audit_anchor_exports'),
    ('cash_collection_ledger'),
    ('cash_ledger_adjustments'),
    ('exit_settlement_events'),
    ('payment_webhook_events'),
    ('payments'),
    ('bookings')
) AS expected(table_name)
ORDER BY expected.table_name;

-- 4. Confirm sensitive tables are NOT writable by anon or authenticated roles
SELECT
  table_name,
  grantee,
  string_agg(privilege_type, ', ' ORDER BY privilege_type) AS privileges
FROM information_schema.role_table_grants
WHERE table_schema = 'public'
  AND table_name IN (
    'booking_gate_otps',
    'admin_mfa_recovery_codes',
    'machine_identities',
    'machine_integration_audit_logs',
    'cash_collection_ledger',
    'cash_ledger_adjustments',
    'exit_settlement_events'
  )
  AND grantee IN ('anon', 'authenticated', 'PUBLIC')
GROUP BY table_name, grantee
ORDER BY table_name, grantee;

-- 5. Confirm zero plaintext OTPs remain in public.bookings
SELECT
  COUNT(*) FILTER (WHERE entry_otp IS NOT NULL) AS plaintext_entry_otps,
  COUNT(*) FILTER (WHERE exit_otp IS NOT NULL) AS plaintext_exit_otps
FROM public.bookings;

-- 6. Confirm exit billing columns exist on public.bookings (migration 0024)
SELECT
  column_name,
  data_type,
  is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'bookings'
  AND column_name IN (
    'billing_mode',
    'exit_settlement_status',
    'amount_already_paid',
    'final_parking_amount',
    'amount_due',
    'exit_settled_at',
    'exit_settlement_reference',
    'exit_settlement_method'
  )
ORDER BY column_name;

-- 7. Confirm key RPC functions from 0021-0024 exist
SELECT
  expected.fn_name,
  EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = expected.fn_name
  ) AS exists_in_db
FROM (
  VALUES
    ('is_account_active'),
    ('verify_admin_audit_chain'),
    ('upsert_gate_otp_atomic'),
    ('record_gate_otp_failure_atomic'),
    ('apply_verified_gate_action_cas'),
    ('consume_gate_qr_and_transition'),
    ('compute_booking_verified_paid'),
    ('create_exit_payment_order_atomic'),
    ('settle_exit_online_payment_atomic'),
    ('record_exit_cash_settlement'),
    ('record_cash_ledger_adjustment'),
    ('mark_cash_payment_collected')
) AS expected(fn_name)
ORDER BY expected.fn_name;

-- 8. Verify admin audit hash chain integrity (returns ok = true on clean chain)
SELECT * FROM public.verify_admin_audit_chain();
