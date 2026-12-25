import type { Coordinates } from '@/src/types/location';

const EARTH_RADIUS_METERS = 6371000;

export function isValidLatitude(value: number): boolean {
  return Number.isFinite(value) && value >= -90 && value <= 90;
}

export function isValidLongitude(value: number): boolean {
  return Number.isFinite(value) && value >= -180 && value <= 180;
}

export function isValidCoordinates(
  coords: Partial<Coordinates> | null | undefined
): coords is Coordinates {
  if (!coords) return false;
  return (
    typeof coords.latitude === 'number' &&
    typeof coords.longitude === 'number' &&
    isValidLatitude(coords.latitude) &&
    isValidLongitude(coords.longitude)
  );
}

export function normalizeCoordinates(coords: Coordinates): Coordinates {
  return {
    latitude: Number(Math.max(-90, Math.min(90, coords.latitude)).toFixed(6)),
    longitude: Number(Math.max(-180, Math.min(180, coords.longitude)).toFixed(6)),
  };
}

/**
 * Calculates great-circle (straight-line) distance in metres using the Haversine formula.
 * Returns `null` if either coordinate pair is missing or out of bounds.
 * Note: Straight-line distance is NOT driving route distance.
 */
export function calculateHaversineDistanceMeters(
  from: Partial<Coordinates> | null | undefined,
  to: Partial<Coordinates> | null | undefined
): number | null {
  if (!isValidCoordinates(from) || !isValidCoordinates(to)) {
    return null;
  }

  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(to.latitude - from.latitude);
  const dLng = toRad(to.longitude - from.longitude);

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(from.latitude)) *
      Math.cos(toRad(to.latitude)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);

  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(EARTH_RADIUS_METERS * c);
}

/**
 * Calculates great-circle (straight-line) distance in kilometres rounded to 2 decimals.
 */
export function calculateHaversineDistanceKm(
  from: Partial<Coordinates> | null | undefined,
  to: Partial<Coordinates> | null | undefined
): number | null {
  const meters = calculateHaversineDistanceMeters(from, to);
  if (meters === null) return null;
  return Number((meters / 1000).toFixed(2));
}

/**
 * Formats straight-line distance in metres (< 1000 m) or kilometres (>= 1000 m).
 */
export function formatDistance(distanceMeters: number | null | undefined): string {
  if (
    typeof distanceMeters !== 'number' ||
    !Number.isFinite(distanceMeters) ||
    distanceMeters < 0
  ) {
    return 'Distance unavailable';
  }

  if (distanceMeters < 1000) {
    return `${Math.round(distanceMeters)} m`;
  }

  const km = distanceMeters / 1000;
  return `${km >= 10 ? km.toFixed(1) : km.toFixed(2).replace(/\.00$/, '')} km`;
}

export interface WithOptionalCoordinates {
  coordinates?: Partial<Coordinates> | null;
}

export function sortItemsByStraightLineDistance<T extends WithOptionalCoordinates>(
  items: readonly T[],
  origin: Partial<Coordinates> | null | undefined
): Array<T & { distanceMeters: number | null }> {
  return items
    .map((item) => ({
      ...item,
      distanceMeters: calculateHaversineDistanceMeters(origin, item.coordinates),
    }))
    .sort((a, b) => {
      if (a.distanceMeters === null && b.distanceMeters === null) return 0;
      if (a.distanceMeters === null) return 1;
      if (b.distanceMeters === null) return -1;
      return a.distanceMeters - b.distanceMeters;
    });
}
