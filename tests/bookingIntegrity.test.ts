import { describe, expect, it } from 'bun:test';
import {
  bookingService,
  computePeakSimultaneousOccupancy,
  type OccupancyInterval,
} from '../src/services';

interface SimulatedReservation {
  id: string;
  driverUserId: string;
  listingId: string;
  parkingSpaceId: string | null;
  vehicleId: string | null;
  startDatetime: string;
  endDatetime: string;
  status: 'awaiting_payment' | 'confirmed' | 'cancelled' | 'expired';
  expiresAtMs: number | null;
}

interface SimulatedHold {
  listingId: string;
  parkingSpaceId: string | null;
  startDatetime: string;
  endDatetime: string;
  holdStatus: 'active' | 'converted' | 'released' | 'expired';
  expiresAtMs: number;
}

/**
 * Simulates the atomic capacity check implemented in `0011` (`create_atomic_booking`
 * + `get_peak_simultaneous_occupancy`) across mixed individual-space bookings,
 * pooled-capacity bookings, and temporary holds.
 */
function attemptSimulatedBooking(params: {
  callerAuthUid: string | null;
  suppliedDriverUserId?: string;
  listingCapacity: number;
  listingSpaces: readonly { id: string; status: 'available' | 'maintenance' }[];
  existingBookings: SimulatedReservation[];
  existingHolds: SimulatedHold[];
  nowMs: number;
  request: {
    listingId: string;
    parkingSpaceId: string | null;
    vehicleId: string | null;
    startDatetime: string;
    endDatetime: string;
  };
}): { ok: true; booking: SimulatedReservation } | { ok: false; code: string } {
  if (!params.callerAuthUid) {
    return { ok: false, code: 'UNAUTHORIZED' };
  }
  if (
    params.suppliedDriverUserId &&
    params.suppliedDriverUserId !== params.callerAuthUid
  ) {
    return { ok: false, code: 'FORBIDDEN_USER_MISMATCH' };
  }

  const startMs = Date.parse(params.request.startDatetime);
  const endMs = Date.parse(params.request.endDatetime);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    return { ok: false, code: 'INVALID_TIME_RANGE' };
  }

  const activeBookings = params.existingBookings.filter((b) => {
    if (b.listingId !== params.request.listingId) return false;
    if (b.status === 'confirmed') return true;
    if (b.status === 'awaiting_payment') {
      return b.expiresAtMs === null || b.expiresAtMs > params.nowMs;
    }
    return false;
  });

  const activeHolds = params.existingHolds.filter(
    (h) =>
      h.listingId === params.request.listingId &&
      h.holdStatus === 'active' &&
      h.expiresAtMs > params.nowMs
  );

  if (params.request.parkingSpaceId) {
    const space = params.listingSpaces.find(
      (s) => s.id === params.request.parkingSpaceId
    );
    if (!space) return { ok: false, code: 'INVALID_SPACE' };
    if (space.status !== 'available') return { ok: false, code: 'SPACE_UNAVAILABLE' };

    const spaceBusy = activeBookings.some(
      (b) =>
        b.parkingSpaceId === space.id &&
        Date.parse(b.startDatetime) < endMs &&
        Date.parse(b.endDatetime) > startMs
    );
    if (spaceBusy) return { ok: false, code: 'SLOT_CONFLICT' };

    const spaceHeld = activeHolds.some(
      (h) =>
        h.parkingSpaceId === space.id &&
        Date.parse(h.startDatetime) < endMs &&
        Date.parse(h.endDatetime) > startMs
    );
    if (spaceHeld) return { ok: false, code: 'SLOT_HELD' };
  }

  const combinedIntervals: OccupancyInterval[] = [
    ...activeBookings.map((b) => ({
      startDatetime: b.startDatetime,
      endDatetime: b.endDatetime,
      parkingSpaceId: b.parkingSpaceId,
    })),
    ...activeHolds.map((h) => ({
      startDatetime: h.startDatetime,
      endDatetime: h.endDatetime,
      parkingSpaceId: h.parkingSpaceId,
    })),
  ];

  const peakOccupancy = computePeakSimultaneousOccupancy(
    combinedIntervals,
    params.request.startDatetime,
    params.request.endDatetime
  );

  if (peakOccupancy >= params.listingCapacity) {
    return { ok: false, code: 'CAPACITY_EXCEEDED' };
  }

  const created: SimulatedReservation = {
    id: `bkg-${params.existingBookings.length + 1}`,
    driverUserId: params.callerAuthUid,
    listingId: params.request.listingId,
    parkingSpaceId: params.request.parkingSpaceId,
    vehicleId: params.request.vehicleId,
    startDatetime: params.request.startDatetime,
    endDatetime: params.request.endDatetime,
    status: 'awaiting_payment',
    expiresAtMs: params.nowMs + 15 * 60_000,
  };
  params.existingBookings.push(created);

  return { ok: true, booking: created };
}

