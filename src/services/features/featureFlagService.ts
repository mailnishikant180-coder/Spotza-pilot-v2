import type {
  FeatureFlagInsert,
  FeatureFlagRow,
} from '@/src/types/database';
import {
  createValidationError,
  failResult,
  mapSupabaseError,
  okResult,
  resolveConfiguredClient,
  type ServiceResult,
} from '../supabase/serviceUtils';

const FEATURE_KEY_REGEX = /^[a-z0-9_]{3,64}$/;

export async function getAllFeatureFlags(): Promise<
  ServiceResult<readonly FeatureFlagRow[]>
> {
  const resolved = resolveConfiguredClient<readonly FeatureFlagRow[]>();
  if (!resolved.ready) return resolved.failure;

  const { data, error } = await resolved.client
    .from('feature_flags')
    .select('*')
    .order('created_at', { ascending: true });

  if (error) {
    return mapSupabaseError(error, 'Failed to load feature availability flags.');
  }

  return okResult(data ?? []);
}

/**
 * Fail-closed check for an admin-controlled future feature.
 * Returns `false` when disabled, unregistered, or when backend is unconfigured.
 */
export async function checkFeatureEnabled(
  featureKey: string
): Promise<boolean> {
  if (!FEATURE_KEY_REGEX.test(featureKey)) {
    return false;
  }

  const resolved = resolveConfiguredClient<boolean>();
  if (!resolved.ready) {
    return false;
  }

  const { data, error } = await resolved.client.rpc('is_feature_enabled', {
    target_feature_key: featureKey,
  });

  if (error) {
    return false;
  }

  return data === true;
}

/**
 * Execution guard ensuring disabled future features NEVER perform backend
 * operations, paid API calls, SMS charges, or infrastructure work.
 */
export async function executeWhenFeatureEnabled<T>(
  featureKey: string,
  operation: () => Promise<ServiceResult<T>>
): Promise<ServiceResult<T>> {
  const enabled = await checkFeatureEnabled(featureKey);
  if (!enabled) {
    return failResult<T>(
      'FEATURE_DISABLED',
      'Coming Soon — this feature is currently disabled by SPOTZA administration.',
      'supabase'
    );
  }

  return operation();
}

/**
 * Registers a future feature identifier (defaults to `is_enabled: false`).
 * Strictly enforced by PostgreSQL RLS (`public.is_admin()`); non-admin callers
 * are rejected at the database level.
 */
export async function upsertFeatureFlag(
  input: FeatureFlagInsert
): Promise<ServiceResult<FeatureFlagRow>> {
  const key = input.feature_key.trim().toLowerCase();
  const name = input.feature_name.trim();

  if (!FEATURE_KEY_REGEX.test(key)) {
    return createValidationError(
      'Feature identifier must be 3–64 lowercase alphanumeric or underscore characters.'
    );
  }
  if (!name) {
    return createValidationError('Feature name is required.');
  }

  const resolved = resolveConfiguredClient<FeatureFlagRow>();
  if (!resolved.ready) return resolved.failure;

  const { data, error } = await resolved.client
    .from('feature_flags')
    .upsert(
      {
        feature_key: key,
        feature_name: name,
        description: input.description?.trim() ?? '',
        is_enabled: input.is_enabled ?? false,
        updated_by: input.updated_by ?? null,
      },
      { onConflict: 'feature_key' }
    )
    .select('*')
    .single();

  if (error) {
    return mapSupabaseError(
      error,
      'Failed to save feature flag (admin permission required).'
    );
  }

  return okResult(data);
}

/**
 * Toggles a registered feature flag. Protected by `public.is_admin()` RLS.
 */
export async function setFeatureFlagEnabled(
  featureKey: string,
  isEnabled: boolean,
  adminUserId?: string
): Promise<ServiceResult<FeatureFlagRow>> {
  if (!FEATURE_KEY_REGEX.test(featureKey)) {
    return createValidationError('Invalid feature identifier.');
  }

  const resolved = resolveConfiguredClient<FeatureFlagRow>();
  if (!resolved.ready) return resolved.failure;

  const { data, error } = await resolved.client
    .from('feature_flags')
    .update({
      is_enabled: isEnabled,
      ...(adminUserId ? { updated_by: adminUserId } : {}),
    })
    .eq('feature_key', featureKey)
    .select('*')
    .single();

  if (error) {
    return mapSupabaseError(
      error,
      'Failed to update feature availability (admin permission required).'
    );
  }

  return okResult(data);
}
