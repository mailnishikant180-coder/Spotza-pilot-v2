import type { Coordinates } from '@/src/types/location';
import {
  calculateHaversineDistanceMeters,
  formatDistance,
  isValidCoordinates,
  normalizeCoordinates,
} from './distanceService';

export interface ExternalDirectionsInput {
  destination: Partial<Coordinates> | null | undefined;
  origin?: Partial<Coordinates> | null | undefined;
  destinationLabel?: string | null;
}

export interface AlternativeNavigationLink {
  id: 'apple-maps' | 'openstreetmap' | 'geo-uri';
  label: string;
  description: string;
  href: string;
}

export interface ExternalDirectionsSummary {
  isAvailable: boolean;
  destination: Coordinates | null;
  origin: Coordinates | null;
  hasOrigin: boolean;
  straightLineMeters: number | null;
  straightLineLabel: string;
  googleMapsUrl: string | null;
  alternatives: readonly AlternativeNavigationLink[];
  originNote: string;
}

function formatCoordPair(coords: Coordinates): string {
  const normalized = normalizeCoordinates(coords);
  return `${normalized.latitude.toFixed(6)},${normalized.longitude.toFixed(6)}`;
}

/**
 * Builds an official Google Maps cross-platform universal directions URL (`api=1`).
 * Does NOT require a Google Maps API key or paid billing plan.
 * Opens the Google Maps app when installed on mobile devices, and falls back
 * seamlessly to Google Maps web directions in standard browsers.
 */
export function buildGoogleMapsDirectionsUrl(
  input: ExternalDirectionsInput
): string | null {
  if (!isValidCoordinates(input.destination)) {
    return null;
  }

  const params = new URLSearchParams({
    api: '1',
    destination: formatCoordPair(input.destination),
    travelmode: 'driving',
  });

  if (isValidCoordinates(input.origin)) {
    params.set('origin', formatCoordPair(input.origin));
  }

  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

/**
 * Builds compatible alternative navigation app URLs (Apple Maps, OpenStreetMap,
 * and standard `geo:` mobile intent URI) without fabricating coordinates.
 */
export function buildAlternativeNavigationLinks(
  input: ExternalDirectionsInput
): readonly AlternativeNavigationLink[] {
  if (!isValidCoordinates(input.destination)) {
    return [];
  }

  const dest = normalizeCoordinates(input.destination);
  const destPair = formatCoordPair(dest);
  const orig = isValidCoordinates(input.origin)
    ? normalizeCoordinates(input.origin)
    : null;
  const label = input.destinationLabel?.trim() || 'SPOTZA Parking Entrance';

  const appleParams = new URLSearchParams({
    daddr: destPair,
    dirflg: 'd',
  });
  if (orig) {
    appleParams.set('saddr', formatCoordPair(orig));
  }

  const osmUrl = orig
    ? `https://www.openstreetmap.org/directions?engine=fossgis_osrm_car&route=${encodeURIComponent(
        `${orig.latitude.toFixed(6)},${orig.longitude.toFixed(6)};${dest.latitude.toFixed(6)},${dest.longitude.toFixed(6)}`
      )}`
    : `https://www.openstreetmap.org/?mlat=${dest.latitude.toFixed(6)}&mlon=${dest.longitude.toFixed(6)}#map=16/${dest.latitude.toFixed(6)}/${dest.longitude.toFixed(6)}`;

  const geoUri = `geo:${destPair}?q=${destPair}(${encodeURIComponent(label)})`;

  return [
    {
      id: 'apple-maps',
      label: 'Apple Maps',
      description: 'Best on iPhone, iPad & macOS',
      href: `https://maps.apple.com/?${appleParams.toString()}`,
    },
    {
      id: 'openstreetmap',
      label: 'OpenStreetMap',
      description: 'Open web route via OSRM',
      href: osmUrl,
    },
    {
      id: 'geo-uri',
      label: 'Device Map App',
      description: 'Standard geo: URI for installed apps',
      href: geoUri,
    },
  ];
}

export function buildDirectionsSummary(
  input: ExternalDirectionsInput
): ExternalDirectionsSummary {
  const validDest = isValidCoordinates(input.destination)
    ? normalizeCoordinates(input.destination)
    : null;
  const validOrig = isValidCoordinates(input.origin)
    ? normalizeCoordinates(input.origin)
    : null;

  const googleMapsUrl = validDest
    ? buildGoogleMapsDirectionsUrl({
        destination: validDest,
        origin: validOrig,
      })
    : null;

  const alternatives = validDest
    ? buildAlternativeNavigationLinks({
        destination: validDest,
        origin: validOrig,
        destinationLabel: input.destinationLabel,
      })
    : [];

  const straightLineMeters =
    validDest && validOrig
      ? calculateHaversineDistanceMeters(validOrig, validDest)
      : null;

  const originNote = !validDest
    ? 'Valid entrance coordinates are not available for this listing.'
    : validOrig
      ? `Origin set from your selected/current coordinates (${validOrig.latitude.toFixed(4)}, ${validOrig.longitude.toFixed(4)}).`
      : 'Origin not set — Google Maps will determine your starting location automatically.';

  return {
    isAvailable: Boolean(validDest && googleMapsUrl),
    destination: validDest,
    origin: validOrig,
    hasOrigin: Boolean(validOrig),
    straightLineMeters,
    straightLineLabel: formatDistance(straightLineMeters),
    googleMapsUrl,
    alternatives,
    originNote,
  };
}
