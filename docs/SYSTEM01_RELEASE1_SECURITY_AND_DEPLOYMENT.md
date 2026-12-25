# SPOTZA — System 01 Release 1 Security & Deployment Guide

> **Completion Classification Standard**: This document uses strictly bounded labels:
> `NOT STARTED` | `IN PROGRESS` | `IMPLEMENTED` | `LOCALLY VERIFIED` | `STAGING VERIFIED` | `PRODUCTION VERIFIED`.
> No live control is claimed as `STAGING VERIFIED` or `PRODUCTION VERIFIED` without actual execution against live Supabase/Cloud infrastructure.

---

## 1. Stage 1 Repository Audit & Defect Inventory

### Core System 01 Architecture
- **Frontend**: React 19 + TypeScript + Vite SPA (`src/`). Hosts Driver booking/pass views, Staff facility operations console (`FacilityOperationsPanel.tsx`), and Admin IAM consoles. Uses only browser-safe `VITE_*` variables.
- **Backend API**: Node.js + Express (`server.ts`, `server/*.ts`). Enforces Helmet headers, explicit non-wildcard CORS, rate limits, request IDs, timeouts, fail-closed prod env validation, CSPRNG Gate OTP issuance/HMAC verification, signed QR verification & consumption, MFA/recovery governance, machine identity registry, and external audit anchor delivery.
- **Edge Function**: `supabase/functions/admin-iam/index.ts`. Shares `server/adminIamCore.ts` and `server/supabaseAdminStore.ts` with Express.
- **Database**: PostgreSQL + Supabase Auth + RLS across migrations `0001`–`0023` (`0001`–`0020` historical and unmodified; `0021` System 01 hardening; `0022` Release 1 remediation; `0023` facility-bound OTP CAS transition).

### Official Approved Gate OTP Workflow (Driver-to-Operator Submission)
SPOTZA uses the officially approved **Driver-to-Operator OTP Verification** workflow — **not** a driver-only keypad system:
1. A valid booking exists.
2. SPOTZA generates distinct CSPRNG entry and exit OTPs bound to booking, facility, and purpose (`spotza:gate-otp:v2` HMAC).
3. OTPs are delivered to and displayed in the **driver's app only** (`/api/gate/otp/issue` and `/api/gate/otp/reissue` remain strictly driver-only).
4. The driver voluntarily shares the 4-digit OTP with the parking operator.
5. The authorized operator enters the driver-shared OTP into `FacilityOperationsPanel.tsx`, which submits it to `POST /api/gate/otp/verify` with the staff member's authenticated session token.
6. The backend verifies authorization (`evaluateOperatorOtpAuthorization`), checks facility scope, performs constant-time HMAC verification against `booking_gate_otps`, and executes atomic CAS state transition (`public.apply_verified_gate_action_cas` in migration `0023`).
7. Valid verification marks the credential single-use across both OTP and QR flags, updates booking status, calculates 10-minute grace + 1.10x overtime billing on exit, and returns safe operational status only (zero OTP or verifier).
8. Sanitized lifecycle events (`gate_otp_issued`, `gate_otp_reissued`, `gate_otp_verified`, `gate_otp_failed`, `gate_otp_locked`) are logged without ever recording OTP values.

### Defect List & Release 1 Remediations

