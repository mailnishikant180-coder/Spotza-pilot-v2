import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  Crosshair,
  LocateFixed,
  Lock,
  MapPin,
  Minus,
  Navigation,
  Plus,
  ShieldAlert,
} from 'lucide-react';
import { useAuth } from '@/src/app/AuthContext';
import { Alert, Badge, Button } from '@/src/components';
import {
  DELHI_NCR_LOCALITY_PRESETS,
  NEHRU_PLACE_CENTER,
} from '@/src/data/ncrLocations';
import {
  calculateHaversineDistanceMeters,
  formatDistance,
  isValidCoordinates,
  normalizeCoordinates,
  resolveMapProviderStatus,
} from '@/src/services/locationService';
import type {
  Coordinates,
  MapProviderId,
  ParkingMapMarker,
} from '@/src/types/location';
import { cn } from '@/src/utils/cn';

export type SpotzaMapMode = 'discovery' | 'picker' | 'detail';

export interface SpotzaMapViewportProps {
  mode: SpotzaMapMode;
  center?: Coordinates;
  zoom?: number;
  selectedCoordinates?: Coordinates | null;
  driverCoordinates?: Coordinates | null;
  markers?: readonly ParkingMapMarker[];
  selectedMarkerId?: string | null;
  requestedProvider?: MapProviderId;
  heightClassName?: string;
  onCenterChange?: (coords: Coordinates) => void;
  onZoomChange?: (zoom: number) => void;
  onSelectCoordinates?: (coords: Coordinates) => void;
  onSelectMarker?: (marker: ParkingMapMarker) => void;
  onReturnToCurrentLocation?: () => void;
  pickerLabel?: string;
  className?: string;
}

const MIN_ZOOM = 10;
const MAX_ZOOM = 18;

/**
 * Local planar projection calibrated around `center` for the offline-safe
 * SPOTZA coordinate viewport when external paid map tiles are disabled.
 */
function latLngToViewportPercent(
  point: Coordinates,
  center: Coordinates,
  zoom: number
): { xPct: number; yPct: number; visible: boolean } {
  // Base span ~0.18 deg at zoom 12; halves per zoom increment.
  const latSpan = 0.18 / Math.pow(2, zoom - 12);
  const cosLat = Math.max(0.25, Math.cos((center.latitude * Math.PI) / 180));
  const lngSpan = (latSpan * 1.35) / cosLat;

  const dx = (point.longitude - center.longitude) / lngSpan;
  const dy = (center.latitude - point.latitude) / latSpan;

  const xPct = 50 + dx * 100;
  const yPct = 50 + dy * 100;

  return {
    xPct,
    yPct,
    visible: xPct >= -8 && xPct <= 108 && yPct >= -8 && yPct <= 108,
  };
}

function viewportOffsetToLatLng(
  dxNorm: number,
  dyNorm: number,
  center: Coordinates,
  zoom: number
): Coordinates {
  const latSpan = 0.18 / Math.pow(2, zoom - 12);
  const cosLat = Math.max(0.25, Math.cos((center.latitude * Math.PI) / 180));
  const lngSpan = (latSpan * 1.35) / cosLat;

  return normalizeCoordinates({
    latitude: center.latitude - dyNorm * latSpan,
    longitude: center.longitude + dxNorm * lngSpan,
  });
}

function getScaleLabel(zoom: number): string {
  const latSpan = 0.18 / Math.pow(2, zoom - 12);
  const approxSpanKm = latSpan * 111.32;
  const barKm = approxSpanKm * 0.22;
  if (barKm < 1) {
    return `~${Math.max(50, Math.round((barKm * 1000) / 50) * 50)} m`;
  }
  return `~${barKm.toFixed(1)} km`;
}

