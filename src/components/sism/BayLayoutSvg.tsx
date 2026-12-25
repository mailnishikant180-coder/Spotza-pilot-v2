import { forwardRef } from 'react';
import {
  VEHICLE_CATEGORY_ORDER,
  VEHICLE_CATEGORY_PRESETS,
  type BayLayoutResult,
  type GeneratedBay,
} from '@/src/services/sism/bayGenerator';

export interface BayLayoutSvgProps {
  layout: BayLayoutResult;
  selectedBayId: string | null;
  onSelectBay: (bay: GeneratedBay | null) => void;
  showDimensions: boolean;
  showGrid: boolean;
}

/**
 * Interactive 2D architectural SVG visualization for SISM Phase 1 layouts.
 * Renders lot perimeter, usable setbacks, two bay banks (North A / South B),
 * central driving aisle, directional arrows, and optional metric dimensions.
 */
export const BayLayoutSvg = forwardRef<SVGSVGElement, BayLayoutSvgProps>(
  function BayLayoutSvg(
    { layout, selectedBayId, onSelectBay, showDimensions, showGrid },
    ref
  ) {
    const lotW = Math.max(layout.input.lotWidthMeters, 4);
    const lotL = Math.max(layout.input.lotLengthMeters, 4);

    // Keep SVG typography legible across compact (10m) and wide (60m) lots.
    const padX = Math.max(lotW * 0.1, 2.2);
    const padY = Math.max(lotL * 0.12, 2.2);
    const viewW = lotW + padX * 2;
    const viewH = lotL + padY * 2;
    const unitScale = Math.max(viewW, viewH);

    const fontSm = Math.max(unitScale * 0.015, 0.28);
    const fontMd = Math.max(unitScale * 0.02, 0.36);
    const strokeThin = Math.max(unitScale * 0.0018, 0.03);
    const strokeBold = Math.max(unitScale * 0.0038, 0.06);

    const gridStep = lotW >= 35 || lotL >= 30 ? 5 : 2;
    const gridXLines: number[] = [];
    for (let x = gridStep; x < lotW; x += gridStep) gridXLines.push(x);
    const gridYLines: number[] = [];
    for (let y = gridStep; y < lotL; y += gridStep) gridYLines.push(y);

    const activeCategories = VEHICLE_CATEGORY_ORDER.filter(
      (cat) =>
        (layout.bankA.enabled && layout.bankA.vehicleCategory === cat) ||
        (layout.bankB.enabled && layout.bankB.vehicleCategory === cat)
    );

    const handleBayKeyDown = (
      e: React.KeyboardEvent<SVGGElement>,
      bay: GeneratedBay
    ) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onSelectBay(selectedBayId === bay.id ? null : bay);
      }
    };

    const aisle = layout.aisle;

    return (
      <div className="w-full space-y-3">
        <div
          className="relative w-full overflow-hidden rounded-xl border border-[var(--spotza-border-subtle)] bg-[#f4f7f5]"
          style={{ aspectRatio: '16 / 10' }}
        >
          <svg
            ref={ref}
            xmlns="http://www.w3.org/2000/svg"
            viewBox={`${-padX} ${-padY} ${viewW} ${viewH}`}
            className="h-full w-full select-none"
            role="img"
            aria-label={`2D parking layout plan for ${layout.input.lotWidthMeters} by ${layout.input.lotLengthMeters} meter lot with ${layout.metrics.totalBayCount} generated bays`}
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                onSelectBay(null);
              }
            }}
          >
            {/* Outer blueprint canvas */}
            <rect
              x={-padX}
              y={-padY}
              width={viewW}
              height={viewH}
              fill="#f4f7f5"
            />

            {/* Lot surface */}
            <rect
              x={0}
              y={0}
              width={lotW}
              height={lotL}
              fill="#ffffff"
              stroke="#102d25"
              strokeWidth={strokeBold}
              onClick={() => onSelectBay(null)}
            />

            {/* Optional metric grid */}
            {showGrid && (
              <g opacity={0.45} pointerEvents="none">
                {gridXLines.map((x) => (
                  <line
                    key={`gx-${x}`}
                    x1={x}
                    y1={0}
                    x2={x}
                    y2={lotL}
                    stroke="#cbd5ce"
                    strokeWidth={strokeThin}
                  />
                ))}
                {gridYLines.map((y) => (
                  <line
                    key={`gy-${y}`}
                    x1={0}
                    y1={y}
                    x2={lotW}
                    y2={y}
                    stroke="#cbd5ce"
                    strokeWidth={strokeThin}
                  />
                ))}
              </g>
            )}

            {/* Usable interior boundary after perimeter margin */}
            {layout.usableBounds.widthMeters > 0 &&
              layout.usableBounds.lengthMeters > 0 && (
                <rect
                  x={layout.usableBounds.xMeters}
                  y={layout.usableBounds.yMeters}
                  width={layout.usableBounds.widthMeters}
                  height={layout.usableBounds.lengthMeters}
                  fill="none"
                  stroke="#728078"
                  strokeWidth={strokeThin}
                  strokeDasharray={`${strokeBold * 3} ${strokeBold * 2}`}
                  pointerEvents="none"
                />
              )}

            {/* Central driving aisle */}
            {aisle && (
              <g pointerEvents="none">
                <rect
                  x={aisle.xMeters}
                  y={aisle.yMeters}
                  width={aisle.widthMeters}
                  height={aisle.lengthMeters}
                  fill="#eef1ef"
                  stroke="#c3cec7"
                  strokeWidth={strokeThin}
                />
                {/* Dashed centerline */}
                <line
                  x1={aisle.xMeters}
                  y1={aisle.yMeters + aisle.lengthMeters / 2}
                  x2={aisle.xMeters + aisle.widthMeters}
                  y2={aisle.yMeters + aisle.lengthMeters / 2}
                  stroke="#94a39a"
                  strokeWidth={strokeThin * 1.4}
                  strokeDasharray={`${Math.max(aisle.widthMeters * 0.04, 0.5)} ${Math.max(aisle.widthMeters * 0.03, 0.35)}`}
                />
                {/* Aisle label */}
                <text
                  x={aisle.xMeters + aisle.widthMeters / 2}
                  y={aisle.yMeters + aisle.lengthMeters / 2}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fill="#4d5c54"
                  fontSize={Math.min(fontMd * 0.92, aisle.lengthMeters * 0.32)}
                  fontWeight={600}
                  fontFamily="Manrope, system-ui, sans-serif"
                >
                  Central Driving Aisle · {aisle.lengthMeters.toFixed(1)} m
                </text>
                {/* Entry / Exit markers */}
                <text
                  x={aisle.xMeters + Math.max(fontSm * 1.8, 0.7)}
                  y={aisle.yMeters + aisle.lengthMeters / 2}
                  textAnchor="start"
                  dominantBaseline="central"
                  fill="#174737"
                  fontSize={Math.min(fontSm * 0.95, aisle.lengthMeters * 0.28)}
                  fontWeight={700}
                  fontFamily="Manrope, system-ui, sans-serif"
                >
                  → IN
                </text>
                <text
                  x={aisle.xMeters + aisle.widthMeters - Math.max(fontSm * 1.8, 0.7)}
                  y={aisle.yMeters + aisle.lengthMeters / 2}
                  textAnchor="end"
                  dominantBaseline="central"
                  fill="#174737"
                  fontSize={Math.min(fontSm * 0.95, aisle.lengthMeters * 0.28)}
                  fontWeight={700}
                  fontFamily="Manrope, system-ui, sans-serif"
                >
                  OUT →
                </text>
              </g>
            )}

            {/* Parking bays (Bank A North & Bank B South) */}
            {layout.bays.map((bay) => {
              const preset = VEHICLE_CATEGORY_PRESETS[bay.vehicleCategory];
              const isSelected = selectedBayId === bay.id;
              const centerX = bay.xMeters + bay.widthMeters / 2;
              const centerY = bay.yMeters + bay.lengthMeters / 2;
              const showDetailedLabel = bay.widthMeters >= 1.6;
              const bayFontSize = Math.min(
                fontSm * 0.9,
                bay.widthMeters * 0.34,
                bay.lengthMeters * 0.2
              );

              return (
                <g
                  key={bay.id}
                  role="button"
                  tabIndex={0}
                  aria-label={`Bay ${bay.id}, ${preset.label}, ${bay.widthMeters} by ${bay.lengthMeters} meters`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectBay(isSelected ? null : bay);
                  }}
                  onKeyDown={(e) => handleBayKeyDown(e, bay)}
                  className="cursor-pointer focus:outline-none"
                >
                  <rect
                    x={bay.xMeters}
                    y={bay.yMeters}
                    width={bay.widthMeters}
                    height={bay.lengthMeters}
                    fill={isSelected ? '#20c982' : preset.fillHex}
                    fillOpacity={isSelected ? 0.28 : 1}
                    stroke={isSelected ? '#102d25' : preset.strokeHex}
                    strokeWidth={isSelected ? strokeBold * 1.15 : strokeThin * 1.25}
                  />
                  {/* Subtle aisle-side entry stripe */}
                  <line
                    x1={bay.xMeters + bay.widthMeters * 0.16}
                    y1={
                      bay.bank === 'A'
                        ? bay.yMeters + bay.lengthMeters - strokeThin * 1.8
                        : bay.yMeters + strokeThin * 1.8
                    }
                    x2={bay.xMeters + bay.widthMeters * 0.84}
                    y2={
                      bay.bank === 'A'
                        ? bay.yMeters + bay.lengthMeters - strokeThin * 1.8
                        : bay.yMeters + strokeThin * 1.8
                    }
                    stroke={isSelected ? '#102d25' : preset.strokeHex}
                    strokeWidth={strokeThin * 1.1}
                    strokeOpacity={0.35}
                    pointerEvents="none"
                  />
                  {showDetailedLabel ? (
                    <>
                      <text
                        x={centerX}
                        y={centerY - bayFontSize * 0.55}
                        textAnchor="middle"
                        dominantBaseline="central"
                        fill="#102d25"
                        fontSize={bayFontSize}
                        fontWeight={700}
                        fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                        pointerEvents="none"
                      >
                        {bay.id}
                      </text>
                      <text
                        x={centerX}
                        y={centerY + bayFontSize * 0.8}
                        textAnchor="middle"
                        dominantBaseline="central"
                        fill={isSelected ? '#102d25' : '#4d5c54'}
                        fontSize={bayFontSize * 0.78}
                        fontWeight={600}
                        fontFamily="Manrope, system-ui, sans-serif"
                        pointerEvents="none"
                      >
                        {preset.shortCode}
                      </text>
                    </>
                  ) : (
                    <text
                      x={centerX}
                      y={centerY}
                      textAnchor="middle"
                      dominantBaseline="central"
                      fill="#102d25"
                      fontSize={Math.max(bayFontSize * 0.95, 0.2)}
                      fontWeight={700}
                      fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                      transform={`rotate(-90 ${centerX} ${centerY})`}
                      pointerEvents="none"
                    >
                      {bay.id}
                    </text>
                  )}
                </g>
              );
            })}

            {/* Invalid / zero-bay visual explanation inside the lot boundary */}
            {layout.bays.length === 0 && (
              <g pointerEvents="none">
                <rect
                  x={lotW * 0.1}
                  y={lotL * 0.3}
                  width={lotW * 0.8}
                  height={lotL * 0.4}
                  rx={fontSm * 0.8}
                  fill="#fef2f2"
                  stroke="#dc2626"
                  strokeWidth={strokeThin * 1.4}
                />
                <text
                  x={lotW / 2}
                  y={lotL / 2 - fontSm * 0.6}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fill="#991b1b"
                  fontSize={fontMd * 0.95}
                  fontWeight={700}
                  fontFamily="Manrope, system-ui, sans-serif"
                >
                  Cannot fit parking bays
                </text>
                <text
                  x={lotW / 2}
                  y={lotL / 2 + fontMd * 0.85}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fill="#7f1d1d"
                  fontSize={fontSm * 0.88}
                  fontFamily="Manrope, system-ui, sans-serif"
                >
                  Increase lot dimensions or reduce aisle/margin clearance.
                </text>
              </g>
            )}

            {/* Architectural dimension lines */}
            {showDimensions && (
              <g pointerEvents="none">
                {/* Top: Total Lot Width */}
                <line
                  x1={0}
                  y1={-padY * 0.48}
                  x2={lotW}
                  y2={-padY * 0.48}
                  stroke="#102d25"
                  strokeWidth={strokeThin * 1.2}
                />
                <line
                  x1={0}
                  y1={-padY * 0.62}
                  x2={0}
                  y2={-padY * 0.34}
                  stroke="#102d25"
                  strokeWidth={strokeThin * 1.2}
                />
                <line
                  x1={lotW}
                  y1={-padY * 0.62}
                  x2={lotW}
                  y2={-padY * 0.34}
                  stroke="#102d25"
                  strokeWidth={strokeThin * 1.2}
                />
                <text
                  x={lotW / 2}
                  y={-padY * 0.66}
                  textAnchor="middle"
                  fill="#102d25"
                  fontSize={fontMd * 0.92}
                  fontWeight={700}
                  fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                >
                  {layout.input.lotWidthMeters.toFixed(1)} m (Lot Width)
                </text>

                {/* Left: Total Lot Length */}
                <line
                  x1={-padX * 0.48}
                  y1={0}
                  x2={-padX * 0.48}
                  y2={lotL}
                  stroke="#102d25"
                  strokeWidth={strokeThin * 1.2}
                />
                <line
                  x1={-padX * 0.62}
                  y1={0}
                  x2={-padX * 0.34}
                  y2={0}
                  stroke="#102d25"
                  strokeWidth={strokeThin * 1.2}
                />
                <line
                  x1={-padX * 0.62}
                  y1={lotL}
                  x2={-padX * 0.34}
                  y2={lotL}
                  stroke="#102d25"
                  strokeWidth={strokeThin * 1.2}
                />
                <text
                  x={-padX * 0.66}
                  y={lotL / 2}
                  textAnchor="middle"
                  fill="#102d25"
                  fontSize={fontMd * 0.92}
                  fontWeight={700}
                  fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                  transform={`rotate(-90 ${-padX * 0.66} ${lotL / 2})`}
                >
                  {layout.input.lotLengthMeters.toFixed(1)} m (Lot Length)
                </text>

                {/* Bottom: Bank count readout */}
                <text
                  x={lotW / 2}
                  y={lotL + padY * 0.56}
                  textAnchor="middle"
                  fill="#4d5c54"
                  fontSize={fontSm * 0.95}
                  fontWeight={600}
                  fontFamily="Manrope, system-ui, sans-serif"
                >
                  North Bank A: {layout.bankA.bayCount} bays · Central Aisle:{' '}
                  {layout.input.aisleWidthMeters.toFixed(1)} m · South Bank B:{' '}
                  {layout.bankB.bayCount} bays · Margin:{' '}
                  {layout.input.perimeterMarginMeters.toFixed(2)} m
                </text>
              </g>
            )}
          </svg>
        </div>

        {/* Clean unboxed legend line */}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[var(--spotza-text-secondary)]">
          {activeCategories.map((cat) => {
            const preset = VEHICLE_CATEGORY_PRESETS[cat];
            return (
              <span key={cat} className="inline-flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="inline-block h-3 w-3 rounded-[2px] border"
                  style={{
                    backgroundColor: preset.fillHex,
                    borderColor: preset.strokeHex,
                  }}
                />
                <span className="font-medium text-[var(--spotza-text-primary)]">
                  {preset.label}
                </span>
                <span className="font-mono tabular-nums">
                  ({preset.shortCode})
                </span>
              </span>
            );
          })}
          <span className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="inline-block h-3 w-3 rounded-[2px] border border-[#c3cec7] bg-[#eef1ef]"
            />
            <span>Driving Aisle</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="inline-block h-3 w-3 rounded-[2px] border border-dashed border-[#728078] bg-white"
            />
            <span>Usable Boundary</span>
          </span>
        </div>
      </div>
    );
  }
);
