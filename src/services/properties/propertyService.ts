import type {
  ParkingPropertyInsert,
  ParkingPropertyRow,
  ParkingPropertyUpdate,
} from '@/src/types/database';
import {
  createValidationError,
  mapSupabaseError,
  okResult,
  resolveConfiguredClient,
  type ServiceResult,
} from '../supabase/serviceUtils';

function validateCoordinates(
  latitude: number | null | undefined,
  longitude: number | null | undefined
): string | null {
  const hasLat = latitude !== undefined && latitude !== null;
  const hasLng = longitude !== undefined && longitude !== null;
  if (hasLat !== hasLng) {
    return 'Latitude and longitude must either both be provided or both be omitted.';
  }
  if (hasLat && (latitude! < -90 || latitude! > 90)) {
    return 'Latitude must be between -90 and 90 degrees.';
  }
  if (hasLng && (longitude! < -180 || longitude! > 180)) {
    return 'Longitude must be between -180 and 180 degrees.';
  }
  return null;
}

export async function getOwnerProperties(
  ownerUserId: string
): Promise<ServiceResult<readonly ParkingPropertyRow[]>> {
  if (!ownerUserId.trim()) {
    return createValidationError('Owner user ID is required.');
  }

  const resolved = resolveConfiguredClient<readonly ParkingPropertyRow[]>();
  if (!resolved.ready) return resolved.failure;

  const { data, error } = await resolved.client
    .from('parking_properties')
    .select('*')
    .eq('owner_user_id', ownerUserId)
    .order('created_at', { ascending: false });

  if (error) {
    return mapSupabaseError(error, 'Failed to load parking properties.');
  }

  return okResult(data ?? []);
}

export async function getBusinessProperties(
  businessProfileId: string
): Promise<ServiceResult<readonly ParkingPropertyRow[]>> {
  if (!businessProfileId.trim()) {
    return createValidationError('Business profile ID is required.');
  }

  const resolved = resolveConfiguredClient<readonly ParkingPropertyRow[]>();
  if (!resolved.ready) return resolved.failure;

  const { data, error } = await resolved.client
    .from('parking_properties')
    .select('*')
    .eq('business_profile_id', businessProfileId)
    .order('created_at', { ascending: false });

  if (error) {
    return mapSupabaseError(error, 'Failed to load business properties.');
  }

  return okResult(data ?? []);
}

export async function createParkingProperty(
  payload: ParkingPropertyInsert
): Promise<ServiceResult<ParkingPropertyRow>> {
  if (
    !payload.property_name.trim() ||
    !payload.city.trim() ||
    !payload.locality.trim() ||
    !payload.street_address.trim()
  ) {
    return createValidationError(
      'Property name, city, locality, and street address are required.'
    );
  }

  const coordError = validateCoordinates(payload.latitude, payload.longitude);
  if (coordError) {
    return createValidationError(coordError);
  }

  const resolved = resolveConfiguredClient<ParkingPropertyRow>();
  if (!resolved.ready) return resolved.failure;

  const { data, error } = await resolved.client
    .from('parking_properties')
    .insert({
      ...payload,
      country: payload.country ?? 'India',
      location_source: payload.location_source ?? 'manual',
      location_confirmed: payload.location_confirmed ?? false,
    })
    .select('*')
    .single();

  if (error) {
    return mapSupabaseError(error, 'Failed to create parking property.');
  }

  return okResult(data);
}

export async function updateParkingProperty(
  propertyId: string,
  updates: ParkingPropertyUpdate
): Promise<ServiceResult<ParkingPropertyRow>> {
  if (!propertyId.trim()) {
    return createValidationError('Property ID is required.');
  }

  if (updates.latitude !== undefined || updates.longitude !== undefined) {
    const coordError = validateCoordinates(updates.latitude, updates.longitude);
    if (coordError) {
      return createValidationError(coordError);
    }
  }

  const resolved = resolveConfiguredClient<ParkingPropertyRow>();
  if (!resolved.ready) return resolved.failure;

  const { data, error } = await resolved.client
    .from('parking_properties')
    .update(updates)
    .eq('id', propertyId)
    .select('*')
    .single();

  if (error) {
    return mapSupabaseError(error, 'Failed to update parking property.');
  }

  return okResult(data);
}

export async function deleteParkingProperty(
  propertyId: string
): Promise<ServiceResult<null>> {
  if (!propertyId.trim()) {
    return createValidationError('Property ID is required.');
  }

  const resolved = resolveConfiguredClient<null>();
  if (!resolved.ready) return resolved.failure;

  const { error } = await resolved.client
    .from('parking_properties')
    .delete()
    .eq('id', propertyId);

  if (error) {
    return mapSupabaseError(error, 'Failed to delete parking property.');
  }

  return okResult(null);
}
