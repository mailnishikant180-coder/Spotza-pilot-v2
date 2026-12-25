# SPOTZA — Find Your Spot.

Smart parking and integrated EV-charging marketplace platform built with React 19, TypeScript, Vite 8, Tailwind CSS 4, and Supabase (PostgreSQL 15+ / PostGIS, Row Level Security, and Storage).

## Backend Remediation & Implementation Readiness Status

SPOTZA preserves its existing frontend architecture and Delhi NCR pilot scope while applying forward-only backend database migrations (`0010`–`0014`), hardened server-derived booking & EV attachment RPCs, webhook verification guards, configurable commission rules, and schema-aligned TypeScript domain services.

| Capability Area | Status | Notes |
| --- | --- | --- |
| Auth, Multi-Role Profiles & Feature Flags (`0001`–`0005`, `0010`) | **Implemented** | Supabase Auth session handling, RBAC policies, self-admin escalation blocked, `search_path` pinned |
| RLS Security Hardening (`0010`) | **Implemented** | Remediated invalid `0008` `FOR INSERT ... USING`, owner reassignment triggers, `booking_holds` insert block, `payout_requests` & `cash_collection_ledger` tightening |
| Atomic Booking RPC & Unified Capacity (`0011`) | **Implemented** | Derives caller from `auth.uid()`, enforces space/vehicle ownership, sweep-line occupancy check across bays/pools/holds, nullable `vehicle_id` aligned |
| Server-Side Pricing & Pilot 8–10% Commission Engine (`0011`, `pricingEngine.ts`) | **Implemented** | Fixed-point `NUMERIC(10,2)` quote calculation (`hourly`/`daily`/`weekly`/`monthly`/`custom`), configurable payer (`driver`, `owner`, `split`, `unassigned_config`), partner agreements |
| Payment State Machine & Webhook Idempotency (`0012`, `paymentLifecycle.ts`, `webhookProcessor.ts`) | **Partially implemented** | SQL table/RPC, Web Crypto HMAC verifier, and state machine implemented; live webhook HTTP endpoint (Supabase Edge Function) & gateway keys require external configuration |
| Live Payment Capture / Automated Host Payouts | **Requires external integration** | Checkout creates `awaiting_payment` / `pending` records only; real Razorpay/Stripe keys, webhooks, and bank/UPI payout transfers are not connected |
| Integrated EV Charger Inventory & Discovery Filters (`0013`, `evChargerService.ts`, `ParkingResults.tsx`) | **Implemented** | Normalized `ev_chargers`, `ev_charging_tariffs`, `ev_charging_sessions`; live & demo filters for EV/security/24h/rate |
| Real-Time Hardware EV Charger Telemetry (OCPP) | **Not implemented** | `ev_chargers.hardware_integration_status` defaults to `'unconnected_manual'`; live OCPP/partner hardware feeds are not connected |
| Demo Mode & Local Preview Flows | **Demo-only** | Isolated sample data activates automatically when `VITE_SUPABASE_*` env vars are unset |

> See [`docs/BACKEND_SECURITY_AUDIT.md`](./docs/BACKEND_SECURITY_AUDIT.md), [`docs/DATABASE_SCHEMA.md`](./docs/DATABASE_SCHEMA.md), [`docs/MIGRATION_AND_ROLLBACK_GUIDE.md`](./docs/MIGRATION_AND_ROLLBACK_GUIDE.md), and [`docs/BOOKING_PAYMENT_AND_EV_ARCHITECTURE.md`](./docs/BOOKING_PAYMENT_AND_EV_ARCHITECTURE.md) for complete technical documentation.

---

## 1. Backend & Service Layer Architecture (`src/services/`)

UI components interact with typed domain services rather than inline database calls:

- `supabase/config.ts` & `supabase/client.ts` — Environment validation, Demo Mode fallback, `service_role` browser key leak guard
- `bookings/bookingService.ts` — Derives driver identity from active Supabase session, supports nullable `vehicleId`, calls `calculate_booking_quote`, `create_atomic_booking`, and `cancel_user_booking`
- `pricing/pricingEngine.ts` — Fixed-point server-parity pricing (`hourly`, `daily`, `weekly`, `monthly`, `custom`), commission rule resolver, institutional partner settlement models, and sweep-line occupancy calculator
- `payments/paymentLifecycle.ts` — Strict payment-to-booking state machine defaulting unconfigured checkouts to `provider_pending` / `awaiting_payment`
- `payments/webhookProcessor.ts` — Provider-independent HMAC-SHA256 webhook signature verifier, replay deduplicator, and exact amount/currency validator
- `commission/commissionService.ts` — Commission rules, operator commission agreements, immutable booking financial breakdowns, and hardened payout requests
- `ev/evChargerService.ts` — Separates EV facility flags from operational status and live availability, plus EV tariff estimation and session queries
- `listings/listingService.ts` — Public discovery queries (`public_parking_discovery`) & PostGIS `search_nearby_listings` with EV, security, 24-hour, and coverage filtering

