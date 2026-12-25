import type {
  DbFacilityPermission,
  DbFacilityType,
  DbListingStatus,
  DbPricingUnit,
  DbVehicleType,
  NearbyListingResultRow,
  ParkingFacilityRow,
  ParkingImageInsert,
  ParkingImageRow,
  ParkingListingInsert,
  ParkingListingRow,
  ParkingListingUpdate,
  ParkingPricingInsert,
  ParkingPricingRow,
  ParkingPropertyRow,
  ParkingSpaceInsert,
  ParkingSpaceRow,
  PublicParkingDiscoveryRow,
} from '@/src/types/database';
import {
  createValidationError,
  failResult,
  mapSupabaseError,
  okResult,
  resolveConfiguredClient,
  type ServiceResult,
} from '../supabase/serviceUtils';

export interface AuthorizedFacilityBundle {
  listing: ParkingListingRow;
  property: ParkingPropertyRow;
  facilities: readonly DbFacilityType[];
  activePricing: readonly ParkingPricingRow[];
  images: readonly ParkingImageRow[];
  effectivePermissions: readonly DbFacilityPermission[] | 'full_owner';
}

export interface PublicListingFilters {
  city?: string;
  locality?: string;
  coveredOnly?: boolean;
  evChargingOnly?: boolean;
  availableEvChargerOnly?: boolean;
  securityOnly?: boolean;
  twentyFourHourOnly?: boolean;
  limit?: number;
}

export interface NearbySearchQuery {
  latitude?: number;
  longitude?: number;
  radiusKm?: number;
  city?: string;
  locality?: string;
  evChargingOnly?: boolean;
  availableEvChargerOnly?: boolean;
  limit?: number;
}

/**
 * Queries approved public listings via the safe `public_parking_discovery` view.
 * Never exposes owner phone numbers or private residential street addresses.
 */
export async function getPublicParkingListings(
  filters: PublicListingFilters = {}
): Promise<ServiceResult<readonly PublicParkingDiscoveryRow[]>> {
  const resolved = resolveConfiguredClient<readonly PublicParkingDiscoveryRow[]>();
  if (!resolved.ready) return resolved.failure;

  let query = resolved.client
    .from('public_parking_discovery')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(filters.limit ?? 50);

  if (filters.city?.trim()) {
    query = query.ilike('city', filters.city.trim());
  }
  if (filters.locality?.trim()) {
    query = query.ilike('locality', `%${filters.locality.trim()}%`);
  }
  if (filters.coveredOnly) {
    query = query.eq('covered', true);
  }
  if (filters.evChargingOnly) {
    query = query.eq('has_ev_charging', true);
  }
  if (filters.availableEvChargerOnly) {
    query = query.gt('available_ev_charger_count', 0);
  }
  if (filters.twentyFourHourOnly) {
    query = query.contains('facilities', ['twenty_four_hour_access']);
  }

  const { data, error } = await query;
  if (error) {
    return mapSupabaseError(error, 'Failed to load public parking listings.');
  }

  const rows = (data ?? []).filter((item) => {
    if (filters.securityOnly) {
      const facs = item.facilities ?? [];
      return (
        facs.includes('cctv') ||
        facs.includes('security_guard') ||
        facs.includes('controlled_entry')
      );
    }
    return true;
  });

  return okResult(rows);
}

/**
 * Prepared PostGIS nearby-search RPC wrapper with EV capability filters.
 */
export async function searchNearbyListings(
  query: NearbySearchQuery
): Promise<ServiceResult<readonly NearbyListingResultRow[]>> {
  const resolved = resolveConfiguredClient<readonly NearbyListingResultRow[]>();
  if (!resolved.ready) return resolved.failure;

  const { data, error } = await resolved.client.rpc('search_nearby_listings', {
    search_lat: query.latitude ?? null,
    search_lng: query.longitude ?? null,
    radius_km: query.radiusKm ?? 10,
    target_city: query.city?.trim() || null,
    target_locality: query.locality?.trim() || null,
    limit_count: query.limit ?? 50,
    require_ev_charging: Boolean(query.evChargingOnly),
    require_available_ev_charger: Boolean(query.availableEvChargerOnly),
  });

  if (error) {
    return mapSupabaseError(error, 'Failed to execute nearby parking search.');
  }

  return okResult(data ?? []);
}

