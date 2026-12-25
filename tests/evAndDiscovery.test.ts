import { describe, expect, it } from 'bun:test';
import { DEMO_PARKING_SPACES } from '../src/pages/driver/data/demoDriverData';
import type { ParkingFilterCriteria } from '../src/pages/driver/types/driver.types';
import { filterAndSortParkingSpaces } from '../src/pages/driver/utils/parkingFilters';
import {
  calculateEvSessionEstimate,
  summarizeEvChargers,
} from '../src/services';

describe('SPOTZA EV Charger Inventory & Discovery Filtering', () => {
  const defaultFilters: ParkingFilterCriteria = {
    vehicleCategory: 'all',
    maxHourlyRate: null,
    radiusKm: null,
    coverage: 'all',
    evChargingOnly: false,
    securityOnly: false,
    twentyFourHourOnly: false,
    sortBy: 'recommended',
  };

  it('distinguishes EV facility presence from operational status and live availability', () => {
    const busySummary = summarizeEvChargers(true, [
      {
        operational_status: 'operational',
        availability_status: 'in_use',
        max_power_kw: 22,
        connector_type: 'type_2',
        hardware_integration_status: 'unconnected_manual',
      },
      {
        operational_status: 'maintenance',
        availability_status: 'unavailable',
        max_power_kw: 50,
        connector_type: 'ccs2',
        hardware_integration_status: 'unconnected_manual',
      },
    ]);

    expect(busySummary.hasEvFacility).toBe(true);
    expect(busySummary.operationalChargersCount).toBe(1);
    expect(busySummary.availableChargersNowCount).toBe(0);
    expect(busySummary.maxPowerKw).toBe(22);
    expect(busySummary.requiresManualAvailabilitySync).toBe(true);
    expect(busySummary.availabilityModeLabel).toBe(
      'EV Chargers Currently Busy / Offline'
    );

    const readySummary = summarizeEvChargers(true, [
      {
        operational_status: 'operational',
        availability_status: 'available',
        max_power_kw: 60,
        connector_type: 'ccs2',
        hardware_integration_status: 'unconnected_manual',
      },
    ]);
    expect(readySummary.availableChargersNowCount).toBe(1);
    expect(readySummary.availabilityModeLabel).toBe('EV Charger Available Now');

    const unconfiguredSummary = summarizeEvChargers(true, []);
    expect(unconfiguredSummary.availabilityModeLabel).toBe(
      'Facility Listed (Chargers Unconfigured)'
    );

    const nonEvSummary = summarizeEvChargers(false, []);
    expect(nonEvSummary.hasEvFacility).toBe(false);
    expect(nonEvSummary.availabilityModeLabel).toBe('No EV Charging');
  });

  it('computes EV charging session estimates across billing modes', () => {
    expect(
      calculateEvSessionEstimate(
        { billing_mode: 'per_kwh', rate_amount: 18, is_active: true },
        2,
        15
      )
    ).toBe(270);
    expect(
      calculateEvSessionEstimate(
        { billing_mode: 'per_hour', rate_amount: 120, is_active: true },
        3
      )
    ).toBe(360);
    expect(
      calculateEvSessionEstimate(
        { billing_mode: 'flat_session', rate_amount: 199, is_active: true },
        4
      )
    ).toBe(199);
    expect(
      calculateEvSessionEstimate(
        { billing_mode: 'included_in_parking', rate_amount: 50, is_active: true },
        4
      )
    ).toBe(0);
  });

  it('filters EV and non-EV parking listings accurately without breaking non-EV discovery', () => {
    const allResults = filterAndSortParkingSpaces(
      DEMO_PARKING_SPACES,
      '',
      defaultFilters
    );
    expect(allResults.length).toBe(DEMO_PARKING_SPACES.length);

    const evOnlyResults = filterAndSortParkingSpaces(DEMO_PARKING_SPACES, '', {
      ...defaultFilters,
      evChargingOnly: true,
    });
    expect(evOnlyResults.length).toBeGreaterThan(0);
    expect(evOnlyResults.length).toBeLessThanOrEqual(allResults.length);
    for (const spot of evOnlyResults) {
      expect(spot.facilities.includes('ev-charging')).toBe(true);
    }

    const secured24hResults = filterAndSortParkingSpaces(
      DEMO_PARKING_SPACES,
      '',
      {
        ...defaultFilters,
        securityOnly: true,
        twentyFourHourOnly: true,
      }
    );
    for (const spot of secured24hResults) {
      expect(spot.facilities.includes('24-hour-access')).toBe(true);
      expect(
        spot.facilities.includes('cctv-security') ||
          spot.facilities.includes('gated-entry')
      ).toBe(true);
    }
  });
});
