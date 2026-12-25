import { describe, expect, it } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const MIGRATIONS_DIR = join(process.cwd(), 'supabase', 'migrations');

describe('SPOTZA SQL Migration Sequence, RLS & Security Audit', () => {
  const files = readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  const readMigration = (prefix: string): string => {
    const match = files.find((f) => f.startsWith(prefix));
    if (!match) {
      throw new Error(`Missing migration starting with ${prefix}`);
    }
    return readFileSync(join(MIGRATIONS_DIR, match), 'utf8');
  };

  it('maintains sequential forward-only migrations 0001 through 0015', () => {
    const expectedPrefixes = Array.from({ length: 15 }, (_, idx) =>
      String(idx + 1).padStart(4, '0')
    );
    for (const prefix of expectedPrefixes) {
      expect(files.some((f) => f.startsWith(`${prefix}_`))).toBe(true);
    }
  });

  it('remediates invalid 0008 INSERT USING policy and avoids FOR INSERT ... USING in 0010-0015', () => {
    const m0010 = readMigration('0010_');
    expect(m0010).toContain(
      'DROP POLICY IF EXISTS "notifications_insert_system_or_admin" ON public.notifications;'
    );
    expect(m0010).toContain(
      'CREATE POLICY "notifications_insert_system_or_admin"\n  ON public.notifications FOR INSERT\n  TO authenticated\n  WITH CHECK (public.is_admin());'
    );

    const remediationFiles = ['0010_', '0011_', '0012_', '0013_', '0014_', '0015_'];
    for (const prefix of remediationFiles) {
      const sql = readMigration(prefix);
      const invalidInsertPolicy =
        /CREATE\s+POLICY[\s\S]{0,200}?FOR\s+INSERT[\s\S]{0,200}?\bUSING\s*\(/i;
      expect(invalidInsertPolicy.test(sql)).toBe(false);
    }
  });

  it('fixes bookings.vehicle_id nullability, payout RLS, cash ledger RLS, and booking_holds forging in 0010', () => {
    const m0010 = readMigration('0010_');
    expect(m0010).toContain(
      'ALTER TABLE public.bookings\n  ALTER COLUMN vehicle_id DROP NOT NULL;'
    );
    expect(m0010).toContain('DROP POLICY IF EXISTS "booking_holds_insert_own"');
    expect(m0010).toContain(
      'DROP POLICY IF EXISTS "cash_ledger_manage_owner_or_admin"'
    );
    expect(m0010).toContain("payout_status = 'requested'");
    expect(m0010).toContain('prevent_non_admin_owner_transfer');
    expect(m0010).toContain('SET search_path = pg_catalog, public');
  });

  it('hardens create_atomic_booking in 0011 with auth.uid(), server quote, and awaiting_payment status', () => {
    const m0011 = readMigration('0011_');
    expect(m0011).toContain('v_caller_uid := auth.uid();');
    expect(m0011).toContain("'FORBIDDEN_USER_MISMATCH'");
    expect(m0011).toContain("'INVALID_VEHICLE'");
    expect(m0011).toContain("'INVALID_SPACE'");
    expect(m0011).toContain('public.get_peak_simultaneous_occupancy');
    expect(m0011).toContain('public.calculate_booking_quote');
    expect(m0011).toContain("'awaiting_payment'");
    expect(m0011).toContain("'provider_pending'");
    expect(m0011).toContain(
      'REVOKE ALL ON FUNCTION public.create_atomic_booking'
    );
    expect(m0011).toContain(
      'REVOKE ALL ON FUNCTION public.expire_stale_bookings_and_holds() FROM PUBLIC, anon, authenticated'
    );
  });

  it('enforces RLS and search_path on every new table & SECURITY DEFINER function in 0011-0013', () => {
    const expectedRlsTables = [
      { prefix: '0011_', table: 'public.commission_rules' },
      { prefix: '0011_', table: 'public.operator_commission_agreements' },
      { prefix: '0011_', table: 'public.booking_financial_breakdowns' },
      { prefix: '0012_', table: 'public.payment_webhook_events' },
      { prefix: '0012_', table: 'public.payment_transactions' },
      { prefix: '0013_', table: 'public.ev_chargers' },
      { prefix: '0013_', table: 'public.ev_charging_tariffs' },
      { prefix: '0013_', table: 'public.ev_charging_sessions' },
    ];

    for (const item of expectedRlsTables) {
      const sql = readMigration(item.prefix);
      expect(sql).toContain(
        `ALTER TABLE ${item.table} ENABLE ROW LEVEL SECURITY;`
      );
    }

    const m0012 = readMigration('0012_');
    expect(m0012).toContain('CONSTRAINT uq_payment_webhook_provider_event UNIQUE (provider, event_id)');
    expect(m0012).toContain('p_signature_verified IS NOT TRUE');
    expect(m0012).toContain(
      'REVOKE ALL ON FUNCTION public.process_payment_webhook_event'
    );

    const m0013 = readMigration('0013_');
    expect(m0013).toContain("hardware_integration_status TEXT NOT NULL DEFAULT 'unconnected_manual'");
    expect(m0013).toContain('CREATE OR REPLACE VIEW public.public_parking_discovery AS');
    expect(m0013).toContain('available_ev_charger_count');
  });

  it('pins search_path on 0002/0004 functions, widens payment_sub_status, prevents payout self-verify, and adds EV/webhook guards in 0014', () => {
    const m0014 = readMigration('0014_');
    expect(m0014).toContain('ALTER FUNCTION public.has_role(TEXT) SET search_path = pg_catalog, public;');
    expect(m0014).toContain('ALTER FUNCTION public.is_admin() SET search_path = pg_catalog, public;');
    expect(m0014).toContain('ALTER FUNCTION public.owns_listing(UUID) SET search_path = pg_catalog, public;');
    expect(m0014).toContain('ALTER FUNCTION public.handle_new_auth_user() SET search_path = pg_catalog, public;');
    expect(m0014).toContain('ALTER FUNCTION public.is_feature_enabled(TEXT) SET search_path = pg_catalog, public;');
    expect(m0014).toContain("'cash_pending'");
    expect(m0014).toContain("'cash_collected'");
    expect(m0014).toContain('prevent_non_admin_payout_account_verification');
    expect(m0014).toContain("'SPACE_VEHICLE_MISMATCH'");
    expect(m0014).toContain("'BOOKING_NOT_ACTIVE'");
    expect(m0014).toContain('CREATE OR REPLACE FUNCTION public.attach_ev_charger_to_booking');
    expect(m0014).toContain('REVOKE ALL ON FUNCTION public.attach_ev_charger_to_booking(UUID, UUID, NUMERIC) FROM PUBLIC;');

    const dbTypes = readFileSync(join(process.cwd(), 'src', 'types', 'database.ts'), 'utf8');
    const payoutStart = dbTypes.indexOf('export type PayoutAccountRow');
    const payoutEnd = dbTypes.indexOf('export type ManualBypassAuditRow');
    expect(payoutStart).toBeGreaterThan(-1);
    expect(payoutEnd).toBeGreaterThan(payoutStart);
    const payoutSection = dbTypes.slice(payoutStart, payoutEnd);
    expect(payoutSection).toContain('ifsc_or_routing: string | null;');
    expect(payoutSection).toContain('is_verified: boolean;');
    expect(payoutSection).toContain('reference_id: string;');
    expect(payoutSection).toContain('net_owner_cash: number;');
    expect(payoutSection).not.toContain('requested_amount: number;');
    expect(payoutSection).not.toContain('cash_expected_amount: number;');
  });

  it('enforces single Principal Admin IAM, identity isolation, immutable audit trail, and 0016 RLS remediation in 0018', () => {
    const expectedPrefixes = Array.from({ length: 18 }, (_, idx) =>
      String(idx + 1).padStart(4, '0')
    );
    for (const prefix of expectedPrefixes) {
      expect(files.some((f) => f.startsWith(`${prefix}_`))).toBe(true);
    }

    const m0018 = readMigration('0018_');
    expect(m0018).toContain('uq_single_principal_admin');
    expect(m0018).toContain('chk_principal_cannot_be_suspended_or_revoked');
    expect(m0018).toContain('ALTER TABLE public.admin_accounts ENABLE ROW LEVEL SECURITY;');
    expect(m0018).toContain('ALTER TABLE public.admin_permission_assignments ENABLE ROW LEVEL SECURITY;');
    expect(m0018).toContain('ALTER TABLE public.admin_bootstrap_state ENABLE ROW LEVEL SECURITY;');
    expect(m0018).toContain('ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;');
    expect(m0018).toContain('prevent_admin_audit_log_mutation');
    expect(m0018).toContain('IMMUTABLE_AUDIT_LOG');
    expect(m0018).toContain('enforce_user_role_identity_boundary');
    expect(m0018).toContain('enforce_admin_account_isolation');
    expect(m0018).toContain('block_admin_from_operator_staff');
    expect(m0018).toContain('SET search_path = pg_catalog, public');
    expect(m0018).toContain("manual_bypass_audits");
    expect(m0018).toContain("business_payout_settings");
    expect(m0018).toContain("refund_requests");

    const invalidInsertPolicy =
      /CREATE\s+POLICY[\s\S]{0,200}?FOR\s+INSERT[\s\S]{0,200}?\bUSING\s*\(/i;
    expect(invalidInsertPolicy.test(m0018)).toBe(false);
  });

  it('remediates Chunk 2B scope, role-deletion, FK, and flat is_admin bypasses in 0019 and unifies Edge IAM', () => {
    const m0019 = readMigration('0019_');
    expect(m0019).toContain('DROP POLICY IF EXISTS "user_roles_delete_non_admin" ON public.user_roles;');
    expect(m0019).toContain("AND role IN ('individual_owner', 'business_partner')");
    expect(m0019).toContain('public.has_scoped_admin_for_listing(');
    expect(m0019).toContain('public.has_scoped_admin_for_partner(');
    expect(m0019).toContain('p_scope_type TEXT');
    expect(m0019).toContain('p_scope_values TEXT[]');
    expect(m0019).toContain('REFERENCES public.bookings(id)');
    expect(m0019).toContain("CHECK (submitted_by_role IN ('driver', 'owner', 'operator', 'staff', 'admin'))");

    // Must not keep flat `OR public.is_admin()` bypasses in 0019 executable SQL
    const executableSql = m0019
      .split('\n')
      .filter((line) => !line.trimStart().startsWith('--'))
      .join('\n');
    expect(executableSql).not.toContain('OR public.is_admin()');
    expect(executableSql).not.toContain('OR p_scope_value IS NULL');

    const invalidInsertPolicy =
      /CREATE\s+POLICY[\s\S]{0,200}?FOR\s+INSERT[\s\S]{0,200}?\bUSING\s*\(/i;
    expect(invalidInsertPolicy.test(m0019)).toBe(false);

    const edgeIam = readFileSync(
      join(process.cwd(), 'supabase', 'functions', 'admin-iam', 'index.ts'),
      'utf8'
    );
    expect(edgeIam).toContain('adminIamCore.ts');
    expect(edgeIam).toContain('supabaseAdminStore.ts');
    expect(edgeIam).not.toContain("'Access-Control-Allow-Origin': '*'");
  });

  it('enforces 4-digit gate OTPs, 5-attempt lockout, 10-min grace + 1.10x overtime, manual bypass audit, and webhook Edge verification in 0020', () => {
    const expectedPrefixes = Array.from({ length: 20 }, (_, idx) =>
      String(idx + 1).padStart(4, '0')
    );
    for (const prefix of expectedPrefixes) {
      expect(files.some((f) => f.startsWith(`${prefix}_`))).toBe(true);
    }

    const m0020 = readMigration('0020_');
    expect(m0020).toContain('CREATE OR REPLACE FUNCTION public.assign_booking_gate_otps');
    expect(m0020).toContain('CREATE OR REPLACE FUNCTION public.confirm_pay_at_facility');
    expect(m0020).toContain('CREATE OR REPLACE FUNCTION public.verify_gate_otp');
    expect(m0020).toContain('CREATE OR REPLACE FUNCTION public.perform_manual_gate_bypass');
    expect(m0020).toContain('CREATE OR REPLACE FUNCTION public.mark_cash_payment_collected');
    expect(m0020).toContain('CREATE OR REPLACE FUNCTION public.admin_review_listing');
    expect(m0020).toContain('CREATE OR REPLACE FUNCTION public.admin_review_refund_request');

    expect(m0020).toContain("p_otp !~ '^\\d{4}$'");
    expect(m0020).toContain('v_next_attempts >= 5');
    expect(m0020).toContain("INTERVAL '15 minutes'");
    expect(m0020).toContain('v_overstay_mins > 10');
    expect(m0020).toContain('v_hourly_rate * 1.10');
    expect(m0020).toContain('business_partner_flagged');
    expect(m0020).toContain('central_admin_flagged');
    expect(m0020).toContain('SET search_path = pg_catalog, public');

    const executableSql = m0020
      .split('\n')
      .filter((line) => !line.trimStart().startsWith('--'))
      .join('\n');
    expect(executableSql).not.toContain('OR public.is_admin()');

    const invalidInsertPolicy =
      /CREATE\s+POLICY[\s\S]{0,200}?FOR\s+INSERT[\s\S]{0,200}?\bUSING\s*\(/i;
    expect(invalidInsertPolicy.test(m0020)).toBe(false);

    const webhookEdge = readFileSync(
      join(process.cwd(), 'supabase', 'functions', 'payment-webhook', 'index.ts'),
      'utf8'
    );
    expect(webhookEdge).toContain('verifyWebhookHmacSignature');
    expect(webhookEdge).toContain('process_payment_webhook_event');
    expect(webhookEdge).toContain('assign_booking_gate_otps');
    expect(webhookEdge).not.toContain("'Access-Control-Allow-Origin': '*'");
  });
});
