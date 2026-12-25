# SPOTZA SDIS — Supervisory Architecture Inspection & Phase 1 Plan

**Date:** 2026-12-21  
**Stage:** Stages 1–3 Complete (Read-Only Inspection, Gap Analysis & Phase 1 Design Plan)  
**Code Status:** **No application code, migrations, or configs modified.** Waiting for Admin authorization before Phase 1 implementation begins.  
**Core Principle:** *SDIS supervises SPOTZA asynchronously; it never sits in the synchronous request path of ordinary platform operations. SPOTZA must remain secure, operational, and physically safe to exit even when SDIS is unavailable.*

---

## 1. Existing Architecture Map

SPOTZA currently operates as a **single-backend, multi-portal platform** (zero SDIS runtime modules exist today):

- **Frontend (React 19 + Vite + TypeScript):** Four portals (`public`, `driver`, `individual-owner`, `business-partner`, `admin`) routed via `src/router/AppRouter.tsx`. Communicates directly with Supabase (anon/publishable key + RLS) for CRUD/Realtime, and with the Express backend (`/api/*`) for privileged IAM, gate OTP/QR verification, exit billing/payments, webhooks, and audit checks. Intended host: Cloudflare Pages.
- **Backend API (Node 22 + Express, `server.ts` + `server/*.ts`):**
  - `adminIamCore.ts`, `adminMfa.ts`, `supabaseAdminStore.ts`, `machineIdentity.ts` (System 01 IAM & MFA).
  - `gateOtpSecurity.ts`, `exitBilling.ts` (Gate OTP/QR HMAC v2, exit billing, settlement validation).
  - `securityMiddleware.ts`, `logger.ts`, `authEventLogger.ts` (CORS, Helmet, rate limits, timeouts, startup env validation, redacted logs, hash-chain verification, external audit anchor sender).
  - Intended host: Google Cloud Run (`Dockerfile`, non-root `spotza`, port `8080`, `HEALTHCHECK` on `/api/health`).
- **Database & Edge Functions (Supabase):** PostgreSQL migrations `0001`–`0024` (static validated; **not yet executed on live staging**), plus two Edge Functions (`supabase/functions/admin-iam`, `supabase/functions/payment-webhook`).
- **CI / Tooling:** `.github/workflows/ci.yml`, `scripts/lint.ts`, `scripts/secret-scan.ts`, `scripts/validate-migrations.ts`, `bun test` (`120 pass`), `bun run test:security` (`56 pass`), `bun audit` (`0` vulns).

---

## 2. Current Security-Control Inventory

| Phase 1 Domain | Existing Implementation (Verified Locally) | Actual Status |
| --- | --- | --- |
| **1. Identity & Access** | Supabase Auth, fail-closed Demo Mode in prod (`config.ts`), `adminIamCore.ts`, `adminMfa.ts` (AAL2, hashed single-use recovery codes), `role_approval_requests` + `trg_user_roles_governance` (`0021`), `session_version` revocation, non-admin `machine_identities` | Implemented locally; **unverified live on staging Supabase** |
| **2. Payment & Transaction Integrity** | `payment_webhook_events` HMAC + idempotency (`0012`/`0014`/`0024`), `exitBilling.ts` (10-min grace, 1.10x overtime), server-created orders, exact cash settlement + duplicate rejection + cumulative refund cap (`0024`), driver/operator Realtime sync | Implemented locally; **no degraded-mode cumulative limits; unverified live** |
| **3. Security Logging** | `server/logger.ts` (JSON structured, redacted via `sanitizeEventMetadata`), `auth_event_logs` (`0021`), `machine_integration_audit_logs` (`0021`), `exit_settlement_events` (`0024`), `manual_bypass_audits` (`0016`–`0020`) | Implemented locally; **no durable local fallback buffer when DB/log sink fails** |
| **4. Independent Append-Only Evidence** | `admin_audit_logs` SHA-256 hash chain + `verify_admin_audit_chain()` (`0021`) + `audit_anchor_exports` (`0022`) + `deliverExternalAuditAnchor()` | **Partial** — anchor webhook URL unset; **no separately controlled append-only storage account** |
| **5. Backup & Restoration** | `docs/MIGRATION_AND_ROLLBACK_GUIDE.md` (`0001`–`0020` only) + manual zip backups in root | **Weak** — outdated guide (misses `0021`–`0024`), no automated backup/restore verification probe |
| **6. Local Policy Enforcement** | Express `validateServerStartupEnv`, `securityMiddleware.ts` hardcoded limits/CORS/timeouts, RLS in SQL, client `isDemoModePermitted` | **Partial** — no signed, versioned, last-approved local policy artifact for degraded-mode limits |
| **7. Incident Runbooks & SEV-1..4** | None in repo (`SEV-1`–`SEV-4` ownership, timers, escalation absent) | **Missing** |
| **8. Independent Monitoring** | `/api/health`, `/api/ready`, `AdminMonitoringPage.tsx` (runtime probe + webhook count) | **Partial** — no out-of-band watchdog, alerting, or failure-injection probes |
| **9. Break-Glass Emergency Access** | `perform_manual_gate_bypass` (`0020`) for gate ops; Founder bootstrap (`adminIamCore.ts`) | **Partial** — no separate break-glass credential lifecycle, 24h mandatory review tracking, or quarterly drill SOP |
| **10. Outage & Degraded Mode** | Express fails closed (`503`) without Supabase; frontend fails closed in prod without keys | **Missing** — no explicit SDIS outage mode, local event spool, low-risk payment cap, or physical-egress offline SOP |