export async function getOwnerListings(
  ownerUserId: string
): Promise<ServiceResult<readonly ParkingListingRow[]>> {
  if (!ownerUserId.trim()) {
    return createValidationError('Owner user ID is required.');
  }

  const resolved = resolveConfiguredClient<readonly ParkingListingRow[]>();
  if (!resolved.ready) return resolved.failure;

  const { data, error } = await resolved.client
    .from('parking_listings')
    .select('*')
    .eq('owner_user_id', ownerUserId)
    .order('created_at', { ascending: false });

  if (error) {
    return mapSupabaseError(error, 'Failed to load owner parking listings.');
  }

  return okResult(data ?? []);
}

export function isSensitiveListingEdit(
  current: Pick<
    ParkingListingRow,
    | 'status'
    | 'property_id'
    | 'title'
    | 'parking_category'
    | 'covered'
    | 'total_capacity'
    | 'valet_available'
    | 'supported_vehicle_categories'
  >,
  next: Partial<
    Pick<
      ParkingListingRow,
      | 'property_id'
      | 'title'
      | 'parking_category'
      | 'covered'
      | 'total_capacity'
      | 'valet_available'
      | 'supported_vehicle_categories'
    >
  >
): boolean {
  if (current.status !== 'active' && current.status !== 'paused') {
    return false;
  }
  if (next.property_id !== undefined && next.property_id !== current.property_id) {
    return true;
  }
  if (next.title !== undefined && next.title.trim() !== current.title.trim()) {
    return true;
  }
  if (
    next.parking_category !== undefined &&
    next.parking_category !== current.parking_category
  ) {
    return true;
  }
  if (next.covered !== undefined && next.covered !== current.covered) {
    return true;
  }
  if (
    next.total_capacity !== undefined &&
    next.total_capacity !== current.total_capacity
  ) {
    return true;
  }
  if (
    next.valet_available !== undefined &&
    next.valet_available !== current.valet_available
  ) {
    return true;
  }
  if (next.supported_vehicle_categories !== undefined) {
    const prevCats = [...(current.supported_vehicle_categories ?? [])].sort().join(',');
    const nextCats = [...next.supported_vehicle_categories].sort().join(',');
    if (prevCats !== nextCats) return true;
  }
  return false;
}

export async function createParkingListing(
  payload: ParkingListingInsert
): Promise<ServiceResult<ParkingListingRow>> {
  if (!payload.title.trim() || payload.total_capacity < 1) {
    return createValidationError(
      'Listing title and positive total capacity are required.'
    );
  }

  const initialStatus: DbListingStatus =
    payload.status === 'pending_approval' ? 'pending_approval' : 'draft';
  if (payload.status && payload.status !== 'draft' && payload.status !== 'pending_approval') {
    return failResult(
      'PERMISSION_DENIED',
      'New facilities must start as draft or pending_approval and await admin approval.',
      'supabase',
      'LISTING_APPROVAL_REQUIRED'
    );
  }

  const resolved = resolveConfiguredClient<ParkingListingRow>();
  if (!resolved.ready) return resolved.failure;

  const { data, error } = await resolved.client
    .from('parking_listings')
    .insert({
      ...payload,
      status: initialStatus,
    })
    .select('*')
    .single();

  if (error) {
    return mapSupabaseError(error, 'Failed to create parking listing.');
  }

  return okResult(data);
}

export async function updateParkingListing(
  listingId: string,
  updates: ParkingListingUpdate
): Promise<ServiceResult<ParkingListingRow>> {
  if (!listingId.trim()) {
    return createValidationError('Listing ID is required.');
  }

  const resolved = resolveConfiguredClient<ParkingListingRow>();
  if (!resolved.ready) return resolved.failure;

  const { data, error } = await resolved.client
    .from('parking_listings')
    .update(updates)
    .eq('id', listingId)
    .select('*')
    .single();

  if (error) {
    return mapSupabaseError(error, 'Failed to update parking listing.');
  }

  return okResult(data);
}

export async function getListingSpaces(
  listingId: string
): Promise<ServiceResult<readonly ParkingSpaceRow[]>> {
  if (!listingId.trim()) {
    return createValidationError('Listing ID is required.');
  }

  const resolved = resolveConfiguredClient<readonly ParkingSpaceRow[]>();
  if (!resolved.ready) return resolved.failure;

  const { data, error } = await resolved.client
    .from('parking_spaces')
    .select('*')
    .eq('listing_id', listingId)
    .order('space_identifier', { ascending: true });

  if (error) {
    return mapSupabaseError(error, 'Failed to load parking spaces.');
  }

  return okResult(data ?? []);
}

