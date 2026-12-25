import type { SavedParkingRow } from '@/src/types/database';
import {
  createValidationError,
  mapSupabaseError,
  okResult,
  resolveConfiguredClient,
  type ServiceResult,
} from '../supabase/serviceUtils';

export async function getSavedParkingByUser(
  userId: string
): Promise<ServiceResult<readonly SavedParkingRow[]>> {
  if (!userId.trim()) {
    return createValidationError('User ID is required.');
  }

  const resolved = resolveConfiguredClient<readonly SavedParkingRow[]>();
  if (!resolved.ready) return resolved.failure;

  const { data, error } = await resolved.client
    .from('saved_parking')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });

  if (error) {
    return mapSupabaseError(error, 'Failed to load saved parking listings.');
  }

  return okResult(data ?? []);
}

export async function saveParkingListing(
  userId: string,
  listingId: string
): Promise<ServiceResult<SavedParkingRow>> {
  if (!userId.trim() || !listingId.trim()) {
    return createValidationError('User ID and listing ID are required.');
  }

  const resolved = resolveConfiguredClient<SavedParkingRow>();
  if (!resolved.ready) return resolved.failure;

  const { data, error } = await resolved.client
    .from('saved_parking')
    .insert({ user_id: userId, listing_id: listingId })
    .select('*')
    .single();

  if (error) {
    return mapSupabaseError(error, 'Failed to save parking listing.');
  }

  return okResult(data);
}

export async function removeSavedParkingListing(
  userId: string,
  listingId: string
): Promise<ServiceResult<null>> {
  if (!userId.trim() || !listingId.trim()) {
    return createValidationError('User ID and listing ID are required.');
  }

  const resolved = resolveConfiguredClient<null>();
  if (!resolved.ready) return resolved.failure;

  const { error } = await resolved.client
    .from('saved_parking')
    .delete()
    .eq('user_id', userId)
    .eq('listing_id', listingId);

  if (error) {
    return mapSupabaseError(error, 'Failed to remove saved parking listing.');
  }

  return okResult(null);
}