---

## 3. Trust-Boundary and Dependency Map

```text
[Browser / Driver / Host / Staff / Admin]  (Untrusted client; holds public anon key + user JWT)
       │
       ├──► [Supabase PostgREST / Auth / Realtime]  (Enforces JWT + RLS; independent of Express/SDIS)
       │          ▲
       │          │ (service_role — high-value trust boundary)
       └──► [Express Backend API (server.ts)]  (CORS, Helmet, rate limits, MFA/AAL2, HMAC OTP/QR, Exit Billing)
                  ├──► [Payment Gateways: Razorpay / Stripe / Partner]  (HMAC webhook callback boundary)
                  ├──► [External Audit Anchor Webhook (optional)]       (Currently unconfigured)
                  └──► [Future SDIS (Async Supervisory Plane)]          (NOT in synchronous request path!)
                             └──► Never required for Auth, RLS booking reads, or physical egress safety
```

**Key synchronous dependencies today:**
- Browser → Supabase Auth/Postgres (for login, discovery, bookings, RLS).
- Browser → Express → Supabase `service_role` (for OTP/QR verification, exit settlement, Admin IAM, machine identities).
- Express → `SPOTZA_AUDIT_ANCHOR_WEBHOOK_URL` (already non-blocking/optional today — good!).

---

## 4. Single-Point-of-Failure (SPOF) Assessment

| Component | SPOF Risk Today | Impact If Unavailable | Safe Local Fallback Present? |
| --- | --- | --- | --- |
| **Future SDIS / Correlation / Action Gateway** | Low (by design — not built yet) | None if kept strictly async/supervisory | Must enforce in Phase 1 contracts |
| **Supabase PostgreSQL / Auth** | **High** | Login, bookings, OTP/QR verify, exit billing, Admin IAM all stop (`503`) | **Partial** — existing JWTs survive until expiry, but server-side gate/billing writes stop |
| **Express Backend (`server.ts`)** | **High (for gates & exit billing)** | OTP/QR verify & online exit orders return `503`/unreachable | **No** — no documented manual/offline gate egress SOP if Express is down |
| **Physical Vehicle Egress (Exit Gate)** | **Critical (Safety)** | Exit completion blocks until `amount_due = 0` or operator verifies OTP/QR online | **Partial** — `perform_manual_gate_bypass` RPC exists *only* while Supabase is up; **no offline manual safety release SOP** |
| **Central Logging / `auth_event_logs` DB** | **Medium** | Security events emitted to `console.*` stdout only; DB inserts fail silently/drop | **No** — no bounded local durable spool/ring buffer with flush-on-recovery |
| **External Audit Anchor (`02.19`)** | **Medium** | Tamper-evident external proof unavailable while DB admin holds DB keys | **No** — single DB project holds logs & chain verification |
| **Backup / Restore Process** | **High** | Unverified recoverability; `MIGRATION_AND_ROLLBACK_GUIDE.md` misses `0021`–`0024` | **No** — no tested restore drill |

