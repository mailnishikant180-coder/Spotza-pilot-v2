import { SlidersHorizontal } from 'lucide-react';
import {
  Button,
  Checkbox,
  Divider,
  Select,
  type SelectOption,
} from '@/src/components';
import { VEHICLE_CATEGORY_LABELS } from '../data/demoDriverData';
import type {
  ParkingCoverageType,
  ParkingFilterCriteria,
  ParkingSortOption,
  VehicleCategory,
} from '../types/driver.types';

const VEHICLE_FILTER_OPTIONS: readonly SelectOption[] = [
  { value: 'all', label: 'All compatible vehicles' },
  { value: 'two-wheeler', label: VEHICLE_CATEGORY_LABELS['two-wheeler'] },
  { value: 'car', label: VEHICLE_CATEGORY_LABELS.car },
  { value: 'suv', label: VEHICLE_CATEGORY_LABELS.suv },
  { value: 'commercial', label: VEHICLE_CATEGORY_LABELS.commercial },
];

const PRICE_RANGE_OPTIONS: readonly SelectOption[] = [
  { value: 'any', label: 'Any hourly rate' },
  { value: '3.5', label: 'Up to $3.50 / hr' },
  { value: '5', label: 'Up to $5.00 / hr' },
  { value: '6.5', label: 'Up to $6.50 / hr' },
];

const RADIUS_OPTIONS: readonly SelectOption[] = [
  { value: 'any', label: 'Any distance' },
  { value: '1', label: 'Within 1 km (straight-line)' },
  { value: '2', label: 'Within 2 km (straight-line)' },
  { value: '5', label: 'Within 5 km (straight-line)' },
  { value: '10', label: 'Within 10 km (straight-line)' },
  { value: '25', label: 'Within 25 km (Delhi NCR)' },
];

const COVERAGE_OPTIONS: readonly SelectOption[] = [
  { value: 'all', label: 'Covered & Uncovered' },
  { value: 'covered', label: 'Covered Parking Only' },
  { value: 'uncovered', label: 'Uncovered Parking Only' },
];

const SORT_OPTIONS: readonly SelectOption[] = [
  { value: 'recommended', label: 'Recommended (Demo)' },
  { value: 'distance-asc', label: 'Nearest Parking First' },
  { value: 'availability', label: 'Availability First (Demo)' },
  { value: 'price-asc', label: 'Price: Low to High' },
  { value: 'price-desc', label: 'Price: High to Low' },
];

export interface ParkingFiltersProps {
  filters: ParkingFilterCriteria;
  onChange: (patch: Partial<ParkingFilterCriteria>) => void;
  onReset: () => void;
  resultCount: number;
}

export function ParkingFilters({
  filters,
  onChange,
  onReset,
  resultCount,
}: ParkingFiltersProps) {
  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <SlidersHorizontal
            className="h-4 w-4 text-[var(--spotza-emerald)]"
            aria-hidden="true"
          />
          <h2 className="text-base font-bold text-[var(--spotza-deep-forest)]">
            Filter &amp; Sort
          </h2>
        </div>
        <span className="text-xs font-semibold tabular-nums text-[var(--spotza-text-secondary)]">
          {resultCount} demo {resultCount === 1 ? 'result' : 'results'}
        </span>
      </div>

      <Select
        label="Sort By"
        options={SORT_OPTIONS}
        value={filters.sortBy}
        onChange={(e) =>
          onChange({ sortBy: e.target.value as ParkingSortOption })
        }
      />

      <Divider spacing="none" />

      <div className="space-y-4">
        <Select
          label="Search Radius"
          options={RADIUS_OPTIONS}
          value={filters.radiusKm === null ? 'any' : String(filters.radiusKm)}
          onChange={(e) =>
            onChange({
              radiusKm:
                e.target.value === 'any' ? null : Number(e.target.value),
            })
          }
        />

        <Select
          label="Vehicle Compatibility"
          options={VEHICLE_FILTER_OPTIONS}
          value={filters.vehicleCategory}
          onChange={(e) =>
            onChange({
              vehicleCategory: e.target.value as VehicleCategory | 'all',
            })
          }
        />

        <Select
          label="Hourly Price Range"
          options={PRICE_RANGE_OPTIONS}
          value={
            filters.maxHourlyRate === null ? 'any' : String(filters.maxHourlyRate)
          }
          onChange={(e) =>
            onChange({
              maxHourlyRate:
                e.target.value === 'any' ? null : Number(e.target.value),
            })
          }
        />

        <Select
          label="Parking Structure"
          options={COVERAGE_OPTIONS}
          value={filters.coverage}
          onChange={(e) =>
            onChange({
              coverage: e.target.value as ParkingCoverageType | 'all',
            })
          }
        />
      </div>

      <Divider spacing="none" />

      <div className="space-y-1">
        <p className="mb-1 text-xs font-bold text-[var(--spotza-text-secondary)]">
          Facilities &amp; Access
        </p>

        <Checkbox
          label="EV charging available"
          checked={filters.evChargingOnly}
          onChange={(e) => onChange({ evChargingOnly: e.target.checked })}
        />

        <Checkbox
          label="Security facilities (CCTV / Gated)"
          checked={filters.securityOnly}
          onChange={(e) => onChange({ securityOnly: e.target.checked })}
        />

        <Checkbox
          label="24-hour access"
          checked={filters.twentyFourHourOnly}
          onChange={(e) => onChange({ twentyFourHourOnly: e.target.checked })}
        />
      </div>

      <Button variant="outline" size="sm" fullWidth onClick={onReset}>
        Reset All Filters
      </Button>
    </div>
  );
}