| Severity | Finding | Remediation Applied | Status |
|---|---|---|---|
| **Critical** | `POST /api/gate/otp/issue` overwrote existing OTPs/salts/JTIs without incrementing `reissue_count`, bypassing `GATE_OTP_REISSUE_LIMIT`; reissue & failure counters used non-atomic read-then-write JS queries. | Added `public.upsert_gate_otp_atomic` (rejects overwrite on `issue` with `ALREADY_ISSUED`, enforces `reissue_count`, preserves active `locked_until`) and `public.record_gate_otp_failure_atomic` with `FOR UPDATE` locks in migration `0022`. | `LOCALLY VERIFIED` (live DB race test pending staging) |
| **Critical** | `POST /api/gate/qr/verify` only checked HMAC/expiry — no caller auth, no facility binding, no `jti` revocation check, no single-use consumption, and no booking state transition. | Bound `facilityId` into signed QR payload, added `qr_entry_consumed_at`/`qr_exit_consumed_at`/`qr_revoked_at` in `0022`, added atomic `consume_gate_qr_and_transition` RPC, required driver/facility staff/machine (`gate:verify_qr`) auth on `/api/gate/qr/verify`. | `LOCALLY VERIFIED` (live DB replay test pending staging) |
| **Critical** | Earlier Release 1 draft blocked facility operators on `POST /api/gate/otp/verify` (`DRIVER_ONLY_OTP_VERIFICATION`), breaking the approved workflow; `FacilityOperationsPanel.tsx` also called revoked client `verify_gate_otp` RPC. | Restored authorized facility owner/staff/operator submission on `POST /api/gate/otp/verify` via `evaluateOperatorOtpAuthorization` (while keeping `/issue` and `/reissue` strictly driver-only and zero staff read access to stored OTPs). Switched `FacilityOperationsPanel.tsx` to `verifyGateOtpViaServer`. Optional `/api/gate/challenges` routes remain available for secondary challenge flows. | `LOCALLY VERIFIED` |
| **Critical** | Potential TOCTOU window between HMAC OTP verification and PostgreSQL state transition during concurrent reissue/key rotation. | Added `public.apply_verified_gate_action_cas` in migration `0023` (`service_role`-only, `FOR UPDATE` locking both `bookings` and `booking_gate_otps`, CAS check returning `OTP_ROTATED_RETRY` on mismatch, single-use across OTP & QR flags). Bound `facilityId` into v2 OTP HMAC (`-fb` key-version suffix) with configurable `GATE_OTP_TTL_MINUTES` (`5..240`, default `60`). | `LOCALLY VERIFIED` (apply `0023` on staging to verify live) |
| **Critical** | Migration `0020`'s `mark_cash_payment_collected(UUID)` referenced non-existent `cash_collection_ledger` columns (`expected_cash_amount`, `collected_cash_amount`, `collected_by`). | Replaced function forward-only in migration `0022` using `0007`'s real columns (`collected_amount`, `net_owner_cash`, `collection_status`, `collector_user_id`). | `IMPLEMENTED` (apply `0022` on staging to verify) |
| **High** | `trg_user_roles_governance` fired only `BEFORE INSERT`, leaving `UPDATE` escalation paths unguarded. | Extended trigger to `BEFORE INSERT OR UPDATE ON public.user_roles` in migration `0022`. | `IMPLEMENTED` (apply `0022` on staging to verify) |
| **High** | Recovery code verification updated `used_at` without atomic `.is('used_at', null)` check and did not log auth events. | Updated `/api/admin/iam/mfa/verify-recovery` to conditionally consume (`WHERE used_at IS NULL`), return `409` on concurrent replay, log `mfa_recovery_consumed`/`mfa_recovery_failed`, and explicitly return `aalElevated: false`. | `LOCALLY VERIFIED` |
| **High** | Supabase Edge Function `admin-iam` enforced `requireMfa` only on `context`, not on `directory`, `audit-logs`, `provision`, `permissions`, or `status`. | Added `requireMfa` on all read/write actions and `requireRecentReauth: requireMfa` on `provision`, `permissions`, and `status`. | `LOCALLY VERIFIED` |
| **High** | External audit anchor webhook (`SPOTZA_AUDIT_ANCHOR_WEBHOOK_URL`) had no delivery implementation, signing, SSRF blocking, or failure alerting. | Implemented `deliverExternalAuditAnchor()` with HTTPS-only prod enforcement, private/metadata host blocking, `X-Spotza-Anchor-Signature` HMAC-SHA256, `5s` timeout, `audit_anchor_exports` history table, `POST /api/admin/iam/audit-logs/anchor`, and critical failure logging. | `LOCALLY VERIFIED` |
| **High** | `package.json` `lint` simply ran `tsc --noEmit`; CI lacked SQL validation, secret scan, and staging-gated integration job. | Added `scripts/lint.ts`, `scripts/validate-migrations.ts`, `scripts/secret-scan.ts`, `tests/stagingIntegration.test.ts`, and upgraded `.github/workflows/ci.yml`. | `LOCALLY VERIFIED` |
| **Medium** | Machine identity registry lacked list (safe projection) and rotation endpoints and did not write `machine_integration_audit_logs`. | Added `GET /api/admin/machine-identities` (omitting hash/salt), `POST /api/admin/machine-identities/:id/rotate` (`key_version` bump), and audit logging on provision, rotate, revoke, and QR verification. | `LOCALLY VERIFIED` |
| **Medium** | Missing startup fail-closed env check, structured JSON logger, `/api/ready`, request timeout middleware, graceful shutdown, and Cloud Run Dockerfile. | Added `server/logger.ts`, `validateServerStartupEnv()`, `createRequestTimeoutMiddleware()`, `/api/ready`, `SIGTERM`/`SIGINT` shutdown, `Dockerfile`, and `.dockerignore`. | `LOCALLY VERIFIED` |