export function SpotzaMapViewport({
  mode,
  center: controlledCenter,
  zoom: controlledZoom,
  selectedCoordinates,
  driverCoordinates,
  markers = [],
  selectedMarkerId,
  requestedProvider,
  heightClassName = 'h-[360px] sm:h-[420px]',
  onCenterChange,
  onZoomChange,
  onSelectCoordinates,
  onSelectMarker,
  onReturnToCurrentLocation,
  pickerLabel = 'Selected Entrance Pin',
  className,
}: SpotzaMapViewportProps) {
  const { featureFlags, mapProviderSetting } = useAuth();
  const canvasRef = useRef<HTMLDivElement | null>(null);

  const [internalCenter, setInternalCenter] = useState<Coordinates>(
    isValidCoordinates(controlledCenter)
      ? normalizeCoordinates(controlledCenter)
      : isValidCoordinates(selectedCoordinates)
        ? normalizeCoordinates(selectedCoordinates)
        : NEHRU_PLACE_CENTER
  );
  const [internalZoom, setInternalZoom] = useState<number>(controlledZoom ?? 14);
  const [isPanning, setIsPanning] = useState(false);
  const [isDraggingPin, setIsDraggingPin] = useState(false);
  const dragStartRef = useRef<{
    clientX: number;
    clientY: number;
    startCenter: Coordinates;
    moved: boolean;
  } | null>(null);

  const controlledLat = isValidCoordinates(controlledCenter)
    ? controlledCenter.latitude
    : null;
  const controlledLng = isValidCoordinates(controlledCenter)
    ? controlledCenter.longitude
    : null;

  useEffect(() => {
    if (
      !onCenterChange &&
      controlledLat !== null &&
      controlledLng !== null
    ) {
      setInternalCenter(
        normalizeCoordinates({ latitude: controlledLat, longitude: controlledLng })
      );
    }
  }, [controlledLat, controlledLng, onCenterChange]);

  useEffect(() => {
    if (!onZoomChange && typeof controlledZoom === 'number') {
      setInternalZoom(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, controlledZoom)));
    }
  }, [controlledZoom, onZoomChange]);

  const center =
    onCenterChange && isValidCoordinates(controlledCenter)
      ? normalizeCoordinates(controlledCenter)
      : internalCenter;
  const zoom =
    onZoomChange && typeof controlledZoom === 'number'
      ? Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, controlledZoom))
      : internalZoom;

  const activeRequestedProvider =
    requestedProvider ?? mapProviderSetting.active_provider;

  const providerStatus = useMemo(
    () =>
      resolveMapProviderStatus({
        featureFlags,
        requestedProvider: activeRequestedProvider,
      }),
    [featureFlags, activeRequestedProvider]
  );

  const updateCenter = useCallback(
    (next: Coordinates) => {
      const normalized = normalizeCoordinates(next);
      setInternalCenter(normalized);
      onCenterChange?.(normalized);
    },
    [onCenterChange]
  );

  const updateZoom = useCallback(
    (nextZoom: number) => {
      const clamped = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, nextZoom));
      setInternalZoom(clamped);
      onZoomChange?.(clamped);
    },
    [onZoomChange]
  );

  const pointFromClientPosition = useCallback(
    (clientX: number, clientY: number): Coordinates | null => {
      const el = canvasRef.current;
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      const dxNorm = (clientX - rect.left) / rect.width - 0.5;
      const dyNorm = (clientY - rect.top) / rect.height - 0.5;
      return viewportOffsetToLatLng(dxNorm, dyNorm, center, zoom);
    },
    [center, zoom]
  );

  const handleCanvasPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest('[data-map-interactive="true"]')) {
      return;
    }
    setIsPanning(true);
    dragStartRef.current = {
      clientX: event.clientX,
      clientY: event.clientY,
      startCenter: center,
      moved: false,
    };
  };

  const handleCanvasPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const el = canvasRef.current;
    if (!el) return;

    if (isDraggingPin && mode === 'picker') {
      const nextCoords = pointFromClientPosition(event.clientX, event.clientY);
      if (nextCoords) {
        onSelectCoordinates?.(nextCoords);
      }
      return;
    }

    if (!isPanning || !dragStartRef.current) return;
    const dxPx = event.clientX - dragStartRef.current.clientX;
    const dyPx = event.clientY - dragStartRef.current.clientY;

    if (Math.abs(dxPx) > 4 || Math.abs(dyPx) > 4) {
      dragStartRef.current.moved = true;
    }

    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const dxNorm = -dxPx / rect.width;
    const dyNorm = -dyPx / rect.height;
    updateCenter(
      viewportOffsetToLatLng(
        dxNorm,
        dyNorm,
        dragStartRef.current.startCenter,
        zoom
      )
    );
  };

  const handleCanvasPointerUp = () => {
    setIsPanning(false);
    setIsDraggingPin(false);
  };

  const handleCanvasClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (mode !== 'picker') return;
    if (dragStartRef.current?.moved) {
      dragStartRef.current = null;
      return;
    }
    if ((event.target as HTMLElement).closest('[data-map-interactive="true"]')) {
      return;
    }
    const coords = pointFromClientPosition(event.clientX, event.clientY);
    if (coords) {
      onSelectCoordinates?.(coords);
    }
  };

  const handleReturnLocation = () => {
    if (onReturnToCurrentLocation) {
      onReturnToCurrentLocation();
    }
    if (isValidCoordinates(driverCoordinates)) {
      updateCenter(driverCoordinates);
      return;
    }
    if (isValidCoordinates(selectedCoordinates)) {
      updateCenter(selectedCoordinates);
      return;
    }
    updateCenter(NEHRU_PLACE_CENTER);
  };

  const driverProjection = isValidCoordinates(driverCoordinates)
    ? latLngToViewportPercent(driverCoordinates, center, zoom)
    : null;

  const selectedProjection = isValidCoordinates(selectedCoordinates)
    ? latLngToViewportPercent(selectedCoordinates, center, zoom)
    : null;

  const activeMarker =
    markers.find((item) => item.id === selectedMarkerId) ?? markers[0] ?? null;

  return (
    <div className={cn('space-y-3', className)}>
      {/* Honest Provider Status & Cost-Control Banner */}
      <Alert
        variant={providerStatus.isActive ? 'info' : 'warning'}
        title={
          providerStatus.isActive
            ? `${providerStatus.displayName} Configured`
            : 'Map Provider Disabled — Offline Spatial Coordinate Fallback Active'
        }
      >
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span>
            {providerStatus.isActive
              ? `${providerStatus.statusReason} Displaying interactive SPOTZA coordinate overlay until live street-tile SDK rendering is mounted.`
              : providerStatus.statusReason}
          </span>
          <Badge variant={providerStatus.isActive ? 'success' : 'default'} showIcon={false}>
            {providerStatus.isActive ? providerStatus.displayName : 'Zero Paid API Calls'}
          </Badge>
        </div>
      </Alert>

      {/* Interactive Spatial Map Viewport */}
      <div
        ref={canvasRef}
        role="region"
        aria-label={
          mode === 'picker'
            ? 'Interactive parking entrance pin selector map'
            : mode === 'detail'
              ? 'Parking location map'
              : 'Nearby parking discovery map'
        }
        onPointerDown={handleCanvasPointerDown}
        onPointerMove={handleCanvasPointerMove}
        onPointerUp={handleCanvasPointerUp}
        onPointerCancel={handleCanvasPointerUp}
        onPointerLeave={handleCanvasPointerUp}
        onClick={handleCanvasClick}
        className={cn(
          'relative w-full overflow-hidden rounded-2xl border border-[var(--spotza-emerald)]/30 bg-[#0D241E] text-[var(--spotza-white)] select-none touch-none shadow-sm',
          mode === 'picker'
            ? isDraggingPin
              ? 'cursor-grabbing'
              : 'cursor-crosshair'
            : isPanning
              ? 'cursor-grabbing'
              : 'cursor-grab',
          heightClassName
        )}
      >
        {/* Architectural Coordinate Grid Background */}
        <svg
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full opacity-30"
        >
          <defs>
            <pattern
              id="spotza-map-grid"
              width="48"
              height="48"
              patternUnits="userSpaceOnUse"
            >
              <path
                d="M 48 0 L 0 0 0 48"
                fill="none"
                stroke="#20C982"
                strokeOpacity="0.35"
                strokeWidth="1"
              />
            </pattern>
            <pattern
              id="spotza-map-subgrid"
              width="12"
              height="12"
              patternUnits="userSpaceOnUse"
            >
              <path
                d="M 12 0 L 0 0 0 12"
                fill="none"
                stroke="#DDF7EA"
                strokeOpacity="0.12"
                strokeWidth="0.75"
              />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#spotza-map-subgrid)" />
          <rect width="100%" height="100%" fill="url(#spotza-map-grid)" />
        </svg>

        {/* Delhi NCR Locality Reference Beacons */}
        {DELHI_NCR_LOCALITY_PRESETS.map((preset) => {
          const proj = latLngToViewportPercent(preset.coordinates, center, zoom);
          if (!proj.visible) return null;
          return (
            <button
              key={preset.id}
              type="button"
              data-map-interactive="true"
              onClick={() => {
                updateCenter(preset.coordinates);
                if (mode === 'picker') {
                  onSelectCoordinates?.(preset.coordinates);
                }
              }}
              style={{ left: `${proj.xPct}%`, top: `${proj.yPct}%` }}
              className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/15 bg-[#174737]/75 px-2 py-0.5 text-[10px] font-semibold text-[var(--spotza-mint)]/90 backdrop-blur-xs transition-colors hover:border-[var(--spotza-emerald)] hover:text-white"
              title={`Center map on ${preset.name}`}
            >
              {preset.locality}
            </button>
          );
        })}

        {/* Driver / Current Location Marker */}
        {driverProjection && driverProjection.visible && (
          <div
            style={{
              left: `${driverProjection.xPct}%`,
              top: `${driverProjection.yPct}%`,
            }}
            className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-1/2"
            title="Your current or selected reference location"
          >
            <span className="relative flex h-6 w-6 items-center justify-center">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[var(--spotza-emerald)] opacity-45" />
              <span className="relative inline-flex h-3.5 w-3.5 rounded-full border-2 border-white bg-[var(--spotza-emerald)] shadow" />
            </span>
          </div>
        )}

        {/* Parking Markers (Discovery / Detail) */}
        {markers.map((marker) => {
          if (!isValidCoordinates(marker.coordinates)) return null;
          const proj = latLngToViewportPercent(marker.coordinates, center, zoom);
          if (!proj.visible) return null;

          const isSelected = activeMarker?.id === marker.id;
          const straightLineMeters =
            marker.distanceMeters ??
            calculateHaversineDistanceMeters(driverCoordinates, marker.coordinates);

          return (
            <button
              key={marker.id}
              type="button"
              data-map-interactive="true"
              onClick={() => onSelectMarker?.(marker)}
              style={{ left: `${proj.xPct}%`, top: `${proj.yPct}%` }}
              className={cn(
                'absolute z-20 -translate-x-1/2 -translate-y-full rounded-xl border px-2.5 py-1 text-left shadow-md transition-transform',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--spotza-emerald)]',
                isSelected
                  ? 'scale-105 border-white bg-[var(--spotza-emerald)] text-[var(--spotza-deep-forest)]'
                  : 'border-[var(--spotza-emerald)]/60 bg-[var(--spotza-deep-forest)] text-white hover:scale-105'
              )}
              aria-label={`${marker.title} in ${marker.locality}`}
            >
              <div className="flex items-center gap-1.5 text-[11px] font-extrabold whitespace-nowrap">
                <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>
                  {typeof marker.hourlyRate === 'number'
                    ? `${marker.currency === 'INR' ? '₹' : '$'}${marker.hourlyRate}/hr`
                    : marker.locality}
                </span>
                {marker.isDemoData && (
                  <span className="rounded bg-black/20 px-1 text-[9px] font-bold uppercase">
                    Demo
                  </span>
                )}
              </div>
              {straightLineMeters !== null && (
                <p className="text-[9px] font-semibold opacity-85 tabular-nums">
                  {formatDistance(straightLineMeters)}
                </p>
              )}
            </button>
          );
        })}

        {/* Selected Pin (Picker Mode or Driver Point Selection) */}
        {selectedProjection && selectedProjection.visible && (
          <div
            data-map-interactive="true"
            onPointerDown={(event) => {
              if (mode !== 'picker') return;
              event.stopPropagation();
              setIsDraggingPin(true);
            }}
            style={{
              left: `${selectedProjection.xPct}%`,
              top: `${selectedProjection.yPct}%`,
            }}
            className={cn(
              'absolute z-30 -translate-x-1/2 -translate-y-full',
              mode === 'picker' && 'cursor-grab active:cursor-grabbing'
            )}
          >
            <div className="flex flex-col items-center">
              <span className="rounded-lg border border-white bg-[var(--spotza-emerald)] px-2 py-0.5 text-[10px] font-extrabold text-[var(--spotza-deep-forest)] shadow whitespace-nowrap">
                {pickerLabel}
              </span>
              <MapPin
                className="h-7 w-7 fill-[var(--spotza-emerald)] text-white drop-shadow-md"
                aria-hidden="true"
              />
            </div>
          </div>
        )}

        {/* Top-Left Region & Instruction Pill */}
        <div
          data-map-interactive="true"
          className="pointer-events-none absolute top-3 left-3 right-16 flex flex-wrap items-center gap-2"
        >
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-black/45 px-2.5 py-1 text-[11px] font-semibold text-[var(--spotza-mint)] backdrop-blur-xs">
            <Lock className="h-3 w-3 text-[var(--spotza-emerald)]" />
            {mode === 'picker'
              ? 'Click map or drag pin to place parking entrance'
              : 'Drag to pan · Tap a pin to inspect location'}
          </span>
        </div>

        {/* Top-Right Zoom & Recenter Controls */}
        <div
          data-map-interactive="true"
          className="absolute top-3 right-3 z-30 flex flex-col gap-1.5"
        >
          <Button
            type="button"
            variant="secondary"
            size="sm"
            aria-label="Zoom in"
            onClick={() => updateZoom(zoom + 1)}
            className="!h-9 !w-9 !min-h-0 !p-0"
          >
            <Plus className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            aria-label="Zoom out"
            onClick={() => updateZoom(zoom - 1)}
            className="!h-9 !w-9 !min-h-0 !p-0"
          >
            <Minus className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            aria-label="Return to current or selected location"
            title="Return to Current / Selected Location"
            onClick={handleReturnLocation}
            className="!h-9 !w-9 !min-h-0 !p-0"
          >
            <LocateFixed className="h-4 w-4 text-[var(--spotza-emerald)]" />
          </Button>
        </div>

        {/* Bottom Coordinates, Zoom Level & Scale Bar */}
        <div
          data-map-interactive="true"
          className="absolute right-3 bottom-3 left-3 z-30 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/15 bg-black/55 px-3 py-2 text-[11px] backdrop-blur-xs"
        >
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1 font-mono text-[var(--spotza-mint)] tabular-nums">
              <Crosshair className="h-3.5 w-3.5 text-[var(--spotza-emerald)]" />
              {center.latitude.toFixed(4)}, {center.longitude.toFixed(4)}
            </span>
            <span className="text-white/70">Zoom {zoom}x</span>
          </div>

          <div className="flex items-center gap-2">
            <span className="inline-block h-1.5 w-14 border-x border-b border-[var(--spotza-emerald)]" />
            <span className="font-semibold text-[var(--spotza-mint)] tabular-nums">
              {getScaleLabel(zoom)}
            </span>
          </div>
        </div>
      </div>

      {/* Selected Location & Straight-Line Distance Clarification */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--spotza-text-secondary)]">
        <span className="inline-flex items-center gap-1.5">
          <Navigation
            className="h-3.5 w-3.5 text-[var(--spotza-emerald)]"
            aria-hidden="true"
          />
          {isValidCoordinates(selectedCoordinates)
            ? `Selected coordinates: ${selectedCoordinates.latitude.toFixed(6)}, ${selectedCoordinates.longitude.toFixed(6)}`
            : isValidCoordinates(driverCoordinates)
              ? `Reference origin: ${driverCoordinates.latitude.toFixed(6)}, ${driverCoordinates.longitude.toFixed(6)}`
              : 'Centered on Nehru Place, Delhi (Pilot Hub)'}
        </span>
        <span className="inline-flex items-center gap-1 text-[11px]">
          <ShieldAlert className="h-3.5 w-3.5 text-[var(--spotza-secondary-green)]" />
          Distances shown are straight-line geographic estimates, not driving routes.
        </span>
      </div>
    </div>
  );
}
