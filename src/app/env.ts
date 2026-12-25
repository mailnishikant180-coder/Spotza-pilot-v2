/**
 * Public frontend environment configuration.
 * Only variables prefixed with VITE_ are exposed by Vite to the browser bundle.
 * Server-side secrets (e.g., service role keys, private API keys) must NEVER be accessed here.
 */
function normalizeEnvValue(value: string | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeMapProvider(
  value: string | undefined
): 'none' | 'google-maps' | 'mapbox' {
  const normalized = value?.trim().toLowerCase();
  if (normalized === 'google-maps') return 'google-maps';
  if (normalized === 'mapbox') return 'mapbox';
  return 'none';
}

export interface PublicEnvConfig {
  appName: string;
  appEnv: string;
  isDevelopment: boolean;
  isProduction: boolean;
  geocodingEndpoint: string | null;
  mapProvider: 'none' | 'google-maps' | 'mapbox';
  googleMapsApiKey: string | null;
  mapboxAccessToken: string | null;
  supabaseUrl: string | null;
  supabaseAnonKey: string | null;
  allowDemoMode: boolean;
}

function getEnvRaw(name: string): string | undefined {
  if (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env[name] !== undefined) {
    return import.meta.env[name];
  }
  if (typeof process !== 'undefined' && process.env && process.env[name] !== undefined) {
    return process.env[name];
  }
  return undefined;
}

export const env: PublicEnvConfig = {
  appName: getEnvRaw('VITE_APP_NAME') || 'SPOTZA',
  appEnv:
    getEnvRaw('VITE_APP_ENV') || getEnvRaw('MODE') || 'development',
  isDevelopment: Boolean(import.meta.env?.DEV || process.env.NODE_ENV !== 'production'),
  isProduction: Boolean(
    import.meta.env?.PROD ||
      process.env.NODE_ENV === 'production' ||
      (getEnvRaw('VITE_APP_ENV') || '').trim().toLowerCase() === 'production'
  ),
  geocodingEndpoint: normalizeEnvValue(getEnvRaw('VITE_GEOCODING_ENDPOINT')),
  mapProvider: normalizeMapProvider(getEnvRaw('VITE_MAP_PROVIDER')),
  googleMapsApiKey: normalizeEnvValue(getEnvRaw('VITE_GOOGLE_MAPS_API_KEY')),
  mapboxAccessToken: normalizeEnvValue(getEnvRaw('VITE_MAPBOX_ACCESS_TOKEN')),
  supabaseUrl: normalizeEnvValue(getEnvRaw('VITE_SUPABASE_URL')),
  supabaseAnonKey:
    normalizeEnvValue(getEnvRaw('VITE_SUPABASE_PUBLISHABLE_KEY')) ||
    normalizeEnvValue(getEnvRaw('VITE_SUPABASE_ANON_KEY')),
  allowDemoMode: (getEnvRaw('VITE_ALLOW_DEMO_MODE') || '').trim().toLowerCase() === 'true',
};