---

## 2. Database Security Assessment (Migrations 0001–0023)
- Historical migrations `0001`–`0020` remain **completely unchanged**.
- Migration `0021` previously corrected: `confirm_pay_at_facility` real `cash_collection_ledger` columns, `enforce_role_assignment_governance` as `SECURITY INVOKER`, valid `module_key` values `('iam', 'monitoring')` in `auth_event_logs_select_admin`, idempotent `DROP TRIGGER IF EXISTS`, UTC timestamp normalization in audit hash chain.
- Migration `0022` adds:
  - Corrected `public.mark_cash_payment_collected(UUID)`.
  - `BEFORE INSERT OR UPDATE` role governance trigger.
  - `facility_id`, `qr_entry_consumed_at`, `qr_exit_consumed_at`, `qr_revoked_at` on `public.booking_gate_otps` (remains `service_role` only — zero `anon`/`authenticated` access).
  - Atomic `FOR UPDATE` RPCs (`upsert_gate_otp_atomic`, `record_gate_otp_failure_atomic`, `consume_gate_qr_and_transition`, hardened `apply_verified_gate_action`), all `SECURITY DEFINER SET search_path = pg_catalog, public`, revoked from `PUBLIC, anon, authenticated`.
  - `public.gate_verification_challenges` (RLS scoped to driver, initiator, listing owner, or facility staff with `manage_bookings`; zero client writes).
  - `public.audit_anchor_exports` (RLS scoped to active `principal_admin` or admins with `iam`/`monitoring` `view`; zero client writes).
  - Conditional unique index `uq_admin_audit_logs_seq` on `admin_audit_logs (sequence_no)`.
- Migration `0023` adds:
  - `public.apply_verified_gate_action_cas(p_booking_id, p_facility_id, p_action_type, p_expected_hmac, p_expected_key_version)` (`SECURITY DEFINER SET search_path = pg_catalog, public`, revoked from `PUBLIC, anon, authenticated`, granted to `service_role` only).
  - Locks both `public.bookings` and `public.booking_gate_otps` with `FOR UPDATE`, rejects cross-facility mismatch (`OTP_FACILITY_MISMATCH`), rejects cancelled/expired/completed bookings, checks active lockout (`OTP_LOCKED`), performs compare-and-swap against `entry_otp_hmac`/`exit_otp_hmac` and `key_version` (`OTP_ROTATED_RETRY` on concurrent reissue), enforces single-use across both OTP and QR columns, applies 10-min grace + 1.10x overtime billing, and returns `booking_reference` with zero OTP or verifier fields.

---

## 3. Authentication, IAM & Gate Security Assessment

