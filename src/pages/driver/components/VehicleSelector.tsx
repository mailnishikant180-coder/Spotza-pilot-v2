import { Bike, Car, CarFront, Truck } from 'lucide-react';
import { Badge, Button } from '@/src/components';
import { cn } from '@/src/utils/cn';
import { VEHICLE_CATEGORY_LABELS } from '../data/demoDriverData';
import type { DemoVehicle, VehicleCategory } from '../types/driver.types';

export interface VehicleSelectorProps {
  vehicles: readonly DemoVehicle[];
  selectedVehicleId: string | null;
  onSelectVehicle: (vehicle: DemoVehicle) => void;
  onManageVehicles?: () => void;
  label?: string;
}

function getVehicleIcon(category: VehicleCategory) {
  switch (category) {
    case 'two-wheeler':
      return Bike;
    case 'suv':
      return CarFront;
    case 'commercial':
      return Truck;
    case 'car':
    default:
      return Car;
  }
}

export function VehicleSelector({
  vehicles,
  selectedVehicleId,
  onSelectVehicle,
  onManageVehicles,
  label = 'Select Demo Vehicle',
}: VehicleSelectorProps) {
  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-semibold text-[var(--spotza-text-primary)]">
          {label}
        </span>
        {onManageVehicles && (
          <Button variant="ghost" size="sm" onClick={onManageVehicles}>
            Manage Vehicles
          </Button>
        )}
      </div>

      {vehicles.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[var(--spotza-deep-forest)]/20 bg-[var(--spotza-warm-white)] p-4 text-xs text-[var(--spotza-text-secondary)]">
          No demo vehicles saved. Use Manage Vehicles to add one locally.
        </div>
      ) : (
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {vehicles.map((vehicle) => {
            const selected = vehicle.id === selectedVehicleId;
            const Icon = getVehicleIcon(vehicle.category);

            return (
              <button
                key={vehicle.id}
                type="button"
                onClick={() => onSelectVehicle(vehicle)}
                aria-pressed={selected}
                className={cn(
                  'flex min-h-[56px] w-full items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-colors',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--spotza-emerald)] focus-visible:ring-offset-2',
                  selected
                    ? 'border-[var(--spotza-emerald)] bg-[var(--spotza-mint)]/65 text-[var(--spotza-deep-forest)]'
                    : 'border-[var(--spotza-deep-forest)]/12 bg-[var(--spotza-white)] text-[var(--spotza-text-primary)] hover:border-[var(--spotza-deep-forest)]/30'
                )}
              >
                <span className="flex min-w-0 items-center gap-3">
                  <span
                    aria-hidden="true"
                    className={cn(
                      'inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg',
                      selected
                        ? 'bg-[var(--spotza-emerald)] text-[var(--spotza-deep-forest)]'
                        : 'bg-[var(--spotza-warm-white)] text-[var(--spotza-secondary-green)]'
                    )}
                  >
                    <Icon className="h-4 w-4" />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-bold">
                      {vehicle.label}
                    </span>
                    <span className="block truncate text-xs text-[var(--spotza-text-secondary)]">
                      {VEHICLE_CATEGORY_LABELS[vehicle.category]} · {vehicle.platePlaceholder}
                    </span>
                  </span>
                </span>

                {vehicle.isDefault && (
                  <Badge variant="success" showIcon={false}>
                    Default
                  </Badge>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
