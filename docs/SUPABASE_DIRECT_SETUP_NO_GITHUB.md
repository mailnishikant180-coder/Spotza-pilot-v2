# SPOTZA — Direct Supabase Setup Guide (No GitHub Required)

This guide configures Supabase for SPOTZA directly using the **Supabase CLI** or the **Supabase Dashboard SQL Editor**, with **zero GitHub connection required**.

> **Security Rule:** Never paste `SUPABASE_SERVICE_ROLE_KEY`, webhook secrets, or `GATE_OTP_HMAC_SECRET` into frontend `VITE_*` variables, chat logs, or committed files.

---

## 1. Collect Your Supabase Project Values

From **Supabase Dashboard → Project Settings → API** (use a **staging** project first):

- **Project URL:** `https://<your-project-ref>.supabase.co`
- **Project Ref:** `<your-project-ref>` (the subdomain prefix)
- **Public key (browser-safe):** `anon` / `publishable` key (`sb_publishable_...` or JWT with `role: "anon"`)
- **Service-role key (server-only):** `service_role` / `secret` key (`sb_secret_...` or JWT with `role: "service_role"`)

Before applying any migration on an existing database, take a **manual backup** under **Database → Backups**.

---

## 2. Apply Migrations (`0001`–`0024`) Without GitHub

### Option A — Supabase CLI (Recommended)

Run from your local machine inside the SPOTZA folder (uses `supabase/config.toml`):

```bash
# 1. Authenticate directly with Supabase (no GitHub needed)
npx supabase login

# 2. Link this local folder to your Supabase project
npx supabase link --project-ref <your-project-ref>

# 3. Preview pending migrations without executing
npx supabase db push --dry-run

# 4. Push migrations 0001 through 0024 in exact sequence
npx supabase db push
```

### Option B — Supabase Dashboard SQL Editor (No CLI Required)

Open **Supabase Dashboard → SQL Editor → New query** and run each file in `supabase/migrations/` **one by one, strictly in ascending order**:

```text
0001_initial_schema.sql
0002_rls_policies.sql
0003_storage_buckets_and_policies.sql
0004_auth_and_feature_flags.sql
0005_location_and_map_provider_config.sql
0006_marketplace_and_booking_schema.sql
0007_payouts_and_payment_methods.sql
0008_notifications_system.sql
0009_fixes_and_robust_booking.sql
0010_security_rls_and_schema_remediation.sql
0011_commission_pricing_and_secure_booking_rpc.sql
0012_payment_lifecycle_and_webhook_idempotency.sql
0013_ev_charging_architecture_and_discovery.sql
0014_remediation_parity_ev_and_webhook_guards.sql
0015_multiday_availability_validation.sql
0016_finalized_booking_otp_bypass_refunds.sql
0017_owner_operator_workflows_and_rls.sql
0018_principal_admin_iam_and_security.sql
0019_chunk2b_security_remediation.sql
0020_gate_operations_overtime_and_refunds.sql
0021_system01_security_hardening.sql
0022_system01_release1_remediation.sql
0023_system01_otp_binding_and_cas.sql
0024_exit_billing_payment_and_settlement.sql
```

*(Optional local/staging sample data: run `supabase/seed.sql` only on non-production projects.)*

---

## 3. Run Post-Migration Verification

Paste the entire contents of `supabase/verify_schema.sql` (strictly read-only) into **SQL Editor** and confirm:
- Query 1: `rowsecurity = true` for all `public` tables.
- Query 2: Every `SECURITY DEFINER` function lists `search_path=...` in `function_config`.
- Query 3 & 7: Every table and RPC returns `exists_in_db = true`.
- Query 4: `booking_gate_otps`, `admin_mfa_recovery_codes`, `machine_identities`, and `machine_integration_audit_logs` have **no rows** granting access to `anon`/`authenticated`/`PUBLIC`; cash/exit ledgers show `SELECT` only.
- Query 5: `plaintext_entry_otps = 0` and `plaintext_exit_otps = 0`.
- Query 8: `verify_admin_audit_chain()` returns `ok = true`.