### A. Gate OTP & QR Security Controls
- **Approved Driver-to-Operator Submission**: `/api/gate/otp/issue` and `/api/gate/otp/reissue` are strictly **driver-only** (`403 FORBIDDEN` for staff/owners/admins). Staff **never** retrieve stored OTPs or verifiers (`SAFE_STAFF_BOOKING_COLUMNS` excludes `entry_otp`/`exit_otp`). Staff **may submit** the 4-digit OTP voluntarily shared by the driver on `POST /api/gate/otp/verify` via `FacilityOperationsPanel.tsx`.
- **Facility Binding & TTL**: OTP HMAC uses `spotza:gate-otp:v2|bookingId|facilityId|purpose|salt|otp` (key-version suffix `-fb`, backwards-compatible with v1). TTL is configurable via `GATE_OTP_TTL_MINUTES` (clamped `5..240`, default `60`).
- **QR Replay & Scope**: Every QR token embeds `bookingId`, `facilityId`, `purpose`, `jti`, `iat`, `exp` and is consumed atomically via `consume_gate_qr_and_transition`. Cross-facility scans, revoked JTIs, and duplicate scans fail closed.
- **Offline QR Limitation**: Offline scanners cannot guarantee global multi-device single-use replay prevention without network connectivity. Scanners must keep short TTLs (`<= 30 min`), maintain a local JTI seen-cache, and reconcile with `consume_gate_qr_and_transition` immediately on reconnect.

### B. OTP & QR Security Test Report Matrix
| Control | Verification Layer | Status |
|---|---|---|
| CSPRNG distinct entry/exit OTPs & constant-time HMAC | `bun test` (`gateOtpSecurity`, `release1Security`) | `LOCALLY VERIFIED` |
| Facility-bound v2 HMAC rejects swapped `facilityId` (v1 compat intact) | `bun test` (`release1Security`) | `LOCALLY VERIFIED` |
| Configurable `GATE_OTP_TTL_MINUTES` safe clamping (`5..240`, default `60`) | `bun test` (`release1Security`) | `LOCALLY VERIFIED` |
| Operator/owner submission allowed; cross-facility & strangers rejected | `bun test` (`release1Security`) | `LOCALLY VERIFIED` |
| `/issue` & `/reissue` strictly driver-only; staff booking reads exclude OTPs | Static & unit tests (`release1Security`, `bookingService`) | `LOCALLY VERIFIED` |
| `FacilityOperationsPanel.tsx` uses `/api/gate/otp/verify` (not revoked RPC) | Static & build check (`release1Security`) | `LOCALLY VERIFIED` |
| Sanitized OTP lifecycle events (`issued`/`reissued`/`verified`/`failed`/`locked`) | Static check (`release1Security`) | `LOCALLY VERIFIED` |
| Atomic CAS transition (`apply_verified_gate_action_cas`, `OTP_ROTATED_RETRY`) | SQL validation + unit check | `LOCALLY VERIFIED` (live DB test `NOT STARTED`) |
| 5-attempt lockout, 15-min duration, reissue limit preserved under concurrency | Unit + atomic SQL review | `LOCALLY VERIFIED` (live DB race test `NOT STARTED`) |
| Signed QR facility scope, expiry, replay & single-use consumption | Unit + concurrency simulation (`release1Security`) | `LOCALLY VERIFIED` (live DB race test `NOT STARTED`) |

