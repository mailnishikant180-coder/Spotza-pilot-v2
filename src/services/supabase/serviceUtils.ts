import { getSupabaseClient, type SpotzaSupabaseClient } from './client';
import { validateSupabaseConfig } from './config';

export type ServiceErrorCode =
  | 'BACKEND_NOT_CONFIGURED'
  | 'INVALID_CONFIG'
  | 'VALIDATION_ERROR'
  | 'AUTHENTICATION_REQUIRED'
  | 'PERMISSION_DENIED'
  | 'FEATURE_DISABLED'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'DATABASE_ERROR'
  | 'STORAGE_ERROR'
  | 'UNKNOWN_ERROR';

export interface ServiceError {
  code: ServiceErrorCode;
  message: string;
  details?: string;
}

export type ServiceResult<T> =
  | {
      ok: true;
      data: T;
      source: 'supabase';
    }
  | {
      ok: false;
      error: ServiceError;
      source: 'supabase' | 'unconfigured';
    };

export function okResult<T>(data: T): ServiceResult<T> {
  return {
    ok: true,
    data,
    source: 'supabase',
  };
}

export function failResult<T>(
  code: ServiceErrorCode,
  message: string,
  source: 'supabase' | 'unconfigured' = 'supabase',
  details?: string
): ServiceResult<T> {
  return {
    ok: false,
    error: { code, message, details },
    source,
  };
}

export function createValidationError<T>(
  message: string,
  details?: string
): ServiceResult<T> {
  return failResult<T>('VALIDATION_ERROR', message, 'supabase', details);
}

/**
 * Resolves a live Supabase client for service execution or returns a structured
 * `BACKEND_NOT_CONFIGURED` / `INVALID_CONFIG` error without faking database success.
 */
export function resolveConfiguredClient<T>():
  | { ready: true; client: SpotzaSupabaseClient }
  | { ready: false; failure: ServiceResult<T> } {
  const config = validateSupabaseConfig();
  const client = getSupabaseClient();

  if (!config.isConfigured || !client) {
    const code: ServiceErrorCode =
      config.status === 'invalid_config'
        ? 'INVALID_CONFIG'
        : 'BACKEND_NOT_CONFIGURED';
    return {
      ready: false,
      failure: failResult<T>(
        code,
        config.validationError ??
          'Backend database is not configured. Configure VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY.',
        'unconfigured'
      ),
    };
  }

  return { ready: true, client };
}

interface RawSupabaseError {
  code?: string;
  message?: string;
  details?: string | null;
  hint?: string | null;
  statusCode?: string | number;
}

export function mapSupabaseError<T>(
  error: RawSupabaseError | null | undefined,
  fallbackMessage: string
): ServiceResult<T> {
  if (!error) {
    return failResult<T>('UNKNOWN_ERROR', fallbackMessage, 'supabase');
  }

  const rawCode = error.code ?? '';
  const msg = error.message || fallbackMessage;

  if (rawCode === '42501' || msg.toLowerCase().includes('row-level security')) {
    return failResult<T>(
      'PERMISSION_DENIED',
      'Access denied by database security policy.',
      'supabase',
      msg
    );
  }
  if (rawCode === 'PGRST116') {
    return failResult<T>(
      'NOT_FOUND',
      'Requested record was not found.',
      'supabase',
      msg
    );
  }
  if (rawCode === '23505') {
    return failResult<T>(
      'CONFLICT',
      'A duplicate record already exists.',
      'supabase',
      msg
    );
  }
  if (rawCode === '23503' || rawCode === '23514' || rawCode === '22P02') {
    return failResult<T>('VALIDATION_ERROR', msg, 'supabase', error.details ?? undefined);
  }

  return failResult<T>(
    'DATABASE_ERROR',
    msg,
    'supabase',
    error.details ?? error.hint ?? undefined
  );
}
