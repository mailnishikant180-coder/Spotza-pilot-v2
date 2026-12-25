# SPOTZA System 02 (SDIS) — Security Intelligence & Detection Architecture Specification

**Version:** 1.0 (Consolidation & Finalisation Baseline)  
**Date:** 2026-12-21  
**Scope:** Logical components `02.01`, `02.02`, `02.03`, `02.04`, and supporting component `02.24` (SSCRTE)  
**Implementation Status:** **Architecture Specification Only** — No SDIS runtime modules (`02.01–02.04`, `02.24`) exist in the repository yet. No application code or migrations were modified to produce this document.

**Status Labels Used Throughout:**
- `[Approved decision]` — Explicitly mandated policy/threshold in SPOTZA requirements.
- `[Proposed design]` — Recommended architectural pattern awaiting formal Admin sign-off.
- `[Unresolved decision]` — Open policy/parameter requiring explicit Admin resolution.
- `[Verified implementation]` — Confirmed present in repository code/migrations (local verification only unless staging noted).
- `[Unverified implementation]` — Present only as partial/stub or pending live staging/runtime proof.

---

## 1. Consolidated Architecture Specification

### Guiding Design Principle (Simplest Sufficient Architecture)
`[Proposed design]` Implement `02.01–02.04` and `02.24` as **modular logical engines** inside the existing Express/TypeScript backend (`server/sdis/*`, upon approval) using **existing PostgreSQL/Supabase** storage (forward-only migrations), **existing redacted structured logging** (`server/logger.ts`), **existing hash-chained audit logs** (`admin_audit_logs`), and the **existing Main Admin Dashboard** (`src/pages/admin/*`). Do **not** introduce separate microservices, Kafka/SIEM clusters, duplicate auth stacks, or a second Admin dashboard.

### Subsystem Boundary
- **Core engines:** `02.01` Security Intelligence, `02.02` Threat Detection, `02.03` Vulnerability Intelligence, `02.04` Behavioural Anomaly Detection.
- **Supporting engine:** `02.24` Security Signal Correlation and Risk Triage Engine (SSCRTE) — **not** a separate core system.
- **Strict governance limit `[Approved decision]`:** This subsystem collects, detects, evaluates, correlates, scores, prioritises, and **recommends**. It **cannot** autonomously authorise high-impact containment, suppress critical alerts, delete original alerts, mutate alert severity, or bypass `02.16` / `02.17`.

### Key Architectural Trade-Offs Identified
1. **Modular monolith vs. microservices:** Modular engines in Express + Postgres minimise operational cost, deployment complexity, and clock/bus failure modes for SPOTZA's current scale, while keeping strict TypeScript interfaces (`ports/contracts`) so high-volume engines (`02.02`, `02.24`) can be extracted later if throughput requires.
2. **PostgreSQL durable alert inbox vs. external message broker:** Writing every validated alert durably to Postgres *before* `02.24` correlation runs guarantees evidence survival and zero single-point-of-failure coupling without adding broker ops.
3. **Privacy-preserving IP hashing vs. correlation:** `server/authEventLogger.ts` currently uses a static default salt (`'spotza-ip-v1'`, truncated to 32 hex chars). `[Proposed design]` Migrate to a keyed HMAC with a per-environment secret (`SDIS_ENTITY_HMAC_SECRET`, versioned key ID) so correlation can reliably match shared IPs/devices across alerts without storing plaintext PII.

---

## 2. Individual Component Responsibilities

### 02.01 — Security Intelligence Engine `[Proposed design]`
- **Purpose:** Collect, validate, normalise, score, deduplicate, enrich, expire, and distribute internal and external threat/vulnerability intelligence.
- **Inputs:** Curated external feeds (e.g., CISA KEV, NVD/OSV, EPSS, vetted abuse feeds), internal confirmed incidents (`02.09`), manual Admin intel notes, rejected/false-positive feedback.
- **Responsibilities:**
  - Record provenance (source ID, feed version, ingestion time, signature/checksum where available).
  - Track **source reliability** (A–F style ordinal or `0.0–1.0` weight) separately from **indicator confidence**.
  - Enforce **freshness & TTL expiration** (e.g., ephemeral IPs expire quickly; CVEs/KEV remain active until patched + verified).
  - Deduplicate repeated indicators while keeping provenance history from every reporting source.
  - Quarantine contradictory, stale, unsigned, or poisoned feeds (`intel_status: quarantined`) so misleading intel cannot corrupt detections.
- **Outputs:** Normalised, versioned intelligence records (`sdis_intel_items`) distributed read-only to `02.02`, `02.03`, `02.04`, and `02.24`.
- **Failure behaviour:** Serve last-known-valid unexpired intel flagged `intel_stale=true`; never silently treat missing intel as "safe".

