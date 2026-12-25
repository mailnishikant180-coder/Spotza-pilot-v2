import { env } from '@/src/app/env';
import { DELHI_NCR_LOCALITY_PRESETS } from '@/src/data/ncrLocations';
import type { FeatureFlagRow } from '@/src/types/database';
import type {
  Coordinates,
  DelhiNcrLocalityPreset,
  ForwardGeocodeResult,
  ReverseGeocodeResult,
} from '@/src/types/location';
import { isValidCoordinates } from './distanceService';
import { isPaidGeocodingEnabled } from './mapProviderService';

export interface GeocodingRequestOptions {
  featureFlags?: readonly FeatureFlagRow[];
  /**
   * Must remain `false` unless the configured provider's Terms of Service
   * explicitly allow short-lived client-side response caching.
   */
  allowSessionCache?: boolean;
}

export interface GeocodingOutcome<T> {
  ok: boolean;
  data: T | null;
  reason?: 'disabled' | 'unconfigured' | 'invalid-input' | 'provider-error';
  message?: string;
}

const MAX_SESSION_CACHE_ENTRIES = 25;
const reverseCache = new Map<string, ReverseGeocodeResult>();
const forwardCache = new Map<string, ForwardGeocodeResult[]>();

function setBoundedCache<V>(cache: Map<string, V>, key: string, value: V) {
  if (cache.size >= MAX_SESSION_CACHE_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) {
      cache.delete(oldestKey);
    }
  }
  cache.set(key, value);
}

/**
 * Zero-cost local Delhi NCR search across Nehru Place, Delhi, Gurugram,
 * Noida, Faridabad, and Ghaziabad localities, landmarks, and PIN codes.
 */
export function searchLocalNcrPresets(
  query: string
): readonly DelhiNcrLocalityPreset[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return DELHI_NCR_LOCALITY_PRESETS;

  return DELHI_NCR_LOCALITY_PRESETS.filter(
    (preset) =>
      preset.name.toLowerCase().includes(normalized) ||
      preset.locality.toLowerCase().includes(normalized) ||
      preset.city.toLowerCase().includes(normalized) ||
      preset.landmark.toLowerCase().includes(normalized) ||
      preset.pincode.includes(normalized)
  );
}

/**
 * Provider-gated reverse geocoding.
 * Never calls paid external providers unless BOTH `paid_geocoding_api` admin
 * flag is enabled AND `VITE_GEOCODING_ENDPOINT` (backend proxy) is configured.
 */
export async function reverseGeocodeWithGate(
  coordinates: Coordinates,
  options: GeocodingRequestOptions = {}
): Promise<GeocodingOutcome<ReverseGeocodeResult>> {
  if (!isValidCoordinates(coordinates)) {
    return {
      ok: false,
      data: null,
      reason: 'invalid-input',
      message: 'Valid latitude and longitude are required.',
    };
  }

  const gate = isPaidGeocodingEnabled(options.featureFlags);
  if (!gate.allowed || !env.geocodingEndpoint) {
    return {
      ok: false,
      data: null,
      reason: gate.isFlagEnabled ? 'unconfigured' : 'disabled',
      message: gate.reason,
    };
  }

  const cacheKey = `${coordinates.latitude.toFixed(4)},${coordinates.longitude.toFixed(4)}`;
  if (options.allowSessionCache && reverseCache.has(cacheKey)) {
    return {
      ok: true,
      data: reverseCache.get(cacheKey) ?? null,
    };
  }

  try {
    const url = new URL(env.geocodingEndpoint, window.location.origin);
    url.searchParams.set('lat', String(coordinates.latitude));
    url.searchParams.set('lng', String(coordinates.longitude));

    const response = await fetch(url.toString(), {
      method: 'GET',
      signal: AbortSignal.timeout(5000),
    });

    if (!response.ok) {
      return {
        ok: false,
        data: null,
        reason: 'provider-error',
        message: 'Geocoding proxy returned an error. Enter the address manually.',
      };
    }

    const payload = (await response.json()) as {
      formattedAddress?: unknown;
      locality?: unknown;
      city?: unknown;
      state?: unknown;
      pincode?: unknown;
      country?: unknown;
      provider?: unknown;
    };

    if (
      typeof payload.formattedAddress !== 'string' ||
      !payload.formattedAddress.trim()
    ) {
      return {
        ok: false,
        data: null,
        reason: 'provider-error',
        message: 'No readable address returned for these coordinates.',
      };
    }

    const result: ReverseGeocodeResult = {
      formattedAddress: payload.formattedAddress.trim(),
      locality:
        typeof payload.locality === 'string'
          ? payload.locality.trim()
          : undefined,
      city: typeof payload.city === 'string' ? payload.city.trim() : undefined,
      state:
        typeof payload.state === 'string' ? payload.state.trim() : undefined,
      pincode:
        typeof payload.pincode === 'string' ? payload.pincode.trim() : undefined,
      country:
        typeof payload.country === 'string' ? payload.country.trim() : undefined,
      provider:
        typeof payload.provider === 'string'
          ? payload.provider.trim()
          : 'configured-proxy',
    };

    if (options.allowSessionCache) {
      setBoundedCache(reverseCache, cacheKey, result);
    }

    return { ok: true, data: result };
  } catch {
    return {
      ok: false,
      data: null,
      reason: 'provider-error',
      message: 'Unable to reach geocoding service. Manual address entry remains available.',
    };
  }
}