export async function createParkingSpace(
  payload: ParkingSpaceInsert
): Promise<ServiceResult<ParkingSpaceRow>> {
  if (!payload.listing_id.trim() || !payload.space_identifier.trim()) {
    return createValidationError(
      'Listing ID and space identifier are required.'
    );
  }

  const resolved = resolveConfiguredClient<ParkingSpaceRow>();
  if (!resolved.ready) return resolved.failure;

  const { data, error } = await resolved.client
    .from('parking_spaces')
    .insert(payload)
    .select('*')
    .single();

  if (error) {
    return mapSupabaseError(error, 'Failed to create parking space.');
  }

  return okResult(data);
}

export async function getListingFacilities(
  listingId: string
): Promise<ServiceResult<readonly ParkingFacilityRow[]>> {
  if (!listingId.trim()) {
    return createValidationError('Listing ID is required.');
  }

  const resolved = resolveConfiguredClient<readonly ParkingFacilityRow[]>();
  if (!resolved.ready) return resolved.failure;

  const { data, error } = await resolved.client
    .from('parking_facilities')
    .select('*')
    .eq('listing_id', listingId);

  if (error) {
    return mapSupabaseError(error, 'Failed to load listing facilities.');
  }

  return okResult(data ?? []);
}

export async function setListingFacilities(
  listingId: string,
  facilities: readonly DbFacilityType[]
): Promise<ServiceResult<readonly ParkingFacilityRow[]>> {
  if (!listingId.trim()) {
    return createValidationError('Listing ID is required.');
  }

  const resolved = resolveConfiguredClient<readonly ParkingFacilityRow[]>();
  if (!resolved.ready) return resolved.failure;

  const { error: deleteError } = await resolved.client
    .from('parking_facilities')
    .delete()
    .eq('listing_id', listingId);

  if (deleteError) {
    return mapSupabaseError(deleteError, 'Failed to update listing facilities.');
  }

  if (facilities.length === 0) {
    return okResult([]);
  }

  const uniqueFacilities = Array.from(new Set(facilities));
  const { data, error } = await resolved.client
    .from('parking_facilities')
    .insert(
      uniqueFacilities.map((facility_type) => ({
        listing_id: listingId,
        facility_type,
      }))
    )
    .select('*');

  if (error) {
    return mapSupabaseError(error, 'Failed to save listing facilities.');
  }

  return okResult(data ?? []);
}

export async function getListingPricing(
  listingId: string
): Promise<ServiceResult<readonly ParkingPricingRow[]>> {
  if (!listingId.trim()) {
    return createValidationError('Listing ID is required.');
  }

  const resolved = resolveConfiguredClient<readonly ParkingPricingRow[]>();
  if (!resolved.ready) return resolved.failure;

  const { data, error } = await resolved.client
    .from('parking_pricing')
    .select('*')
    .eq('listing_id', listingId)
    .eq('is_active', true);

  if (error) {
    return mapSupabaseError(error, 'Failed to load listing pricing.');
  }

  return okResult(data ?? []);
}

export async function upsertListingPricing(
  payload: ParkingPricingInsert
): Promise<ServiceResult<ParkingPricingRow>> {
  if (payload.amount < 0) {
    return createValidationError('Pricing amount cannot be negative.');
  }

  const resolved = resolveConfiguredClient<ParkingPricingRow>();
  if (!resolved.ready) return resolved.failure;

  const { data, error } = await resolved.client
    .from('parking_pricing')
    .insert({
      ...payload,
      currency: (payload.currency ?? 'INR').toUpperCase(),
      is_active: payload.is_active ?? true,
    })
    .select('*')
    .single();

  if (error) {
    return mapSupabaseError(error, 'Failed to save listing pricing.');
  }

  return okResult(data);
}

export async function getListingImages(
  listingId: string
): Promise<ServiceResult<readonly ParkingImageRow[]>> {
  if (!listingId.trim()) {
    return createValidationError('Listing ID is required.');
  }

  const resolved = resolveConfiguredClient<readonly ParkingImageRow[]>();
  if (!resolved.ready) return resolved.failure;

  const { data, error } = await resolved.client
    .from('parking_images')
    .select('*')
    .eq('listing_id', listingId)
    .order('display_order', { ascending: true });

  if (error) {
    return mapSupabaseError(error, 'Failed to load listing images.');
  }

  return okResult(data ?? []);
}

export async function registerListingImage(
  payload: ParkingImageInsert
): Promise<ServiceResult<ParkingImageRow>> {
  if (!payload.listing_id.trim() || !payload.storage_path.trim()) {
    return createValidationError('Listing ID and storage path are required.');
  }

  const resolved = resolveConfiguredClient<ParkingImageRow>();
  if (!resolved.ready) return resolved.failure;

  const { data, error } = await resolved.client
    .from('parking_images')
    .insert(payload)
    .select('*')
    .single();

  if (error) {
    return mapSupabaseError(error, 'Failed to register parking image.');
  }

  return okResult(data);
}

