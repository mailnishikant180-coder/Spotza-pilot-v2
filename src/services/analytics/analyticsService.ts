import { okResult, resolveConfiguredClient, type ServiceResult } from '../supabase/serviceUtils';

export type MetricAccuracyTag = 'actual' | 'estimated' | 'unavailable';

export interface HonestMetricValue {
  label: string;
  value: number | string | null;
  accuracy: MetricAccuracyTag;
  sourceNote: string;
}

export interface CorridorPilotMetric {
  corridorName: string;
  phase: 'Pilot Phase 1 (Jan 2027)' | 'Phase 2 Expansion' | 'NCR Network';
  activeListingsCount: number;
  totalCapacityBays: number;
  confirmedBookingsCount: number;
  grossBookingVolumeInr: number;
  accuracy: MetricAccuracyTag;
}

export interface PlatformAnalyticsSnapshot {
  generatedAtIso: string;
  overallAccuracy: MetricAccuracyTag;
  kpis: readonly HonestMetricValue[];
  corridors: readonly CorridorPilotMetric[];
  paymentMix: {
    digitalCount: number;
    payAtFacilityCount: number;
    overtimeExtraRevenueInr: number;
    accuracy: MetricAccuracyTag;
  };
}

export interface AnalyticsPort {
  getPlatformAnalytics(): Promise<ServiceResult<PlatformAnalyticsSnapshot>>;
}

