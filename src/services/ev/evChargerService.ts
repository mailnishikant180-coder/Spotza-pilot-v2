import type {
  AttachEvChargerResultRow,
  EvChargerInsert,
  EvChargerRow,
  EvChargingSessionRow,
  EvChargingTariffRow,
} from '@/src/types/database';
import {
  createValidationError,
  failResult,
  mapSupabaseError,
  okResult,
  resolveConfiguredClient,
  type ServiceResult,
} from '../supabase/serviceUtils';

export interface EvListingCapabilitySummary {
  hasEvFacility: boolean;
  totalConfiguredChargers: number;
  operationalChargersCount: number;
  availableChargersNowCount: number;
  maxPowerKw: number | null;
  connectorTypes: string[];
  requiresManualAvailabilitySync: boolean;
  availabilityModeLabel:
    | 'No EV Charging'
    | 'Facility Listed (Chargers Unconfigured)'
    | 'EV Charger Available Now'
    | 'EV Chargers Currently Busy / Offline';
}

/**
 * Separates "facility exists", "operational", and "currently available" so UI and
 * API responses never fabricate real-time charger availability.
 */
export function summarizeEvChargers(
  hasEvFacility: boolean,
  chargers: readonly Pick<
    EvChargerRow,
    | 'operational_status'
    | 'availability_status'
    | 'max_power_kw'
    | 'connector_type'
    | 'hardware_integration_status'
  >[]
): EvListingCapabilitySummary {
  const operational = chargers.filter(
    (c) => c.operational_status === 'operational'
  );
  const availableNow = operational.filter(
    (c) => c.availability_status === 'available'
  );
  const maxPowerKw =
    operational.length > 0
      ? Math.max(...operational.map((c) => Number(c.max_power_kw)))
      : null;
  const connectorTypes = Array.from(
    new Set(operational.map((c) => c.connector_type))
  ).sort();
  const requiresManualAvailabilitySync =
    chargers.length > 0 &&
    chargers.every((c) => c.hardware_integration_status !== 'ocpp_connected');

  let availabilityModeLabel: EvListingCapabilitySummary['availabilityModeLabel'] =
    'No EV Charging';

  if (chargers.length === 0) {
    availabilityModeLabel = hasEvFacility
      ? 'Facility Listed (Chargers Unconfigured)'
      : 'No EV Charging';
  } else if (availableNow.length > 0) {
    availabilityModeLabel = 'EV Charger Available Now';
  } else {
    availabilityModeLabel = 'EV Chargers Currently Busy / Offline';
  }

  return {
    hasEvFacility: hasEvFacility || chargers.length > 0,
    totalConfiguredChargers: chargers.length,
    operationalChargersCount: operational.length,
    availableChargersNowCount: availableNow.length,
    maxPowerKw,
    connectorTypes,
    requiresManualAvailabilitySync,
    availabilityModeLabel,
  };
}

export function calculateEvSessionEstimate(
  tariff: Pick<EvChargingTariffRow, 'billing_mode' | 'rate_amount' | 'is_active'> | null,
  durationHours: number,
  estimatedKwh = 0
): number {
  if (!tariff || !tariff.is_active) return 0;
  const rate = Math.max(0, Number(tariff.rate_amount));
  const round = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;

  switch (tariff.billing_mode) {
    case 'included_in_parking':
      return 0;
    case 'flat_session':
      return round(rate);
    case 'per_hour':
      return round(rate * Math.max(1, durationHours));
    case 'per_kwh':
      return round(rate * Math.max(0, estimatedKwh));
    default:
      return 0;
  }
}

export async function getListingEvChargers(
  listingId: string
): Promise<ServiceResult<readonly EvChargerRow[]>> {
  if (!listingId.trim()) {
    return createValidationError('Listing ID is required.');
  }

  const resolved = resolveConfiguredClient<readonly EvChargerRow[]>();
  if (!resolved.ready) return resolved.failure;

  const { data, error } = await resolved.client
    .from('ev_chargers')
    .select('*')
    .eq('listing_id', listingId)
    .order('charger_identifier', { ascending: true });

  if (error) {
    return mapSupabaseError(error, 'Failed to load EV chargers for listing.');
  }

  return okResult(data ?? []);
}

