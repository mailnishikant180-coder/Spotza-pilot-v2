# SPOTZA — Booking, Pricing, Payment & EV Charging Architecture

## 1. Security-Hardened Atomic Booking Flow (`0011` & `bookingService.ts`)

1. **Identity Enforcement**: `bookingService.createAtomicBooking` verifies an active Supabase session via `auth.getUser()` and rejects mismatched `driverUserId`. On PostgreSQL, `public.create_atomic_booking` derives `v_caller_uid := auth.uid()` directly and rejects `NULL` callers (`UNAUTHORIZED`), cross-user spoofing (`FORBIDDEN_USER_MISMATCH`), and `suspended`/`deactivated` accounts (`ACCOUNT_RESTRICTED`).
2. **Ownership & Window Validation**:
   - Rejects `end_datetime <= start_datetime` and past start timestamps.
   - When `p_vehicle_id` is supplied, validates `vehicles.user_id = v_caller_uid` (`INVALID_VEHICLE`); `vehicle_id` is nullable (`0010`) while `vehicle_category` remains required.
   - Locks `parking_listings FOR UPDATE` and verifies `status = 'active'`, `parking_blocked_dates`, and weekly `parking_availability` open status/daily capacity.
   - When `p_parking_space_id` is supplied, locks the `parking_spaces` row belonging strictly to `p_listing_id` (`INVALID_SPACE`), checks maintenance/inactive status, individual-bay overlaps, and active `booking_holds`.
3. **Unified Peak Simultaneous Occupancy (`get_peak_simultaneous_occupancy`)**:
   - Combines all active `confirmed` / `active` bookings, unexpired `pending` / `awaiting_payment` bookings, and unexpired active `booking_holds` (deduplicated via `booking_holds.booking_id`) across both assigned-bay and pooled reservations.
   - Uses a sweep-line ordering departures (`-1`) before arrivals (`+1`) at exact boundary timestamps so back-to-back bookings do not artificially consume double capacity while ensuring e.g. `4 assigned + 6 pooled = 10/10` rejects an 11th overlapping request.
4. **Honest Initial Reservation Status**:
   - Inserts `bookings` in `booking_status = 'awaiting_payment'`, `payment_status = 'pending'`, `payment_sub_status = 'pending'`, `expires_at = NOW() + 15 minutes`.
   - Inserts an immutable `booking_financial_breakdowns` snapshot and a `payments` row (`gateway_provider = 'provider_pending'`, `status = 'pending'`).

---

## 2. Authoritative Server-Side Pricing & Configurable Commissions (`0011` & `pricingEngine.ts`)

- **Duration Modes**: Supports `hourly`, `daily`, `weekly`, `monthly`, and `custom` with fixed-point `NUMERIC(10, 2)` calculation on Postgres and minor-unit scaling (`roundCurrency`) in TypeScript.
- **Pilot Commission Defaults & Payer Flexibility**:
  - `commission_rules` supports filters by `city`, `locality`, `facility_type`, `vehicle_category`, `listing_id`, `business_profile_id`, priority, effective date window, `demand_multiplier`, `discount_percent`, and `tax_percent`.
  - Seeds provisional rule `'pilot_default_8pct_configurable'` (`8.00%`, `commission_payer = 'unassigned_config'`, `tax_percent = 18.00%`), allowing admins to configure **8–10%** and explicitly choose whether `'driver'`, `'owner'`, or `'split'` bears the fee without hardcoding business assumptions.
- **Institutional / Commercial Operator Agreements (`operator_commission_agreements`)**:
  - Supports `'platform_managed'`, `'partner_gateway_direct'` (e.g., hospital/mall/commercial gateways), and `'hybrid_split'` arrangements per owner/business profile.

---

## 3. Payment Lifecycle & Webhook Idempotency (`0012`, `paymentLifecycle.ts`, `webhookProcessor.ts`)

1. **Client Isolation**: No browser call or unauthenticated function can mark a payment `succeeded`/`captured` or a booking `confirmed`.
2. **Webhook Verification Flow** (to be hosted in a Supabase Edge Function or trusted backend route using `SUPABASE_SERVICE_ROLE_KEY` and gateway webhook secrets):
   - Verifies HMAC-SHA256 signature (`verifyWebhookHmacSignature` in `webhookProcessor.ts`).
   - Invokes `public.process_payment_webhook_event(...)` (`service_role` only).
   - Deduplicates retries via `UNIQUE (provider, event_id)` on `payment_webhook_events` (`ignored_duplicate`).
   - Validates exact `amount` and `currency` against the locked `payments` row (`rejected_mismatch` on discrepancy).
   - Rejects `succeeded` / `captured` / `processing` webhooks if the linked booking is already `cancelled` or `expired` (`BOOKING_NOT_ACTIVE`) so stale captures cannot resurrect released capacity.
   - Transitions `payments`, `bookings`, `booking_holds`, and `ev_charging_sessions` (`converted` on capture, `released` on failure, `expired` on timeout) and appends an audit record to `payment_transactions`.

---

## 4. Integrated EV Charging & Discovery Architecture (`0013`, `0014` & `evChargerService.ts`)

- **Three Distinct EV States** (never fabricated):
  1. **Facility Listed**: `parking_facilities` (`facility_type = 'ev_charging'`) / `has_ev_charging`.
  2. **Configured Operational Hardware**: `ev_chargers` rows with `operational_status = 'operational'` (`ac`/`dc`, `connector_type`, `max_power_kw`, `connector_count`).
  3. **Live Availability & Future Hardware Hook**: `availability_status` (`available`, `reserved`, `in_use`, `unavailable`) and `hardware_integration_status` defaulting to `'unconnected_manual'` until OCPP/charger vendor APIs are connected.
- **Atomic EV Reservation (`attach_ev_charger_to_booking`)**: Locks the active operational charger, checks overlapping `ev_charging_sessions` against `connector_count`, calculates server-side tariff charges, updates `bookings` / `booking_financial_breakdowns` / pending `payments`, and creates an `ev_charging_sessions` reservation row.
- **Discovery Integration**: `public_parking_discovery`, `search_nearby_listings`, `listingService.ts`, and `ParkingResults.tsx` expose and filter EV capabilities, security facilities, 24-hour access, and hourly pricing alongside existing non-EV parking listings.
