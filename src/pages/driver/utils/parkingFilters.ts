import {
  calculateHaversineDistanceMeters,
  formatDistance,
  isValidCoordinates,
} from '@/src/services/locationService';
import type { Coordinates } from '@/src/types/location';
import type {
  BookingDurationMode,
  DemoAvailabilityStatus,
  DemoParkingSpace,
  ParkingFilterCriteria,
} from '../types/driver.types';

const AVAILABILITY_RANK: Record<DemoAvailabilityStatus, number> = {
  available: 0,
  limited: 1,
  full: 2,
};

export interface EnrichedParkingSpace extends DemoParkingSpace {
  computedDistanceMeters: number | null;
  computedDistanceKm: number;
  distanceLabel: string;
}

/**
 * Pure client-side filtering and sorting helper for parking listings.
 * When `originCoordinates` is provided, computes straight-line Haversine
 * distances dynamically in metres/kilometres and sorts/filters by distance.
 */
export function filterAndSortParkingSpaces(
  spaces: readonly DemoParkingSpace[],
  locationQuery: string,
  filters: ParkingFilterCriteria,
  originCoordinates?: Coordinates | null
): EnrichedParkingSpace[] {
  const normalizedQuery = locationQuery.trim().toLowerCase();
  const hasOrigin = isValidCoordinates(originCoordinates);

  const enriched: EnrichedParkingSpace[] = spaces.map((space) => {
    const meters = hasOrigin
      ? calculateHaversineDistanceMeters(originCoordinates, space.coordinates)
      : Math.round(space.distanceKm * 1000);

    const effectiveMeters =
      typeof meters === 'number' ? meters : Math.round(space.distanceKm * 1000);
    const effectiveKm = Number((effectiveMeters / 1000).toFixed(2));

    return {
      ...space,
      computedDistanceMeters: meters,
      computedDistanceKm: effectiveKm,
      distanceLabel: formatDistance(effectiveMeters),
    };
  });

  const filtered = enriched.filter((space) => {
    if (normalizedQuery) {
      const matchesLocation =
        space.name.toLowerCase().includes(normalizedQuery) ||
        space.area.toLowerCase().includes(normalizedQuery) ||
        space.locality.toLowerCase().includes(normalizedQuery) ||
        space.city.toLowerCase().includes(normalizedQuery) ||
        (space.landmark?.toLowerCase().includes(normalizedQuery) ?? false) ||
        space.pincode.includes(normalizedQuery) ||
        space.address.toLowerCase().includes(normalizedQuery) ||
        space.parkingType.toLowerCase().includes(normalizedQuery);

      if (!matchesLocation) return false;
    }

    if (
      filters.vehicleCategory !== 'all' &&
      !space.compatibleVehicles.includes(filters.vehicleCategory)
    ) {
      return false;
    }

    if (
      filters.maxHourlyRate !== null &&
      space.hourlyRate > filters.maxHourlyRate
    ) {
      return false;
    }

    if (filters.radiusKm !== null) {
      if (space.computedDistanceMeters === null) {
        return false;
      }
      if (space.computedDistanceKm > filters.radiusKm) {
        return false;
      }
    }

    if (
      filters.coverage !== 'all' &&
      space.coverage !== filters.coverage
    ) {
      return false;
    }

    if (
      filters.evChargingOnly &&
      !space.facilities.includes('ev-charging')
    ) {
      return false;
    }

    if (
      filters.securityOnly &&
      !space.facilities.includes('cctv-security') &&
      !space.facilities.includes('gated-entry')
    ) {
      return false;
    }

    if (
      filters.twentyFourHourOnly &&
      !space.facilities.includes('24-hour-access')
    ) {
      return false;
    }

    return true;
  });

  const sorted = [...filtered];

  switch (filters.sortBy) {
    case 'price-asc':
      sorted.sort((a, b) => a.hourlyRate - b.hourlyRate);
      break;
    case 'price-desc':
      sorted.sort((a, b) => b.hourlyRate - a.hourlyRate);
      break;
    case 'distance-asc':
      sorted.sort((a, b) => {
        if (a.computedDistanceMeters === null && b.computedDistanceMeters === null) {
          return 0;
        }
        if (a.computedDistanceMeters === null) return 1;
        if (b.computedDistanceMeters === null) return -1;
        return a.computedDistanceMeters - b.computedDistanceMeters;
      });
      break;
    case 'availability':
      sorted.sort((a, b) => {
        const rankDiff =
          AVAILABILITY_RANK[a.availabilityStatus] -
          AVAILABILITY_RANK[b.availabilityStatus];
        return rankDiff !== 0
          ? rankDiff
          : a.computedDistanceKm - b.computedDistanceKm;
      });
      break;
    case 'recommended':
    default:
      break;
  }

  return sorted;
}