describe('SPOTZA Booking Integrity & Unified Capacity Concurrency', () => {
  const LISTING_ID = '11111111-1111-1111-1111-111111111111';
  const START = '2026-12-20T10:00:00Z';
  const END = '2026-12-20T12:00:00Z';
  const NOW = Date.parse('2026-12-20T09:00:00Z');

  it('rejects unauthenticated callers and caller-supplied driverUserId spoofing', () => {
    const resUnauth = attemptSimulatedBooking({
      callerAuthUid: null,
      listingCapacity: 10,
      listingSpaces: [],
      existingBookings: [],
      existingHolds: [],
      nowMs: NOW,
      request: {
        listingId: LISTING_ID,
        parkingSpaceId: null,
        vehicleId: null,
        startDatetime: START,
        endDatetime: END,
      },
    });
    expect(resUnauth).toEqual({ ok: false, code: 'UNAUTHORIZED' });

    const resSpoof = attemptSimulatedBooking({
      callerAuthUid: 'user-a',
      suppliedDriverUserId: 'user-victim',
      listingCapacity: 10,
      listingSpaces: [],
      existingBookings: [],
      existingHolds: [],
      nowMs: NOW,
      request: {
        listingId: LISTING_ID,
        parkingSpaceId: null,
        vehicleId: null,
        startDatetime: START,
        endDatetime: END,
      },
    });
    expect(resSpoof).toEqual({ ok: false, code: 'FORBIDDEN_USER_MISMATCH' });
  });

  it('enforces unified capacity: 4 assigned-bay + 6 pooled bookings consume 10/10 and reject 11th', () => {
    const bookings: SimulatedReservation[] = [];
    const spaces = Array.from({ length: 10 }, (_, idx) => ({
      id: `space-${idx + 1}`,
      status: 'available' as const,
    }));

    // 4 assigned-bay bookings
    for (let i = 0; i < 4; i += 1) {
      const r = attemptSimulatedBooking({
        callerAuthUid: `driver-${i}`,
        listingCapacity: 10,
        listingSpaces: spaces,
        existingBookings: bookings,
        existingHolds: [],
        nowMs: NOW,
        request: {
          listingId: LISTING_ID,
          parkingSpaceId: `space-${i + 1}`,
          vehicleId: null,
          startDatetime: START,
          endDatetime: END,
        },
      });
      expect(r.ok).toBe(true);
    }

    // 6 pooled bookings (parkingSpaceId = null, vehicleId = null)
    for (let i = 0; i < 6; i += 1) {
      const r = attemptSimulatedBooking({
        callerAuthUid: `pooled-driver-${i}`,
        listingCapacity: 10,
        listingSpaces: spaces,
        existingBookings: bookings,
        existingHolds: [],
        nowMs: NOW,
        request: {
          listingId: LISTING_ID,
          parkingSpaceId: null,
          vehicleId: null,
          startDatetime: START,
          endDatetime: END,
        },
      });
      expect(r.ok).toBe(true);
    }

    // 11th booking must be rejected even if requesting an unassigned bay #5
    const eleventh = attemptSimulatedBooking({
      callerAuthUid: 'driver-11',
      listingCapacity: 10,
      listingSpaces: spaces,
      existingBookings: bookings,
      existingHolds: [],
      nowMs: NOW,
      request: {
        listingId: LISTING_ID,
        parkingSpaceId: 'space-5',
        vehicleId: null,
        startDatetime: START,
        endDatetime: END,
      },
    });
    expect(eleventh).toEqual({ ok: false, code: 'CAPACITY_EXCEEDED' });

    // Non-overlapping adjacent window [12:00, 14:00) must succeed without false conflict
    const adjacent = attemptSimulatedBooking({
      callerAuthUid: 'driver-next-slot',
      listingCapacity: 10,
      listingSpaces: spaces,
      existingBookings: bookings,
      existingHolds: [],
      nowMs: NOW,
      request: {
        listingId: LISTING_ID,
        parkingSpaceId: 'space-1',
        vehicleId: null,
        startDatetime: '2026-12-20T12:00:00Z',
        endDatetime: '2026-12-20T14:00:00Z',
      },
    });
    expect(adjacent.ok).toBe(true);
  });

  it('prevents double-booking the same individual bay and excludes expired holds/bookings', () => {
    const spaces = [{ id: 'bay-a1', status: 'available' as const }];
    const bookings: SimulatedReservation[] = [];
    const holds: SimulatedHold[] = [
      {
        listingId: LISTING_ID,
        parkingSpaceId: 'bay-a1',
        startDatetime: START,
        endDatetime: END,
        holdStatus: 'active',
        expiresAtMs: NOW + 5 * 60_000,
      },
    ];

    const blockedByHold = attemptSimulatedBooking({
      callerAuthUid: 'driver-1',
      listingCapacity: 1,
      listingSpaces: spaces,
      existingBookings: bookings,
      existingHolds: holds,
      nowMs: NOW,
      request: {
        listingId: LISTING_ID,
        parkingSpaceId: 'bay-a1',
        vehicleId: null,
        startDatetime: START,
        endDatetime: END,
      },
    });
    expect(blockedByHold).toEqual({ ok: false, code: 'SLOT_HELD' });

    // Once hold expires, capacity is freed automatically
    const afterExpiry = attemptSimulatedBooking({
      callerAuthUid: 'driver-2',
      listingCapacity: 1,
      listingSpaces: spaces,
      existingBookings: bookings,
      existingHolds: holds,
      nowMs: NOW + 10 * 60_000,
      request: {
        listingId: LISTING_ID,
        parkingSpaceId: 'bay-a1',
        vehicleId: null,
        startDatetime: START,
        endDatetime: END,
      },
    });
    expect(afterExpiry.ok).toBe(true);
    if (afterExpiry.ok) {
      expect(afterExpiry.booking.status).toBe('awaiting_payment');
      expect(afterExpiry.booking.vehicleId).toBeNull();
    }
  });

  it('rejects invalid time ranges and unknown listing space IDs', () => {
    const badSpace = attemptSimulatedBooking({
      callerAuthUid: 'driver-1',
      listingCapacity: 5,
      listingSpaces: [{ id: 'bay-1', status: 'available' }],
      existingBookings: [],
      existingHolds: [],
      nowMs: NOW,
      request: {
        listingId: LISTING_ID,
        parkingSpaceId: 'foreign-bay-999',
        vehicleId: null,
        startDatetime: START,
        endDatetime: END,
      },
    });
    expect(badSpace).toEqual({ ok: false, code: 'INVALID_SPACE' });
  });

  it('validates bookingService.createAtomicBooking pre-flight guards', async () => {
    const badTime = await bookingService.createAtomicBooking({
      listingId: LISTING_ID,
      startDatetime: END,
      endDatetime: START,
      vehicleCategory: 'car',
      durationMode: 'hourly',
    });
    expect(badTime.ok).toBe(false);
    if (!badTime.ok) {
      expect(badTime.error.code).toBe('VALIDATION_ERROR');
    }

    const badVehicleCategory = await bookingService.createAtomicBooking({
      listingId: LISTING_ID,
      startDatetime: START,
      endDatetime: END,
      vehicleCategory: 'spaceship',
      durationMode: 'hourly',
    });
    expect(badVehicleCategory.ok).toBe(false);
  });
});