### 02.02 — Threat Detection Engine `[Proposed design]`
- **Purpose:** Identify security threats via deterministic rules, signatures, abuse thresholds, and multi-entity heuristics across all SPOTZA systems.
- **Coverage:** Application/API abuse, auth & session abuse, credential stuffing/brute force, account takeover, OTP/QR replay or lockout spikes, payment/webhook forgery & double-settlement attempts, booking/inventory hoarding, infrastructure/CORS/rate-limit attacks, and cross-tenant/cross-facility access violations.
- **Inputs:** Validated telemetry from `02.18` (wrapping `auth_event_logs`, `payment_webhook_events`, `exit_settlement_events`, `machine_integration_audit_logs`, gate events, API middleware signals) + active intel from `02.01`.
- **Outputs:** Immutable raw **Alert records** (`sdis_alerts`) containing rule ID/version, matched indicators, evidence pointers, individual `P0–P4` severity, `detection_confidence`, corroboration state, and optional MITRE ATT&CK technique tags.
- **False-positive/negative control:** Shadow/test mode for new rules, rule-version pinning, per-rule suppression audit (requires authorised Admin + TTL + never hides `P0/P1`), and periodic replay against labelled scenarios (`02.23`).
- **Failure behaviour:** Rule evaluation errors isolate per rule, log redacted diagnostic events, emit a watchdog health alert to `02.20`, and never block legitimate user traffic unless an explicit fail-closed security control (e.g., HMAC/MFA/RLS) already applies.

### 02.03 — Vulnerability Intelligence Engine `[Proposed design]`
- **Purpose:** Discover, normalise, prioritise, and track technical vulnerabilities across SPOTZA's code, dependencies, containers, cloud config, APIs, and SQL migrations.
- **Metrics — Strictly Non-Interchangeable `[Approved decision]`:**
  1. **CVSS** (`0.0–10.0`): Technical severity rating assuming exploitation.
  2. **EPSS** (`0.0–1.0`): Estimated probability of exploitation in the wild over 30 days.
  3. **KEV / Active Exploitation status** (`true | false | unknown` + source date): Verified real-world exploitation.
  4. **Asset exposure & criticality** (SPOTZA-specific: internet-facing, handles payments/PII/IAM/gates, system tier).
- **Inputs:** `bun audit` / SBOM outputs, `scripts/lint.ts`, `scripts/validate-migrations.ts`, `scripts/secret-scan.ts`, CI results (`02.23`), external CVSS/EPSS/KEV feeds (`02.01`), manual pentest findings.
- **Outputs:** Versioned vulnerability findings (`sdis_vulnerabilities`) with provenance, verification status (`unverified | confirmed | remediated | accepted_risk`), remediation steps, and validation evidence.
- **Failure behaviour:** Missing EPSS/KEV feed marks metric `unknown` (never `0`) and preserves existing severity until verified.

### 02.04 — Behavioural Anomaly Detection `[Proposed design]`
- **Purpose:** Detect statistically meaningful deviations from legitimate SPOTZA behavioural baselines across users, sessions, devices, payments, bookings, privileged Admins, services, and facility/gate operations.
- **Core rule `[Approved decision]`:** **Unusual behaviour ≠ malicious behaviour.** Every anomaly finding carries `finding_kind = 'anomaly'` and requires corroboration or human review before escalation to containment.
- **Cold-start & drift handling:** New users/facilities/services start in `baseline_learning` mode (reduced confidence, advisory only). Baselines track rolling windows segmented by entity class (e.g., Nehru Place pilot weekday vs weekend gate peaks) and decay/adapt gradually to avoid poisoning by slow attacker drift (freeze baseline updates while an entity has an active `P0–P2` incident).
- **Inputs:** Validated historical and streaming telemetry from `02.18` + `02.01` context.
- **Outputs:** Advisory anomaly alerts (`sdis_alerts`) with baseline snapshot, observed value, deviation score, sample size, `cold_start` flag, and explainable feature list.
- **Failure behaviour:** Insufficient baseline data degrades cleanly to `insufficient_baseline` status; never synthesises fake anomalies or zeroes risk.

### 02.24 — Security Signal Correlation and Risk Triage Engine (SSCRTE) `[Approved decision / Proposed design]`
- **Role:** Supporting logical engine of SDIS (not a separate core system). Correlates alerts, computes explainable risk scores, manages grouping/difference views, tracks incident score history, and hands triaged cases to `02.09` / `02.15`.
- **Hard prohibitions `[Approved decision]`:** Cannot hide contradictory evidence, suppress critical alerts, delete original alerts, alter individual alert severity, substitute correlation confidence for detection confidence, or authorise containment actions.
- **Failure behaviour:** Strictly non-blocking; see Section 9.

