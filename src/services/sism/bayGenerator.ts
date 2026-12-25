/**
 * SPOTZA — SISM Phase 1: Intelligent Bay Generator Geometry Engine
 *
 * Pure, deterministic 2D rectangular parking-layout engine supporting:
 * - Configurable rectangular lot dimensions and perimeter setback
 * - Two parking-bay banks (Bank A / North, Bank B / South)
 * - Central driving aisle
 * - SPOTZA vehicle categories (`DbVehicleType`) with standard bay dimensions
 *   and operator-editable overrides
 * - Geometric bounds, overlap, aisle-clearance, and unusable-space validation
 *
 * NOTE: Original ChatGPT Developer environment source files were not present in
 * this workspace. This module is a clean modular Phase 1 implementation built
 * to integrate with SPOTZA's existing `DbVehicleType` and routing conventions.
 */
import type { DbVehicleType } from '../../types/database.ts';

export type BayBankId = 'A' | 'B';

export interface VehicleCategoryPreset {
  category: DbVehicleType;
  label: string;
  shortCode: string;
  bayWidthMeters: number;
  bayLengthMeters: number;
  recommendedAisleWidthMeters: number;
  /** Subtle SPOTZA-harmonized fill for 2D blueprint rendering */
  fillHex: string;
  strokeHex: string;
}

export const VEHICLE_CATEGORY_PRESETS: Record<
  DbVehicleType,
  VehicleCategoryPreset
> = {
  two_wheeler: {
    category: 'two_wheeler',
    label: 'Two-Wheeler',
    shortCode: '2W',
    bayWidthMeters: 1.0,
    bayLengthMeters: 2.2,
    recommendedAisleWidthMeters: 2.5,
    fillHex: '#e6f4ee',
    strokeHex: '#174737',
  },
  car: {
    category: 'car',
    label: 'Car (Standard)',
    shortCode: 'CAR',
    bayWidthMeters: 2.5,
    bayLengthMeters: 5.0,
    recommendedAisleWidthMeters: 6.0,
    fillHex: '#ddf7ea',
    strokeHex: '#102d25',
  },
  suv: {
    category: 'suv',
    label: 'SUV / MPV',
    shortCode: 'SUV',
    bayWidthMeters: 2.75,
    bayLengthMeters: 5.5,
    recommendedAisleWidthMeters: 6.5,
    fillHex: '#e8eef5',
    strokeHex: '#1e3a5f',
  },
  commercial: {
    category: 'commercial',
    label: 'Commercial / Van',
    shortCode: 'COM',
    bayWidthMeters: 3.5,
    bayLengthMeters: 7.5,
    recommendedAisleWidthMeters: 8.0,
    fillHex: '#f6efe2',
    strokeHex: '#7c5318',
  },
};

export const VEHICLE_CATEGORY_ORDER: readonly DbVehicleType[] = [
  'two_wheeler',
  'car',
  'suv',
  'commercial',
];

export interface BankConfig {
  enabled: boolean;
  vehicleCategory: DbVehicleType;
  /** Optional custom bay width in meters (falls back to preset). */
  bayWidthMeters?: number;
  /** Optional custom bay length/depth in meters (falls back to preset). */
  bayLengthMeters?: number;
}

export interface BayGeneratorInput {
  lotWidthMeters: number;
  lotLengthMeters: number;
  aisleWidthMeters: number;
  perimeterMarginMeters: number;
  bankA: BankConfig;
  bankB: BankConfig;
}

export interface LotPreset {
  id: string;
  label: string;
  description: string;
  input: BayGeneratorInput;
}

export const DEFAULT_BAY_GENERATOR_INPUT: BayGeneratorInput = {
  lotWidthMeters: 26,
  lotLengthMeters: 18,
  aisleWidthMeters: 6.0,
  perimeterMarginMeters: 1.0,
  bankA: {
    enabled: true,
    vehicleCategory: 'car',
  },
  bankB: {
    enabled: true,
    vehicleCategory: 'car',
  },
};

