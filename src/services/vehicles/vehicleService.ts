import type {
  VehicleInsert,
  VehicleRow,
  VehicleUpdate,
} from '@/src/types/database';
import {
  createValidationError,
  mapSupabaseError,
  okResult,
  resolveConfiguredClient,
  type ServiceResult,
} from '../supabase/serviceUtils';

export async function getUserVehicles(
  userId: string
): Promise<ServiceResult<readonly VehicleRow[]>> {
  if (!userId.trim()) {
    return createValidationError('User ID is required to fetch vehicles.');
  }

  const resolved = resolveConfiguredClient<readonly VehicleRow[]>();
  if (!resolved.ready) return resolved.failure;

  const { data, error } = await resolved.client
    .from('vehicles')
    .select('*')
    .eq('user_id', userId)
    .order('is_default', { ascending: false })
    .order('created_at', { ascending: false });

  if (error) {
    return mapSupabaseError(error, 'Failed to load user vehicles.');
  }

  return okResult(data ?? []);
}

export async function createVehicle(
  payload: VehicleInsert
): Promise<ServiceResult<VehicleRow>> {
  if (!payload.user_id.trim() || !payload.registration_number.trim()) {
    return createValidationError(
      'User ID and vehicle registration number are required.'
    );
  }

  const resolved = resolveConfiguredClient<VehicleRow>();
  if (!resolved.ready) return resolved.failure;

  const { data, error } = await resolved.client
    .from('vehicles')
    .insert({
      ...payload,
      registration_number: payload.registration_number.trim().toUpperCase(),
    })
    .select('*')
    .single();

  if (error) {
    return mapSupabaseError(error, 'Failed to create vehicle.');
  }

  return okResult(data);
}

export async function updateVehicle(
  vehicleId: string,
  updates: VehicleUpdate
): Promise<ServiceResult<VehicleRow>> {
  if (!vehicleId.trim()) {
    return createValidationError('Vehicle ID is required.');
  }

  const resolved = resolveConfiguredClient<VehicleRow>();
  if (!resolved.ready) return resolved.failure;

  const normalizedUpdates: VehicleUpdate = {
    ...updates,
    ...(updates.registration_number !== undefined
      ? { registration_number: updates.registration_number.trim().toUpperCase() }
      : {}),
  };

  const { data, error } = await resolved.client
    .from('vehicles')
    .update(normalizedUpdates)
    .eq('id', vehicleId)
    .select('*')
    .single();

  if (error) {
    return mapSupabaseError(error, 'Failed to update vehicle.');
  }

  return okResult(data);
}

export async function deleteVehicle(
  vehicleId: string
): Promise<ServiceResult<null>> {
  if (!vehicleId.trim()) {
    return createValidationError('Vehicle ID is required.');
  }

  const resolved = resolveConfiguredClient<null>();
  if (!resolved.ready) return resolved.failure;

  const { error } = await resolved.client
    .from('vehicles')
    .delete()
    .eq('id', vehicleId);

  if (error) {
    return mapSupabaseError(error, 'Failed to delete vehicle.');
  }

  return okResult(null);
}