export async function deleteListingImage(
  imageId: string
): Promise<ServiceResult<null>> {
  if (!imageId.trim()) {
    return createValidationError('Image ID is required.');
  }

  const resolved = resolveConfiguredClient<null>();
  if (!resolved.ready) return resolved.failure;

  const { error } = await resolved.client
    .from('parking_images')
    .delete()
    .eq('id', imageId);

  if (error) {
    return mapSupabaseError(error, 'Failed to remove listing image.');
  }

  return okResult(null);
}

export async function submitListingForApproval(
  listingId: string
): Promise<ServiceResult<ParkingListingRow>> {
  return updateParkingListing(listingId, { status: 'pending_approval' });
}

export async function pauseListing(
  listingId: string
): Promise<ServiceResult<ParkingListingRow>> {
  return updateParkingListing(listingId, { status: 'paused' });
}

export async function resumeApprovedListing(
  listing: Pick<ParkingListingRow, 'id' | 'approved_at' | 'status'>
): Promise<ServiceResult<ParkingListingRow>> {
  if (!listing.approved_at) {
    return failResult(
      'PERMISSION_DENIED',
      'Facility requires administrator approval before activation.',
      'supabase',
      'LISTING_APPROVAL_REQUIRED'
    );
  }
  return updateParkingListing(listing.id, { status: 'active' });
}

export async function getListingPricingHistory(
  listingId: string
): Promise<ServiceResult<readonly ParkingPricingRow[]>> {
  if (!listingId.trim()) {
    return createValidationError('Listing ID is required.');
  }

  const resolved = resolveConfiguredClient<readonly ParkingPricingRow[]>();
  if (!resolved.ready) return resolved.failure;

  const { data, error } = await resolved.client
    .from('parking_pricing')
    .select('*')
    .eq('listing_id', listingId)
    .order('is_active', { ascending: false })
    .order('updated_at', { ascending: false });

  if (error) {
    return mapSupabaseError(error, 'Failed to load pricing history.');
  }

  return okResult(data ?? []);
}

export interface UpsertPricingRateInput {
  listingId: string;
  vehicleCategory: DbVehicleType;
  pricingUnit: DbPricingUnit;
  amount: number;
  currency?: string;
  minimumDuration?: number;
  maximumDuration?: number | null;
  effectiveFrom?: string;
  effectiveUntil?: string | null;
}

export async function upsertListingPricingRate(
  input: UpsertPricingRateInput
): Promise<ServiceResult<ParkingPricingRow>> {
  if (!input.listingId.trim()) {
    return createValidationError('Listing ID is required.');
  }
  if (!Number.isFinite(input.amount) || input.amount < 0) {
    return createValidationError('Pricing rate cannot be negative.');
  }
  const minDur = input.minimumDuration ?? 1;
  if (!Number.isInteger(minDur) || minDur < 1) {
    return createValidationError('Minimum duration must be at least 1.');
  }
  if (
    input.maximumDuration !== undefined &&
    input.maximumDuration !== null &&
    input.maximumDuration < minDur
  ) {
    return createValidationError(
      'Maximum duration cannot be less than minimum duration.'
    );
  }
  if (
    input.effectiveFrom &&
    input.effectiveUntil &&
    Date.parse(input.effectiveUntil) <= Date.parse(input.effectiveFrom)
  ) {
    return createValidationError(
      'Effective end date/time must be after the start date/time.'
    );
  }

  const resolved = resolveConfiguredClient<ParkingPricingRow>();
  if (!resolved.ready) return resolved.failure;

  const { data, error } = await resolved.client.rpc(
    'upsert_listing_pricing_rate',
    {
      p_listing_id: input.listingId,
      p_vehicle_category: input.vehicleCategory,
      p_pricing_unit: input.pricingUnit,
      p_amount: Math.round(input.amount * 100) / 100,
      p_currency: (input.currency ?? 'INR').toUpperCase(),
      p_minimum_duration: minDur,
      p_maximum_duration: input.maximumDuration ?? null,
      p_effective_from: input.effectiveFrom ?? new Date().toISOString(),
      p_effective_until: input.effectiveUntil ?? null,
    }
  );

  if (error || !data) {
    return mapSupabaseError(
      error ?? { message: 'Failed to save pricing rate.' },
      'Failed to save pricing rate.'
    );
  }

  return okResult(data);
}

/**
 * Loads all parking facilities the signed-in user owns or has staff permissions for,
 * optionally scoped to individual-owner (business_profile_id IS NULL) or operator properties.
 */