---

## 2. Database Migrations (`supabase/migrations/`)

Execute strictly in numeric order against PostgreSQL 15+ / Supabase:

1. `0001_initial_schema.sql` — Extensions, core tables, triggers, spatial geometry
2. `0002_rls_policies.sql` — Row Level Security, RBAC helpers, `public_parking_discovery`, `search_nearby_listings`
3. `0003_storage_buckets_and_policies.sql` — Storage buckets (`parking-images`, `profile-images`, `business-documents`) & RLS
4. `0004_auth_and_feature_flags.sql` — `auth.users` sync, feature flags
5. `0005_location_and_map_provider_config.sql` — Map provider defaults & cost controls
6. `0006_booking_lifecycle_and_payments.sql` — Booking holds, payments, refunds lifecycle columns
7. `0007_payouts_and_cash_ledger.sql` — Payout accounts, payout requests, cash collection ledger
8. `0008_notifications_system.sql` — Notification records & user preferences
9. `0009_fixes_and_robust_booking.sql` — Baseline atomic booking function & search/view adjustments
10. `0010_security_rls_and_schema_remediation.sql` — Forward security & schema fixes (RLS hardening, owner transfer trigger, nullable `vehicle_id`, overlap/expiry indexes, widened duration/payment constraints)
11. `0011_commission_pricing_and_secure_booking_rpc.sql` — `commission_rules`, `operator_commission_agreements`, `booking_financial_breakdowns`, `get_peak_simultaneous_occupancy`, `calculate_booking_quote`, hardened `create_atomic_booking`, `cancel_user_booking`, `expire_stale_bookings_and_holds`
12. `0012_payment_lifecycle_and_webhook_idempotency.sql` — `payment_webhook_events`, `payment_transactions`, `service_role`-only `process_payment_webhook_event`
13. `0013_ev_charging_architecture_and_discovery.sql` — `ev_chargers`, `ev_charging_tariffs`, `ev_charging_sessions`, upgraded `public_parking_discovery` & `search_nearby_listings`
14. `0014_remediation_parity_ev_and_webhook_guards.sql` — `search_path` pinning on `0002`/`0004` helpers, `payment_sub_status` constraint parity, `payout_accounts` verification lock, `SPACE_VEHICLE_MISMATCH` & `demand_multiplier` persistence, `BOOKING_NOT_ACTIVE` webhook guard, and `attach_ev_charger_to_booking` RPC

> For step-by-step deployment, verification queries, and rollback SQL, see [`docs/MIGRATION_AND_ROLLBACK_GUIDE.md`](./docs/MIGRATION_AND_ROLLBACK_GUIDE.md).

---

## 3. Environment Configuration

Copy `.env.example` to `.env.local` for local development. Never place `SUPABASE_SERVICE_ROLE_KEY`, `RAZORPAY_KEY_SECRET`, `STRIPE_SECRET_KEY`, or webhook secrets in any `VITE_*` browser variable.

```bash
VITE_APP_NAME="SPOTZA"
VITE_APP_ENV="development"

VITE_SUPABASE_URL="https://your-project-ref.supabase.co"
VITE_SUPABASE_ANON_KEY="your-public-anon-key"

VITE_MAP_PROVIDER="none"
VITE_GOOGLE_MAPS_API_KEY=""
VITE_MAPBOX_ACCESS_TOKEN=""
VITE_GEOCODING_ENDPOINT=""
```

---

## 4. Available Scripts & Automated Tests

- `npm run dev` — Start the Vite development server on port `3000`
- `npm run typecheck` — Run strict TypeScript validation (`tsc --noEmit`)
- `npm run lint` — Run TypeScript lint/check
- `npm run build` — Build production bundle into `dist/`
- `bun test` — Execute the backend & business-logic automated test suite (`tests/*.test.ts`)
