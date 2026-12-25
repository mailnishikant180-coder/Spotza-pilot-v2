import { env } from '@/src/app/env';

export type BackendConnectionStatus =
  | 'connected_configured'
  | 'demo_mode_unconfigured'
  | 'auth_unavailable'
  | 'invalid_config';

export interface SupabaseConfigValidation {
  status: BackendConnectionStatus;
  isConfigured: boolean;
  isDemoMode: boolean;
  url: string | null;
  anonKey: string | null;
  missingKeys: readonly ('VITE_SUPABASE_URL' | 'VITE_SUPABASE_PUBLISHABLE_KEY' | 'VITE_SUPABASE_ANON_KEY')[];
  validationError: string | null;
  statusMessage: string;
}

let hasLoggedDevWarning = false;

function isValidSupabaseUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    const isHttps = parsed.protocol === 'https:';
    const isLocalHttp =
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
    return isHttps || isLocalHttp;
  } catch {
    return false;
  }
}

function isLikelyServiceRoleKey(key: string): boolean {
  // Never permit service_role JWT or sb_secret_* keys inside browser bundles.
  if (key.startsWith('sb_secret_')) return true;
  const parts = key.split('.');
  if (parts.length !== 3) return false;
  try {
    const payload = JSON.parse(atob(parts[1])) as { role?: unknown };
    return payload.role === 'service_role';
  } catch {
    return false;
  }
}

export interface DemoModePolicyInput {
  isProduction: boolean;
  allowDemoMode: boolean;
}

/**
 * Pure policy check: Demo Mode is permitted ONLY in non-production environments
 * when explicitly enabled via VITE_ALLOW_DEMO_MODE=true. Production always fails closed.
 */
export function isDemoModePermitted(policy: DemoModePolicyInput): boolean {
  return !policy.isProduction && policy.allowDemoMode === true;
}

/**
 * Validates public Supabase environment configuration.
 * Fails closed (`auth_unavailable`, `isDemoMode: false`) in production or whenever
 * Demo Mode is not explicitly authorized.
 */
export function validateSupabaseConfig(
  override?: Partial<{
    url: string | null;
    anonKey: string | null;
    isProduction: boolean;
    allowDemoMode: boolean;
  }>
): SupabaseConfigValidation {
  const url = override?.url !== undefined ? override.url : env.supabaseUrl;
  const anonKey = override?.anonKey !== undefined ? override.anonKey : env.supabaseAnonKey;
  const isProd = override?.isProduction ?? env.isProduction;
  const allowDemo = override?.allowDemoMode ?? env.allowDemoMode;
  const demoAllowed = isDemoModePermitted({ isProduction: isProd, allowDemoMode: allowDemo });

  const missingKeys: ('VITE_SUPABASE_URL' | 'VITE_SUPABASE_PUBLISHABLE_KEY' | 'VITE_SUPABASE_ANON_KEY')[] = [];
  if (!url) missingKeys.push('VITE_SUPABASE_URL');
  if (!anonKey) missingKeys.push('VITE_SUPABASE_PUBLISHABLE_KEY');

  if (missingKeys.length > 0) {
    if (!demoAllowed) {
      return {
        status: 'auth_unavailable',
        isConfigured: false,
        isDemoMode: false,
        url: null,
        anonKey: null,
        missingKeys,
        validationError:
          'Authentication service is not configured. Protected operations are disabled.',
        statusMessage:
          'Authentication unavailable (fail-closed). Configure Supabase credentials before launching.',
      };
    }

    const validationError = `Missing Supabase environment configuration: ${missingKeys.join(
      ', '
    )}. SPOTZA is running in explicitly authorized isolated Demo Mode.`;

    if (env.isDevelopment && !hasLoggedDevWarning) {
      hasLoggedDevWarning = true;
      console.warn(`[SPOTZA Backend Config] ${validationError}`);
    }

    return {
      status: 'demo_mode_unconfigured',
      isConfigured: false,
      isDemoMode: true,
      url: null,
      anonKey: null,
      missingKeys,
      validationError,
      statusMessage:
        'Isolated Demo Mode active (explicitly authorized in non-production; database writes disabled).',
    };
  }

  if (!isValidSupabaseUrl(url!)) {
    const validationError =
      'Invalid VITE_SUPABASE_URL format. Expected an https:// Supabase project URL (or http://localhost for local Supabase CLI).';
    if (env.isDevelopment && !hasLoggedDevWarning) {
      hasLoggedDevWarning = true;
      console.error(`[SPOTZA Backend Config] ${validationError}`);
    }
    return {
      status: 'invalid_config',
      isConfigured: false,
      isDemoMode: demoAllowed,
      url: null,
      anonKey: null,
      missingKeys: [],
      validationError,
      statusMessage: demoAllowed
        ? 'Invalid Supabase URL configuration; running safely in isolated Demo Mode.'
        : 'Invalid authentication service configuration; access blocked.',
    };
  }

  if (isLikelyServiceRoleKey(anonKey!)) {
    const validationError =
      'Security block: VITE_SUPABASE_ANON_KEY appears to contain a privileged service-role or secret key. Use only the public anon key in frontend code.';
    if (env.isDevelopment && !hasLoggedDevWarning) {
      hasLoggedDevWarning = true;
      console.error(`[SPOTZA Backend Config] ${validationError}`);
    }
    return {
      status: 'invalid_config',
      isConfigured: false,
      isDemoMode: false,
      url: null,
      anonKey: null,
      missingKeys: [],
      validationError,
      statusMessage:
        'Privileged key rejected in browser environment; authentication disabled.',
    };
  }

  return {
    status: 'connected_configured',
    isConfigured: true,
    isDemoMode: false,
    url: url!,
    anonKey: anonKey!,
    missingKeys: [],
    validationError: null,
    statusMessage: 'Supabase client configured with public anon credentials.',
  };
}

export function isSupabaseConfigured(): boolean {
  return validateSupabaseConfig().isConfigured;
}

export function getBackendConnectionStatus(): BackendConnectionStatus {
  return validateSupabaseConfig().status;
}