export function calculateEstimatedBookingPrice(
  hourlyRate: number,
  dailyCap: number,
  durationHours: number,
  durationMode: BookingDurationMode = 'hourly',
  monthlyRate?: number
): {
  subtotal: number;
  serviceEstimate: number;
  total: number;
  cappedApplied: boolean;
  rateLabel: string;
} {
  if (durationMode === 'monthly' && typeof monthlyRate === 'number') {
    const subtotal = monthlyRate;
    const serviceEstimate = Number((subtotal * 0.05).toFixed(2));
    const total = Number((subtotal + serviceEstimate).toFixed(2));
    return {
      subtotal: Number(subtotal.toFixed(2)),
      serviceEstimate,
      total,
      cappedApplied: false,
      rateLabel: `Monthly pass (${formatCurrency(monthlyRate)}/mo)`,
    };
  }

  if (durationMode === 'weekly') {
    const weeks = Math.max(1, Math.round(durationHours / 168));
    const subtotal = dailyCap * 7 * weeks;
    const serviceEstimate = Number((subtotal * 0.06).toFixed(2));
    const total = Number((subtotal + serviceEstimate).toFixed(2));
    return {
      subtotal: Number(subtotal.toFixed(2)),
      serviceEstimate,
      total,
      cappedApplied: true,
      rateLabel: `${weeks} ${weeks === 1 ? 'week' : 'weeks'} (${formatCurrency(dailyCap * 7)}/wk)`,
    };
  }

  if (durationMode === 'daily') {
    const days = Math.max(1, Math.round(durationHours / 24));
    const subtotal = dailyCap * days;
    const serviceEstimate = Number((subtotal * 0.08).toFixed(2));
    const total = Number((subtotal + serviceEstimate).toFixed(2));
    return {
      subtotal: Number(subtotal.toFixed(2)),
      serviceEstimate,
      total,
      cappedApplied: true,
      rateLabel: `${days} ${days === 1 ? 'day' : 'days'} (${formatCurrency(dailyCap)}/day)`,
    };
  }

  const safeHours = Math.max(1, durationHours);
  const rawSubtotal = hourlyRate * safeHours;
  const cappedApplied = safeHours >= 6 && rawSubtotal > dailyCap && durationMode === 'hourly';
  const subtotal = cappedApplied ? dailyCap : rawSubtotal;
  const serviceEstimate = Number((subtotal * 0.08).toFixed(2));
  const total = Number((subtotal + serviceEstimate).toFixed(2));

  return {
    subtotal: Number(subtotal.toFixed(2)),
    serviceEstimate,
    total,
    cappedApplied,
    rateLabel:
      durationMode === 'custom'
        ? `Custom (${safeHours} ${safeHours === 1 ? 'hour' : 'hours'} @ ${formatCurrency(hourlyRate)}/hr)`
        : `${safeHours} ${safeHours === 1 ? 'hour' : 'hours'} (${formatCurrency(hourlyRate)}/hr)`,
  };
}

export function formatCurrency(
  amount: number,
  currency: 'USD' | 'INR' = 'USD'
): string {
  const safeAmount = Number.isFinite(amount) ? amount : 0;
  if (currency === 'INR') {
    return `₹${safeAmount.toLocaleString('en-IN', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  }
  return `$${safeAmount.toFixed(2)}`;
}