---

## 3. Component Input/Output and Integration Contracts

### Common Event Envelope (`sdis.envelope.v1`) `[Proposed design]`
All events entering `02.01–02.04` and `02.24` via `02.18` use a strict, schema-validated envelope (unknown fields rejected or quarantined; size-capped):
```json
{
  "schema_version": "1.0.0",
  "event_id": "uuid-v4",
  "idempotency_key": "source:natural_key:seq_or_hash",
  "source_system": "system_01 | system_04 | ...",
  "source_component": "string",
  "source_timestamp": "RFC3339-UTC (untrusted; retained)",
  "ingested_at": "RFC3339-UTC (server authoritative)",
  "clock_skew_ms": 0,
  "sequence_no": 12345,
  "provenance": { "trust_tier": "internal_server | edge | client | external_feed", "signature_verified": true },
  "entities": [{ "type": "user|device|ip_hmac|session|transaction|booking|facility|service", "id": "string" }],
  "payload_sha256": "hex",
  "payload": {}
}
```

### Key Integration Contracts

| Integration | Direction | Contract Highlights | Failure / Dead-Letter Behaviour |
| --- | --- | --- | --- |
| **`02.18` Untrusted Telemetry Gateway** → `02.02`/`02.04` | Inbound | Schema validation, payload size limit, rate limit, provenance tagging, secret/OTP redaction (`sanitizeEventMetadata`), clock-skew tagging (never trust client clocks alone). | Reject invalid/oversized events to `sdis_telemetry_dlq` with redacted reason code; preserve raw metadata hash. |
| **`02.01` Intel** → `02.02`/`02.03`/`02.04`/`02.24` | Read | Versioned snapshot/lookup with `reliability`, `confidence`, `expires_at`, `quarantined` flag. | Serve cached unexpired intel marked `stale`; never drop alerts on intel outage. |
| **`02.02`/`02.04` Alerts** → Durable Inbox → **`02.24` SSCRTE** | Async / Idempotent | **Write alert durably FIRST** (`sdis_alerts`, unique `idempotency_key`), then enqueue/poll for `02.24` using `ingested_at` + monotonic `sequence_no`. | If `02.24` is down or degraded, alerts stay visible as ungrouped findings in `02.15`; retry with exponential backoff + DLQ. |
| **`02.24` SSCRTE** → **`02.09` Incident Intelligence** | Outbound | Proposed/updated correlation groups, difference highlights, risk score breakdown, recommended classification & playbooks (with hash/version). | `02.09` remains able to promote single ungrouped `P0/P1` alerts directly. |
| **`02.24`/`02.09`** → **`02.15` Admin Intelligence & Reporting** | Read / Realtime | Feeds **existing SPOTZA Main Admin Dashboard** only. Separates detected threats, verified incidents, unverified findings, AI recommendations, authorised/executed/failed actions, and unresolved risks. | Polling fallback if Supabase Realtime drops; never leak restricted evidence to Admins lacking scoped permission. |
| **`02.24`/`02.09`** → **`02.16` Governance & `02.17` Containment Governor** | Request only | Submits recommendation packets with risk score, detection confidence, corroboration sources, blast-radius estimate, TTL, reversibility, and exact playbook hash/version. | Fails closed (no containment action executes) if `02.16`/`02.17` unavailable or approval missing/expired. |
| **All SDIS components** → **`02.19` Independent Audit & Evidence Integrity** | Append-only | Hash-chained immutable records (reusing `admin_audit_logs` pattern + `audit_anchor_exports`) for every alert, merge/split, risk recalculation, approval, suppression, and failure. | Local durable spool + `02.20` critical alert if audit write or external anchor fails. |
| **`02.20` Independent Security Watchdog** | Out-of-band monitor | Monitors ingestion lag, `02.24` error/latency/drift, DLQ growth, telemetry drop-offs, rule failures, and audit chain integrity. | Loss of telemetry triggers watchdog alert and **never** lowers risk or closes incidents. |
| **`02.23` Continuous Code Integrity & Verification** | Bidirectional | Supplies CI test/lint/migration/secret-scan/`bun audit` results to `02.03` and executes recurring SDIS verification suites against labelled scenarios. | Failed CI check blocks release promotion and emits `02.03` finding. |

---

## 4. Data-Flow and Event-Flow Diagrams