---

## 5. Phase 1 Security Gap Analysis

| ID | Severity | Gap | Affected Area |
| --- | --- | --- | --- |
| **P1-GAP-01** | **High** | **No live staging verification of `0021`–`0024`**, RLS, MFA/AAL2, concurrent locks, or payment webhooks; `stagingIntegration.test.ts` misses `0024`. | DB / Auth / Billing |
| **P1-GAP-02** | **High** | **Physical vehicle egress safety & SDIS/API outage SOP missing** — vehicles must never be trapped when Express/Supabase/SDIS is unreachable. | Gate Ops / Safety |
| **P1-GAP-03** | **High** | **No degraded-mode low-risk payment & exposure policy** (signed, versioned, last-approved local policy artifact controlling allowed limits vs deferred high-risk payments). | Exit Billing / Payments |
| **P1-GAP-04** | **High** | **No separate append-only evidence account / external anchor configured**, so DB-level compromise could rewrite both audit logs and chain head. | Audit / Evidence |
| **P1-GAP-05** | **Medium** | **No bounded local event buffer** when `auth_event_logs` or central log sink fails; risk of dropped security events during outages. | Security Logging |
| **P1-GAP-06** | **Medium** | **Outdated rollback guide (`0001`–`0020` only)** and zero automated backup-restoration verification procedure. | Backup & Recovery |
| **P1-GAP-07** | **Medium** | **No separate break-glass procedure** (independent credentials, explicit activation trigger, 24h post-use review, rotation, quarterly test). | Emergency Access |
| **P1-GAP-08** | **Medium** | **No `SEV-1..SEV-4` incident runbooks** with named primary/backup owners, 15m/30m/4h/1-day response objectives, and escalation paths. | Incident Response |
| **P1-GAP-09** | **Medium** | **Pre-existing TEST 0 defects:** `GET /api/nonexistent-route` returns HTML `200`, `test:security` omits `exitBilling.test.ts`, `package.json` `start` vs `Dockerfile` `tsx`, static IP salt `'spotza-ip-v1'` in `authEventLogger.ts`. | API / CI / Privacy |
| **P1-GAP-10** | **Low** | **Rate-limit sharing** (`limiters.gateOtp` reused by exit settlement routes) and no out-of-band `/api/ready` external uptime/alert check. | Availability / Monitoring |

---

## 6. Prioritized Remediation Plan (Phase 1 Design)

*Proportionate footprint: reuse Express, Postgres, `server/logger.ts`, `admin_audit_logs`, `deliverExternalAuditAnchor`, `AdminMonitoringPage`, and existing CI scripts. No custom IdP, SIEM, or microservices.*