---

## 4. Configure Auth & MFA in Dashboard

In **Supabase Dashboard → Authentication**:
1. **Sign In / Providers → Email:** Enable email auth and confirm email.
2. **Multi-Factor Auth (MFA):** Enable **TOTP** (required for Admin `AAL2`).
3. **URL Configuration:**
   - **Site URL:** Your deployed frontend URL (or `http://localhost:3000` for local dev).
   - **Redirect URLs:** Add your frontend origins (e.g., `http://localhost:3000/**`, `https://<your-frontend-domain>/**`).
4. Disable anonymous sign-ins.

---

## 5. Set Edge Function Secrets & Deploy Functions (CLI, No GitHub)

```bash
# Set server-only secrets (generate strong random 32+ char strings locally)
npx supabase secrets set \
  SPOTZA_PRINCIPAL_ADMIN_EMAIL="<admin-email>" \
  SPOTZA_BOOTSTRAP_SECRET="<random-32+-char-secret>" \
  SPOTZA_ALLOWED_ORIGINS="https://<your-frontend-domain>" \
  RAZORPAY_WEBHOOK_SECRET="<optional-razorpay-secret>" \
  STRIPE_WEBHOOK_SECRET="<optional-stripe-secret>" \
  CUSTOM_PARTNER_WEBHOOK_SECRET="<optional-partner-secret>"

# Deploy Edge Functions (JWT policies come from supabase/config.toml)
npx supabase functions deploy admin-iam
npx supabase functions deploy payment-webhook --no-verify-jwt
```

---

## 6. Configure App Environment Variables (No GitHub Needed)

### Frontend (Cloudflare Pages UI or local `.env.local`)
Public keys **only**:
```env
VITE_APP_NAME="SPOTZA"
VITE_APP_ENV="staging"
VITE_ALLOW_DEMO_MODE="false"
VITE_SUPABASE_URL="https://<your-project-ref>.supabase.co"
VITE_SUPABASE_ANON_KEY="<your-public-anon-or-publishable-key>"
VITE_MAP_PROVIDER="none"
```

### Express Backend (Cloud Run / Hosting Env Vars — Server-Only)
```env
NODE_ENV="production"
SUPABASE_URL="https://<your-project-ref>.supabase.co"
SUPABASE_SERVICE_ROLE_KEY="<your-service-role-key>"
GATE_OTP_HMAC_SECRET="<random-32+-char-secret>"
GATE_OTP_KEY_VERSION="v2"
GATE_OTP_TTL_MINUTES="60"
SPOTZA_ALLOWED_ORIGINS="https://<your-frontend-domain>"
SPOTZA_REQUIRE_ADMIN_MFA="true"
SPOTZA_TRUST_PROXY="1"
SPOTZA_PRINCIPAL_ADMIN_EMAIL="<admin-email>"
SPOTZA_BOOTSTRAP_SECRET="<random-32+-char-secret>"
```

*(Optional webhook secrets: `RAZORPAY_WEBHOOK_SECRET`, `STRIPE_WEBHOOK_SECRET`, `CUSTOM_PARTNER_WEBHOOK_SECRET`, `SPOTZA_AUDIT_ANCHOR_WEBHOOK_URL`, `SPOTZA_AUDIT_ANCHOR_SECRET`.)*

---

## 7. Verify Live Connection

1. Restart the Express server and check:
   - `GET /api/health` → `200` with `"productionConfigValid": true, "serverIamReady": true`
   - `GET /api/ready` → `200` with `"ready": true`
2. Optionally run the live staging integration check locally (no GitHub CI needed):
   ```bash
   STAGING_SUPABASE_URL="https://<your-project-ref>.supabase.co" \
   STAGING_SERVICE_ROLE_KEY="<your-service-role-key>" \
   bun test tests/stagingIntegration.test.ts
   ```