export async function getAuthorizedFacilityPortfolio(options: {
  userId: string;
  scope: 'individual_owner' | 'operator';
}): Promise<ServiceResult<readonly AuthorizedFacilityBundle[]>> {
  if (!options.userId.trim()) {
    return createValidationError('Authenticated user ID is required.');
  }

  const resolved = resolveConfiguredClient<readonly AuthorizedFacilityBundle[]>();
  if (!resolved.ready) return resolved.failure;

  const client = resolved.client;

  const [propsRes, listingsRes, staffMembershipsRes] = await Promise.all([
    client
      .from('parking_properties')
      .select('*')
      .order('created_at', { ascending: false }),
    client
      .from('parking_listings')
      .select('*')
      .order('created_at', { ascending: false }),
    options.scope === 'operator'
      ? client
          .from('operator_staff_memberships')
          .select('id')
          .eq('staff_user_id', options.userId)
          .eq('status', 'active')
      : Promise.resolve({ data: null, error: null }),
  ]);

  if (propsRes.error) {
    return mapSupabaseError(propsRes.error, 'Failed to load authorized properties.');
  }
  if (listingsRes.error) {
    return mapSupabaseError(listingsRes.error, 'Failed to load authorized facilities.');
  }

  const propById = new Map<string, ParkingPropertyRow>();
  for (const prop of propsRes.data ?? []) {
    propById.set(prop.id, prop);
  }

  const staffPermByListing = new Map<string, DbFacilityPermission[]>();
  const activeMembershipIds = (staffMembershipsRes.data ?? []).map((m) => m.id);
  if (activeMembershipIds.length > 0) {
    const { data: staffPermsData } = await client
      .from('operator_staff_facility_permissions')
      .select('listing_id, permissions')
      .in('membership_id', activeMembershipIds);

    for (const row of staffPermsData ?? []) {
      const existing = staffPermByListing.get(row.listing_id) ?? [];
      staffPermByListing.set(
        row.listing_id,
        Array.from(new Set([...existing, ...row.permissions]))
      );
    }
  }

  const scopedListings = (listingsRes.data ?? []).filter((listing) => {
    const prop = propById.get(listing.property_id);
    if (!prop) return false;
    if (options.scope === 'individual_owner') {
      return (
        listing.owner_user_id === options.userId &&
        prop.business_profile_id === null
      );
    }
    const isOperatorOwned =
      prop.business_profile_id !== null ||
      listing.owner_user_id === options.userId;
    const isAssignedStaff = staffPermByListing.has(listing.id);
    return (isOperatorOwned && prop.business_profile_id !== null) || isAssignedStaff;
  });

  if (scopedListings.length === 0) {
    return okResult([]);
  }

  const listingIds = scopedListings.map((l) => l.id);

  const [facRes, priceRes, imgRes] = await Promise.all([
    client.from('parking_facilities').select('*').in('listing_id', listingIds),
    client
      .from('parking_pricing')
      .select('*')
      .in('listing_id', listingIds)
      .eq('is_active', true),
    client
      .from('parking_images')
      .select('*')
      .in('listing_id', listingIds)
      .order('display_order', { ascending: true }),
  ]);

  const facByListing = new Map<string, DbFacilityType[]>();
  for (const row of facRes.data ?? []) {
    const arr = facByListing.get(row.listing_id) ?? [];
    arr.push(row.facility_type);
    facByListing.set(row.listing_id, arr);
  }

  const priceByListing = new Map<string, ParkingPricingRow[]>();
  for (const row of priceRes.data ?? []) {
    const arr = priceByListing.get(row.listing_id) ?? [];
    arr.push(row);
    priceByListing.set(row.listing_id, arr);
  }

  const imgByListing = new Map<string, ParkingImageRow[]>();
  for (const row of imgRes.data ?? []) {
    const arr = imgByListing.get(row.listing_id) ?? [];
    arr.push(row);
    imgByListing.set(row.listing_id, arr);
  }

  const bundles: AuthorizedFacilityBundle[] = [];
  for (const listing of scopedListings) {
    const property = propById.get(listing.property_id);
    if (!property) continue;
    const isOwner =
      listing.owner_user_id === options.userId ||
      property.owner_user_id === options.userId;
    const perms = isOwner
      ? 'full_owner'
      : staffPermByListing.get(listing.id) ?? [];
    bundles.push({
      listing,
      property,
      facilities: facByListing.get(listing.id) ?? [],
      activePricing: priceByListing.get(listing.id) ?? [],
      images: imgByListing.get(listing.id) ?? [],
      effectivePermissions: perms,
    });
  }

  return okResult(bundles);
}

