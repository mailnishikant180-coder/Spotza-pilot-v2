# SPOTZA — Comprehensive Supabase Pre-Deployment Audit

**Date:** 2026-12-24  
**Scope:** `supabase/migrations/0001`–`0024`, `supabase/config.toml`, `supabase/seed.sql`, `supabase/verify_schema.sql`, `supabase/functions/admin-iam`, `supabase/functions/payment-webhook`, and client/server Supabase integration (`src/services/supabase/*`, `server.ts`).  
**Mode:** Strictly read-only audit (no code, migration, or live database modifications).  
**Pre-Deployment Verdict:** **`NO-GO (Fresh DB Rollout)` / `CONDITIONAL (Patched Existing DB)`** — One confirmed **P0** migration blocker on clean databases (`0016` FK error), two **P1** Edge Function/live-verification items, and **zero** unresolved static RLS/`search_path`/secret-leak issues.

---

## 1. Automated & Static Audit Results

| Check | Result | Evidence |
| --- | --- | --- |
| Migration sequence & invariants (`bun run validate:migrations`) | **PASS** | 24 sequential migrations (`0001`–`0024`), no gaps or duplicates |
| Row Level Security coverage (`0001`–`0024`) | **PASS** | **57 / 57** unique `public` tables enable RLS (`0` missing) |
| `SECURITY DEFINER` `SET search_path` (`0001`–`0024`) | **PASS** | **90 / 90** function definitions pin `search_path` (`0` missing) |
| Wide-open `USING (true)` / `WITH CHECK (true)` policies | **PASS (after `0018`)** | All 7 permissive policies created in `0016` are explicitly dropped in `0018` |
| Privileged RPC grants (`0021`–`0024`) | **PASS** | All 9 gate/exit/cash RPCs revoke from `PUBLIC, anon, authenticated` (`service_role` only); `anon` has `EXECUTE` only on 3 public helper functions (`is_feature_enabled`, `calculate_distance_km`, `search_nearby_listings`) |
| `supabase/seed.sql` hygiene | **PASS** | Idempotent reference data only; zero passwords, secrets, or fake user accounts |
| Secret scan (`bun run scan:secrets`) | **PASS** | 264 files scanned, 8 credential patterns checked, 0 leaks |
| Client bundle `service_role` check (`src/`) | **PASS** | Zero `SUPABASE_SERVICE_ROLE_KEY` / `sb_secret_` usage (references in `src/services/supabase/config.ts` are solely the client-side rejection guard) |
| Security test suite (`bun run test:security`) | **PASS** | 56 pass, 0 fail, 455 expect() calls across 5 files |
| Dependency audit (`bun audit`) | **PASS** | 0 vulnerabilities across 275 packages |
| Live Supabase DB / Auth / Edge Function execution | **NOT VERIFIED** | Supabase CLI (`supabase`) and live staging credentials are absent in this container |

---

## 2. Prioritized Findings

### P0 — Critical (Blocks Fresh Database Deployment)

- **`SB-01` — Invalid foreign key `public.bookings(booking_id)` in migration `0016`:**
  - **Location:** `supabase/migrations/0016_finalized_booking_otp_bypass_refunds.sql`, lines **22** and **56** (`manual_bypass_audits.booking_id` and `refund_requests.booking_id`).
  - **Evidence:** `public.bookings` primary key is `id`, not `booking_id`. Every other FK across all 24 migrations correctly references `public.bookings(id)`.
  - **Impact:** On any **fresh** Supabase PostgreSQL project (`npx supabase db push` or sequential SQL Editor rollout), `0016` will fail immediately with `column "booking_id" referenced in foreign key constraint does not exist` and stop before `0017`–`0024` can run. (Migration `0019` attempts to reconcile this, but executes *after* `0016`.)
  - **Remediation (requires explicit approval before altering historical migration):** Fix lines 22 and 56 in `0016` from `public.bookings(booking_id)` to `public.bookings(id)` for clean-DB installs, or document a one-time pre-`0019` patch step if preserving `0016` verbatim.

### P1 — High (Verify Before Go-Live)