### C. Auth, IAM & Audit Integrity Assessment
- **MFA & Recent Re-Auth**: Express and Edge Function `admin-iam` enforce `requireMfa` on all privileged actions and `requireRecentReauth` on mutations (`provision`, `permissions`, `status`). Live TOTP/AAL2 verification on staging remains `NOT STARTED`.
- **Principal Admin Recovery Policy**: Recovery codes are scrypt+SHA-256 hashed and single-use consumed atomically (`WHERE used_at IS NULL`). A verified recovery code logs `mfa_recovery_consumed` and does **not** mint a spoofed `aal2` JWT — the Principal Admin must re-enroll and verify TOTP in Supabase Auth to regain `aal2` privileges. If all factors and recovery codes are lost, recovery requires documented dual-control intervention via the Supabase dashboard (revoking the lost factor, logging an incident ticket, rotating secrets, and immediately re-enrolling MFA).
- **Machine Identities**: Safe projection list (`GET /api/admin/machine-identities`), rotation (`POST /api/admin/machine-identities/:id/rotate`), and audit logging on provision, rotate, revoke, and QR verify.
- **Audit Chain Limitations**: An internal PostgreSQL SHA-256 hash chain detects tampering by standard roles or partial row edits, **but cannot alone defend against a compromised PostgreSQL superuser**. External WORM/SIEM anchoring via `SPOTZA_AUDIT_ANCHOR_WEBHOOK_URL` (+ `SPOTZA_AUDIT_ANCHOR_SECRET`) is required for independent tamper evidence.

---

## 4. Environment Template & Deployment Guides (No Paid Infra Created Automatically)
See `.env.example` for the complete list of browser-safe (`VITE_*`) and server-only secret keys (including `GATE_OTP_TTL_MINUTES="60"`). Never place `SUPABASE_SERVICE_ROLE_KEY`, `GATE_OTP_HMAC_SECRET`, or webhook signing secrets in frontend code or Cloudflare Pages env vars.

### A. Supabase (Auth + PostgreSQL + Edge Function)
1. Configure a dedicated **staging** project first (never run unverified changes directly on production).
2. Take a recoverable backup before applying migrations (see Section 5).
3. Apply migrations in exact numerical order `0001` through `0023` via `supabase db push` or SQL Editor (never skip or alter `0001`–`0020`).
4. Deploy Edge Function: `supabase functions deploy admin-iam` and set Edge secrets:
   - `SPOTZA_PRINCIPAL_ADMIN_EMAIL`
   - `SPOTZA_BOOTSTRAP_SECRET`
   - `SPOTZA_ALLOWED_ORIGINS` (exact HTTPS Cloudflare Pages origin)
   - `SPOTZA_REQUIRE_ADMIN_MFA=true`
5. Enable Supabase Auth TOTP MFA and configure redirect URLs strictly to your exact Cloudflare Pages domain (no wildcards).

### B. Google Cloud Run (Express Backend API)
1. Build container locally or in Cloud Build using the included `Dockerfile`:
   - `docker build -t spotza-api:release1 .`
2. Configure Cloud Run service environment / Secret Manager secrets (never commit values):
   - `NODE_ENV=production`
   - `SUPABASE_URL` (HTTPS)
   - `SUPABASE_SERVICE_ROLE_KEY` (Secret Manager)
   - `GATE_OTP_HMAC_SECRET` (random 64-hex / >=32 chars, Secret Manager)
   - `GATE_OTP_KEY_VERSION=v1`
   - `GATE_OTP_TTL_MINUTES=60` (allowed range `5`–`240`)
   - `SPOTZA_ALLOWED_ORIGINS=https://<your-pages-domain>` (comma-separated HTTPS origins, no `*`)
   - `SPOTZA_TRUST_PROXY=1`
   - `SPOTZA_REQUIRE_ADMIN_MFA=true`
   - `SPOTZA_AUDIT_ANCHOR_WEBHOOK_URL` (HTTPS SIEM/WORM webhook)
   - `SPOTZA_AUDIT_ANCHOR_SECRET` (Secret Manager)
   - `SPOTZA_REQUEST_TIMEOUT_MS=15000`
   - `SPOTZA_LOG_LEVEL=info`
   - `RAZORPAY_WEBHOOK_SECRET`, `STRIPE_WEBHOOK_SECRET`, `CUSTOM_PARTNER_WEBHOOK_SECRET` (as enabled)
