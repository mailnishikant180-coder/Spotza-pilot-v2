import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FeatureFlagRow } from '@/src/types/database';
import type {
  AccuracyQuality,
  CapturedGpsLocation,
  Coordinates,
  GeolocationPermissionStatus,
  GpsCaptureError,
  LocationAccuracy,
  LocationPermissionState,
} from '@/src/types/location';
import {
  captureOneTimeGpsLocation,
  getAccuracyQuality,
  isGeolocationSupported,
  isPaidGeocodingEnabled,
  isValidCoordinates,
  normalizeCoordinates,
  reverseGeocodeWithGate,
} from '@/src/services/locationService';

export interface UseCurrentLocationOptions {
  featureFlags?: readonly FeatureFlagRow[];
  allowSessionCache?: boolean;
}

export interface UseCurrentLocationResult {
  status: GeolocationPermissionStatus;
  permissionState: LocationPermissionState;
  capturedLocation: CapturedGpsLocation | null;
  coordinates: Coordinates | null;
  accuracy: LocationAccuracy | null;
  accuracyQuality: AccuracyQuality | null;
  resolvedAddress: string | null;
  isGeocoding: boolean;
  isGeocodingConfigured: boolean;
  isGeocodingAllowed: boolean;
  geocodingGateReason: string;
  isLocationConfirmed: boolean;
  confirmedLabel: string;
  errorMessage: string | null;
  isSupported: boolean;
  requestCurrentLocation: () => Promise<CapturedGpsLocation | null>;
  confirmLocation: (labelOverride?: string) => void;
  setManualCoordinates: (coords: Coordinates, labelOverride?: string) => boolean;
  clearLocation: () => void;
}

const LOCATION_EXPLANATION =
  'SPOTZA checks your location once when you tap the button to calculate straight-line distances and center nearby parking. No continuous or background tracking is performed.';

/**
 * Reusable one-time GPS capture & manual coordinate correction hook.
 * Strictly triggered by explicit user click; never polls or tracks in background.
 */
