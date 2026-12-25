import { env } from '@/src/app/env';
import { NEHRU_PLACE_CENTER } from '@/src/data/ncrLocations';
import type { FeatureFlagRow } from '@/src/types/database';
import type { Coordinates, MapProvider, MapProviderId } from '@/src/types/location';
import {
  mapSupabaseError,
  okResult,
  resolveConfiguredClient,
  type ServiceResult,
} from '../supabase/serviceUtils';

export const PAID_MAPS_FLAG_KEY = 'paid_maps_provider';
export const PAID_GEOCODING_FLAG_KEY = 'paid_geocoding_api';
export const MAP_PROVIDER_SETTING_KEY = 'map_provider_config';

export interface AdminMapProviderSetting {
  active_provider: MapProviderId;
  pilot_focus: string;
  pilot_region: string;
  default_center: Coordinates;
  manual_fallback_enabled: boolean;
  allow_client_geocode_cache: boolean;
}

export const DEFAULT_MAP_PROVIDER_SETTING: AdminMapProviderSetting = {
  active_provider: env.mapProvider,
  pilot_focus: 'Nehru Place, Delhi',
  pilot_region: 'Delhi NCR',
  default_center: NEHRU_PLACE_CENTER,
  manual_fallback_enabled: true,
  allow_client_geocode_cache: false,
};

export interface ProviderEvaluationInput {
  featureFlags?: readonly FeatureFlagRow[];
  requestedProvider?: MapProviderId;
}

/**
 * Evaluates whether a paid map provider may be used without ever exposing
 * secret keys or silently falling back from one paid provider to another.
 */
export function resolveMapProviderStatus(
  input: ProviderEvaluationInput = {}
): MapProvider {
  const flag = input.featureFlags?.find(
    (item) => item.feature_key === PAID_MAPS_FLAG_KEY
  );
  const isEnabledByAdmin = flag?.is_enabled === true;
  const requestedId = input.requestedProvider ?? env.mapProvider;

  if (requestedId === 'none') {
    return {
      id: 'none',
      displayName: 'SPOTZA Coordinate Canvas (Offline Fallback)',
      isPaid: false,
      isEnabledByAdmin,
      isKeyConfigured: false,
      isActive: false,
      statusReason:
        'Live paid map providers are disabled. Using SPOTZA offline coordinate view and manual address entry.',
    };
  }

  const isKeyConfigured =
    requestedId === 'google-maps'
      ? Boolean(env.googleMapsApiKey)
      : Boolean(env.mapboxAccessToken);

  const displayName =
    requestedId === 'google-maps' ? 'Google Maps Platform' : 'Mapbox GL';

  if (!isEnabledByAdmin) {
    return {
      id: requestedId,
      displayName,
      isPaid: true,
      isEnabledByAdmin: false,
      isKeyConfigured,
      isActive: false,
      statusReason: `${displayName} is disabled by administrator cost-control settings (${PAID_MAPS_FLAG_KEY} = false). No paid API calls are made.`,
    };
  }

  if (!isKeyConfigured) {
    return {
      id: requestedId,
      displayName,
      isPaid: true,
      isEnabledByAdmin: true,
      isKeyConfigured: false,
      isActive: false,
      statusReason: `${displayName} is enabled in settings, but its public browser environment key is not configured. Using manual fallback without switching to another paid provider.`,
    };
  }

  return {
    id: requestedId,
    displayName,
    isPaid: true,
    isEnabledByAdmin: true,
    isKeyConfigured: true,
    isActive: true,
    statusReason: `${displayName} is enabled and public client credentials are present.`,
  };
}

export function isPaidGeocodingEnabled(
  featureFlags?: readonly FeatureFlagRow[]
): {
  allowed: boolean;
  isFlagEnabled: boolean;
  isEndpointConfigured: boolean;
  reason: string;
} {
  const flag = featureFlags?.find(
    (item) => item.feature_key === PAID_GEOCODING_FLAG_KEY
  );
  const isFlagEnabled = flag?.is_enabled === true;
  const isEndpointConfigured = Boolean(env.geocodingEndpoint);

  if (!isFlagEnabled) {
    return {
      allowed: false,
      isFlagEnabled: false,
      isEndpointConfigured,
      reason:
        'External geocoding is disabled by administrator cost-control settings. Use manual address entry or NCR locality presets.',
    };
  }

  if (!isEndpointConfigured) {
    return {
      allowed: false,
      isFlagEnabled: true,
      isEndpointConfigured: false,
      reason:
        'External geocoding endpoint (VITE_GEOCODING_ENDPOINT) is not configured. Manual address entry remains active.',
    };
  }

  return {
    allowed: true,
    isFlagEnabled: true,
    isEndpointConfigured: true,
    reason: 'Server-proxied geocoding endpoint is enabled.',
  };
}

function parseProviderId(raw: unknown): MapProviderId {
  if (raw === 'google-maps' || raw === 'mapbox') return raw;
  return 'none';
}

export async function getPublicMapProviderSetting(): Promise<
  ServiceResult<AdminMapProviderSetting>
> {
  const resolved = resolveConfiguredClient<AdminMapProviderSetting>();
  if (!resolved.ready) {
    return okResult(DEFAULT_MAP_PROVIDER_SETTING);
  }

  const { data, error } = await resolved.client
    .from('platform_settings')
    .select('setting_value')
    .eq('setting_key', MAP_PROVIDER_SETTING_KEY)
    .maybeSingle();

  if (error) {
    return mapSupabaseError(error, 'Failed to read map provider settings.');
  }

  if (!data?.setting_value) {
    return okResult(DEFAULT_MAP_PROVIDER_SETTING);
  }

  const val = data.setting_value;
  return okResult({
    active_provider: parseProviderId(val.active_provider),
    pilot_focus:
      typeof val.pilot_focus === 'string'
        ? val.pilot_focus
        : DEFAULT_MAP_PROVIDER_SETTING.pilot_focus,
    pilot_region:
      typeof val.pilot_region === 'string'
        ? val.pilot_region
        : DEFAULT_MAP_PROVIDER_SETTING.pilot_region,
    default_center: DEFAULT_MAP_PROVIDER_SETTING.default_center,
    manual_fallback_enabled:
      typeof val.manual_fallback_enabled === 'boolean'
        ? val.manual_fallback_enabled
        : true,
    allow_client_geocode_cache:
      typeof val.allow_client_geocode_cache === 'boolean'
        ? val.allow_client_geocode_cache
        : false,
  });
}

export async function saveAdminMapProviderSetting(
  setting: AdminMapProviderSetting,
  adminUserId: string
): Promise<ServiceResult<AdminMapProviderSetting>> {
  const resolved = resolveConfiguredClient<AdminMapProviderSetting>();
  if (!resolved.ready) return resolved.failure;

  const { error } = await resolved.client.from('platform_settings').upsert(
    {
      setting_key: MAP_PROVIDER_SETTING_KEY,
      setting_value: {
        active_provider: setting.active_provider,
        pilot_focus: setting.pilot_focus,
        pilot_region: setting.pilot_region,
        default_center: setting.default_center,
        manual_fallback_enabled: setting.manual_fallback_enabled,
        allow_client_geocode_cache: setting.allow_client_geocode_cache,
      },
      description:
        'Admin-controlled active map provider selection (never stores API keys or secrets).',
      is_public: true,
      updated_by: adminUserId,
    },
    { onConflict: 'setting_key' }
  );

  if (error) {
    return mapSupabaseError(
      error,
      'Failed to save map provider configuration (admin permission required).'
    );
  }

  return okResult(setting);
}