3. Configure Cloud Run probes:
   - Liveness probe: `GET /api/health`
   - Readiness probe: `GET /api/ready`
4. Set minimum TLS 1.2+, HTTPS-only ingress, and graceful termination window `>= 10s`.

### C. Cloudflare Pages (React/Vite Frontend)
1. Build command: `bun run build` (or `npm run build`); output directory: `dist`.
2. Environment variables (**browser-safe public only — NEVER put `SUPABASE_SERVICE_ROLE_KEY` here**):
   - `VITE_APP_NAME=SPOTZA`
   - `VITE_APP_ENV=production`
   - `VITE_ALLOW_DEMO_MODE=false`
   - `VITE_SUPABASE_URL=https://<project>.supabase.co`
   - `VITE_SUPABASE_ANON_KEY=<active publishable/anon key>`
   - `VITE_MAP_PROVIDER=none`
3. Configure `_redirects` or Cloudflare Pages SPA routing so all client routes serve `index.html`, and proxy `/api/*` to the Cloud Run service URL (or point frontend API base explicitly).

---

## 5. Staging Migration, Backup & Recovery Guide
1. **Pre-migration backup**:
   ```bash
   pg_dump "$STAGING_DATABASE_URL" --format=custom --no-owner --no-privileges -f "spotza_staging_pre_0022_$(date -u +%Y%m%dT%H%M%SZ).dump"
   sha256sum spotza_staging_pre_0022_*.dump > spotza_staging_pre_0022.sha256
   ```
2. **Verify checksum & order**: Run `bun run validate:migrations` before applying.
3. **Apply `0021` (if not yet applied), then `0022`, then `0023`** on staging inside a controlled maintenance window.
4. **Post-migration checks**:
   - Confirm `booking_gate_otps`, `gate_verification_challenges`, `audit_anchor_exports` exist with `rowsecurity = true`.
   - Confirm `anon` and `authenticated` cannot `SELECT` from `booking_gate_otps` or `admin_mfa_recovery_codes`, and cannot execute `apply_verified_gate_action_cas`.
   - Run `STAGING_SUPABASE_URL=... STAGING_SERVICE_ROLE_KEY=... bun test tests/stagingIntegration.test.ts`.
   - Test official Driver-to-Operator OTP flow: driver issues OTP → operator submits on `POST /api/gate/otp/verify` with facility ID → verifies `200 OK` and single-use consumption (`409`/`400` on replay).
   - Test concurrent double-scan of a signed QR token and verify exactly one `200 OK` and one `409 QR_ALREADY_USED`.
   - Test concurrent OTP reissue during verify returns `OTP_ROTATED_RETRY` rather than committing a stale verifier.
   - Test 5 wrong OTP guesses → 6th attempt returns `423 OTP_LOCKED`, and `/api/gate/otp/reissue` returns `423 OTP_LOCKED`.
   - Test `mark_cash_payment_collected` updates `cash_collection_ledger.collected_amount` without column errors.
5. **Rollback / Recovery**:
   - Application rollback: redeploy previous Cloud Run revision and Cloudflare Pages deployment.
   - Database rollback: prefer a new forward corrective migration; if catastrophic failure occurred during staging migration, restore from the verified `.dump` snapshot (`pg_restore --clean --if-exists -d "$STAGING_DATABASE_URL" spotza_staging_pre_0022_*.dump`).
   - Rotate `GATE_OTP_HMAC_SECRET` / webhook secrets immediately if any exposure is suspected (`GATE_OTP_KEY_VERSION=v2`).

---

## 6. Remaining Risk Register