| Priority | Gap(s) | Proposed Solution (Reuse + Minimal Additions) | Failure / Recovery & Acceptance Criteria |
| --- | --- | --- | --- |
| **1. Baseline Hygiene & Egress Safety** | `P1-GAP-09`, `P1-GAP-02` | Fix `/api/*` JSON `404` in `server.ts`; add `exitBilling.test.ts` to `test:security`; align `start` script; add keyed `SPOTZA_IP_HASH_SECRET` fallback in `authEventLogger.ts`; split `exitSettlement` rate limiter; publish **Physical Egress Safety & Offline Override SOP** (reusing `manual_bypass_audits` reconciliation on recovery). | Unknown `/api/*` → JSON `404`; outage never traps exiting vehicle; reconciliation log records every manual safety exit. |
| **2. Signed Local Policy & Degraded Mode** | `P1-GAP-03` | Add `server/localPolicy.ts` loading a **signed, versioned, last-approved local policy JSON** (per-tx limit, cumulative degraded-mode exposure cap, `SEV` SLA targets, gate safety flags) verified with HMAC/Ed25519 public key. Never calls SDIS synchronously. Falls back to last-known-valid signed policy on reload failure; rejects tampered policy. | Tampered policy rejected; degraded mode permits low-risk payments strictly within caps and defers large/high-risk transactions with explicit reason. |
| **3. Bounded Local Event Spool** | `P1-GAP-05` | Add `server/eventSpool.ts` (bounded, secret-redacted ring buffer + optional NDJSON spool file) wrapped around `auth_event_logs` writes when DB is unreachable, with idempotent batch drain on recovery and drop-counter metric in `/api/health`. | Simulated DB outage preserves security events locally; recovery drains in order with zero plaintext secrets or duplicates. |
| **4. Independent Evidence & Backup Protection** | `P1-GAP-04`, `P1-GAP-06` | Update `docs/MIGRATION_AND_ROLLBACK_GUIDE.md` to cover `0021`–`0024`; document separate-account append-only S3/GCS/webhook sink config for `SPOTZA_AUDIT_ANCHOR_WEBHOOK_URL`; add isolated restore-verification script/checklist (`pg_dump`/`pg_restore` + `verify_admin_audit_chain()`). | Rollback guide covers `0001`–`0024`; anchor failures alert without blocking traffic; restore drill verifies row counts + hash chain. |
| **5. Runbooks, SEV-1..4 & Break-Glass** | `P1-GAP-07`, `P1-GAP-08` | Add `docs/INCIDENT_RUNBOOKS_AND_SEV_MODEL.md` defining `SEV-1` (15m), `SEV-2` (30m), `SEV-3` (4h), `SEV-4` (1 business day) with named primary/backup roles, escalation deadlines, containment expiry rules, closure authority, and separate **Break-Glass Access Procedure** (24h review, rotation, quarterly drill). | Measurable SLA table + tabletop test checklist reviewed by Admin. |
| **6. Staging Live Verification & Monitoring** | `P1-GAP-01`, `P1-GAP-10` | Extend `tests/stagingIntegration.test.ts` to cover `0024` + `verify_admin_audit_chain`; configure external uptime ping on `/api/ready` + `/api/health`; execute migrations `0021`–`0024` on staging after backup and verify synthetic booking, payment, session revocation, and DB consistency. | All live staging tests pass with recorded artifacts; external monitor detects induced `/api/ready` failure. |

---

## 7. Proposed Implementation Sequence (Incremental & Independently Testable)

*Each step ships in a small, verified commit/PR after explicit Admin authorization:*

1. **Step 1 — Quick Fixes & Contract Cleanup (`P1-GAP-09`, `P1-GAP-10`):** JSON `404` on `/api/*`, `exitSettlement` rate limiter split, `package.json` `test:security` + `start` alignment, keyed IP hash secret. *(Tests: `bun test`, `curl` probes.)*
2. **Step 2 — Signed Local Policy & Degraded-Mode Limiter (`P1-GAP-03`):** `server/localPolicy.ts` + unit/failure-injection tests (valid policy, expired/tampered policy, low-risk cap allow, high-risk defer, zero SDIS dependency).
3. **Step 3 — Local Security Event Spool (`P1-GAP-05`):** `server/eventSpool.ts` wired asynchronously behind `auth_event_logs` writes + outage/recovery/redaction tests.
4. **Step 4 — Operational Docs & Safety SOPs (`P1-GAP-02`, `P1-GAP-06`, `P1-GAP-07`, `P1-GAP-08`):** Update `MIGRATION_AND_ROLLBACK_GUIDE.md` (`0021`–`0024`), add `INCIDENT_RUNBOOKS_AND_SEV_MODEL.md` (SEV-1..4, break-glass, offline physical egress safety SOP, backup restore drill).
5. **Step 5 — Staging Harness Extension & Verification (`P1-GAP-01`):** Extend `tests/stagingIntegration.test.ts` for `0024`, then run full Stage 5 verification (`typecheck`, `lint`, `validate:migrations`, `scan:secrets`, `bun test`, `test:security`, `bun audit`, `build`, failure-injection tests).
6. **Step 6 — Live Staging Rollout (Requires Staging Credentials):** Backup, apply `0021`–`0024`, wire external audit anchor sink & `/api/ready` uptime alert, run live probes + restore drill, produce Phase 1 Final Engineering Report.

---

**Phase 2 (Coordinated Incident Response)** and **Phase 3 (Verified Learning)** remain explicitly deferred until Phase 1 passes live verification. **Please authorize Step 1 (or Steps 1–5) to begin incremental implementation.**