```text
  External Feeds (KEV/NVD/EPSS)      SPOTZA Systems (Auth, Booking, Payments, Gate, API)
               │                                            │
               ▼                                            ▼
     ┌───────────────────┐                      ┌────────────────────────┐
     │ 02.01 Security    │                      │ 02.18 Untrusted        │
     │ Intelligence      │                      │ Telemetry Gateway      │
     │ (Validate/Expire) │                      │ (Schema/Rate/Redact)   │
     └─────────┬─────────┘                      └───────────┬────────────┘
               │ (intel snapshots)                          │ (validated envelopes / DLQ)
               ├─────────────────┬──────────────────────────┤
               ▼                 ▼                          ▼
     ┌──────────────────┐ ┌──────────────────┐   ┌─────────────────────┐
     │ 02.03 Vuln Intel │ │ 02.02 Threat     │   │ 02.04 Behavioural   │
     │ (CVSS/EPSS/KEV)  │ │ Detection Engine │   │ Anomaly Detection   │
     └────────┬─────────┘ └────────┬─────────┘   └──────────┬──────────┘
              │                    │                        │
              │                    ▼                        ▼
              │          ┌───────────────────────────────────────────┐
              │          │ Durable Raw Alert Store (sdis_alerts)     │◄── Written FIRST
              │          │ (Immutable evidence, severity, dedup key) │    (SPOF protection)
              │          └─────────────────────┬─────────────────────┘
              │                                │ (poll/stream, idempotent)
              │                                ▼
              │          ┌───────────────────────────────────────────┐
              └─────────►│ 02.24 SSCRTE (Correlation & Risk Triage)  │
                         │ - Shared entities + type-specific windows │
                         │ - ATT&CK mapping (supporting only)        │
                         │ - >85% auto-group + mandatory diff view   │
                         │ - Risk = Likelihood(0-10) x Impact(0-10)  │
                         └──────┬───────────────────┬────────────────┘
                                │                   │
                                ▼                   ▼
                   ┌────────────────────┐  ┌─────────────────────────┐
                   │ 02.09 Incident     │  │ 02.19 Audit & Evidence  │
                   │ Intelligence       │  │ (Hash-chained + Anchor) │
                   └────────┬───────────┘  └─────────────────────────┘
                            │                          ▲
         ┌──────────────────┴─────────────┐            │
         ▼                                ▼            │
┌────────────────────┐         ┌────────────────────┐  │
│ 02.15 Main Admin   │         │ 02.16 Governance & │  │
│ Dashboard (Read /  │         │ 02.17 Containment  │──┘
│ Merge/Split/Triage)│         │ Safety Governor    │
└────────────────────┘         └────────────────────┘
         ▲
         │ Out-of-band health, lag, drift & telemetry-loss alerts
┌────────────────────┐         ┌────────────────────┐
│ 02.20 Independent  │         │ 02.23 Code         │
│ Security Watchdog  │         │ Integrity & CI     ├──► Feeds 02.03 & verifies 02.24
└────────────────────┘         └────────────────────┘
```

---

## 5. Correlation and Incident-Grouping Rules (`02.24`)

### A. Shared-Entity Correlation `[Approved decision]`
Correlate using typed, evidence-backed entity edges (`user_id`, `device_id`, `ip_hmac`, `session_id`, `transaction_id`, `booking_id`, `facility_id`, `service_id`). **Single-attribute rule:** A shared IP address (e.g., carrier-grade NAT/shared parking Wi-Fi) or any single weak attribute alone **must never** prove two alerts belong to the same incident.

### B. Type-Specific Time Windows `[Approved decision — examples; exact defaults Proposed]`
Stored in version-controlled config (`sdis_correlation_policies`), never hardcoded:

| Signal Category | Initial Window `[Proposed design]` | Rationale |
| --- | --- | --- |
| Brute-force / OTP lockout | `5–15 min` | Rapid burst behaviour (matches existing 5-fail/15-min lockout). |
| Login / session / device anomaly | `30 min – 6 hr` | Account takeover follow-on window. |
| Privilege escalation / IAM change | `15 min – 24 hr` | Credential use after role change/token theft. |
| Payment / cash settlement abuse | `1 hr – 48 hr` | Retry storms, delayed webhooks, reconciliation lag. |
| Slow data exfiltration / scraping | `6 hr – 7 days` | Low-and-slow reconnaissance/exfiltration. |

### C. MITRE ATT&CK Mapping `[Approved decision]`
Map alerts to ATT&CK tactics/techniques as **supporting evidence** for plausible chains (e.g., `T1566 Phishing → T1078 Valid Accounts anomaly → T1068/T1548 Privilege Escalation`). ATT&CK similarity **never** proves linkage on its own.

### D. Explainable Auto-Grouping Threshold & Bands
- **`> 85%` correlation confidence `[Approved decision]`:** Automatically group alerts into a correlated incident while preserving every original alert, individual severity, and mandatory difference highlight.
- **`<= 85%` correlation confidence `[Approved decision]`:** **Do not** automatically group.
- **`60%–85%` `[Proposed design / Unresolved decision]`:** Surface as an Admin *merge recommendation* with difference highlighting (requires human approval).
- **`< 60%` `[Proposed design / Unresolved decision]`:** Keep separate by default; remain searchable for manual Admin linking.