| Risk | Likelihood | Impact | Mitigation / Owner |
|---|---|---|---|
| Migrations `0021`, `0022`, and `0023` not yet executed on live staging PostgreSQL | High (until staging run) | High | Blocked in local container (no `psql`/`supabase` CLI or staging credentials). Owner: Platform Engineer. |
| Live Supabase Auth MFA (TOTP enrollment, `aal2`, recent re-auth, global revocation) not yet verified | High (until staging run) | Critical | Execute live staging auth test plan after rotating API key and deploying `0021`–`0023`. |
| Offline QR scanner replay window during network outage | Medium | Medium | Enforce `<= 30 min` TTL, local JTI cache, and mandatory sync reconciliation on reconnect. |
| External WORM/SIEM audit anchor endpoint unconfigured | High (until ops provisions SIEM) | High | Configure `SPOTZA_AUDIT_ANCHOR_WEBHOOK_URL` + `SPOTZA_AUDIT_ANCHOR_SECRET` and monitor `audit_anchor_delivery_failed` alerts. |
| Prior Supabase staging publishable key returned HTTP 401 | High | Medium | Regenerate/verify active publishable key in Supabase Dashboard before staging smoke tests. |
| Workspace `/app/applet` lacks `.git` directory | Info | Low | Run git sync/PR checks in the connected local/GitHub clone (`mailnishikant180-coder/Spotza-pilot`). |

---

## 7. Production Readiness Checklist

- [x] Forward-only migrations `0022` and `0023` authored; `0001`–`0020` untouched.
- [x] Official Driver-to-Operator OTP workflow restored on `POST /api/gate/otp/verify` and `FacilityOperationsPanel.tsx` (`LOCALLY VERIFIED`).
- [x] `bun run typecheck`, `bun run lint`, `bun run validate:migrations`, `bun run scan:secrets`, `bun test`, `bun audit`, `bun run build` passing locally (`LOCALLY VERIFIED`).
- [x] Startup fail-closed env validation, timeouts, structured redacted logging, `/api/ready`, graceful shutdown, and `Dockerfile` implemented (`LOCALLY VERIFIED`).
- [ ] Staging PostgreSQL backup taken & checksummed (`NOT STARTED` — requires staging DB credentials).
- [ ] Migrations `0021`, `0022`, and `0023` applied and verified on live staging PostgreSQL (`NOT STARTED`).
- [ ] Real PostgreSQL role RLS tests (driver, staff, owner, admin, anon) executed on staging (`NOT STARTED`).
- [ ] Live Supabase Auth TOTP enrollment, AAL2, recovery code single-use, suspension, and global revocation verified (`NOT STARTED`).
- [ ] Live concurrency tests (parallel QR scan, parallel OTP attempts, concurrent reissue vs CAS verify, parallel recovery code consume) executed against staging DB (`NOT STARTED`).
- [ ] External SIEM/WORM anchor endpoint provisioned and verified delivering `202`/`200` + alerting on `5xx` (`NOT STARTED`).
- [ ] Cloud Run + Cloudflare Pages staging deployments live and end-to-end smoke tested (`NOT STARTED`).
- [ ] Formal security sign-off for production release (`NOT STARTED`).

---

## 8. Actions Requiring Explicit Human Approval
1. Rotate/verify the active Supabase publishable/anon key and supply staging secrets (`STAGING_SUPABASE_URL`, `STAGING_SERVICE_ROLE_KEY`, `DATABASE_URL`) in a secure secret store (never in chat/Git).
2. Approve and execute staging database backup and apply migrations `0021`, `0022`, and `0023` to staging PostgreSQL.
3. Deploy `supabase/functions/admin-iam` with production/staging Edge secrets.
4. Provision the external immutable audit anchor endpoint (SIEM/WORM webhook) and approve `SPOTZA_AUDIT_ANCHOR_WEBHOOK_URL` / `SPOTZA_AUDIT_ANCHOR_SECRET`.
5. Approve creation/deployment of Google Cloud Run service and Cloudflare Pages project (including any billing/infra costs).
6. Approve pushing the Release 1 changes to a release branch and opening/merging the PR into `main` on `mailnishikant180-coder/Spotza-pilot`.
7. Approve any production database migration or production deployment only **after** every item in Section 7 reaches `STAGING VERIFIED`.
