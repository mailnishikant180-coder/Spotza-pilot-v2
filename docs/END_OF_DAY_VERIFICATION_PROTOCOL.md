# SPOTZA — Permanent End-of-Day Engineering Verification Protocol

Use this repeatable protocol at the end of every development session across all **14 SPOTZA systems** before closing work. It uses existing repository scripts (`package.json`) and requires zero new testing frameworks.

---

## 1. Session Closure Tiers

Select the tier that matches the systems touched during the session:

| Tier | Trigger | Required Checks |
| --- | --- | --- |
| **Tier 1 — Standard** | Docs, copy, UI styling, isolated non-security helpers | Section 2 (Repo inspection) + `typecheck` + `lint` + targeted `bun test` + `build` |
| **Tier 2 — Sensitive System** | Auth/IAM, RBAC, Gate OTP/QR, payments, cash ledger, DB migrations, APIs, webhooks, env/CORS/security middleware | All Tier 1 checks + `validate:migrations` + `scan:secrets` + full `bun test` + `test:security` + `bun audit` + live `curl` health/ready/fail-closed probes |
| **Tier 3 — Pre-Release / Staging Gate** | Release branch, migration rollout, or production deployment prep | All Tier 2 checks + canonical Git diff review + staging backup + migration execution + `stagingIntegration.test.ts` + live role/MFA/QR/OTP/payment verification |

---

## 2. Universal End-of-Day Steps (Every Session)

1. **Repository & Change Inspection**
   - In a Git checkout: run `git status`, `git diff --check`, and `git diff --stat`. Review the actual diff before closing.
   - If `.git` is unavailable (e.g., sandbox container): record explicitly as unavailable and list modified files by timestamp.
   - Confirm no backups, historical migrations, or uncommitted work were deleted or overwritten.
2. **Automated Verification (Record Exact Command + Result)**
   - `bun run typecheck` — TypeScript check (`tsc --noEmit`).
   - `bun run lint` — static security lint (`scripts/lint.ts`; note clearly if ESLint is still absent).
   - `bun run validate:migrations` — whenever `supabase/migrations/` changed.
   - `bun run scan:secrets` — whenever server/client config, env, or integrations changed.
   - `bun test` — unit, regression, and static SQL tests (note mock/simulated vs live DB coverage).
   - `bun run test:security` — mandatory whenever Tier 2 systems are touched.
   - `bun audit` — mandatory whenever `package.json`/`bun.lock` or Tier 2 systems changed.
   - `bun run build` — production frontend build (`vite build`).
3. **Environment & Secret Hygiene**
   - Verify no `SUPABASE_SERVICE_ROLE_KEY`, private webhook secrets, or real credentials appear in `src/`, `.env.example`, logs, or tests.
   - Never print `.env.local` values in reports or terminal transcripts.
4. **Live Smoke Probe (When Backend or Auth Changed)**
   - Verify `GET /api/health` (`200`) and `GET /api/ready` (`200` when configured, `503` fail-closed when unconfigured).
   - Confirm modified protected endpoints reject unauthenticated/unconfigured calls cleanly (never silent fallback or demo bypass).
5. **Document & Classify Closure**
   - Save report under `docs/EOD_VERIFICATION_REPORT_YYYY-MM-DD.md` using Sections A–H.
   - Classify findings strictly as `P0` (critical blocker), `P1` (release blocker), `P2` (moderate follow-up), `P3` (low-risk debt).
   - Clearly separate **Local**, **Staging**, and **Production** status. Never claim staging/production certification from local checks.
   - Record exactly one closure decision:
     - `PASS` — all required local checks pass, zero unresolved blockers.
     - `CONDITIONAL PASS` — local checks pass, non-blocking follow-ups assigned with owners.
     - `FAIL` — blocking defect or failed critical check; do not close as complete.

---

## 3. System-Specific Extra Checks (14 SPOTZA Systems)

Apply the extra check row for every system modified in the session:

| # | SPOTZA System | Extra Verification Checklist |
| --- | --- | --- |
| 01 | **Identity, Auth & Access Governance** | Production demo fail-closed; suspension/session revocation; admin MFA/AAL2 & recent re-auth; recovery codes hashed & single-use; role self-assignment blocked; role approval workflow; audit hash chain & redacted auth logs; machine identity scope/revocation. |
| 02 | **User, Driver & Vehicle Profiles** | Driver cannot read/modify another driver's profile or vehicles (RLS); vehicle category/plate validation; account deletion/deactivation preserves audit records. |
| 03 | **Owner & Business-Partner Onboarding** | Owner/partner role grant requires authorized approval; tenant/org isolation; payout account masking. |
| 04 | **Payments, Billing, Cash Ledger & Settlement** | 10-min grace + 1.10x overtime multiplier preserved; prepaid/postpaid balance math; server-created orders; HMAC signature & idempotent webhook handling; exact cash match + duplicate rejection + append-only refund/adjustment ledger; distinct `pending`/`failed`/`succeeded` states; driver/operator UI sync; reconciliation & double-payment guards. |
| 05 | **Facility & Listing Management** | Owner/staff scoping per facility; pricing/capacity validation; unpublished/suspended listings hidden from public discovery. |
| 06 | **Staff Management & RBAC Permissions** | Active membership checks; facility-scoped permissions (`manage_bookings`, `view_bookings`, `view_performance`); revoked staff lose access immediately. |
| 07 | **Discovery, Search & Maps** | Public-only fields returned; paid map/geocoding providers stay disabled unless feature-flagged + browser-restricted key present; no server map keys in `src/`. |
| 08 | **Booking Engine & Hold Allocation** | Overlap/double-booking prevention; bay capacity & multiday availability; atomic hold expiry; pricing matches backend authority. |
| 09 | **Gate Operations (OTP & Signed QR)** | Driver-to-Operator OTP workflow preserved; purpose separation (entry vs exit); 5-fail/15-min lockout; TTL & reissue invalidation; atomic single-use CAS; OTP/HMAC absent from staff booking queries & logs; QR signature/facility/purpose/expiry/replay guards. |
| 10 | **EV Charging & Tariff Integration** | Charger availability, tariff binding, EV charges summed accurately in final exit bill, feature-flag guards. |
| 11 | **Notifications & Realtime Sync** | Driver & operator receive consistent status updates on refresh and Realtime; no sensitive OTP/token leaks in notification payloads or logs. |
| 12 | **Admin Dashboards, Claims & Support** | Admin-only routes enforce role + AAL2; scoped admin permissions respected; complaints/claims isolated by tenant. |
| 13 | **Platform Config, Feature Flags & Storage** | Public vs private settings separation; storage bucket RLS policies enforced; production flags cannot enable demo auth. |
| 14 | **Observability, Audit, CI & Deployment** | Redacted structured logging; external audit anchor config; CORS allowlist & `trust proxy` defaults; `Dockerfile` non-root healthcheck; backup & rollback docs up to date; `.github/workflows/ci.yml` aligned with `package.json`. |

---

## 4. Database Migration Guardrails (Any Migration PR)

- Historical migrations are **immutable** — always add forward-only migrations.
- Every new table must enable RLS and explicitly `REVOKE`/`GRANT` minimal privileges.
- Every `SECURITY DEFINER` function must pin `SET search_path = pg_catalog, public` (or `+ extensions` only when required) and revoke execution from `PUBLIC, anon` unless intentionally public.
- Lock rows with `FOR UPDATE` **before** validating duplicate/terminal states and **before** any `UPDATE` inside plpgsql RPCs.
- Before applying migrations on staging or production: take a recoverable backup, record exact SQL version range applied, verify with real PostgreSQL roles, and document rollback steps.
