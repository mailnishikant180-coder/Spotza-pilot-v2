import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Compass,
  LocateFixed,
  Lock,
  MapPin,
} from 'lucide-react';
import { useAuth } from '@/src/app/AuthContext';
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  Input,
  Select,
  type SelectOption,
} from '@/src/components';
import {
  DELHI_NCR_LOCALITY_PRESETS,
  NEHRU_PLACE_CENTER,
} from '@/src/data/ncrLocations';
import { useCurrentLocation } from '@/src/hooks/useCurrentLocation';
import { useMapLocation } from '@/src/hooks/useMapLocation';
import { isValidCoordinates } from '@/src/services/locationService';
import type {
  Address,
  Coordinates,
  ParkingLocationSource,
} from '@/src/types/location';
import { SpotzaMapViewport } from './SpotzaMapViewport';

export interface ConfirmedOwnerLocationValue {
  address: Address;
  coordinates: Coordinates | null;
  accuracyMeters: number | null;
  locationSource: ParkingLocationSource;
  locationConfirmed: boolean;
}

export interface OwnerLocationEditorProps {
  initialValue?: Partial<ConfirmedOwnerLocationValue>;
  onChange: (value: ConfirmedOwnerLocationValue) => void;
  title?: string;
  hidePrivateStreetNote?: boolean;
}

const CITY_OPTIONS: readonly SelectOption[] = [
  { value: 'Delhi', label: 'Delhi' },
  { value: 'Gurugram', label: 'Gurugram' },
  { value: 'Noida', label: 'Noida' },
  { value: 'Faridabad', label: 'Faridabad' },
  { value: 'Ghaziabad', label: 'Ghaziabad' },
  { value: 'Other', label: 'Other City' },
];

