import type {
  ParkingAvailabilityInsert,
  ParkingAvailabilityRow,
  ParkingBlockedDateInsert,
  ParkingBlockedDateRow,
} from '@/src/types/database';
import {
  createValidationError,
  mapSupabaseError,
  okResult,
  resolveConfiguredClient,
  type ServiceResult,
} from '../supabase/serviceUtils';

export async function getListingAvailability(
  listingId: string
): Promise<ServiceResult<readonly ParkingAvailabilityRow[]>> {
  if (!listingId.trim()) {
    return createValidationError('Listing ID is required.');
  }

  const resolved = resolveConfiguredClient<readonly ParkingAvailabilityRow[]>();
  if (!resolved.ready) return resolved.failure;

  const { data, error } = await resolved.client
    .from('parking_availability')
    .select('*')
    .eq('listing_id', listingId)
    .order('day_of_week', { ascending: true });

  if (error) {
    return mapSupabaseError(error, 'Failed to load listing availability.');
  }

  return okResult(data ?? []);
}

export async function upsertListingAvailability(
  payload: ParkingAvailabilityInsert
): Promise<ServiceResult<ParkingAvailabilityRow>> {
  if (payload.day_of_week < 0 || payload.day_of_week > 6) {
    return createValidationError('day_of_week must be between 0 and 6.');
  }
  if (payload.available_capacity < 0) {
    return createValidationError('available_capacity cannot be negative.');
  }

  const resolved = resolveConfiguredClient<ParkingAvailabilityRow>();
  if (!resolved.ready) return resolved.failure;

  const { data, error } = await resolved.client
    .from('parking_availability')
    .upsert(payload, { onConflict: 'listing_id,day_of_week' })
    .select('*')
    .single();

  if (error) {
    return mapSupabaseError(error, 'Failed to save listing availability.');
  }

  return okResult(data);
}

export async function getListingBlockedDates(
  listingId: string
): Promise<ServiceResult<readonly ParkingBlockedDateRow[]>> {
  if (!listingId.trim()) {
    return createValidationError('Listing ID is required.');
  }

  const resolved = resolveConfiguredClient<readonly ParkingBlockedDateRow[]>();
  if (!resolved.ready) return resolved.failure;

  const { data, error } = await resolved.client
    .from('parking_blocked_dates')
    .select('*')
    .eq('listing_id', listingId)
    .order('start_datetime', { ascending: true });

  if (error) {
    return mapSupabaseError(error, 'Failed to load blocked dates.');
  }

  return okResult(data ?? []);
}

export async function createBlockedDate(
  payload: ParkingBlockedDateInsert
): Promise<ServiceResult<ParkingBlockedDateRow>> {
  if (
    !payload.listing_id.trim() ||
    new Date(payload.end_datetime) <= new Date(payload.start_datetime)
  ) {
    return createValidationError(
      'Valid listing ID and end_datetime after start_datetime are required.'
    );
  }

  const resolved = resolveConfiguredClient<ParkingBlockedDateRow>();
  if (!resolved.ready) return resolved.failure;

  const { data, error } = await resolved.client
    .from('parking_blocked_dates')
    .insert(payload)
    .select('*')
    .single();

  if (error) {
    return mapSupabaseError(error, 'Failed to create blocked date range.');
  }

  return okResult(data);
}

export async function deleteBlockedDate(
  blockedDateId: string
): Promise<ServiceResult<null>> {
  if (!blockedDateId.trim()) {
    return createValidationError('Blocked date ID is required.');
  }

  const resolved = resolveConfiguredClient<null>();
  if (!resolved.ready) return resolved.failure;

  const { error } = await resolved.client
    .from('parking_blocked_dates')
    .delete()
    .eq('id', blockedDateId);

  if (error) {
    return mapSupabaseError(error, 'Failed to delete blocked date range.');
  }

  return okResult(null);
}

export interface WeeklyScheduleValidationInput {
  totalCapacity: number;
  rows: readonly ParkingAvailabilityInsert[];
}

export function validateWeeklyScheduleRows(
  input: WeeklyScheduleValidationInput
): string | null {
  for (const row of input.rows) {
    if (row.day_of_week < 0 || row.day_of_week > 6) {
      return 'Weekday index must be between 0 (Sunday) and 6 (Saturday).';
    }
    if (!Number.isInteger(row.available_capacity) || row.available_capacity < 0) {
      return 'Available capacity must be zero or a positive integer.';
    }
    if (row.available_capacity > input.totalCapacity) {
      return `Daily capacity (${row.available_capacity}) cannot exceed facility total capacity (${input.totalCapacity}).`;
    }
    if (!row.opening_time || !row.closing_time || row.closing_time <= row.opening_time) {
      return 'Closing time must be strictly after opening time for every day.';
    }
  }
  return null;
}

export async function saveWeeklyAvailabilityBatch(
  listingId: string,
  totalCapacity: number,
  rows: readonly ParkingAvailabilityInsert[]
): Promise<ServiceResult<readonly ParkingAvailabilityRow[]>> {
  if (!listingId.trim()) {
    return createValidationError('Listing ID is required.');
  }

  const validationError = validateWeeklyScheduleRows({ totalCapacity, rows });
  if (validationError) {
    return createValidationError(validationError);
  }

  const resolved = resolveConfiguredClient<readonly ParkingAvailabilityRow[]>();
  if (!resolved.ready) return resolved.failure;

  const { data, error } = await resolved.client
    .from('parking_availability')
    .upsert(
      rows.map((row) => ({ ...row, listing_id: listingId })),
      { onConflict: 'listing_id,day_of_week' }
    )
    .select('*')
    .order('day_of_week', { ascending: true });

  if (error) {
    return mapSupabaseError(error, 'Failed to save weekly availability schedule.');
  }

  return okResult(data ?? []);
}

