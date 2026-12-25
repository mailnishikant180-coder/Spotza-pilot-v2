import { useEffect, useState } from 'react';
import {
  Check,
  LocateFixed,
  Map as MapIcon,
  Navigation,
  RefreshCw,
  ShieldAlert,
  X,
} from 'lucide-react';
import {
  Alert,
  Badge,
  Button,
  Card,
  Input,
  Modal,
  SpotzaMapViewport,
} from '@/src/components';
import { NEHRU_PLACE_CENTER } from '@/src/data/ncrLocations';
import type { UseDriverLocationResult } from '@/src/hooks/useDriverLocation';
import {
  INACCURATE_THRESHOLD_METERS,
  isValidCoordinates,
} from '@/src/services/locationService';
import type { Coordinates } from '@/src/types/location';

export interface DriverLocationControlProps {
  driverLocation: UseDriverLocationResult;
  selectedOrigin?: Coordinates | null;
  selectedOriginLabel?: string;
  onConfirmForNearby?: (confirmedLabel: string, coords?: Coordinates | null) => void;
  onSelectMapPoint?: (coords: Coordinates, label?: string) => void;
  onManualOverrideFocus?: () => void;
  compact?: boolean;
}

function formatCapturedTimestamp(timestamp: number): string {
  try {
    return new Date(timestamp).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return 'Just now';
  }
}