export function useCurrentLocation(
  options: UseCurrentLocationOptions = {}
): UseCurrentLocationResult {
  const supported = isGeolocationSupported();
  const mountedRef = useRef(true);
  const [status, setStatus] = useState<GeolocationPermissionStatus>(() =>
    supported ? 'idle' : 'unsupported'
  );
  const [capturedLocation, setCapturedLocation] =
    useState<CapturedGpsLocation | null>(null);
  const [resolvedAddress, setResolvedAddress] = useState<string | null>(null);
  const [isGeocoding, setIsGeocoding] = useState(false);
  const [isLocationConfirmed, setIsLocationConfirmed] = useState(false);
  const [confirmedLabel, setConfirmedLabel] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(() =>
    supported
      ? null
      : 'This browser does not support Geolocation. Use manual location entry instead.'
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const geocodingGate = useMemo(
    () => isPaidGeocodingEnabled(options.featureFlags),
    [options.featureFlags]
  );

  const requestCurrentLocation = useCallback(async () => {
    if (!isGeolocationSupported()) {
      if (mountedRef.current) {
        setStatus('unsupported');
        setErrorMessage(
          'This browser does not support Geolocation. Use manual location entry instead.'
        );
      }
      return null;
    }

    setStatus('requesting');
    setErrorMessage(null);
    setResolvedAddress(null);
    setIsLocationConfirmed(false);

    try {
      const location = await captureOneTimeGpsLocation();
      if (!mountedRef.current) return null;

      setCapturedLocation(location);
      setStatus('granted');

      if (geocodingGate.allowed) {
        setIsGeocoding(true);
        try {
          const geocodeOutcome = await reverseGeocodeWithGate(
            {
              latitude: location.latitude,
              longitude: location.longitude,
            },
            {
              featureFlags: options.featureFlags,
              allowSessionCache: options.allowSessionCache,
            }
          );
          if (!mountedRef.current) return null;

          if (geocodeOutcome.ok && geocodeOutcome.data) {
            setResolvedAddress(geocodeOutcome.data.formattedAddress);
            setConfirmedLabel(geocodeOutcome.data.formattedAddress);
          } else {
            setConfirmedLabel('');
          }
        } finally {
          if (mountedRef.current) {
            setIsGeocoding(false);
          }
        }
      } else {
        setConfirmedLabel('');
      }

      return location;
    } catch (err) {
      if (!mountedRef.current) return null;
      const gpsError = (err ?? {}) as Partial<GpsCaptureError>;
      setIsGeocoding(false);
      setStatus(gpsError.status ?? 'unavailable');
      setErrorMessage(
        gpsError.message ??
          'Unable to capture device location. Please enter a location manually.'
      );
      setCapturedLocation(null);
      return null;
    }
  }, [
    geocodingGate.allowed,
    options.allowSessionCache,
    options.featureFlags,
  ]);

  const confirmLocation = useCallback(
    (labelOverride?: string) => {
      const trimmed = labelOverride?.trim();
      if (trimmed) {
        setConfirmedLabel(trimmed);
      } else if (resolvedAddress) {
        setConfirmedLabel(resolvedAddress);
      } else if (capturedLocation) {
        setConfirmedLabel(
          `GPS (${capturedLocation.latitude.toFixed(4)}, ${capturedLocation.longitude.toFixed(4)})`
        );
      }
      setIsLocationConfirmed(true);
    },
    [capturedLocation, resolvedAddress]
  );

  const setManualCoordinates = useCallback(
    (coords: Coordinates, labelOverride?: string): boolean => {
      if (!isValidCoordinates(coords)) {
        return false;
      }
      const normalized = normalizeCoordinates(coords);
      setCapturedLocation({
        latitude: normalized.latitude,
        longitude: normalized.longitude,
        accuracyMeters: 0,
        capturedAt: Date.now(),
      });
      setStatus('granted');
      setErrorMessage(null);
      setResolvedAddress(null);
      const nextLabel =
        labelOverride?.trim() ||
        `Selected (${normalized.latitude.toFixed(4)}, ${normalized.longitude.toFixed(4)})`;
      setConfirmedLabel(nextLabel);
      setIsLocationConfirmed(true);
      return true;
    },
    []
  );

  const clearLocation = useCallback(() => {
    setCapturedLocation(null);
    setResolvedAddress(null);
    setIsLocationConfirmed(false);
    setConfirmedLabel('');
    setErrorMessage(null);
    setStatus(isGeolocationSupported() ? 'idle' : 'unsupported');
  }, []);

  const accuracyQuality = capturedLocation
    ? getAccuracyQuality(capturedLocation.accuracyMeters)
    : null;

  const accuracy = useMemo<LocationAccuracy | null>(
    () =>
      capturedLocation && accuracyQuality
        ? {
            meters: capturedLocation.accuracyMeters,
            quality: accuracyQuality,
            capturedAt: capturedLocation.capturedAt,
          }
        : null,
    [accuracyQuality, capturedLocation]
  );

  const coordinates = useMemo<Coordinates | null>(
    () =>
      capturedLocation
        ? {
            latitude: capturedLocation.latitude,
            longitude: capturedLocation.longitude,
          }
        : null,
    [capturedLocation]
  );

  const permissionState = useMemo<LocationPermissionState>(
    () => ({
      status,
      isSupported: supported,
      canRetry:
        status === 'timeout' || status === 'unavailable' || status === 'idle',
      explanation: LOCATION_EXPLANATION,
      errorMessage,
    }),
    [errorMessage, status, supported]
  );

  return useMemo<UseCurrentLocationResult>(
    () => ({
      status,
      permissionState,
      capturedLocation,
      coordinates,
      accuracy,
      accuracyQuality,
      resolvedAddress,
      isGeocoding,
      isGeocodingConfigured: geocodingGate.isEndpointConfigured,
      isGeocodingAllowed: geocodingGate.allowed,
      geocodingGateReason: geocodingGate.reason,
      isLocationConfirmed,
      confirmedLabel,
      errorMessage,
      isSupported: supported,
      requestCurrentLocation,
      confirmLocation,
      setManualCoordinates,
      clearLocation,
    }),
    [
      accuracy,
      accuracyQuality,
      capturedLocation,
      clearLocation,
      confirmLocation,
      confirmedLabel,
      coordinates,
      errorMessage,
      geocodingGate.allowed,
      geocodingGate.isEndpointConfigured,
      geocodingGate.reason,
      isGeocoding,
      isLocationConfirmed,
      permissionState,
      requestCurrentLocation,
      resolvedAddress,
      setManualCoordinates,
      status,
      supported,
    ]
  );
}