### E. Merge, Split & Evidence Preservation `[Approved decision]`
- Admins with authorised IAM scope may manually merge or split incidents.
- Every merge/split records: actor ID, timestamp, previous group IDs, new group IDs, correlation score at decision time, and written reason inside `sdis_grouping_history` (append-only, chained to `02.19`).
- Deduplication collapses repeated identical alerts into a count + time span pointer **without deleting** underlying source records, provenance, timestamps, or payloads.

### F. Mandatory Difference Highlighting `[Approved decision]`
Every grouped incident view — including `> 85%` auto-grouped incidents — **must** display:
1. Shared entities (and link strength).
2. Different users, devices, IPs, and sessions.
3. Transaction and service differences.
4. Timestamp gaps between alerts.
5. Attack-stage / ATT&CK differences.
6. Missing or contradictory evidence.
7. Each individual alert's severity (`P0–P4`).
8. Each individual alert's detection confidence.
9. Correlation-confidence score (`0–100%`).
10. Human-readable explanation of why alerts were grouped.

---

## 6. Risk-Scoring Methodology

### Formula `[Approved decision]`
`Risk Score = clamp(round(Likelihood × Impact + ContextualAdjustment), 0, 100)`  
where both `Likelihood` (`0–10`) and `Impact` (`0–10`) are normalised before multiplication.

### Factor Decomposition (Anti-Double-Counting) `[Proposed design]`
- **Likelihood (`0–10`):** Weighted sum of normalised sub-factors (weights sum to `1.0`):
  - Detection confidence (`02.02`/`02.04`) — evidence strength.
  - Threat intelligence match (`02.01`) — weighted by source reliability & freshness.
  - Exploitability (`02.03`) — composite of CVSS (attack complexity/vector), EPSS, and KEV status *(kept distinct in display; combined without counting CVSS twice inside both exploitability and impact)*.
  - Behavioural deviation (`02.04`) — scaled down for `cold_start`.
- **Impact (`0–10`):** Weighted sum of normalised sub-factors (weights sum to `1.0`):
  - Asset criticality (IAM/payments/gates > static marketing).
  - Data sensitivity (credentials/PII/financial > public listings).
  - Account privilege (Principal Admin > staff > driver).
  - Customer & financial exposure (active bookings, settlement funds).
  - Operational continuity & physical safety (gate lockouts, barrier safety, EV hazards).
- **Contextual adjustments:** Explicitly bounded (e.g., `[-10, +15]`), logged with rule ID and justification; **cannot** double-count an already-scored factor; final score strictly capped at `100`.
- **Keep separate `[Approved decision]`:** Always display `risk_score`, `detection_confidence`, and `correlation_confidence` as three distinct fields.

### Initial Risk Bands `[Proposed calibration — requires validation]`
- `0–24`: Low
- `25–49`: Medium
- `50–74`: High
- `75–100`: Critical

### System-Specific Calibration `[Approved decision / Unresolved weights]`
Use the single `0–100` formula across all SPOTZA systems, with version-controlled per-system weight profiles (e.g., IAM & Payments weight privilege/financial impact higher; Discovery weights availability/scraping higher). Weights must never suppress severe findings below visibility or distort cross-system comparison. *(Exact numeric weights per system remain pending calibration — see Section 15.)*

### Continuous Risk Reassessment `[Approved decision]`
Re-score automatically on: (1) new evidence, (2) threat intel change, (3) affected scope expansion/contraction, (4) response success or failure, (5) disconfirming evidence. Persist every snapshot (`previous_score`, `new_score`, `timestamp`, `evidence_refs`, `reason`, `policy_version`). **Telemetry loss never reduces risk or resolves an incident.**

---

## 7. Severity and Corroboration Policy

Three independent dimensions `[Approved decision]`:
1. **Severity (`P0–P4`):** Potential seriousness and impact (`P0` Critical/Existential, `P1` High/Active Compromise, `P2` Medium, `P3` Low, `P4` Informational).
2. **Detection Confidence (`0–100%` / Low-Med-High):** Strength of evidence supporting the individual finding.
3. **Corroboration (`none | single_source | multi_independent`):** Number of independent telemetry sources/planes confirming the signal.

