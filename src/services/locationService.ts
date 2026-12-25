import { env } from '@/src/app/env';
import type {
  AccuracyQuality,
  CapturedGpsLocation,
  GeocodingServiceAdapter,
  GpsCaptureError,
  ReverseGeocodeResult,
} from '@/src/types';
import {
  calculateHaversineDistanceKm,
  isValidCoordinates,
} from './location/distanceService';
import { reverseGeocodeWithGate } from './location/geocodingService';

export * from './location/distanceService';
export * from './location/directionsService';
export * from './location/geocodingService';
export * from './location/mapProviderService';

export const INACCURATE_THRESHOLD_METERS = 250;
export const HIGH_ACCURACY_THRESHOLD_METERS = 50;

export function getAccuracyQuality(accuracyMeters: number): AccuracyQuality {
  if (accuracyMeters <= HIGH_ACCURACY_THRESHOLD_METERS) return 'high';
  if (accuracyMeters <= INACCURATE_THRESHOLD_METERS) return 'moderate';
  return 'low';
}

export function isGeolocationSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    'geolocation' in navigator
  );
}

/**
 * Performs a one-time browser Geolocation capture.
 * Never uses continuous watchPosition or background tracking.
 */
export function captureOneTimeGpsLocation(
  options: PositionOptions = {
    enableHighAccuracy: true,
    timeout: 12000,
    maximumAge: 0,
  }
): Promise<CapturedGpsLocation> {
  return new Promise((resolve, reject) => {
    if (!isGeolocationSupported()) {
      const unsupportedError: GpsCaptureError = {
        status: 'unsupported',
        message:
          'This browser does not support device location services. Enter a location manually instead.',
      };
      reject(unsupportedError);
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (position) => {
        const coords = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        };
        if (!isValidCoordinates(coords)) {
          reject({
            status: 'unavailable',
            message:
              'Received invalid GPS coordinates from browser. Please enter your location manually.',
          } satisfies GpsCaptureError);
          return;
        }

        resolve({
          latitude: coords.latitude,
          longitude: coords.longitude,
          accuracyMeters: Math.max(0, Math.round(position.coords.accuracy)),
          capturedAt: position.timestamp || Date.now(),
        });
      },
      (geoError) => {
        let mappedError: GpsCaptureError;

        switch (geoError.code) {
          case geoError.PERMISSION_DENIED:
            mappedError = {
              status: 'denied',
              message:
                'Location permission was denied. You can allow access in your browser settings or enter a location manually.',
            };
            break;
          case geoError.TIMEOUT:
            mappedError = {
              status: 'timeout',
              message:
                'Location request timed out before GPS coordinates were received. Try again or enter a location manually.',
            };
            break;
          case geoError.POSITION_UNAVAILABLE:
          default:
            mappedError = {
              status: 'unavailable',
              message:
                'GPS location is currently unavailable on this device. Please enter your location manually.',
            };
            break;
        }

        reject(mappedError);
      },
      options
    );
  });
}

/**
 * Provider-gated reverse geocoding adapter preserved for existing callers.
 * Respects `paid_geocoding_api` admin feature controls when flags are supplied.
 */
export const geocodingService: GeocodingServiceAdapter = {
  isConfigured: Boolean(env.geocodingEndpoint),

  async reverseGeocode(
    latitude: number,
    longitude: number
  ): Promise<ReverseGeocodeResult | null> {
    const outcome = await reverseGeocodeWithGate({ latitude, longitude });
    return outcome.ok ? outcome.data : null;
  },
};

/**
 * Haversine distance utility preserved for existing Structure 03 callers.
 */
export function calculateDistanceKm(
  fromLat: number,
  fromLng: number,
  toLat: number,
  toLng: number
): number {
  return (
    calculateHaversineDistanceKm(
      { latitude: fromLat, longitude: fromLng },
      { latitude: toLat, longitude: toLng }
    ) ?? 0
  );
}
