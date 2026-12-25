# SPOTZA — SISM Phase 1: Intelligent Bay Generator

## Provenance & Scope Disclosure

> **Source Recovery Limitation:** The previously developed SISM Phase 1 implementation from the ChatGPT Developer environment was **not present** in this AI Studio workspace (no SISM source files, archives, tests, or documentation existed prior to this task). Consequently, this implementation does **not** claim to have recovered the original ChatGPT Developer source code; it is a clean, modular Phase 1 implementation built to satisfy the SISM Phase 1 specification while conforming to SPOTZA's existing React 19, TypeScript, Vite 8, Tailwind 4, routing, and RBAC architecture.

---

## Architecture & Module Map

| Layer | File | Responsibility |
| --- | --- | --- |
| Geometry Engine | `src/services/sism/bayGenerator.ts` | Pure, deterministic 2D rectangular parking bay generator with zero DOM/React/Supabase dependencies. |
| 2D Visualization | `src/components/sism/BayLayoutSvg.tsx` | Interactive 2D architectural SVG blueprint with metric grid, dimension lines, keyboard-selectable bays, and legend. |
| Operator UI | `src/pages/business-partner/SismBayGeneratorPage.tsx` | Business Partner planning console with presets, dimension controls, per-bank vehicle category configuration, validation panel, area summary table, and SVG/JSON export. |
| Route Constants | `src/constants/routes.ts` | Adds `/partner/sism/bay-generator` and `/business/sism/bay-generator` to `BUSINESS_ROUTES`. |
| Navigation | `src/constants/navigation.ts` | Adds **SISM Bay Generator** to `getOperatorNavItems()` under the `operations` section. |
| Router | `src/router/AppRouter.tsx` | Mounts lazy-loaded `SismBayGeneratorPage` inside `renderOperatorRoutes()` (protected by existing `RouteGuard` + `RoleActivationGate`). |
| Unit Tests | `tests/sismBayGenerator.test.ts` | Verifies geometry math, presets, mixed banks, validation errors/warnings, overlap/bounds invariants, and export payload. |
| Nav Test Updates | `tests/navigationFoundation.test.ts`, `tests/chunk2aOperations.test.ts` | Updates operator navigation assertions from 11 to 12 items. |

### Reused SPOTZA Foundations
- **Vehicle Categories:** Reuses `DbVehicleType` (`'two_wheeler' | 'car' | 'suv' | 'commercial'`) from `src/types/database.ts`.
- **Space Identifier Convention:** Generated bay IDs (`A-01`, `A-02`, ..., `B-01`, `B-02`, ...) align with `ParkingSpaceRow.space_identifier`.
- **RBAC & Auth Boundary:** Uses the existing `RouteGuard` (`accessLevel="protected"`, `namespace="business-partner"`), `BusinessLayout`, `RoleActivationGate` (`requiredRole="business-partner"`), and `OperatorFacilityProvider` (read-only facility comparison).
- **UI Primitives & Tokens:** Reuses `Container`, `Button`, `Input`, `Select`, and SPOTZA CSS variables (`--spotza-deep-forest`, `--spotza-emerald`, `--spotza-mint`, `--spotza-warm-white`, `Manrope`).
- **Zero New Dependencies:** Implemented using native React 19, TypeScript, Tailwind CSS 4, `lucide-react`, and SVG.

---

## Vehicle Category Presets

| Category (`DbVehicleType`) | Label | Short Code | Standard Bay Width | Standard Bay Length | Recommended Aisle Width |
| --- | --- | --- | ---: | ---: | ---: |
| `two_wheeler` | Two-Wheeler | `2W` | `1.0 m` | `2.2 m` | `2.5 m` |
| `car` | Car (Standard) | `CAR` | `2.5 m` | `5.0 m` | `6.0 m` |
| `suv` | SUV / MPV | `SUV` | `2.75 m` | `5.5 m` | `6.5 m` |
| `commercial` | Commercial / Van | `COM` | `3.5 m` | `7.5 m` | `8.0 m` |

Operators may override bay width and length per bank while keeping automatic warnings when custom dimensions drop below category standards.

---

## Geometry Model

1. **Lot Bounds:** `[0, lotWidthMeters] × [0, lotLengthMeters]`
2. **Usable Interior:** inset by `perimeterMarginMeters` on all four sides (`usableWidth = lotWidth - 2 × margin`, `usableLength = lotLength - 2 × margin`).
3. **Longitudinal Assembly:** `bankADepth + aisleWidthMeters + bankBDepth` is centered vertically inside `usableLength`.
4. **Bay Packing:** For each enabled bank, `bayCount = Math.floor(usableWidth / bayWidth)` bays are centered horizontally across `usableWidth`.
5. **Utilization Metrics:**
   - `bayUtilizationPct = (totalBayAreaSqm / lotAreaSqm) × 100`
   - `functionalUtilizationPct = ((totalBayAreaSqm + aisleAreaSqm) / lotAreaSqm) × 100`
   - `unusableAreaSqm = lotAreaSqm - (totalBayAreaSqm + aisleAreaSqm)`
6. **Invariant Check:** `verifyBayGeometryInvariants()` guarantees zero overlapping bays and zero bays extending beyond lot bounds.

---

## Validation Rules

- **Errors (block valid layout):** `INVALID_LOT_DIMENSIONS`, `INVALID_MARGIN`, `INVALID_AISLE_WIDTH`, `INVALID_BAY_DIMENSIONS`, `NO_BANKS_ENABLED`, `USABLE_AREA_EXHAUSTED`, `INSUFFICIENT_LOT_LENGTH`, `INSUFFICIENT_BANK_WIDTH`, `OVERLAP_DETECTED`, `OUT_OF_BOUNDS_BAY`.
- **Warnings (layout usable with caveats):** `NARROW_AISLE`, `COMPACT_BAY_WIDTH`, `SHORT_BAY_LENGTH`, `UNUSABLE_LATERAL_SPACE` (`>= 1.0 m`), `UNUSABLE_VERTICAL_SPACE` (`>= 1.0 m`), `LOW_SPACE_UTILIZATION` (`< 30%`).

---

## Routes & Access Control

- `/partner/sism/bay-generator` (canonical Business Partner route)
- `/business/sism/bay-generator` (alias route)

Both routes inherit SPOTZA's existing Business Partner authentication, internal-admin identity isolation, and role-activation gate.

---

## Limitations & Next Phases

- **Client-side only (no persistence yet):** Phase 1 does not create or alter database tables or write generated bays to `parking_spaces` in Supabase. Export JSON or SVG to save a layout snapshot.
- **Rectangular geometry only:** L-shaped plots, angled (`45°` / `60°`) bays, columns/pillars, ramps, multi-floor stacking, and EV charger placement are deferred to future SISM phases.
- **Original ChatGPT Developer code:** If you later upload or paste the original source from ChatGPT Developer, it can be diffed against `src/services/sism/bayGenerator.ts` and reconciled cleanly.
- **Git repository sync:** Because `.git` is absent in this AI Studio container, changes must be synced to a feature branch on `https://github.com/mailnishikant180-coder/Spotza-pilot-v2` via AI Studio GitHub sync or manual copy/PR.
