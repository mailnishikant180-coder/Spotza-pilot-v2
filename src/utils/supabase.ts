import { getSupabaseClient, requireSupabaseClient, type SpotzaSupabaseClient } from '@/src/services/supabase/client';
import { validateSupabaseConfig, isSupabaseConfigured } from '@/src/services/supabase/config';

/**
 * Reusable Supabase client utility for SPOTZA.
 * Exports the active typed Supabase client initialized with your .env.local credentials.
 */
export const supabase = getSupabaseClient();

export {
  getSupabaseClient,
  requireSupabaseClient,
  validateSupabaseConfig,
  isSupabaseConfigured,
  type SpotzaSupabaseClient,
};

export default supabase;
