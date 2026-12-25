import type {
  BusinessProfileInsert,
  BusinessProfileRow,
  BusinessProfileUpdate,
  ProfileInsert,
  ProfileRow,
  ProfileUpdate,
} from '@/src/types/database';
import {
  createValidationError,
  mapSupabaseError,
  okResult,
  resolveConfiguredClient,
  type ServiceResult,
} from '../supabase/serviceUtils';

export async function getProfileByUserId(
  userId: string
): Promise<ServiceResult<ProfileRow | null>> {
  if (!userId.trim()) {
    return createValidationError('User ID is required to load profile.');
  }

  const resolved = resolveConfiguredClient<ProfileRow | null>();
  if (!resolved.ready) return resolved.failure;

  const { data, error } = await resolved.client
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .maybeSingle();

  if (error) {
    return mapSupabaseError(error, 'Failed to load user profile.');
  }

  return okResult(data);
}

export async function upsertOwnProfile(
  payload: ProfileInsert
): Promise<ServiceResult<ProfileRow>> {
  if (!payload.id.trim()) {
    return createValidationError('User ID is required.');
  }

  const resolved = resolveConfiguredClient<ProfileRow>();
  if (!resolved.ready) return resolved.failure;

  const { data, error } = await resolved.client
    .from('profiles')
    .upsert(
      {
        ...payload,
        account_status: payload.account_status ?? 'pending_verification',
      },
      { onConflict: 'id' }
    )
    .select('*')
    .single();

  if (error) {
    return mapSupabaseError(error, 'Failed to save user profile.');
  }

  return okResult(data);
}

export async function updateProfileByUserId(
  userId: string,
  updates: ProfileUpdate
): Promise<ServiceResult<ProfileRow>> {
  if (!userId.trim()) {
    return createValidationError('User ID is required.');
  }

  const resolved = resolveConfiguredClient<ProfileRow>();
  if (!resolved.ready) return resolved.failure;

  const { data, error } = await resolved.client
    .from('profiles')
    .update(updates)
    .eq('id', userId)
    .select('*')
    .single();

  if (error) {
    return mapSupabaseError(error, 'Failed to update user profile.');
  }

  return okResult(data);
}

export async function getBusinessProfilesByOwner(
  ownerUserId: string
): Promise<ServiceResult<readonly BusinessProfileRow[]>> {
  if (!ownerUserId.trim()) {
    return createValidationError('Owner user ID is required.');
  }

  const resolved = resolveConfiguredClient<readonly BusinessProfileRow[]>();
  if (!resolved.ready) return resolved.failure;

  const { data, error } = await resolved.client
    .from('business_profiles')
    .select('*')
    .eq('owner_user_id', ownerUserId)
    .order('created_at', { ascending: false });

  if (error) {
    return mapSupabaseError(error, 'Failed to load business profiles.');
  }

  return okResult(data ?? []);
}

export async function createBusinessProfile(
  payload: BusinessProfileInsert
): Promise<ServiceResult<BusinessProfileRow>> {
  if (!payload.business_name.trim()) {
    return createValidationError('Business name is required.');
  }

  const resolved = resolveConfiguredClient<BusinessProfileRow>();
  if (!resolved.ready) return resolved.failure;

  const { data, error } = await resolved.client
    .from('business_profiles')
    .insert({
      ...payload,
      business_status: 'pending_verification',
    })
    .select('*')
    .single();

  if (error) {
    return mapSupabaseError(error, 'Failed to create business profile.');
  }

  return okResult(data);
}

export async function updateBusinessProfile(
  businessProfileId: string,
  updates: BusinessProfileUpdate
): Promise<ServiceResult<BusinessProfileRow>> {
  if (!businessProfileId.trim()) {
    return createValidationError('Business profile ID is required.');
  }

  const resolved = resolveConfiguredClient<BusinessProfileRow>();
  if (!resolved.ready) return resolved.failure;

  const { data, error } = await resolved.client
    .from('business_profiles')
    .update(updates)
    .eq('id', businessProfileId)
    .select('*')
    .single();

  if (error) {
    return mapSupabaseError(error, 'Failed to update business profile.');
  }

  return okResult(data);
}
