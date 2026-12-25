import { BRAND } from '@/src/constants/brand';
import { getBackendConnectionInfo } from '@/src/services/supabase/client';
import type { SupabaseConfigValidation } from '@/src/services/supabase/config';
import { env } from './env';

export interface AppConfig {
  brandName: string;
  tagline: string;
  environment: string;
  isDevelopment: boolean;
  getBackendStatus: () => SupabaseConfigValidation;
}

export const appConfig: AppConfig = {
  brandName: env.appName || BRAND.name,
  tagline: BRAND.tagline,
  environment: env.appEnv,
  isDevelopment: env.isDevelopment,
  getBackendStatus: getBackendConnectionInfo,
};