export async function createListingEvCharger(
  payload: EvChargerInsert
): Promise<ServiceResult<EvChargerRow>> {
  if (!payload.listing_id.trim() || !payload.charger_identifier.trim()) {
    return createValidationError(
      'Listing ID and charger identifier are required.'
    );
  }
  if (!Number.isFinite(payload.max_power_kw) || payload.max_power_kw <= 0) {
    return createValidationError('Charger max_power_kw must be positive.');
  }

  const resolved = resolveConfiguredClient<EvChargerRow>();
  if (!resolved.ready) return resolved.failure;

  const { data, error } = await resolved.client
    .from('ev_chargers')
    .insert(payload)
    .select('*')
    .single();

  if (error) {
    return mapSupabaseError(error, 'Failed to save EV charger.');
  }

  return okResult(data);
}

export async function getListingEvTariffs(
  listingId: string
): Promise<ServiceResult<readonly EvChargingTariffRow[]>> {
  if (!listingId.trim()) {
    return createValidationError('Listing ID is required.');
  }

  const resolved = resolveConfiguredClient<readonly EvChargingTariffRow[]>();
  if (!resolved.ready) return resolved.failure;

  const { data, error } = await resolved.client
    .from('ev_charging_tariffs')
    .select('*')
    .eq('listing_id', listingId)
    .eq('is_active', true);

  if (error) {
    return mapSupabaseError(error, 'Failed to load EV charging tariffs.');
  }

  return okResult(data ?? []);
}

export async function getBookingEvSessions(
  bookingId: string
): Promise<ServiceResult<readonly EvChargingSessionRow[]>> {
  if (!bookingId.trim()) {
    return createValidationError('Booking ID is required.');
  }

  const resolved = resolveConfiguredClient<readonly EvChargingSessionRow[]>();
  if (!resolved.ready) return resolved.failure;

  const { data, error } = await resolved.client
    .from('ev_charging_sessions')
    .select('*')
    .eq('booking_id', bookingId)
    .order('created_at', { ascending: false });

  if (error) {
    return mapSupabaseError(error, 'Failed to load EV charging sessions.');
  }

  return okResult(data ?? []);
}

export async function attachEvChargerToBooking(params: {
  bookingId: string;
  evChargerId: string;
  estimatedKwh?: number | null;
}): Promise<ServiceResult<AttachEvChargerResultRow>> {
  if (!params.bookingId.trim() || !params.evChargerId.trim()) {
    return createValidationError(
      'Booking ID and EV charger ID are required.'
    );
  }
  if (
    params.estimatedKwh != null &&
    (!Number.isFinite(params.estimatedKwh) || params.estimatedKwh < 0)
  ) {
    return createValidationError('Estimated kWh must be zero or positive.');
  }

  const resolved = resolveConfiguredClient<AttachEvChargerResultRow>();
  if (!resolved.ready) return resolved.failure;

  const { data, error } = await resolved.client.rpc(
    'attach_ev_charger_to_booking',
    {
      p_booking_id: params.bookingId,
      p_ev_charger_id: params.evChargerId,
      p_estimated_kwh: params.estimatedKwh ?? null,
    }
  );

  if (error) {
    return mapSupabaseError(
      error,
      'Failed to attach EV charger reservation to booking.'
    );
  }

  const row = (data ?? [])[0];
  if (!row || !row.ok) {
    return failResult(
      row?.error_code === 'FORBIDDEN'
        ? 'PERMISSION_DENIED'
        : row?.error_code === 'EV_CHARGER_CONFLICT'
          ? 'CONFLICT'
          : 'VALIDATION_ERROR',
      row?.error_message || 'Failed to reserve EV charger for booking.',
      'supabase',
      row?.error_code ?? undefined
    );
  }

  return okResult(row);
}