export const LOT_PRESETS: readonly LotPreset[] = [
  {
    id: 'compact-mixed',
    label: 'Compact Mixed',
    description: '16 m × 14.5 m · Cars + Two-Wheelers',
    input: {
      lotWidthMeters: 16,
      lotLengthMeters: 14.5,
      aisleWidthMeters: 5.5,
      perimeterMarginMeters: 0.75,
      bankA: { enabled: true, vehicleCategory: 'car' },
      bankB: { enabled: true, vehicleCategory: 'two_wheeler' },
    },
  },
  {
    id: 'standard-car',
    label: 'Standard Two-Bank',
    description: '26 m × 18 m · Car Bays',
    input: DEFAULT_BAY_GENERATOR_INPUT,
  },
  {
    id: 'commercial-hub',
    label: 'Commercial Hub',
    description: '36 m × 24 m · SUV & Commercial',
    input: {
      lotWidthMeters: 36,
      lotLengthMeters: 24,
      aisleWidthMeters: 8.0,
      perimeterMarginMeters: 1.5,
      bankA: { enabled: true, vehicleCategory: 'suv' },
      bankB: { enabled: true, vehicleCategory: 'commercial' },
    },
  },
];

export type ValidationSeverity = 'error' | 'warning';

export interface BayValidationIssue {
  code:
    | 'INVALID_LOT_DIMENSIONS'
    | 'INVALID_MARGIN'
    | 'INVALID_AISLE_WIDTH'
    | 'INVALID_BAY_DIMENSIONS'
    | 'NO_BANKS_ENABLED'
    | 'USABLE_AREA_EXHAUSTED'
    | 'INSUFFICIENT_LOT_LENGTH'
    | 'INSUFFICIENT_BANK_WIDTH'
    | 'NARROW_AISLE'
    | 'UNUSABLE_LATERAL_SPACE'
    | 'UNUSABLE_VERTICAL_SPACE'
    | 'LOW_SPACE_UTILIZATION'
    | 'COMPACT_BAY_WIDTH'
    | 'SHORT_BAY_LENGTH'
    | 'OVERLAP_DETECTED'
    | 'OUT_OF_BOUNDS_BAY';
  severity: ValidationSeverity;
  message: string;
  bank?: BayBankId;
}

export interface GeneratedBay {
  /** Format matches `ParkingSpaceRow.space_identifier` (e.g. `A-01`, `B-01`). */
  id: string;
  bank: BayBankId;
  indexInBank: number;
  vehicleCategory: DbVehicleType;
  xMeters: number;
  yMeters: number;
  widthMeters: number;
  lengthMeters: number;
  areaSqm: number;
}

export interface GeneratedBankSummary {
  bank: BayBankId;
  label: string;
  enabled: boolean;
  vehicleCategory: DbVehicleType;
  bayWidthMeters: number;
  bayLengthMeters: number;
  yMeters: number;
  bayCount: number;
  usedWidthMeters: number;
  unusedWidthMeters: number;
  bankAreaSqm: number;
}

export interface GeneratedAisle {
  xMeters: number;
  yMeters: number;
  widthMeters: number;
  lengthMeters: number;
  areaSqm: number;
  recommendedMinWidthMeters: number;
}

export interface BayLayoutMetrics {
  lotAreaSqm: number;
  usableWidthMeters: number;
  usableLengthMeters: number;
  usableAreaSqm: number;
  requiredLengthMeters: number;
  unusedLengthMeters: number;
  totalBayCount: number;
  totalBayAreaSqm: number;
  aisleAreaSqm: number;
  marginAreaSqm: number;
  unusableAreaSqm: number;
  bayUtilizationPct: number;
  functionalUtilizationPct: number;
  countsByCategory: Record<DbVehicleType, number>;
}

export interface BayLayoutResult {
  isValid: boolean;
  input: BayGeneratorInput;
  usableBounds: {
    xMeters: number;
    yMeters: number;
    widthMeters: number;
    lengthMeters: number;
  };
  aisle: GeneratedAisle | null;
  bankA: GeneratedBankSummary;
  bankB: GeneratedBankSummary;
  bays: readonly GeneratedBay[];
  metrics: BayLayoutMetrics;
  issues: readonly BayValidationIssue[];
  errors: readonly BayValidationIssue[];
  warnings: readonly BayValidationIssue[];
}

const EPSILON = 1e-6;

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function isPositiveFinite(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}

function isNonNegativeFinite(value: number): boolean {
  return Number.isFinite(value) && value >= 0;
}