- **`SB-02` — Edge Functions lack `deno.json` import map and pin legacy `std@0.177.0`:**
  - **Location:** `supabase/functions/admin-iam/index.ts`, `supabase/functions/payment-webhook/index.ts`.
  - **Evidence:**
    - `payment-webhook` imports `src/services/payments/webhookProcessor.ts`, which uses `import type ... from '@/src/types/database'` (no `.ts`, `@/` alias) without a `deno.json` import map.
    - `admin-iam` imports `server/adminMfa.ts` and `server/authEventLogger.ts`, both using `node:crypto`.
    - Both pin `https://deno.land/std@0.177.0/http/server.ts`.
  - **Impact:** `npx supabase functions deploy` may fail during Deno bundling/typechecking or runtime initialization.
  - **Remediation:** Add `supabase/functions/deno.json` (or switch shared type imports to relative `.ts` paths), test-deploy both functions directly to a staging project, and upgrade from `std@0.177.0` to `Deno.serve` when convenient.

- **`SB-03` — Live staging verification of migrations `0021`–`0024` has not been executed:**
  - **Impact:** Actual PostgreSQL execution, RLS isolation across real `anon`/`authenticated`/`service_role` sessions, TOTP MFA/AAL2 enforcement, concurrent `FOR UPDATE` locks, and live webhook callbacks are unverified.
  - **Remediation:** Follow `docs/SUPABASE_DIRECT_SETUP_NO_GITHUB.md` on a staging Supabase project, run `supabase/verify_schema.sql`, and execute `tests/stagingIntegration.test.ts` (also extend it to cover `0024` tables/RPCs).

### P2 — Medium

- **`SB-04` — Duplicate `CREATE TABLE IF NOT EXISTS` across `0016` and `0019`:**
  - Tables: `manual_bypass_audits`, `business_payout_settings`, `refund_requests`. `0019` already reconciles `staff_user_id` via `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` + backfill from `gatekeeper_id`, which is safe once `SB-01` is resolved, but should be verified on a fresh staging DB.
- **`SB-05` — Stale report migration range:**
  - `SPOTZA-STAGING-CONFIGURATION-REPORT.md` still references applying migrations `0001`–`0014` instead of `0001`–`0024`, and references a previous staging project URL (`wumrqjhmgotibmtwrypt.supabase.co`). Confirm which Supabase project is the intended staging target before deploying.

### P3 — Low

- **`SB-06` — `supabase/config.toml` Postgres version & redirect URLs:**
  - `major_version = 15` should match your live Supabase project's actual PostgreSQL major version (15 or 17) before linking/branching.
  - Replace the broad `https://*.pages.dev/**` redirect URL in Dashboard Auth settings with your exact production/staging Cloudflare Pages domains before public launch.
- **`SB-07` — Static IP hash salt:**
  - `server/authEventLogger.ts` uses default salt `'spotza-ip-v1'`; configure a per-environment secret salt before correlating IP hashes across environments.

---

## 3. Recommended Pre-Deployment Checklist (In Order)

1. **Resolve `SB-01`:** Approve fixing `public.bookings(booking_id)` → `public.bookings(id)` on lines 22 and 56 of `0016` (or verify it's already patched on your target DB).
2. **Test Edge Function deploys (`SB-02`):** Add relative type imports / `deno.json` if `npx supabase functions deploy` flags `@/src/types/database` or `node:crypto`.
3. **Backup & apply `0001`–`0024` on staging (`SB-03`):** Use `docs/SUPABASE_DIRECT_SETUP_NO_GITHUB.md` (CLI or SQL Editor).
4. **Run `supabase/verify_schema.sql`** and confirm every check passes (all RLS true, all `search_path` pinned, zero plaintext OTPs, `verify_admin_audit_chain()` returns `ok = true`).
5. **Tighten Auth Redirect URLs & confirm PG version (`SB-06`).**
6. **Set server-only env vars** (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `GATE_OTP_HMAC_SECRET`, `SPOTZA_ALLOWED_ORIGINS`) and verify `GET /api/ready` returns `200`.
