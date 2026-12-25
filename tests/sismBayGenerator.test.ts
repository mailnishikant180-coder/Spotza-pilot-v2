import { describe, expect, it } from 'bun:test';
import {
  DEFAULT_BAY_GENERATOR_INPUT,
  LOT_PRESETS,
  VEHICLE_CATEGORY_PRESETS,
  buildLayoutExportPayload,
  generateParkingBayLayout,
  verifyBayGeometryInvariants,
  type BayGeneratorInput,
} from '../src/services/sism/bayGenerator';

describe('SISM Phase 1 — Intelligent Bay Generator Engine', () => {
  it('generates a valid default two-bank rectangular car layout with a central aisle', () => {
    const layout = generateParkingBayLayout(DEFAULT_BAY_GENERATOR_INPUT);

    // Lot 26m x 18m with 1m margin => usable 24m x 16m
    // Car bay 2.5m x 5.0m, aisle 6.0m => required length 5 + 6 + 5 = 16m
    // Bays per bank = floor(24 / 2.5) = 9, total = 18
    expect(layout.isValid).toBe(true);
    expect(layout.errors).toHaveLength(0);
    expect(layout.usableBounds.widthMeters).toBe(24);
    expect(layout.usableBounds.lengthMeters).toBe(16);
    expect(layout.bankA.bayCount).toBe(9);
    expect(layout.bankB.bayCount).toBe(9);
    expect(layout.metrics.totalBayCount).toBe(18);
    expect(layout.metrics.countsByCategory.car).toBe(18);
    expect(layout.metrics.countsByCategory.two_wheeler).toBe(0);
    expect(layout.aisle).not.toBeNull();
    expect(layout.aisle?.lengthMeters).toBe(6);
    expect(layout.bays[0]?.id).toBe('A-01');
    expect(layout.bays[8]?.id).toBe('A-09');
    expect(layout.bays[9]?.id).toBe('B-01');
    expect(layout.bays[17]?.id).toBe('B-09');

    // Leftover lateral width: 24 - (9 * 2.5) = 1.5m => triggers unusable lateral space warning
    expect(layout.bankA.unusedWidthMeters).toBe(1.5);
    expect(
      layout.warnings.some((w) => w.code === 'UNUSABLE_LATERAL_SPACE')
    ).toBe(true);

    const invariants = verifyBayGeometryInvariants(
      layout.bays,
      DEFAULT_BAY_GENERATOR_INPUT.lotWidthMeters,
      DEFAULT_BAY_GENERATOR_INPUT.lotLengthMeters
    );
    expect(invariants).toHaveLength(0);
  });

  it('supports mixed vehicle category banks and computes exact category counts', () => {
    const input: BayGeneratorInput = {
      lotWidthMeters: 22,
      lotLengthMeters: 16,
      aisleWidthMeters: 6.0,
      perimeterMarginMeters: 1.0,
      bankA: { enabled: true, vehicleCategory: 'two_wheeler' },
      bankB: { enabled: true, vehicleCategory: 'car' },
    };

    const layout = generateParkingBayLayout(input);

    // Usable width 20m, usable length 14m; required length 2.2 + 6 + 5 = 13.2m
    // Bank A (two_wheeler 1.0m wide): 20 bays
    // Bank B (car 2.5m wide): 8 bays
    expect(layout.isValid).toBe(true);
    expect(layout.bankA.bayCount).toBe(20);
    expect(layout.bankB.bayCount).toBe(8);
    expect(layout.metrics.countsByCategory.two_wheeler).toBe(20);
    expect(layout.metrics.countsByCategory.car).toBe(8);
    expect(layout.metrics.totalBayCount).toBe(28);
    expect(
      verifyBayGeometryInvariants(
        layout.bays,
        input.lotWidthMeters,
        input.lotLengthMeters
      )
    ).toHaveLength(0);
  });

  it('validates all built-in lot presets without overlap or out-of-bounds bays', () => {
    for (const preset of LOT_PRESETS) {
      const layout = generateParkingBayLayout(preset.input);
      expect(layout.isValid).toBe(true);
      expect(layout.metrics.totalBayCount).toBeGreaterThan(0);
      expect(
        verifyBayGeometryInvariants(
          layout.bays,
          preset.input.lotWidthMeters,
          preset.input.lotLengthMeters
        )
      ).toHaveLength(0);
    }
  });

  it('rejects non-positive lot, aisle, or negative margin dimensions', () => {
    const zeroLot = generateParkingBayLayout({
      ...DEFAULT_BAY_GENERATOR_INPUT,
      lotWidthMeters: 0,
    });
    expect(zeroLot.isValid).toBe(false);
    expect(zeroLot.errors.some((e) => e.code === 'INVALID_LOT_DIMENSIONS')).toBe(
      true
    );

    const negativeMargin = generateParkingBayLayout({
      ...DEFAULT_BAY_GENERATOR_INPUT,
      perimeterMarginMeters: -0.5,
    });
    expect(negativeMargin.isValid).toBe(false);
    expect(negativeMargin.errors.some((e) => e.code === 'INVALID_MARGIN')).toBe(
      true
    );

    const zeroAisle = generateParkingBayLayout({
      ...DEFAULT_BAY_GENERATOR_INPUT,
      aisleWidthMeters: 0,
    });
    expect(zeroAisle.isValid).toBe(false);
    expect(zeroAisle.errors.some((e) => e.code === 'INVALID_AISLE_WIDTH')).toBe(
      true
    );
  });

  it('rejects layouts where perimeter margin exhausts usable lot area', () => {
    const layout = generateParkingBayLayout({
      ...DEFAULT_BAY_GENERATOR_INPUT,
      lotWidthMeters: 10,
      lotLengthMeters: 10,
      perimeterMarginMeters: 5,
    });

    expect(layout.isValid).toBe(false);
    expect(layout.metrics.totalBayCount).toBe(0);
    expect(layout.errors.some((e) => e.code === 'USABLE_AREA_EXHAUSTED')).toBe(
      true
    );
  });

  it('rejects layouts where lot length cannot accommodate active banks and central aisle', () => {
    const layout = generateParkingBayLayout({
      ...DEFAULT_BAY_GENERATOR_INPUT,
      lotLengthMeters: 14, // usable 12m < 5 + 6 + 5 = 16m
    });

    expect(layout.isValid).toBe(false);
    expect(layout.metrics.totalBayCount).toBe(0);
    expect(
      layout.errors.some((e) => e.code === 'INSUFFICIENT_LOT_LENGTH')
    ).toBe(true);
  });

  it('rejects layouts where bank width cannot fit a single bay', () => {
    const layout = generateParkingBayLayout({
      ...DEFAULT_BAY_GENERATOR_INPUT,
      lotWidthMeters: 4, // usable 2m < 2.5m car bay
    });

    expect(layout.isValid).toBe(false);
    expect(layout.metrics.totalBayCount).toBe(0);
    expect(
      layout.errors.some((e) => e.code === 'INSUFFICIENT_BANK_WIDTH')
    ).toBe(true);
  });

  it('warns when central aisle width is narrower than vehicle category recommendation', () => {
    const layout = generateParkingBayLayout({
      ...DEFAULT_BAY_GENERATOR_INPUT,
      aisleWidthMeters: 4.5,
      lotLengthMeters: 18,
      bankA: { enabled: true, vehicleCategory: 'suv' },
      bankB: { enabled: true, vehicleCategory: 'suv' },
    });

    expect(layout.isValid).toBe(true);
    expect(layout.warnings.some((w) => w.code === 'NARROW_AISLE')).toBe(true);
    expect(layout.aisle?.recommendedMinWidthMeters).toBe(
      VEHICLE_CATEGORY_PRESETS.suv.recommendedAisleWidthMeters
    );
  });

  it('warns on undersized custom bay dimensions and preserves override geometry', () => {
    const layout = generateParkingBayLayout({
      ...DEFAULT_BAY_GENERATOR_INPUT,
      bankA: {
        enabled: true,
        vehicleCategory: 'car',
        bayWidthMeters: 2.2,
        bayLengthMeters: 4.6,
      },
      bankB: {
        enabled: false,
        vehicleCategory: 'car',
      },
    });

    expect(layout.isValid).toBe(true);
    expect(layout.bankA.bayWidthMeters).toBe(2.2);
    expect(layout.bankA.bayLengthMeters).toBe(4.6);
    expect(layout.bankB.bayCount).toBe(0);
    expect(layout.warnings.some((w) => w.code === 'COMPACT_BAY_WIDTH')).toBe(
      true
    );
    expect(layout.warnings.some((w) => w.code === 'SHORT_BAY_LENGTH')).toBe(
      true
    );
  });

  it('requires at least one enabled parking bank', () => {
    const layout = generateParkingBayLayout({
      ...DEFAULT_BAY_GENERATOR_INPUT,
      bankA: { enabled: false, vehicleCategory: 'car' },
      bankB: { enabled: false, vehicleCategory: 'car' },
    });

    expect(layout.isValid).toBe(false);
    expect(layout.errors.some((e) => e.code === 'NO_BANKS_ENABLED')).toBe(true);
  });

  it('warns on excessive unused vertical space and calculates area totals accurately', () => {
    const layout = generateParkingBayLayout({
      ...DEFAULT_BAY_GENERATOR_INPUT,
      lotWidthMeters: 20,
      lotLengthMeters: 30,
      perimeterMarginMeters: 0,
      aisleWidthMeters: 6,
      bankA: { enabled: true, vehicleCategory: 'car' },
      bankB: { enabled: true, vehicleCategory: 'car' },
    });

    // Lot 600 m², bankA 8x2.5x5 = 100 m², bankB 100 m², aisle 20x6 = 120 m²
    expect(layout.isValid).toBe(true);
    expect(layout.metrics.lotAreaSqm).toBe(600);
    expect(layout.metrics.totalBayAreaSqm).toBe(200);
    expect(layout.metrics.aisleAreaSqm).toBe(120);
    expect(layout.metrics.unusableAreaSqm).toBe(280);
    expect(layout.metrics.unusedLengthMeters).toBe(14);
    expect(
      layout.warnings.some((w) => w.code === 'UNUSABLE_VERTICAL_SPACE')
    ).toBe(true);
  });

  it('detects synthetic overlaps and out-of-bounds bays via verifyBayGeometryInvariants', () => {
    const issues = verifyBayGeometryInvariants(
      [
        {
          id: 'A-01',
          bank: 'A',
          indexInBank: 1,
          vehicleCategory: 'car',
          xMeters: 0,
          yMeters: 0,
          widthMeters: 2.5,
          lengthMeters: 5,
          areaSqm: 12.5,
        },
        {
          id: 'A-02',
          bank: 'A',
          indexInBank: 2,
          vehicleCategory: 'car',
          xMeters: 2.0, // overlaps A-01
          yMeters: 0,
          widthMeters: 2.5,
          lengthMeters: 5,
          areaSqm: 12.5,
        },
        {
          id: 'A-03',
          bank: 'A',
          indexInBank: 3,
          vehicleCategory: 'car',
          xMeters: 9,
          yMeters: 0,
          widthMeters: 2.5, // exceeds lotWidth 10
          lengthMeters: 5,
          areaSqm: 12.5,
        },
      ],
      10,
      10
    );

    expect(issues.some((i) => i.code === 'OVERLAP_DETECTED')).toBe(true);
    expect(issues.some((i) => i.code === 'OUT_OF_BOUNDS_BAY')).toBe(true);
  });

  it('produces a deterministic export payload schema for archiving layouts', () => {
    const layout = generateParkingBayLayout(DEFAULT_BAY_GENERATOR_INPUT);
    const payload = buildLayoutExportPayload(layout);

    expect(payload.schema).toBe('spotza.sism.phase1.bay-layout');
    expect(payload.valid).toBe(true);
    expect(payload.bays).toHaveLength(18);
    expect(payload.metrics.totalBayCount).toBe(18);
  });
});