/**
 * Provider-gated forward address search via backend proxy endpoint.
 */
export async function searchAddressWithGate(
  query: string,
  options: GeocodingRequestOptions = {}
): Promise<GeocodingOutcome<readonly ForwardGeocodeResult[]>> {
  const trimmed = query.trim();
  if (trimmed.length < 3) {
    return {
      ok: false,
      data: [],
      reason: 'invalid-input',
      message: 'Enter at least 3 characters to search addresses.',
    };
  }

  const gate = isPaidGeocodingEnabled(options.featureFlags);
  if (!gate.allowed || !env.geocodingEndpoint) {
    return {
      ok: false,
      data: [],
      reason: gate.isFlagEnabled ? 'unconfigured' : 'disabled',
      message: gate.reason,
    };
  }

  const cacheKey = trimmed.toLowerCase();
  if (options.allowSessionCache && forwardCache.has(cacheKey)) {
    return {
      ok: true,
      data: forwardCache.get(cacheKey) ?? [],
    };
  }

  try {
    const url = new URL(env.geocodingEndpoint, window.location.origin);
    url.searchParams.set('q', trimmed);

    const response = await fetch(url.toString(), {
      method: 'GET',
      signal: AbortSignal.timeout(5000),
    });

    if (!response.ok) {
      return {
        ok: false,
        data: [],
        reason: 'provider-error',
        message: 'Address lookup service unavailable. Select a local area or enter address manually.',
      };
    }

    const payload = (await response.json()) as {
      results?: Array<{
        formattedAddress?: unknown;
        latitude?: unknown;
        longitude?: unknown;
        locality?: unknown;
        city?: unknown;
        state?: unknown;
        pincode?: unknown;
        country?: unknown;
        provider?: unknown;
      }>;
    };

    const parsed: ForwardGeocodeResult[] = (payload.results ?? [])
      .filter(
        (item) =>
          typeof item.formattedAddress === 'string' &&
          typeof item.latitude === 'number' &&
          typeof item.longitude === 'number' &&
          isValidCoordinates({
            latitude: item.latitude,
            longitude: item.longitude,
          })
      )
      .map((item) => ({
        formattedAddress: String(item.formattedAddress).trim(),
        coordinates: {
          latitude: Number(item.latitude),
          longitude: Number(item.longitude),
        },
        locality:
          typeof item.locality === 'string' ? item.locality.trim() : undefined,
        city: typeof item.city === 'string' ? item.city.trim() : undefined,
        state: typeof item.state === 'string' ? item.state.trim() : undefined,
        pincode:
          typeof item.pincode === 'string' ? item.pincode.trim() : undefined,
        country:
          typeof item.country === 'string' ? item.country.trim() : undefined,
        provider:
          typeof item.provider === 'string'
            ? item.provider.trim()
            : 'configured-proxy',
      }));

    if (options.allowSessionCache) {
      setBoundedCache(forwardCache, cacheKey, parsed);
    }

    return { ok: true, data: parsed };
  } catch {
    return {
      ok: false,
      data: [],
      reason: 'provider-error',
      message: 'Address search request failed. Use manual location entry instead.',
    };
  }
}

export function clearGeocodingSessionCache(): void {
  reverseCache.clear();
  forwardCache.clear();
}