| Severity | Visibility | Minimum Corroboration for Significant Containment | Emergency Action Exception |
| --- | --- | --- | --- |
| **P0 / P1** | Always visibly critical even if corroboration is incomplete | `multi_independent` sources + `02.16` human approval (two independent approvers for high-impact) | Narrowly scoped, pre-approved, reversible emergency containment with strict TTL under `02.17`; **mandatory human review within 24 hours** `[Approved decision]` |
| **P2** | Visible to authorised Admins | `multi_independent` or verified single-source + analyst review | No autonomous high-impact containment |
| **P3 / P4** | Visible in triage queues / audit views | Standard review / tuning | Advisory only |

**Compromised-source safeguard `[Approved decision]`:** A single compromised telemetry source must never independently trigger significant containment.  
**Severity mapping from existing `auth_event_logs` `[Proposed design]`:** `critical` → candidate `P1`/`P0` (never downgraded); `warning` → candidate `P3`/`P2`; `info` → `P4`.

---

## 8. Incident Lifecycle and Closure Policy

### States `[Proposed design]`
`1. New` → `2. Under Investigation` → `3. Confirmed` → `4. Responding` → `5. Monitoring` → `6. Resolved` → `7. Closed`

### Mandatory Rules `[Approved decision]`
- Never close an incident merely because alerts stop arriving (telemetry silence is not recovery).
- **`P0` and `P1` incidents require authorised human review** before transition to `Closed`.
- Verify operational recovery and security posture before marking `Resolved`.
- Reopened incidents retain their **original incident ID** and full prior timeline/score history.
- Record every transition (`from_state`, `to_state`, `actor`, `timestamp`, `reason`, `evidence_refs`) in append-only history linked to `02.19`.
- Preserve all underlying alerts, scores, approvals, and evidence after closure per retention policy.
- **P2–P4 automatic closure policy:** **`[Unresolved decision]`** — No auto-closure is approved.

---

## 9. Failure and Recovery Behaviour (`02.24` Non-SPOF)

If `02.24` becomes unavailable, overloaded, experiences excessive clock skew, or fails health/drift checks:
1. **Durable upstream storage continues:** `02.02` and `02.04` continue writing raw alerts directly to `sdis_alerts`.
2. **Visibility & severity preserved:** `02.15` renders ungrouped alerts directly from `sdis_alerts` with original `P0–P4` severity intact and a visible banner noting correlation is paused.
3. **Graceful circuit breaker:** Disable unreliable correlation via a versioned control flag without interrupting detection, auth, payments, or gate operations.
4. **Verified restoration:** Resume `02.24` only after `02.20` verifies health checks, schema/rule checksums, DB integrity, and canary replay correctness.
5. **Reconciliation replay:** Replay accumulated backlog in `(ingested_at, sequence_no)` order using `idempotency_key` deduplication, preserving original timestamps and evidence pointers.

---

## 10. Security and Governance Requirements

- **Untrusted telemetry:** `02.18` enforces strict schema validation, size caps, rate limits, provenance tagging, timestamp skew logging, and secret/OTP redaction before any detector reads data.
- **Blast-radius, TTL & reversibility:** Any containment proposed to `02.17` must specify max affected entities, expiry TTL, and rollback steps.
- **Approvals & SoD (`02.16`):** Mass-impact actions require human approval; high-impact actions require **two independent approvers**; approvals bind to exact playbook hash, version, and expiry; separate policy authorship, approval, deployment, and audit duties.
- **Main Admin Dashboard only (`02.15`):** All alerts and incidents surface inside existing SPOTZA Admin views (`AdminMonitoringPage` / Admin shell). **Visibility ≠ permission:** Seeing a `P0/P1` alert badge does not automatically grant access to sensitive raw evidence, approval rights, or containment execution permissions.
- **UI label separation `[Approved decision]`:** Visually distinguish Detected Threats, Verified Incidents, Unverified Findings, AI-Generated Recommendations, Authorised Actions, Executed Actions, Failed Actions, and Unresolved Risks.

---

## 11. Independent Verification and Test Strategy

Recurring verification executed independently via `02.23` CI + staging harness and surfaced inside the existing Main Admin Dashboard (`AdminMonitoringPage`):

| Test Category | What It Proves | Key Metrics |
| --- | --- | --- |
| Known attack scenarios | Brute force, OTP lockout, QR replay, webhook forgery, cross-facility access trigger expected rules | Detection rate, false-negative count |
| Genuine multi-stage chains | Phishing/login anomaly → privilege escalation correlates above threshold with ATT&CK evidence | Chain recall, correlation latency |
| Unrelated alerts (negative control) | Two unrelated users sharing one parking Wi-Fi IP stay **separate** | **False-merge rate** |
| False-positive floods & dedup | Burst duplicate alerts collapse without deleting evidence or starving `P0/P1` | Dedup accuracy, `P0/P1` visibility |
| Misleading/manipulated telemetry | Spoofed timestamps, malformed payloads, poisoned intel quarantined by `02.18`/`02.01` | Rejection rate, DLQ integrity |
| Merge/split integrity | Manual Admin merges/splits preserve original alerts and complete history | Evidence preservation (`100%`) |
| High-volume & outage recovery | Backpressure, `02.24` pause, durable inbox survival, ordered replay without dupes | Replay completeness (`100%`), lag |