export function DriverLocationControl({
  driverLocation,
  selectedOrigin,
  selectedOriginLabel,
  onConfirmForNearby,
  onSelectMapPoint,
  onManualOverrideFocus,
  compact = false,
}: DriverLocationControlProps) {
  const {
    status,
    permissionState,
    capturedLocation,
    accuracyQuality,
    resolvedAddress,
    isGeocoding,
    isGeocodingAllowed,
    geocodingGateReason,
    isLocationConfirmed,
    confirmedLabel,
    errorMessage,
    requestCurrentLocation,
    confirmLocation,
    setManualCoordinates,
    clearLocation,
  } = driverLocation;

  const [editableLabel, setEditableLabel] = useState(confirmedLabel);
  const [latEdit, setLatEdit] = useState('');
  const [lngEdit, setLngEdit] = useState('');
  const [coordError, setCoordError] = useState<string | null>(null);
  const [isMapPickerOpen, setIsMapPickerOpen] = useState(false);
  const [pendingMapPin, setPendingMapPin] = useState<Coordinates>(
    selectedOrigin ?? NEHRU_PLACE_CENTER
  );

  useEffect(() => {
    if (resolvedAddress) {
      setEditableLabel(resolvedAddress);
    } else if (confirmedLabel) {
      setEditableLabel(confirmedLabel);
    } else {
      setEditableLabel('');
    }
  }, [resolvedAddress, confirmedLabel]);

  useEffect(() => {
    if (capturedLocation) {
      setLatEdit(capturedLocation.latitude.toFixed(6));
      setLngEdit(capturedLocation.longitude.toFixed(6));
      setPendingMapPin({
        latitude: capturedLocation.latitude,
        longitude: capturedLocation.longitude,
      });
    } else if (selectedOrigin) {
      setLatEdit(selectedOrigin.latitude.toFixed(6));
      setLngEdit(selectedOrigin.longitude.toFixed(6));
      setPendingMapPin(selectedOrigin);
    } else {
      setLatEdit('');
      setLngEdit('');
    }
  }, [capturedLocation, selectedOrigin]);

  const handleRequestLocation = async () => {
    await requestCurrentLocation();
  };

  const handleConfirm = () => {
    let activeCoords: Coordinates | null = capturedLocation
      ? {
          latitude: capturedLocation.latitude,
          longitude: capturedLocation.longitude,
        }
      : selectedOrigin ?? null;

    if (latEdit.trim() && lngEdit.trim()) {
      const parsedLat = Number(latEdit);
      const parsedLng = Number(lngEdit);
      if (!isValidCoordinates({ latitude: parsedLat, longitude: parsedLng })) {
        setCoordError(
          'Enter valid coordinates: latitude (-90 to 90) and longitude (-180 to 180).'
        );
        return;
      }
      setCoordError(null);
      activeCoords = { latitude: parsedLat, longitude: parsedLng };
      if (
        !capturedLocation ||
        Math.abs(parsedLat - capturedLocation.latitude) > 0.00001 ||
        Math.abs(parsedLng - capturedLocation.longitude) > 0.00001
      ) {
        setManualCoordinates(activeCoords, editableLabel);
      }
    }

    const labelToSave =
      editableLabel.trim() ||
      resolvedAddress ||
      (activeCoords
        ? `Coordinates (${activeCoords.latitude.toFixed(4)}, ${activeCoords.longitude.toFixed(4)})`
        : '');

    confirmLocation(labelToSave);
    onConfirmForNearby?.(labelToSave, activeCoords);
  };

  const handleApplyMapPin = () => {
    const label =
      editableLabel.trim() ||
      `Map Point (${pendingMapPin.latitude.toFixed(4)}, ${pendingMapPin.longitude.toFixed(4)})`;
    setManualCoordinates(pendingMapPin, label);
    onSelectMapPoint?.(pendingMapPin, label);
    onConfirmForNearby?.(label, pendingMapPin);
    setIsMapPickerOpen(false);
  };

  const isErrorState =
    status === 'denied' ||
    status === 'unavailable' ||
    status === 'timeout' ||
    status === 'unsupported';

  return (
    <Card
      padding={compact ? 'sm' : 'md'}
      className="border-[var(--spotza-emerald)]/25 bg-[var(--spotza-warm-white)]/65"
    >
      <div className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-sm font-bold text-[var(--spotza-deep-forest)]">
                <Navigation
                  className="h-4 w-4 text-[var(--spotza-emerald)]"
                  aria-hidden="true"
                />
                Location &amp; Nearby Distance Reference
              </span>
              {status === 'granted' && isLocationConfirmed && (
                <Badge variant="success">Confirmed</Badge>
              )}
              {status === 'granted' && !isLocationConfirmed && (
                <Badge variant="info">Captured · Confirm or Adjust</Badge>
              )}
              {status !== 'granted' && selectedOriginLabel && (
                <Badge variant="info" showIcon={false}>
                  Active: {selectedOriginLabel}
                </Badge>
              )}
            </div>
            <p className="text-xs leading-relaxed text-[var(--spotza-text-secondary)]">
              {permissionState.explanation}
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="primary"
              size="md"
              isLoading={status === 'requesting'}
              loadingText="Locating..."
              leftIcon={<LocateFixed className="h-4 w-4" />}
              onClick={handleRequestLocation}
            >
              Use My Current Location
            </Button>

            <Button
              type="button"
              variant="outline"
              size="md"
              leftIcon={<MapIcon className="h-4 w-4 text-[var(--spotza-emerald)]" />}
              onClick={() => setIsMapPickerOpen(true)}
            >
              Pick on Map
            </Button>

            {capturedLocation && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                leftIcon={<X className="h-4 w-4" />}
                onClick={() => {
                  setEditableLabel('');
                  setCoordError(null);
                  clearLocation();
                }}
              >
                Clear
              </Button>
            )}
          </div>
        </div>

        {/* Permission Denied / Error / Unsupported States */}
        {isErrorState && errorMessage && (
          <Alert
            variant={status === 'denied' ? 'error' : 'warning'}
            title={
              status === 'denied'
                ? 'Location Permission Denied'
                : status === 'timeout'
                  ? 'GPS Request Timed Out'
                  : status === 'unsupported'
                    ? 'Geolocation Not Supported'
                    : 'GPS Unavailable'
            }
          >
            <div className="space-y-3">
              <p>{errorMessage}</p>
              <div className="flex flex-wrap gap-2">
                {(status === 'timeout' || status === 'unavailable') && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
                    onClick={handleRequestLocation}
                  >
                    Retry GPS Capture
                  </Button>
                )}
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  leftIcon={<MapIcon className="h-3.5 w-3.5" />}
                  onClick={() => setIsMapPickerOpen(true)}
                >
                  Select Point on Map
                </Button>
                {onManualOverrideFocus && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={onManualOverrideFocus}
                  >
                    Enter Area Manually
                  </Button>
                )}
              </div>
            </div>
          </Alert>
        )}

        {/* Captured GPS Coordinates, Accuracy, Manual Correction & Confirmation */}
        {status === 'granted' && capturedLocation && (
          <div className="space-y-4 rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-white)] p-4">
            {accuracyQuality === 'low' && (
              <Alert variant="warning" title="Low GPS Accuracy Detected">
                Reported accuracy is ±{capturedLocation.accuracyMeters} m (over{' '}
                {INACCURATE_THRESHOLD_METERS} m threshold). Adjust the
                coordinates or pick a point on the map for accurate distance
                sorting.
              </Alert>
            )}

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <p className="text-[11px] font-bold text-[var(--spotza-text-secondary)]">
                  Latitude
                </p>
                <p className="mt-0.5 text-sm font-bold tabular-nums text-[var(--spotza-deep-forest)]">
                  {capturedLocation.latitude.toFixed(6)}
                </p>
              </div>

              <div>
                <p className="text-[11px] font-bold text-[var(--spotza-text-secondary)]">
                  Longitude
                </p>
                <p className="mt-0.5 text-sm font-bold tabular-nums text-[var(--spotza-deep-forest)]">
                  {capturedLocation.longitude.toFixed(6)}
                </p>
              </div>

              <div>
                <p className="text-[11px] font-bold text-[var(--spotza-text-secondary)]">
                  GPS Accuracy
                </p>
                <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                  <span className="text-sm font-bold tabular-nums text-[var(--spotza-deep-forest)]">
                    {capturedLocation.accuracyMeters === 0
                      ? 'Manual / Map Pin'
                      : `±${capturedLocation.accuracyMeters} m`}
                  </span>
                  {capturedLocation.accuracyMeters > 0 && (
                    <Badge
                      variant={
                        accuracyQuality === 'high'
                          ? 'success'
                          : accuracyQuality === 'moderate'
                            ? 'info'
                            : 'warning'
                      }
                      showIcon={false}
                    >
                      {accuracyQuality === 'high'
                        ? 'High'
                        : accuracyQuality === 'moderate'
                          ? 'Moderate'
                          : 'Inaccurate'}
                    </Badge>
                  )}
                </div>
              </div>

              <div>
                <p className="text-[11px] font-bold text-[var(--spotza-text-secondary)]">
                  Captured At
                </p>
                <p className="mt-0.5 text-sm font-semibold tabular-nums text-[var(--spotza-text-primary)]">
                  {formatCapturedTimestamp(capturedLocation.capturedAt)}
                </p>
              </div>
            </div>

            <div className="rounded-lg bg-[var(--spotza-warm-white)] px-3 py-2 text-xs text-[var(--spotza-text-secondary)]">
              {isGeocoding ? (
                <span>Looking up readable address from configured geocoding service...</span>
              ) : resolvedAddress ? (
                <span>
                  Detected address:{' '}
                  <strong className="text-[var(--spotza-deep-forest)]">
                    {resolvedAddress}
                  </strong>
                </span>
              ) : isGeocodingAllowed ? (
                <span>
                  Reverse geocoding did not return an address for these coordinates.
                  Confirm coordinates or enter an area label below.
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5">
                  <ShieldAlert
                    className="h-3.5 w-3.5 shrink-0 text-[var(--spotza-secondary-green)]"
                    aria-hidden="true"
                  />
                  {geocodingGateReason}
                </span>
              )}
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <Input
                label="Area Label (Optional)"
                placeholder="e.g. Nehru Place Metro Gate 1"
                value={editableLabel}
                onChange={(e) => setEditableLabel(e.target.value)}
              />
              <Input
                label="Correct Latitude"
                value={latEdit}
                onChange={(e) => setLatEdit(e.target.value)}
                error={coordError ?? undefined}
              />
              <Input
                label="Correct Longitude"
                value={lngEdit}
                onChange={(e) => setLngEdit(e.target.value)}
              />
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                leftIcon={<MapIcon className="h-3.5 w-3.5" />}
                onClick={() => setIsMapPickerOpen(true)}
              >
                Adjust on Map
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="md"
                leftIcon={<Check className="h-4 w-4" />}
                onClick={handleConfirm}
              >
                {onConfirmForNearby ? 'Confirm & Search Nearby' : 'Confirm Location'}
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* Interactive Map-Based Location Picker Modal */}
      <Modal
        isOpen={isMapPickerOpen}
        onClose={() => setIsMapPickerOpen(false)}
        title="Select Location on Map"
        description="Tap or drag the pin anywhere across Nehru Place or Delhi NCR to calculate straight-line distances."
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setIsMapPickerOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              leftIcon={<Check className="h-4 w-4" />}
              onClick={handleApplyMapPin}
            >
              Use Selected Map Location
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <SpotzaMapViewport
            mode="picker"
            center={pendingMapPin}
            selectedCoordinates={pendingMapPin}
            driverCoordinates={
              capturedLocation
                ? {
                    latitude: capturedLocation.latitude,
                    longitude: capturedLocation.longitude,
                  }
                : null
            }
            onSelectCoordinates={setPendingMapPin}
            pickerLabel="Search Origin Pin"
            heightClassName="h-[300px]"
          />
          <Input
            label="Optional Location Name"
            placeholder="e.g. Nehru Place District Centre"
            value={editableLabel}
            onChange={(e) => setEditableLabel(e.target.value)}
          />
        </div>
      </Modal>
    </Card>
  );
}
