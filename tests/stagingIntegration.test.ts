import { describe, expect, test } from 'bun:test';
import { createClient } from '@supabase/supabase-js';

/**
 * Staging-gated live integration harness.
 * NEVER fabricates live success when staging environment credentials are absent.
 */
const STAGING_URL = process.env.STAGING_SUPABASE_URL?.trim() || '';
const STAGING_SERVICE_KEY = process.env.STAGING_SERVICE_ROLE_KEY?.trim() || '';
const HAS_STAGING_ENV = Boolean(STAGING_URL && STAGING_SERVICE_KEY);

if (HAS_STAGING_ENV) {
  const adminClient = createClient(STAGING_URL, STAGING_SERVICE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  describe('STAGING LIVE INTEGRATION (requires STAGING_SUPABASE_URL + STAGING_SERVICE_ROLE_KEY)', () => {
    test('verify migration 0022 tables are reachable via service_role', async () => {
      const { error: otpErr } = await adminClient
        .from('booking_gate_otps')
        .select('id, facility_id, qr_entry_consumed_at')
        .limit(1);
      expect(otpErr).toBeNull();

      const { error: chErr } = await adminClient
        .from('gate_verification_challenges')
        .select('id, status')
        .limit(1);
      expect(chErr).toBeNull();

      const { error: anchorErr } = await adminClient
        .from('audit_anchor_exports')
        .select('id, delivery_status')
        .limit(1);
      expect(anchorErr).toBeNull();
    });

    test('verify audit hash chain RPC succeeds on live staging DB', async () => {
      const { data, error } = await adminClient.rpc('verify_admin_audit_chain');
      expect(error).toBeNull();
      const row = Array.isArray(data) ? data[0] : data;
      expect(Boolean(row?.ok)).toBe(true);
    });

    test('verify migration 0023 apply_verified_gate_action_cas is deployed and fails closed on empty verifier', async () => {
      const { data, error } = await adminClient.rpc('apply_verified_gate_action_cas', {
        p_booking_id: '00000000-0000-0000-0000-000000000000',
        p_facility_id: '00000000-0000-0000-0000-000000000000',
        p_action_type: 'entry',
        p_expected_hmac: '',
        p_expected_key_version: 'v1',
      });
      expect(error).toBeNull();
      const row = Array.isArray(data) ? data[0] : data;
      expect(row?.ok).toBe(false);
      expect(row?.error_code).toBe('INVALID_VERIFIER');
    });
  });
}

if (!HAS_STAGING_ENV) {
  test('staging live integration tests explicitly skipped until staging credentials are provided', () => {
    expect(HAS_STAGING_ENV).toBe(false);
  });
}