export function OwnerLocationEditor({
  initialValue,
  onChange,
  title = 'Parking Location & Entrance Confirmation',
}: OwnerLocationEditorProps) {
  const { featureFlags } = useAuth();
  const gps = useCurrentLocation({ featureFlags, allowSessionCache: false });

  const mapState = useMapLocation({
    center: initialValue?.coordinates ?? NEHRU_PLACE_CENTER,
    selectedCoordinates: initialValue?.coordinates ?? null,
    address: initialValue?.address,
    locationSource: initialValue?.locationSource ?? 'manual',
    isConfirmed: initialValue?.locationConfirmed ?? false,
  });

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const [isCustomCity, setIsCustomCity] = useState<boolean>(() => {
    const initialCity = initialValue?.address?.city ?? '';
    return (
      initialCity.length > 0 &&
      !CITY_OPTIONS.some((opt) => opt.value !== 'Other' && opt.value === initialCity)
    );
  });
  const [latInput, setLatInput] = useState(
    initialValue?.coordinates
      ? String(initialValue.coordinates.latitude)
      : ''
  );
  const [lngInput, setLngInput] = useState(
    initialValue?.coordinates
      ? String(initialValue.coordinates.longitude)
      : ''
  );
  const [coordError, setCoordError] = useState<string | null>(null);
  const [accuracyMeters, setAccuracyMeters] = useState<number | null>(
    initialValue?.accuracyMeters ?? null
  );

  useEffect(() => {
    onChange({
      address: mapState.address,
      coordinates: mapState.selectedCoordinates,
      accuracyMeters,
      locationSource: mapState.locationSource,
      locationConfirmed: mapState.isConfirmed,
    });
  }, [
    accuracyMeters,
    mapState.address,
    mapState.isConfirmed,
    mapState.locationSource,
    mapState.selectedCoordinates,
    onChange,
  ]);

  const handleApplyPreset = (presetId: string) => {
    const preset = DELHI_NCR_LOCALITY_PRESETS.find((item) => item.id === presetId);
    if (!preset) return;
    setIsCustomCity(false);
    mapState.updateAddress({
      country: preset.country,
      state: preset.state,
      city: preset.city,
      locality: preset.locality,
      pincode: preset.pincode,
      landmark: preset.landmark,
    });
    mapState.selectPin(preset.coordinates, 'map_pin');
    setLatInput(preset.coordinates.latitude.toFixed(6));
    setLngInput(preset.coordinates.longitude.toFixed(6));
    setAccuracyMeters(null);
    setCoordError(null);
  };

  const handleCaptureCurrentGps = async () => {
    const captured = await gps.requestCurrentLocation();
    if (!captured || !mountedRef.current) return;
    const coords = {
      latitude: captured.latitude,
      longitude: captured.longitude,
    };
    mapState.selectPin(coords, 'gps');
    setLatInput(coords.latitude.toFixed(6));
    setLngInput(coords.longitude.toFixed(6));
    setAccuracyMeters(captured.accuracyMeters);
    setCoordError(null);
  };

  const handleMapSelect = (coords: Coordinates) => {
    mapState.selectPin(coords, 'map_pin');
    setLatInput(coords.latitude.toFixed(6));
    setLngInput(coords.longitude.toFixed(6));
    setCoordError(null);
  };

  const handleCoordinateInputApply = (nextLat: string, nextLng: string) => {
    setLatInput(nextLat);
    setLngInput(nextLng);

    if (!nextLat.trim() && !nextLng.trim()) {
      setCoordError(null);
      return;
    }

    const latNum = Number(nextLat);
    const lngNum = Number(nextLng);
    if (
      !nextLat.trim() ||
      !nextLng.trim() ||
      !isValidCoordinates({ latitude: latNum, longitude: lngNum })
    ) {
      setCoordError(
        'Enter valid coordinates: latitude (-90 to 90) and longitude (-180 to 180).'
      );
      return;
    }

    setCoordError(null);
    mapState.selectPin({ latitude: latNum, longitude: lngNum }, 'manual');
  };

  const hasRequiredAddress =
    mapState.address.locality.trim().length > 0 &&
    mapState.address.city.trim().length > 0 &&
    mapState.address.state.trim().length > 0 &&
    mapState.address.country.trim().length > 0 &&
    (mapState.address.streetAddress ?? '').trim().length > 0 &&
    (mapState.address.pincode ?? '').trim().length > 0;

  const canConfirm =
    hasRequiredAddress &&
    !coordError &&
    (mapState.selectedCoordinates !== null || (!latInput.trim() && !lngInput.trim()));

  return (
    <div className="space-y-4 rounded-2xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-warm-white)]/60 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MapPin className="h-4 w-4 text-[var(--spotza-emerald)]" />
          <h3 className="text-sm font-bold text-[var(--spotza-deep-forest)]">
            {title}
          </h3>
        </div>
        <Badge
          variant={mapState.isConfirmed ? 'success' : 'warning'}
          showIcon={false}
        >
          {mapState.isConfirmed
            ? 'Entrance Confirmed'
            : 'Confirmation Required'}
        </Badge>
      </div>

      {/* Quick NCR Hub Selection + One-Time GPS Button */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-white)] p-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 inline-flex items-center gap-1 text-[11px] font-bold text-[var(--spotza-deep-forest)]">
            <Compass className="h-3.5 w-3.5 text-[var(--spotza-emerald)]" />
            Delhi NCR Presets:
          </span>
          {DELHI_NCR_LOCALITY_PRESETS.slice(0, 5).map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => handleApplyPreset(preset.id)}
              className="rounded-lg border border-[var(--spotza-border-subtle)] bg-[var(--spotza-warm-white)] px-2.5 py-1 text-[11px] font-semibold text-[var(--spotza-deep-forest)] transition-colors hover:border-[var(--spotza-emerald)]"
            >
              {preset.locality}
            </button>
          ))}
        </div>

        <Button
          type="button"
          variant="secondary"
          size="sm"
          isLoading={gps.status === 'requesting'}
          loadingText="Locating..."
          leftIcon={<LocateFixed className="h-3.5 w-3.5 text-[var(--spotza-emerald)]" />}
          onClick={() => void handleCaptureCurrentGps()}
        >
          Use My Current Location
        </Button>
      </div>

      {gps.errorMessage && (
        <Alert variant="warning" title="GPS Capture Unavailable — Manual Entry Active">
          {gps.errorMessage}
        </Alert>
      )}

      {gps.capturedLocation && (
        <div className="rounded-xl border border-[var(--spotza-emerald)]/30 bg-[var(--spotza-mint)]/45 px-3 py-2 text-xs text-[var(--spotza-deep-forest)]">
          Captured device GPS ({gps.capturedLocation.latitude.toFixed(6)},{' '}
          {gps.capturedLocation.longitude.toFixed(6)}) · Accuracy ±
          {gps.capturedLocation.accuracyMeters} m. Drag the entrance pin below
          to adjust if needed.
        </div>
      )}

      {/* Structured Address Fields */}
      <div className="grid gap-3 sm:grid-cols-2">
        <Input
          label="Locality / Sector *"
          placeholder="e.g. Nehru Place"
          value={mapState.address.locality}
          onChange={(e) => mapState.updateAddress({ locality: e.target.value })}
          required
        />
        <Input
          label="Landmark"
          placeholder="e.g. Opposite Nehru Place Metro Gate 1"
          value={mapState.address.landmark ?? ''}
          onChange={(e) => mapState.updateAddress({ landmark: e.target.value })}
        />
        <Select
          label="City *"
          options={CITY_OPTIONS}
          value={
            !isCustomCity &&
            CITY_OPTIONS.some(
              (opt) => opt.value !== 'Other' && opt.value === mapState.address.city
            )
              ? mapState.address.city
              : 'Other'
          }
          onChange={(e) => {
            const val = e.target.value;
            if (val === 'Other') {
              setIsCustomCity(true);
              mapState.updateAddress({
                city: CITY_OPTIONS.some(
                  (opt) =>
                    opt.value !== 'Other' && opt.value === mapState.address.city
                )
                  ? ''
                  : mapState.address.city,
              });
              return;
            }
            setIsCustomCity(false);
            const autoState =
              val === 'Delhi'
                ? 'Delhi'
                : val === 'Gurugram' || val === 'Faridabad'
                  ? 'Haryana'
                  : val === 'Noida' || val === 'Ghaziabad'
                    ? 'Uttar Pradesh'
                    : mapState.address.state;
            mapState.updateAddress({
              city: val,
              state: autoState,
            });
          }}
        />
        {(isCustomCity ||
          !CITY_OPTIONS.some(
            (opt) => opt.value !== 'Other' && opt.value === mapState.address.city
          )) && (
          <Input
            label="Specify City *"
            placeholder="e.g. Bengaluru"
            value={mapState.address.city}
            onChange={(e) => mapState.updateAddress({ city: e.target.value })}
            required
          />
        )}
        <Input
          label="PIN Code *"
          placeholder="e.g. 110019"
          value={mapState.address.pincode ?? ''}
          onChange={(e) => mapState.updateAddress({ pincode: e.target.value })}
          required
        />
        <Input
          label="State *"
          placeholder="e.g. Delhi"
          value={mapState.address.state}
          onChange={(e) => mapState.updateAddress({ state: e.target.value })}
          required
        />
        <Input
          label="Country *"
          placeholder="India"
          value={mapState.address.country}
          onChange={(e) => mapState.updateAddress({ country: e.target.value })}
          required
        />
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Input
          label="Street / Plot Address * (Private)"
          placeholder="e.g. Block E Plot 14, Service Road"
          value={mapState.address.streetAddress ?? ''}
          onChange={(e) =>
            mapState.updateAddress({ streetAddress: e.target.value })
          }
          helperText="Stored securely. Hidden from public driver search results."
          required
        />
        <Input
          label="Parking Entrance Instructions"
          placeholder="e.g. Basement ramp beside gate 2"
          value={mapState.address.entranceDescription ?? ''}
          onChange={(e) =>
            mapState.updateAddress({ entranceDescription: e.target.value })
          }
          helperText="Shown to help drivers locate the entry gate."
        />
      </div>

      {/* Interactive Pin Picker Map */}
      <SpotzaMapViewport
        mode="picker"
        center={mapState.center}
        zoom={mapState.zoom}
        selectedCoordinates={mapState.selectedCoordinates}
        driverCoordinates={gps.coordinates}
        onCenterChange={mapState.setCenter}
        onZoomChange={mapState.setZoom}
        onSelectCoordinates={handleMapSelect}
        onReturnToCurrentLocation={() => {
          if (gps.coordinates) {
            mapState.recenter(gps.coordinates);
          } else {
            mapState.recenter();
          }
        }}
        pickerLabel="Parking Entrance Pin"
        heightClassName="h-[270px] sm:h-[310px]"
      />

      {/* Manual Coordinate Correction Inputs */}
      <div className="grid gap-3 sm:grid-cols-2">
        <Input
          label="Entrance Latitude (Optional / Pin)"
          placeholder="e.g. 28.549400"
          value={latInput}
          onChange={(e) => handleCoordinateInputApply(e.target.value, lngInput)}
          error={coordError ?? undefined}
        />
        <Input
          label="Entrance Longitude (Optional / Pin)"
          placeholder="e.g. 77.251900"
          value={lngInput}
          onChange={(e) => handleCoordinateInputApply(latInput, e.target.value)}
          helperText={`Source: ${mapState.locationSource}`}
        />
      </div>

      {/* Privacy Notice + Explicit Confirmation Checkbox */}
      <div className="rounded-xl border border-[var(--spotza-emerald)]/30 bg-[var(--spotza-white)] p-3.5 space-y-2.5">
        <div className="flex items-start gap-2 text-xs text-[var(--spotza-text-secondary)]">
          <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--spotza-emerald)]" />
          <span>
            Public discovery shows only <strong>{mapState.address.locality || 'Locality'}</strong>,{' '}
            <strong>{mapState.address.city || 'City'}</strong>, landmark, and entrance notes.
            Exact residential street numbers remain private.
          </span>
        </div>

        <Checkbox
          checked={mapState.isConfirmed}
          disabled={!canConfirm}
          onChange={(e) => mapState.setConfirmed(e.target.checked)}
          label={
            <span className="inline-flex items-center gap-1.5 font-bold text-[var(--spotza-deep-forest)]">
              <CheckCircle2 className="h-4 w-4 text-[var(--spotza-emerald)]" />
              Confirm parking entrance location &amp; address details before saving
            </span>
          }
          description={
            canConfirm
              ? mapState.selectedCoordinates
                ? `Pin ready at (${mapState.selectedCoordinates.latitude.toFixed(5)}, ${mapState.selectedCoordinates.longitude.toFixed(5)}).`
                : 'Address complete (saving without map coordinates).'
              : 'Complete required Locality, Landmark/Street Address, City, PIN Code, State, and Country first.'
          }
        />
      </div>
    </div>
  );
}