function resolveBankDimensions(config: BankConfig): {
  bayWidthMeters: number;
  bayLengthMeters: number;
  preset: VehicleCategoryPreset;
} {
  const preset = VEHICLE_CATEGORY_PRESETS[config.vehicleCategory];
  const bayWidthMeters =
    config.bayWidthMeters !== undefined
      ? config.bayWidthMeters
      : preset.bayWidthMeters;
  const bayLengthMeters =
    config.bayLengthMeters !== undefined
      ? config.bayLengthMeters
      : preset.bayLengthMeters;
  return { bayWidthMeters, bayLengthMeters, preset };
}

function formatBayId(bank: BayBankId, indexOneBased: number): string {
  return `${bank}-${String(indexOneBased).padStart(2, '0')}`;
}

/**
 * Pure invariant helper verifying no two generated bays overlap and every bay
 * sits strictly inside `[0, lotWidthMeters] × [0, lotLengthMeters]`.
 */
export function verifyBayGeometryInvariants(
  bays: readonly GeneratedBay[],
  lotWidthMeters: number,
  lotLengthMeters: number
): BayValidationIssue[] {
  const issues: BayValidationIssue[] = [];

  for (const bay of bays) {
    const outLeft = bay.xMeters < -EPSILON;
    const outTop = bay.yMeters < -EPSILON;
    const outRight = bay.xMeters + bay.widthMeters > lotWidthMeters + EPSILON;
    const outBottom = bay.yMeters + bay.lengthMeters > lotLengthMeters + EPSILON;
    if (outLeft || outTop || outRight || outBottom) {
      issues.push({
        code: 'OUT_OF_BOUNDS_BAY',
        severity: 'error',
        bank: bay.bank,
        message: `Bay ${bay.id} extends outside the lot boundary.`,
      });
    }
  }

  for (let i = 0; i < bays.length; i += 1) {
    const a = bays[i];
    for (let j = i + 1; j < bays.length; j += 1) {
      const b = bays[j];
      const overlapsX =
        a.xMeters < b.xMeters + b.widthMeters - EPSILON &&
        a.xMeters + a.widthMeters > b.xMeters + EPSILON;
      const overlapsY =
        a.yMeters < b.yMeters + b.lengthMeters - EPSILON &&
        a.yMeters + a.lengthMeters > b.yMeters + EPSILON;
      if (overlapsX && overlapsY) {
        issues.push({
          code: 'OVERLAP_DETECTED',
          severity: 'error',
          message: `Bays ${a.id} and ${b.id} overlap geometrically.`,
        });
      }
    }
  }

  return issues;
}

function buildEmptyResult(
  input: BayGeneratorInput,
  issues: BayValidationIssue[]
): BayLayoutResult {
  const bankARes = resolveBankDimensions(input.bankA);
  const bankBRes = resolveBankDimensions(input.bankB);
  const safeLotW = Number.isFinite(input.lotWidthMeters)
    ? Math.max(0, input.lotWidthMeters)
    : 0;
  const safeLotL = Number.isFinite(input.lotLengthMeters)
    ? Math.max(0, input.lotLengthMeters)
    : 0;
  const lotAreaSqm = round2(safeLotW * safeLotL);
  const errors = issues.filter((i) => i.severity === 'error');
  const warnings = issues.filter((i) => i.severity === 'warning');

  return {
    isValid: false,
    input,
    usableBounds: { xMeters: 0, yMeters: 0, widthMeters: 0, lengthMeters: 0 },
    aisle: null,
    bankA: {
      bank: 'A',
      label: 'North Bank (A)',
      enabled: input.bankA.enabled,
      vehicleCategory: input.bankA.vehicleCategory,
      bayWidthMeters: round2(Math.max(0, bankARes.bayWidthMeters)),
      bayLengthMeters: round2(Math.max(0, bankARes.bayLengthMeters)),
      yMeters: 0,
      bayCount: 0,
      usedWidthMeters: 0,
      unusedWidthMeters: 0,
      bankAreaSqm: 0,
    },
    bankB: {
      bank: 'B',
      label: 'South Bank (B)',
      enabled: input.bankB.enabled,
      vehicleCategory: input.bankB.vehicleCategory,
      bayWidthMeters: round2(Math.max(0, bankBRes.bayWidthMeters)),
      bayLengthMeters: round2(Math.max(0, bankBRes.bayLengthMeters)),
      yMeters: 0,
      bayCount: 0,
      usedWidthMeters: 0,
      unusedWidthMeters: 0,
      bankAreaSqm: 0,
    },
    bays: [],
    metrics: {
      lotAreaSqm,
      usableWidthMeters: 0,
      usableLengthMeters: 0,
      usableAreaSqm: 0,
      requiredLengthMeters: 0,
      unusedLengthMeters: 0,
      totalBayCount: 0,
      totalBayAreaSqm: 0,
      aisleAreaSqm: 0,
      marginAreaSqm: lotAreaSqm,
      unusableAreaSqm: lotAreaSqm,
      bayUtilizationPct: 0,
      functionalUtilizationPct: 0,
      countsByCategory: {
        two_wheeler: 0,
        car: 0,
        suv: 0,
        commercial: 0,
      },
    },
    issues,
    errors,
    warnings,
  };
}