**Ground-truth limitation:** Synthetic/seeded scenarios provide deterministic regression coverage but do not reflect real adversarial evasion; pilot telemetry (e.g., Nehru Place pilot) will be required to calibrate false-positive rates and explicitly document unlabelled data limits.

---

## 12. Implementation Gap Analysis (Repository Evidence Only)

Evidence gathered directly from `/app/applet` on `2026-12-21` (`.git` absent; migrations `0001`–`0024` present):

| Capability | Existing Repo Artifact | Verified / Unverified Status | Gap for SDIS |
| --- | --- | --- | --- |
| Structured redacted logging | `server/logger.ts`, `server/authEventLogger.ts` (`sanitizeEventMetadata`) | `[Verified implementation]` (local) | Static IP hash salt (`'spotza-ip-v1'`); needs keyed HMAC env secret for safe cross-event correlation. |
| Auth & IAM event store | `auth_event_logs` (`0021`), `admin_audit_logs` (`0018`), `audit_anchor_exports` (`0022`) | `[Verified implementation]` (static/unit); staging `[Unverified implementation]` | `auth_event_logs` uses `info\|warning\|critical` (not `P0–P4`); lacks `sdis_envelope` metadata / sequence numbers. |
| Hash-chain audit integrity | `verify_admin_audit_chain()` (`0021`), `deliverExternalAuditAnchor()` | `[Verified implementation]` (local unit); live anchor `[Unverified implementation]` | Reusable directly for `02.19`. |
| Gate, Payment & Machine logs | `payment_webhook_events` (`0012`), `manual_bypass_audits` (`0016`/`0019`), `machine_integration_audit_logs` (`0021`), `exit_settlement_events` (`0024`) | `[Verified implementation]` (local unit); staging `[Unverified implementation]` | Not yet fed into a unified `02.18` telemetry gateway or `02.02` detector. |
| Vulnerability / code checks | `scripts/lint.ts`, `scripts/validate-migrations.ts`, `scripts/secret-scan.ts`, `bun audit`, `.github/workflows/ci.yml` | `[Verified implementation]` (local) | No CVSS/EPSS/KEV enrichment, no `sdis_vulnerabilities` tracker, no ESLint AST rules. |
| Security intel (`02.01`), Detection (`02.02`), Anomaly (`02.04`), Correlation (`02.24`) | **None exist** (`grep` returned 0 hits for SDIS/SSCRTE/MITRE/EPSS/CVSS) | **Not implemented** | Build from scratch as `server/sdis/*` + forward-only migrations `0025+`. |
| Untrusted telemetry gateway (`02.18`) & Watchdog (`02.20`) | Partial: `server/securityMiddleware.ts` (CORS, Helmet, rate limit, timeout) + `/api/health` + `/api/ready` | `[Verified implementation]` (local) | No schema-validating telemetry gateway, DLQ table, or independent watchdog loop. |
| Admin Dashboard delivery (`02.15`) | `AdminMonitoringPage.tsx`, `AdminIamPage.tsx`, `AdminClaimsPage.tsx` | `[Verified implementation]` (local UI) | `AdminMonitoringPage` only shows `/api/health` & webhook count (and stale text citing `0019 & 0020`). Needs SDIS triage panel integration. |
| API 404 hygiene | `server.ts` SPA fallback | `[Verified implementation]` defect (TEST 0 `T0-02`) | Unmatched `/api/*` returns `HTTP 200` HTML instead of JSON `404`. |
| Live DB & E2E verification | `tests/stagingIntegration.test.ts` (skips without staging env) | `[Unverified implementation]` | Migrations `0021`–`0024` unexecuted on live Postgres; no `0024` staging checks yet. |

---

## 13. Prioritised Implementation Roadmap

*(Requires explicit Admin approval before any code or migration work begins.)*

1. **Phase 0 — Pre-SDIS Foundation (Prerequisites from TEST 0):**
   - Execute migrations `0021`–`0024` on staging; fix `/api/*` JSON `404` (`T0-02`); extend `tests/stagingIntegration.test.ts` for `0024`; resolve `package.json` `start`/`test:security` gaps.
2. **Phase 1 — Telemetry, Storage & Audit Backbone (`02.18` + `02.19` reuse):**
   - Add forward-only migration `0025_sdis_core_tables.sql` (`sdis_telemetry_dlq`, `sdis_intel_items`, `sdis_alerts`, `sdis_vulnerabilities`, `sdis_incidents`, `sdis_incident_alerts`, `sdis_risk_history`, `sdis_grouping_history`, `sdis_correlation_policies`) with strict RLS + `service_role`-only writes.
   - Add keyed entity HMAC secret + `02.18` validation/redaction gateway reusing `server/authEventLogger.ts`.