export class SupabaseAnalyticsAdapter implements AnalyticsPort {
  async getPlatformAnalytics(): Promise<ServiceResult<PlatformAnalyticsSnapshot>> {
    const resolved = resolveConfiguredClient<PlatformAnalyticsSnapshot>();
    if (!resolved.ready) {
      return okResult({
        generatedAtIso: new Date().toISOString(),
        overallAccuracy: 'unavailable',
        kpis: [
          {
            label: 'Total Authorized Bays (Pilot)',
            value: null,
            accuracy: 'unavailable',
            sourceNote: 'Live Supabase connection required for actual facility bay counts.',
          },
          {
            label: 'Verified Completed Sessions',
            value: null,
            accuracy: 'unavailable',
            sourceNote: 'Live Supabase connection required for session telemetry.',
          },
          {
            label: 'Projected Nehru Place Utilization',
            value: '68%',
            accuracy: 'estimated',
            sourceNote: 'Pre-pilot demand projection prior to Jan 2027 live traffic.',
          },
        ],
        corridors: [
          {
            corridorName: 'Nehru Place Commercial District',
            phase: 'Pilot Phase 1 (Jan 2027)',
            activeListingsCount: 0,
            totalCapacityBays: 0,
            confirmedBookingsCount: 0,
            grossBookingVolumeInr: 0,
            accuracy: 'unavailable',
          },
          {
            corridorName: 'Kalkaji & Govindpuri Corridor',
            phase: 'Phase 2 Expansion',
            activeListingsCount: 0,
            totalCapacityBays: 0,
            confirmedBookingsCount: 0,
            grossBookingVolumeInr: 0,
            accuracy: 'unavailable',
          },
        ],
        paymentMix: {
          digitalCount: 0,
          payAtFacilityCount: 0,
          overtimeExtraRevenueInr: 0,
          accuracy: 'unavailable',
        },
      });
    }

    const [listingsRes, propsRes, bookingsRes] = await Promise.all([
      resolved.client
        .from('parking_listings')
        .select('id, property_id, status, total_capacity'),
      resolved.client
        .from('parking_properties')
        .select('id, city, locality'),
      resolved.client
        .from('bookings')
        .select(
          'id, listing_id, booking_status, payment_status, payment_method, total_amount, extra_time_charge'
        ),
    ]);

    if (listingsRes.error || propsRes.error || bookingsRes.error) {
      return okResult({
        generatedAtIso: new Date().toISOString(),
        overallAccuracy: 'unavailable',
        kpis: [
          {
            label: 'Platform Telemetry',
            value: null,
            accuracy: 'unavailable',
            sourceNote:
              listingsRes.error?.message ||
              bookingsRes.error?.message ||
              'Permission or query error reading live analytics tables.',
          },
        ],
        corridors: [],
        paymentMix: {
          digitalCount: 0,
          payAtFacilityCount: 0,
          overtimeExtraRevenueInr: 0,
          accuracy: 'unavailable',
        },
      });
    }

    const listings = listingsRes.data ?? [];
    const propsById = new Map((propsRes.data ?? []).map((p) => [p.id, p]));
    const bookings = bookingsRes.data ?? [];

    const activeListings = listings.filter((l) => l.status === 'active');
    const totalBays = activeListings.reduce((sum, l) => sum + (l.total_capacity || 0), 0);
    const completedCount = bookings.filter((b) => b.booking_status === 'completed').length;
    const digitalCount = bookings.filter((b) => b.payment_method !== 'cash').length;
    const payAtFacilityCount = bookings.filter((b) => b.payment_method === 'cash').length;
    const overtimeExtraRevenueInr = bookings.reduce(
      (sum, b) => sum + Number(b.extra_time_charge || 0),
      0
    );

    const buildCorridor = (
      corridorName: string,
      phase: CorridorPilotMetric['phase'],
      matcher: (locality: string, city: string) => boolean
    ): CorridorPilotMetric => {
      const corridorListings = activeListings.filter((l) => {
        const prop = propsById.get(l.property_id);
        return prop ? matcher(prop.locality.toLowerCase(), prop.city.toLowerCase()) : false;
      });
      const listingSet = new Set(corridorListings.map((l) => l.id));
      const corridorBookings = bookings.filter((b) => listingSet.has(b.listing_id));
      const volume = corridorBookings.reduce(
        (sum, b) => sum + Number(b.total_amount || 0) + Number(b.extra_time_charge || 0),
        0
      );

      return {
        corridorName,
        phase,
        activeListingsCount: corridorListings.length,
        totalCapacityBays: corridorListings.reduce(
          (sum, l) => sum + (l.total_capacity || 0),
          0
        ),
        confirmedBookingsCount: corridorBookings.length,
        grossBookingVolumeInr: Math.round((volume + Number.EPSILON) * 100) / 100,
        accuracy: 'actual',
      };
    };

    return okResult({
      generatedAtIso: new Date().toISOString(),
      overallAccuracy: 'actual',
      kpis: [
        {
          label: 'Active Marketplace Bays',
          value: totalBays,
          accuracy: 'actual',
          sourceNote: 'Sum of total_capacity across active parking_listings.',
        },
        {
          label: 'Active Listings',
          value: activeListings.length,
          accuracy: 'actual',
          sourceNote: 'Count of approved active rows in parking_listings.',
        },
        {
          label: 'Completed Gate Exit Sessions',
          value: completedCount,
          accuracy: 'actual',
          sourceNote: 'Verified bookings transitioned via 4-digit exit OTP or audited bypass.',
        },
        {
          label: 'Overtime Extra-Time Revenue (1.10x)',
          value: Math.round((overtimeExtraRevenueInr + Number.EPSILON) * 100) / 100,
          accuracy: 'actual',
          sourceNote: 'Sum of bookings.extra_time_charge beyond 10-min grace period.',
        },
      ],
      corridors: [
        buildCorridor(
          'Nehru Place Commercial District',
          'Pilot Phase 1 (Jan 2027)',
          (loc) => loc.includes('nehru')
        ),
        buildCorridor(
          'Kalkaji & Govindpuri Corridor',
          'Phase 2 Expansion',
          (loc) => loc.includes('kalkaji') || loc.includes('govindpuri')
        ),
        buildCorridor(
          'Greater Delhi NCR Network',
          'NCR Network',
          (loc, city) =>
            !loc.includes('nehru') &&
            !loc.includes('kalkaji') &&
            !loc.includes('govindpuri') &&
            (city.includes('delhi') || city.includes('noida') || city.includes('gurugram'))
        ),
      ],
      paymentMix: {
        digitalCount,
        payAtFacilityCount,
        overtimeExtraRevenueInr:
          Math.round((overtimeExtraRevenueInr + Number.EPSILON) * 100) / 100,
        accuracy: 'actual',
      },
    });
  }
}

export const analyticsService: AnalyticsPort = new SupabaseAnalyticsAdapter();