/**
 * Generates a deterministic two-bank rectangular parking layout with a central
 * driving aisle and full geometric & operational validation feedback.
 */
export function generateParkingBayLayout(
  input: BayGeneratorInput
): BayLayoutResult {
  const issues: BayValidationIssue[] = [];

  if (
    !isPositiveFinite(input.lotWidthMeters) ||
    !isPositiveFinite(input.lotLengthMeters)
  ) {
    issues.push({
      code: 'INVALID_LOT_DIMENSIONS',
      severity: 'error',
      message: 'Lot width and length must both be greater than 0 meters.',
    });
  }

  if (!isNonNegativeFinite(input.perimeterMarginMeters)) {
    issues.push({
      code: 'INVALID_MARGIN',
      severity: 'error',
      message: 'Perimeter margin must be 0 meters or greater.',
    });
  }

  if (!isPositiveFinite(input.aisleWidthMeters)) {
    issues.push({
      code: 'INVALID_AISLE_WIDTH',
      severity: 'error',
      message: 'Central driving aisle width must be greater than 0 meters.',
    });
  }

  if (!input.bankA.enabled && !input.bankB.enabled) {
    issues.push({
      code: 'NO_BANKS_ENABLED',
      severity: 'error',
      message: 'Enable at least one parking bay bank (Bank A or Bank B).',
    });
  }

  const bankARes = resolveBankDimensions(input.bankA);
  const bankBRes = resolveBankDimensions(input.bankB);

  if (
    input.bankA.enabled &&
    (!isPositiveFinite(bankARes.bayWidthMeters) ||
      !isPositiveFinite(bankARes.bayLengthMeters))
  ) {
    issues.push({
      code: 'INVALID_BAY_DIMENSIONS',
      severity: 'error',
      bank: 'A',
      message: 'North Bank (A) bay width and length must be greater than 0 m.',
    });
  }

  if (
    input.bankB.enabled &&
    (!isPositiveFinite(bankBRes.bayWidthMeters) ||
      !isPositiveFinite(bankBRes.bayLengthMeters))
  ) {
    issues.push({
      code: 'INVALID_BAY_DIMENSIONS',
      severity: 'error',
      bank: 'B',
      message: 'South Bank (B) bay width and length must be greater than 0 m.',
    });
  }

  if (issues.some((i) => i.severity === 'error')) {
    return buildEmptyResult(input, issues);
  }

  const margin = input.perimeterMarginMeters;
  const usableWidth = input.lotWidthMeters - margin * 2;
  const usableLength = input.lotLengthMeters - margin * 2;

  if (usableWidth <= EPSILON || usableLength <= EPSILON) {
    issues.push({
      code: 'USABLE_AREA_EXHAUSTED',
      severity: 'error',
      message: `Perimeter margin (${round2(margin)} m per side) leaves no usable lot area inside ${round2(input.lotWidthMeters)} m × ${round2(input.lotLengthMeters)} m.`,
    });
    return buildEmptyResult(input, issues);
  }

  const activeBanks = [
    input.bankA.enabled ? bankARes : null,
    input.bankB.enabled ? bankBRes : null,
  ].filter((b): b is NonNullable<typeof b> => b !== null);

  const recommendedAisleWidthMeters = Math.max(
    ...activeBanks.map((b) => b.preset.recommendedAisleWidthMeters)
  );

  if (input.aisleWidthMeters + EPSILON < recommendedAisleWidthMeters) {
    issues.push({
      code: 'NARROW_AISLE',
      severity: 'warning',
      message: `Central aisle (${round2(input.aisleWidthMeters)} m) is narrower than the recommended ${round2(recommendedAisleWidthMeters)} m minimum for the selected vehicle category.`,
    });
  }

  if (input.bankA.enabled) {
    if (bankARes.bayWidthMeters + EPSILON < bankARes.preset.bayWidthMeters) {
      issues.push({
        code: 'COMPACT_BAY_WIDTH',
        severity: 'warning',
        bank: 'A',
        message: `Bank A bay width (${round2(bankARes.bayWidthMeters)} m) is below the standard ${bankARes.preset.bayWidthMeters} m for ${bankARes.preset.label}.`,
      });
    }
    if (bankARes.bayLengthMeters + EPSILON < bankARes.preset.bayLengthMeters) {
      issues.push({
        code: 'SHORT_BAY_LENGTH',
        severity: 'warning',
        bank: 'A',
        message: `Bank A bay length (${round2(bankARes.bayLengthMeters)} m) is below the standard ${bankARes.preset.bayLengthMeters} m for ${bankARes.preset.label}.`,
      });
    }
  }

  if (input.bankB.enabled) {
    if (bankBRes.bayWidthMeters + EPSILON < bankBRes.preset.bayWidthMeters) {
      issues.push({
        code: 'COMPACT_BAY_WIDTH',
        severity: 'warning',
        bank: 'B',
        message: `Bank B bay width (${round2(bankBRes.bayWidthMeters)} m) is below the standard ${bankBRes.preset.bayWidthMeters} m for ${bankBRes.preset.label}.`,
      });
    }
    if (bankBRes.bayLengthMeters + EPSILON < bankBRes.preset.bayLengthMeters) {
      issues.push({
        code: 'SHORT_BAY_LENGTH',
        severity: 'warning',
        bank: 'B',
        message: `Bank B bay length (${round2(bankBRes.bayLengthMeters)} m) is below the standard ${bankBRes.preset.bayLengthMeters} m for ${bankBRes.preset.label}.`,
      });
    }
  }

  const bankADepth = input.bankA.enabled ? bankARes.bayLengthMeters : 0;
  const bankBDepth = input.bankB.enabled ? bankBRes.bayLengthMeters : 0;
  const requiredLengthMeters =
    bankADepth + input.aisleWidthMeters + bankBDepth;

  const lotAreaSqm = round2(input.lotWidthMeters * input.lotLengthMeters);
  const usableAreaSqm = round2(usableWidth * usableLength);
  const marginAreaSqm = round2(Math.max(0, lotAreaSqm - usableAreaSqm));

  if (usableLength + EPSILON < requiredLengthMeters) {
    const shortfall = round2(requiredLengthMeters - usableLength);
    issues.push({
      code: 'INSUFFICIENT_LOT_LENGTH',
      severity: 'error',
      message: `Usable lot length (${round2(usableLength)} m) is ${shortfall} m short of the ${round2(requiredLengthMeters)} m needed for the active banks and central aisle.`,
    });

    const errors = issues.filter((i) => i.severity === 'error');
    const warnings = issues.filter((i) => i.severity === 'warning');

    return {
      isValid: false,
      input,
      usableBounds: {
        xMeters: round2(margin),
        yMeters: round2(margin),
        widthMeters: round2(usableWidth),
        lengthMeters: round2(usableLength),
      },
      aisle: null,
      bankA: {
        bank: 'A',
        label: 'North Bank (A)',
        enabled: input.bankA.enabled,
        vehicleCategory: input.bankA.vehicleCategory,
        bayWidthMeters: round2(bankARes.bayWidthMeters),
        bayLengthMeters: round2(bankARes.bayLengthMeters),
        yMeters: round2(margin),
        bayCount: 0,
        usedWidthMeters: 0,
        unusedWidthMeters: round2(usableWidth),
        bankAreaSqm: 0,
      },
      bankB: {
        bank: 'B',
        label: 'South Bank (B)',
        enabled: input.bankB.enabled,
        vehicleCategory: input.bankB.vehicleCategory,
        bayWidthMeters: round2(bankBRes.bayWidthMeters),
        bayLengthMeters: round2(bankBRes.bayLengthMeters),
        yMeters: round2(margin + bankADepth + input.aisleWidthMeters),
        bayCount: 0,
        usedWidthMeters: 0,
        unusedWidthMeters: round2(usableWidth),
        bankAreaSqm: 0,
      },
      bays: [],
      metrics: {
        lotAreaSqm,
        usableWidthMeters: round2(usableWidth),
        usableLengthMeters: round2(usableLength),
        usableAreaSqm,
        requiredLengthMeters: round2(requiredLengthMeters),
        unusedLengthMeters: 0,
        totalBayCount: 0,
        totalBayAreaSqm: 0,
        aisleAreaSqm: 0,
        marginAreaSqm,
        unusableAreaSqm: lotAreaSqm,
        bayUtilizationPct: 0,
        functionalUtilizationPct: 0,
        countsByCategory: {
          two_wheeler: 0,
          car: 0,
          suv: 0,
          commercial: 0,
        },
      },
      issues,
      errors,
      warnings,
    };
  }

  // Vertically center the active bank+aisle assembly within usable length so
  // leftover length is balanced cleanly at top/bottom setbacks.
  const unusedLengthMeters = Math.max(0, usableLength - requiredLengthMeters);
  const startY = margin + unusedLengthMeters / 2;

  const bankAY = startY;
  const aisleY = startY + bankADepth;
  const bankBY = aisleY + input.aisleWidthMeters;

  const bays: GeneratedBay[] = [];
  const countsByCategory: Record<DbVehicleType, number> = {
    two_wheeler: 0,
    car: 0,
    suv: 0,
    commercial: 0,
  };

  function populateBank(
    bank: BayBankId,
    enabled: boolean,
    category: DbVehicleType,
    bayWidth: number,
    bayLength: number,
    yMeters: number
  ): GeneratedBankSummary {
    const label = bank === 'A' ? 'North Bank (A)' : 'South Bank (B)';
    if (!enabled) {
      return {
        bank,
        label,
        enabled: false,
        vehicleCategory: category,
        bayWidthMeters: round2(bayWidth),
        bayLengthMeters: round2(bayLength),
        yMeters: round2(yMeters),
        bayCount: 0,
        usedWidthMeters: 0,
        unusedWidthMeters: 0,
        bankAreaSqm: 0,
      };
    }

    const bayCount = Math.floor((usableWidth + EPSILON) / bayWidth);
    if (bayCount === 0) {
      issues.push({
        code: 'INSUFFICIENT_BANK_WIDTH',
        severity: 'error',
        bank,
        message: `${label}: usable width (${round2(usableWidth)} m) cannot fit a single ${round2(bayWidth)} m bay.`,
      });
      return {
        bank,
        label,
        enabled: true,
        vehicleCategory: category,
        bayWidthMeters: round2(bayWidth),
        bayLengthMeters: round2(bayLength),
        yMeters: round2(yMeters),
        bayCount: 0,
        usedWidthMeters: 0,
        unusedWidthMeters: round2(usableWidth),
        bankAreaSqm: 0,
      };
    }

    const usedWidthMeters = bayCount * bayWidth;
    const unusedWidthMeters = Math.max(0, usableWidth - usedWidthMeters);
    const bankStartX = margin + unusedWidthMeters / 2;

    for (let i = 0; i < bayCount; i += 1) {
      const areaSqm = round2(bayWidth * bayLength);
      bays.push({
        id: formatBayId(bank, i + 1),
        bank,
        indexInBank: i + 1,
        vehicleCategory: category,
        xMeters: round2(bankStartX + i * bayWidth),
        yMeters: round2(yMeters),
        widthMeters: round2(bayWidth),
        lengthMeters: round2(bayLength),
        areaSqm,
      });
      countsByCategory[category] += 1;
    }

    if (unusedWidthMeters >= 1.0 - EPSILON) {
      issues.push({
        code: 'UNUSABLE_LATERAL_SPACE',
        severity: 'warning',
        bank,
        message: `${label} has ${round2(unusedWidthMeters)} m of leftover width (less than one ${round2(bayWidth)} m bay).`,
      });
    }

    return {
      bank,
      label,
      enabled: true,
      vehicleCategory: category,
      bayWidthMeters: round2(bayWidth),
      bayLengthMeters: round2(bayLength),
      yMeters: round2(yMeters),
      bayCount,
      usedWidthMeters: round2(usedWidthMeters),
      unusedWidthMeters: round2(unusedWidthMeters),
      bankAreaSqm: round2(usedWidthMeters * bayLength),
    };
  }

  const bankASummary = populateBank(
    'A',
    input.bankA.enabled,
    input.bankA.vehicleCategory,
    bankARes.bayWidthMeters,
    bankARes.bayLengthMeters,
    bankAY
  );
  const bankBSummary = populateBank(
    'B',
    input.bankB.enabled,
    input.bankB.vehicleCategory,
    bankBRes.bayWidthMeters,
    bankBRes.bayLengthMeters,
    bankBY
  );

  const aisleAreaSqm = round2(usableWidth * input.aisleWidthMeters);
  const aisle: GeneratedAisle = {
    xMeters: round2(margin),
    yMeters: round2(aisleY),
    widthMeters: round2(usableWidth),
    lengthMeters: round2(input.aisleWidthMeters),
    areaSqm: aisleAreaSqm,
    recommendedMinWidthMeters: recommendedAisleWidthMeters,
  };

  if (unusedLengthMeters >= 1.0 - EPSILON) {
    issues.push({
      code: 'UNUSABLE_VERTICAL_SPACE',
      severity: 'warning',
      message: `${round2(unusedLengthMeters)} m of extra lot length remains unused after fitting active banks and the central aisle.`,
    });
  }

  const geometryIssues = verifyBayGeometryInvariants(
    bays,
    input.lotWidthMeters,
    input.lotLengthMeters
  );
  issues.push(...geometryIssues);

  const totalBayAreaSqm = round2(
    bankASummary.bankAreaSqm + bankBSummary.bankAreaSqm
  );
  const functionalAreaSqm = totalBayAreaSqm + aisleAreaSqm;
  const unusableAreaSqm = round2(Math.max(0, lotAreaSqm - functionalAreaSqm));
  const bayUtilizationPct =
    lotAreaSqm > 0 ? round2((totalBayAreaSqm / lotAreaSqm) * 100) : 0;
  const functionalUtilizationPct =
    lotAreaSqm > 0 ? round2((functionalAreaSqm / lotAreaSqm) * 100) : 0;

  if (bays.length > 0 && bayUtilizationPct < 30) {
    issues.push({
      code: 'LOW_SPACE_UTILIZATION',
      severity: 'warning',
      message: `Parking bays occupy ${bayUtilizationPct}% of total lot area. Consider reducing unused margins or adjusting bay dimensions.`,
    });
  }

  const errors = issues.filter((i) => i.severity === 'error');
  const warnings = issues.filter((i) => i.severity === 'warning');

  return {
    isValid: errors.length === 0 && bays.length > 0,
    input,
    usableBounds: {
      xMeters: round2(margin),
      yMeters: round2(margin),
      widthMeters: round2(usableWidth),
      lengthMeters: round2(usableLength),
    },
    aisle,
    bankA: bankASummary,
    bankB: bankBSummary,
    bays,
    metrics: {
      lotAreaSqm,
      usableWidthMeters: round2(usableWidth),
      usableLengthMeters: round2(usableLength),
      usableAreaSqm,
      requiredLengthMeters: round2(requiredLengthMeters),
      unusedLengthMeters: round2(unusedLengthMeters),
      totalBayCount: bays.length,
      totalBayAreaSqm,
      aisleAreaSqm,
      marginAreaSqm,
      unusableAreaSqm,
      bayUtilizationPct,
      functionalUtilizationPct,
      countsByCategory,
    },
    issues,
    errors,
    warnings,
  };
}

export function buildLayoutExportPayload(layout: BayLayoutResult) {
  return {
    schema: 'spotza.sism.phase1.bay-layout',
    exportedAt: new Date().toISOString(),
    valid: layout.isValid,
    dimensions: {
      lotWidthMeters: layout.input.lotWidthMeters,
      lotLengthMeters: layout.input.lotLengthMeters,
      aisleWidthMeters: layout.input.aisleWidthMeters,
      perimeterMarginMeters: layout.input.perimeterMarginMeters,
    },
    metrics: layout.metrics,
    bankA: layout.bankA,
    bankB: layout.bankB,
    aisle: layout.aisle,
    bays: layout.bays,
    issues: layout.issues,
  };
}
