import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/src/types/database';
import {
  validateSupabaseConfig,
  type SupabaseConfigValidation,
} from './config';

export type SpotzaSupabaseClient = SupabaseClient<Database>;

let cachedClient: SpotzaSupabaseClient | null = null;
let cachedConfigSignature: string | null = null;

/**
 * Lazily initializes and returns the typed Supabase client when valid public
 * credentials are configured. Returns `null` cleanly in Demo Mode.
 *
 * Authentication session handling will connect in Structure 07.
 */
export function getSupabaseClient(): SpotzaSupabaseClient | null {
  const config = validateSupabaseConfig();
  if (!config.isConfigured || !config.url || !config.anonKey) {
    return null;
  }

  const signature = `${config.url}::${config.anonKey}`;
  if (cachedClient && cachedConfigSignature === signature) {
    return cachedClient;
  }

  cachedClient = createClient<Database>(config.url, config.anonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });
  cachedConfigSignature = signature;

  return cachedClient;
}

/**
 * Returns the validated client or throws an explicit configuration error.
 * Never returns a fake client or silently succeeds when credentials are missing.
 */
export function requireSupabaseClient(): SpotzaSupabaseClient {
  const config = validateSupabaseConfig();
  const client = getSupabaseClient();

  if (!client) {
    throw new Error(
      config.validationError ??
        'Supabase client is unavailable because backend credentials are not configured.'
    );
  }

  return client;
}

export function getBackendConnectionInfo(): SupabaseConfigValidation {
  return validateSupabaseConfig();
}

export function resetSupabaseClientCache(): void {
  cachedClient = null;
  cachedConfigSignature = null;
}