3. **Phase 2 — Core Intelligence & Detection (`02.01`, `02.02`, `02.03`):**
   - Implement `02.01` intel store with provenance/TTL/quarantine, `02.02` deterministic detectors feeding `sdis_alerts` directly (IAM, OTP/QR, payment webhook, cash settlement, cross-facility violations), and `02.03` ingestion of CI/audit/CVSS/EPSS/KEV findings.
4. **Phase 3 — Correlation, Risk Scoring & Admin UI (`02.24` + `02.15` extension):**
   - Implement `02.24` engine with type-specific windows, `> 85%` auto-group, mandatory diff payloads, merge/split RPCs, `Likelihood × Impact` risk scoring with history snapshots, and circuit-breaker pause/replay.
   - Extend existing `AdminMonitoringPage.tsx` (no duplicate dashboard) with explicit status/evidence badges and permission-gated evidence access.
5. **Phase 4 — Behavioural Anomaly Detection (`02.04`) & Watchdog (`02.20`):**
   - Implement cold-start-aware baseline learning and advisory anomaly emission; wire `02.20` lag/drift/telemetry-loss alerting and recurring `02.23` scenario verification tests.

---

## 14. Acceptance Criteria & Measurable Completion Conditions

The subsystem is **not complete** until all conditions below are verified with evidence:
1. All unresolved decisions in Section 15 are explicitly signed off by Admin.
2. Every telemetry payload passes `02.18` validation/redaction; malformed/poisoned events land in `sdis_telemetry_dlq` with zero secret/OTP leaks.
3. Single-IP shared-entity test produces **0% false merges** on unrelated users; multi-stage test chains auto-group only when `score > 85%`, and `<= 85%` never auto-groups.
4. **100%** of grouped incidents display all 10 mandatory difference-highlighting fields.
5. **100%** of original alerts, merge/split history, and risk-score revisions remain immutable and traceable to `02.19`.
6. Simulated `02.24` outage preserves **100%** of upstream alerts durably with unchanged severity, surfaces them ungrouped in `AdminMonitoringPage`, and reconciles cleanly with **0 duplicate incidents** on recovery.
7. `02.03` stores CVSS, EPSS, KEV, and asset criticality as distinct fields with zero conflation.
8. Zero containment actions execute from `02.24` without `02.16`/`02.17` authorisation and valid playbook hash/TTL.
9. All unit, security, CI, and live staging PostgreSQL integration tests pass with recorded artifacts.

---

## 15. Explicit Register of Unresolved Decisions

| ID | Decision Required | Current State | Options / Notes |
| --- | --- | --- | --- |
| **UD-01** | **Exact SPOTZA system count (14 vs. 15)** | `[Unresolved decision]` | Earlier protocol docs cite 14 systems; this SDIS prompt cites 15. Confirm canonical system registry for risk calibration. |
| **UD-02** | **`60–85%` recommendation band & `< 60%` handling** | `[Proposed design]` / `[Unresolved decision]` | Only `> 85%` auto-group and `<= 85%` no-auto-group are approved. Confirm whether `60–85%` becomes Admin merge suggestion and `< 60%` stays separated. |
| **UD-03** | **Automatic closure policy for `P2–P4` incidents** | `[Unresolved decision]` | `P0/P1` require human review. Confirm whether `P2–P4` require human closure or allow time-based closure with verification. |
| **UD-04** | **System-specific `Likelihood × Impact` weights** | `[Unresolved decision]` | Confirm per-system weight table and validate initial `0–24 / 25–49 / 50–74 / 75–100` risk band boundaries on pilot data. |
| **UD-05** | **Default type-specific correlation time windows** | `[Proposed design]` / `[Unresolved decision]` | Approve numeric defaults per signal type before encoding into `sdis_correlation_policies`. |
| **UD-06** | **External threat/vuln feed selection & budget** | `[Unresolved decision]` | Free feeds (CISA KEV, NVD, OSV, EPSS) vs paid commercial feeds; respect cost/simplicity priorities. |
| **UD-07** | **Retention & privacy duration for raw alerts / DLQ / `ip_hmac`** | `[Unresolved decision]` | Align with legal/DPDP/privacy requirements and keyed HMAC rotation schedule. |
| **UD-08** | **Staging rollout of `0021`–`0024` & `02.18` HMAC secret provisioning** | `[Unresolved decision]` | Required prerequisite before Phase 1 SDIS implementation begins. |
