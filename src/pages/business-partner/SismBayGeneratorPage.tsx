import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileJson,
  Grid,
  RotateCcw,
  Ruler,
  XCircle,
} from 'lucide-react';
import {
  Button,
  Container,
  Input,
  Select,
  useOperatorFacilityContext,
} from '@/src/components';
import { BayLayoutSvg } from '@/src/components/sism/BayLayoutSvg';
import {
  DEFAULT_BAY_GENERATOR_INPUT,
  LOT_PRESETS,
  VEHICLE_CATEGORY_ORDER,
  VEHICLE_CATEGORY_PRESETS,
  buildLayoutExportPayload,
  generateParkingBayLayout,
  type BankConfig,
  type BayBankId,
  type BayGeneratorInput,
  type GeneratedBay,
} from '@/src/services/sism/bayGenerator';
import type { DbVehicleType } from '@/src/types/database';
import { cn } from '@/src/utils/cn';

const CATEGORY_OPTIONS = VEHICLE_CATEGORY_ORDER.map((category) => {
  const preset = VEHICLE_CATEGORY_PRESETS[category];
  return {
    value: category,
    label: `${preset.label} (${preset.bayWidthMeters}×${preset.bayLengthMeters} m)`,
  };
});

function parseNumberOrZero(raw: string): number {
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

function downloadBlob(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function SismBayGeneratorPage() {
  const operatorCtx = useOperatorFacilityContext();
  const facilities = operatorCtx?.facilities ?? [];
  const selectedFacility = operatorCtx?.selectedFacility ?? null;

  const svgRef = useRef<SVGSVGElement | null>(null);
  const [config, setConfig] = useState<BayGeneratorInput>(
    DEFAULT_BAY_GENERATOR_INPUT
  );
  const [selectedBayId, setSelectedBayId] = useState<string | null>(null);
  const [showDimensions, setShowDimensions] = useState(true);
  const [showGrid, setShowGrid] = useState(true);
  const [referenceFacilityId, setReferenceFacilityId] = useState<string>(
    selectedFacility?.listing.id ?? ''
  );

  const layout = useMemo(() => generateParkingBayLayout(config), [config]);

  const selectedBay: GeneratedBay | null = useMemo(
    () => layout.bays.find((bay) => bay.id === selectedBayId) ?? null,
    [layout.bays, selectedBayId]
  );

  const referenceFacility = useMemo(
    () => facilities.find((f) => f.listing.id === referenceFacilityId) ?? null,
    [facilities, referenceFacilityId]
  );

  const updateLotField = (
    field:
      | 'lotWidthMeters'
      | 'lotLengthMeters'
      | 'aisleWidthMeters'
      | 'perimeterMarginMeters',
    rawValue: string
  ) => {
    setConfig((prev) => ({
      ...prev,
      [field]: parseNumberOrZero(rawValue),
    }));
  };

  const updateBank = (
    bank: BayBankId,
    updater: (current: BankConfig) => BankConfig
  ) => {
    setConfig((prev) =>
      bank === 'A'
        ? { ...prev, bankA: updater(prev.bankA) }
        : { ...prev, bankB: updater(prev.bankB) }
    );
  };

  const handleCategoryChange = (bank: BayBankId, value: string) => {
    const category = value as DbVehicleType;
    updateBank(bank, (current) => ({
      ...current,
      vehicleCategory: category,
      bayWidthMeters: undefined,
      bayLengthMeters: undefined,
    }));
    setSelectedBayId(null);
  };

  const handleResetDefaults = () => {
    setConfig(DEFAULT_BAY_GENERATOR_INPUT);
    setSelectedBayId(null);
  };

  const handleApplyPreset = (presetInput: BayGeneratorInput) => {
    setConfig({
      ...presetInput,
      bankA: { ...presetInput.bankA },
      bankB: { ...presetInput.bankB },
    });
    setSelectedBayId(null);
  };

  const handleDownloadSvg = () => {
    const svgEl = svgRef.current;
    if (!svgEl) return;
    const serialized = new XMLSerializer().serializeToString(svgEl);
    downloadBlob(
      serialized,
      `spotza-sism-layout-${layout.input.lotWidthMeters}x${layout.input.lotLengthMeters}m.svg`,
      'image/svg+xml;charset=utf-8'
    );
  };

  const handleExportJson = () => {
    const payload = buildLayoutExportPayload(layout);
    downloadBlob(
      JSON.stringify(payload, null, 2),
      `spotza-sism-layout-${layout.input.lotWidthMeters}x${layout.input.lotLengthMeters}m.json`,
      'application/json;charset=utf-8'
    );
  };

  const renderBankControls = (bank: BayBankId, title: string) => {
    const bankCfg = bank === 'A' ? config.bankA : config.bankB;
    const preset = VEHICLE_CATEGORY_PRESETS[bankCfg.vehicleCategory];
    const summary = bank === 'A' ? layout.bankA : layout.bankB;
    const widthValue = bankCfg.bayWidthMeters ?? preset.bayWidthMeters;
    const lengthValue = bankCfg.bayLengthMeters ?? preset.bayLengthMeters;
    const hasCustomSize =
      bankCfg.bayWidthMeters !== undefined ||
      bankCfg.bayLengthMeters !== undefined;

    return (
      <div className="space-y-3 border-t border-[var(--spotza-border-subtle)] pt-4">
        <div className="flex items-center justify-between gap-2">
          <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-semibold text-[var(--spotza-text-primary)]">
            <input
              type="checkbox"
              checked={bankCfg.enabled}
              onChange={(e) =>
                updateBank(bank, (curr) => ({
                  ...curr,
                  enabled: e.target.checked,
                }))
              }
              className="h-4 w-4 rounded border-[var(--spotza-border-subtle)] accent-[var(--spotza-deep-forest)]"
            />
            <span>{title}</span>
          </label>
          <span className="font-mono text-xs text-[var(--spotza-text-secondary)] tabular-nums">
            {summary.bayCount} bays
          </span>
        </div>

        {bankCfg.enabled && (
          <div className="space-y-3">
            <Select
              label="Vehicle category"
              options={CATEGORY_OPTIONS}
              value={bankCfg.vehicleCategory}
              onChange={(e) => handleCategoryChange(bank, e.target.value)}
            />
            <div className="grid grid-cols-2 gap-3">
              <Input
                label="Bay width (m)"
                type="number"
                min={0.5}
                max={12}
                step={0.1}
                value={Number.isNaN(widthValue) ? '' : String(widthValue)}
                onChange={(e) =>
                  updateBank(bank, (curr) => ({
                    ...curr,
                    bayWidthMeters: parseNumberOrZero(e.target.value),
                  }))
                }
                className="min-h-[42px] font-mono tabular-nums"
              />
              <Input
                label="Bay length (m)"
                type="number"
                min={1}
                max={20}
                step={0.1}
                value={Number.isNaN(lengthValue) ? '' : String(lengthValue)}
                onChange={(e) =>
                  updateBank(bank, (curr) => ({
                    ...curr,
                    bayLengthMeters: parseNumberOrZero(e.target.value),
                  }))
                }
                className="min-h-[42px] font-mono tabular-nums"
              />
            </div>
            <div className="flex items-center justify-between text-xs text-[var(--spotza-text-secondary)]">
              <span className="tabular-nums">
                Standard: {preset.bayWidthMeters}×{preset.bayLengthMeters} m ·
                Aisle ≥ {preset.recommendedAisleWidthMeters} m
              </span>
              {hasCustomSize && (
                <button
                  type="button"
                  onClick={() =>
                    updateBank(bank, (curr) => ({
                      ...curr,
                      bayWidthMeters: undefined,
                      bayLengthMeters: undefined,
                    }))
                  }
                  className="font-semibold text-[var(--spotza-secondary-green)] hover:underline whitespace-nowrap shrink-0"
                >
                  Use standard
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <Container maxWidth="xl" className="space-y-6 py-6 lg:py-8">
      {/* Page header */}
      <div className="flex flex-col gap-4 border-b border-[var(--spotza-border-subtle)] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <p className="text-xs font-medium text-[var(--spotza-text-secondary)]">
            Operator Console / Spatial Planning / Phase 1
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--spotza-deep-forest)] sm:text-3xl">
            SISM Bay Generator
          </h1>
          <p className="max-w-2xl text-sm text-[var(--spotza-text-secondary)]">
            Configure rectangular lot dimensions, two parking-bay banks, central
            driving aisle clearance, and vehicle categories with a live 2D plan.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            variant="outline"
            size="sm"
            leftIcon={<RotateCcw className="h-4 w-4" />}
            onClick={handleResetDefaults}
            className="whitespace-nowrap shrink-0"
          >
            Reset
          </Button>
          <Button
            variant="outline"
            size="sm"
            leftIcon={<Download className="h-4 w-4" />}
            onClick={handleDownloadSvg}
            className="whitespace-nowrap shrink-0"
          >
            Download SVG
          </Button>
          <Button
            variant="primary"
            size="sm"
            leftIcon={<FileJson className="h-4 w-4" />}
            onClick={handleExportJson}
            className="whitespace-nowrap shrink-0"
          >
            Export JSON
          </Button>
        </div>
      </div>

      {/* Full-width summary strip (flat hairline dividers, tabular figures) */}
      <div className="grid grid-cols-2 divide-y divide-[var(--spotza-border-subtle)] border-b border-[var(--spotza-border-subtle)] pb-5 sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        <div className="py-2 sm:pr-6">
          <p className="text-xs font-medium text-[var(--spotza-text-secondary)]">
            Total Generated Bays
          </p>
          <p className="mt-1 font-mono text-2xl font-bold text-[var(--spotza-deep-forest)] tabular-nums">
            {layout.metrics.totalBayCount}
          </p>
          <p className="mt-0.5 text-xs text-[var(--spotza-text-secondary)] tabular-nums">
            Bank A: {layout.bankA.bayCount} · Bank B: {layout.bankB.bayCount}
          </p>
        </div>

        <div className="py-2 sm:px-6">
          <p className="text-xs font-medium text-[var(--spotza-text-secondary)]">
            Lot &amp; Usable Area
          </p>
          <p className="mt-1 font-mono text-2xl font-bold text-[var(--spotza-deep-forest)] tabular-nums">
            {layout.metrics.lotAreaSqm.toFixed(1)} m²
          </p>
          <p className="mt-0.5 text-xs text-[var(--spotza-text-secondary)] tabular-nums">
            Usable: {layout.metrics.usableAreaSqm.toFixed(1)} m²
          </p>
        </div>

        <div className="py-2 sm:px-6">
          <p className="text-xs font-medium text-[var(--spotza-text-secondary)]">
            Bay / Functional Utilization
          </p>
          <p className="mt-1 font-mono text-2xl font-bold text-[var(--spotza-deep-forest)] tabular-nums">
            {layout.metrics.bayUtilizationPct.toFixed(1)}%
          </p>
          <p className="mt-0.5 text-xs text-[var(--spotza-text-secondary)] tabular-nums">
            With aisle: {layout.metrics.functionalUtilizationPct.toFixed(1)}%
          </p>
        </div>

        <div className="py-2 sm:pl-6">
          <p className="text-xs font-medium text-[var(--spotza-text-secondary)]">
            Layout Status
          </p>
          <p
            className={cn(
              'mt-1 inline-flex items-center gap-1.5 text-lg font-bold',
              layout.isValid ? 'text-[#166534]' : 'text-[#b91c1c]'
            )}
          >
            {layout.isValid ? (
              <>
                <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span>Valid</span>
              </>
            ) : (
              <>
                <XCircle className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span>Needs Adjustment</span>
              </>
            )}
          </p>
          <p className="mt-0.5 text-xs text-[var(--spotza-text-secondary)] tabular-nums">
            {layout.errors.length} error{layout.errors.length === 1 ? '' : 's'}{' '}
            · {layout.warnings.length} warning
            {layout.warnings.length === 1 ? '' : 's'}
          </p>
        </div>
      </div>

      {/* Main 2-column workspace: Configuration rail + Live 2D SVG canvas */}
      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[340px_1fr]">
        {/* Configuration Rail */}
        <section
          aria-label="Facility layout parameters"
          className="space-y-5 rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-white)] p-5"
        >
          {/* Optional read-only facility reference */}
          {facilities.length > 0 && (
            <div className="space-y-1.5">
              <Select
                label="Compare with facility (read-only)"
                placeholder="No facility selected"
                value={referenceFacilityId}
                onChange={(e) => setReferenceFacilityId(e.target.value)}
                options={[
                  { value: '', label: 'None (standalone plan)' },
                  ...facilities.map((bundle) => ({
                    value: bundle.listing.id,
                    label: `${bundle.listing.title} (${bundle.listing.total_capacity} spaces)`,
                  })),
                ]}
              />
              {referenceFacility && (
                <p className="text-xs text-[var(--spotza-text-secondary)] tabular-nums">
                  Current facility capacity:{' '}
                  <strong className="text-[var(--spotza-text-primary)]">
                    {referenceFacility.listing.total_capacity}
                  </strong>{' '}
                  vs generated{' '}
                  <strong className="text-[var(--spotza-text-primary)]">
                    {layout.metrics.totalBayCount}
                  </strong>{' '}
                  bays.
                </p>
              )}
            </div>
          )}

          {/* Quick Presets */}
          <div className="space-y-2">
            <p className="text-xs font-semibold text-[var(--spotza-text-secondary)]">
              Quick Presets
            </p>
            <div className="flex flex-wrap gap-1.5">
              {LOT_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleApplyPreset(preset.input)}
                  className="rounded-lg border border-[var(--spotza-border-subtle)] bg-[var(--spotza-warm-white)] px-2.5 py-1.5 text-xs font-semibold text-[var(--spotza-deep-forest)] transition-colors hover:border-[var(--spotza-emerald)] hover:bg-[var(--spotza-mint)] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--spotza-emerald)]"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          {/* Lot Dimensions */}
          <div className="space-y-3 border-t border-[var(--spotza-border-subtle)] pt-4">
            <h2 className="text-sm font-bold text-[var(--spotza-deep-forest)]">
              Lot Dimensions
            </h2>
            <div className="grid grid-cols-2 gap-3">
              <Input
                label="Lot width (m)"
                type="number"
                min={1}
                max={200}
                step={0.5}
                value={
                  Number.isNaN(config.lotWidthMeters)
                    ? ''
                    : String(config.lotWidthMeters)
                }
                onChange={(e) => updateLotField('lotWidthMeters', e.target.value)}
                className="min-h-[42px] font-mono tabular-nums"
              />
              <Input
                label="Lot length (m)"
                type="number"
                min={1}
                max={200}
                step={0.5}
                value={
                  Number.isNaN(config.lotLengthMeters)
                    ? ''
                    : String(config.lotLengthMeters)
                }
                onChange={(e) => updateLotField('lotLengthMeters', e.target.value)}
                className="min-h-[42px] font-mono tabular-nums"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Input
                label="Central aisle (m)"
                type="number"
                min={1}
                max={30}
                step={0.25}
                value={
                  Number.isNaN(config.aisleWidthMeters)
                    ? ''
                    : String(config.aisleWidthMeters)
                }
                onChange={(e) =>
                  updateLotField('aisleWidthMeters', e.target.value)
                }
                className="min-h-[42px] font-mono tabular-nums"
              />
              <Input
                label="Margin / side (m)"
                type="number"
                min={0}
                max={20}
                step={0.25}
                value={
                  Number.isNaN(config.perimeterMarginMeters)
                    ? ''
                    : String(config.perimeterMarginMeters)
                }
                onChange={(e) =>
                  updateLotField('perimeterMarginMeters', e.target.value)
                }
                className="min-h-[42px] font-mono tabular-nums"
              />
            </div>
          </div>

          {renderBankControls('A', 'North Bank (A)')}
          {renderBankControls('B', 'South Bank (B)')}
        </section>

        {/* Live 2D SVG Visualization & Summary Column */}
        <section aria-label="2D layout blueprint and summary" className="space-y-6">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                  2D Blueprint Preview
                </h2>
                <p className="text-xs text-[var(--spotza-text-secondary)]">
                  Click or focus any bay to inspect exact coordinates and area.
                </p>
              </div>
              <div className="flex items-center gap-1 rounded-lg bg-[var(--spotza-white)] p-1 border border-[var(--spotza-border-subtle)]">
                <button
                  type="button"
                  onClick={() => setShowDimensions((prev) => !prev)}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0',
                    showDimensions
                      ? 'bg-[var(--spotza-mint)] text-[var(--spotza-deep-forest)]'
                      : 'text-[var(--spotza-text-secondary)] hover:text-[var(--spotza-deep-forest)]'
                  )}
                >
                  <Ruler className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Dimensions</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowGrid((prev) => !prev)}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0',
                    showGrid
                      ? 'bg-[var(--spotza-mint)] text-[var(--spotza-deep-forest)]'
                      : 'text-[var(--spotza-text-secondary)] hover:text-[var(--spotza-deep-forest)]'
                  )}
                >
                  <Grid className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Grid</span>
                </button>
              </div>
            </div>

            <BayLayoutSvg
              ref={svgRef}
              layout={layout}
              selectedBayId={selectedBayId}
              onSelectBay={(bay) => setSelectedBayId(bay?.id ?? null)}
              showDimensions={showDimensions}
              showGrid={showGrid}
            />

            {/* Selected bay readout */}
            {selectedBay && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--spotza-border-subtle)] pt-3 text-xs text-[var(--spotza-text-secondary)]">
                <span className="tabular-nums">
                  Selected bay{' '}
                  <strong className="font-mono text-[var(--spotza-deep-forest)]">
                    {selectedBay.id}
                  </strong>{' '}
                  · {VEHICLE_CATEGORY_PRESETS[selectedBay.vehicleCategory].label}{' '}
                  · {selectedBay.widthMeters} m × {selectedBay.lengthMeters} m (
                  {selectedBay.areaSqm.toFixed(2)} m²) · Origin (
                  {selectedBay.xMeters.toFixed(2)} m,{' '}
                  {selectedBay.yMeters.toFixed(2)} m)
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedBayId(null)}
                  className="font-semibold text-[var(--spotza-secondary-green)] hover:underline whitespace-nowrap shrink-0"
                >
                  Clear selection
                </button>
              </div>
            )}
          </div>

          {/* Validation feedback */}
          {layout.issues.length > 0 && (
            <div className="space-y-2 border-t border-[var(--spotza-border-subtle)] pt-5">
              <h3 className="text-sm font-bold text-[var(--spotza-deep-forest)]">
                Geometric Validation
              </h3>
              <ul className="divide-y divide-[var(--spotza-border-subtle)]">
                {layout.issues.map((issue, idx) => {
                  const isError = issue.severity === 'error';
                  return (
                    <li
                      key={`${issue.code}-${issue.bank ?? 'all'}-${idx}`}
                      className="flex items-start gap-2.5 py-2.5 text-sm"
                    >
                      {isError ? (
                        <XCircle
                          className="mt-0.5 h-4 w-4 shrink-0 text-[#dc2626]"
                          aria-hidden="true"
                        />
                      ) : (
                        <AlertTriangle
                          className="mt-0.5 h-4 w-4 shrink-0 text-[#b45309]"
                          aria-hidden="true"
                        />
                      )}
                      <div>
                        <span
                          className={cn(
                            'mr-2 text-xs font-semibold',
                            isError ? 'text-[#b91c1c]' : 'text-[#92400e]'
                          )}
                        >
                          {isError ? 'Error' : 'Warning'}
                        </span>
                        <span className="text-[var(--spotza-text-primary)]">
                          {issue.message}
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {/* Area & category breakdown table */}
          <div className="space-y-3 border-t border-[var(--spotza-border-subtle)] pt-5">
            <h3 className="text-sm font-bold text-[var(--spotza-deep-forest)]">
              Layout Area &amp; Capacity Summary
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-[var(--spotza-border-subtle)] text-xs font-semibold text-[var(--spotza-text-secondary)]">
                    <th className="py-2 pr-4">Component</th>
                    <th className="py-2 px-4">Category</th>
                    <th className="py-2 px-4 text-right">Bays</th>
                    <th className="py-2 px-4 text-right">Leftover Width</th>
                    <th className="py-2 pl-4 text-right">Area (m²)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--spotza-border-subtle)] text-[var(--spotza-text-primary)]">
                  <tr>
                    <td className="py-2.5 pr-4 font-medium">North Bank (A)</td>
                    <td className="py-2.5 px-4 text-[var(--spotza-text-secondary)]">
                      {layout.bankA.enabled
                        ? VEHICLE_CATEGORY_PRESETS[layout.bankA.vehicleCategory]
                            .label
                        : 'Disabled'}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {layout.bankA.bayCount}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {layout.bankA.unusedWidthMeters.toFixed(2)} m
                    </td>
                    <td className="py-2.5 pl-4 text-right font-mono tabular-nums">
                      {layout.bankA.bankAreaSqm.toFixed(2)}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-4 font-medium">South Bank (B)</td>
                    <td className="py-2.5 px-4 text-[var(--spotza-text-secondary)]">
                      {layout.bankB.enabled
                        ? VEHICLE_CATEGORY_PRESETS[layout.bankB.vehicleCategory]
                            .label
                        : 'Disabled'}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {layout.bankB.bayCount}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {layout.bankB.unusedWidthMeters.toFixed(2)} m
                    </td>
                    <td className="py-2.5 pl-4 text-right font-mono tabular-nums">
                      {layout.bankB.bankAreaSqm.toFixed(2)}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-4 font-medium">
                      Central Driving Aisle
                    </td>
                    <td className="py-2.5 px-4 text-[var(--spotza-text-secondary)]">
                      Circulation
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      —
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      —
                    </td>
                    <td className="py-2.5 pl-4 text-right font-mono tabular-nums">
                      {layout.metrics.aisleAreaSqm.toFixed(2)}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-4 font-medium">
                      Perimeter &amp; Unallocated Area
                    </td>
                    <td className="py-2.5 px-4 text-[var(--spotza-text-secondary)]">
                      Setback / Unused
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      —
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      —
                    </td>
                    <td className="py-2.5 pl-4 text-right font-mono tabular-nums">
                      {layout.metrics.unusableAreaSqm.toFixed(2)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <p className="border-t border-[var(--spotza-border-subtle)] pt-4 text-xs text-[var(--spotza-text-secondary)]">
            Phase 1 planning preview runs locally in your browser and does not
            write to live Supabase `parking_spaces` records. Export JSON or SVG
            to archive a generated layout.
          </p>
        </section>
      </div>
    </Container>
  );
}
