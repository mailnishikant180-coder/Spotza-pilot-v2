import { Badge, Card, Divider } from '@/src/components';
import type {
  BookingDurationMode,
  DemoParkingSpace,
  DemoVehicle,
} from '../types/driver.types';
import {
  calculateEstimatedBookingPrice,
  formatCurrency,
} from '../utils/parkingFilters';

export interface BookingSummaryProps {
  space: DemoParkingSpace;
  selectedVehicle: DemoVehicle | null;
  entryDate: string;
  entryTime: string;
  durationHours: number;
  durationMode?: BookingDurationMode;
}

export function BookingSummary({
  space,
  selectedVehicle,
  entryDate,
  entryTime,
  durationHours,
  durationMode = 'hourly',
}: BookingSummaryProps) {
  const estimate = calculateEstimatedBookingPrice(
    space.hourlyRate,
    space.dailyCap,
    durationHours,
    durationMode,
    space.monthlyRate
  );

  const durationText =
    durationMode === 'monthly'
      ? '1 Month (Demo Pass)'
      : durationMode === 'weekly'
        ? '1 Week (Weekly Pass Preview)'
        : durationMode === 'daily'
          ? '24 hours (Daily Cap)'
          : durationMode === 'custom'
            ? `Custom (${durationHours} ${durationHours === 1 ? 'hour' : 'hours'})`
            : `${durationHours} ${durationHours === 1 ? 'hour' : 'hours'}`;

  return (
    <Card
      header={
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-base font-bold text-[var(--spotza-deep-forest)]">
            Booking Summary
          </h3>
          <Badge variant="warning" showIcon={false}>
            Estimate Preview
          </Badge>
        </div>
      }
    >
      <div className="space-y-3 text-sm">
        <div className="flex items-start justify-between gap-3">
          <span className="text-[var(--spotza-text-secondary)]">Parking Space</span>
          <span className="text-right font-semibold text-[var(--spotza-deep-forest)]">
            {space.name}
          </span>
        </div>

        <div className="flex items-start justify-between gap-3">
          <span className="text-[var(--spotza-text-secondary)]">Vehicle</span>
          <span className="text-right font-semibold text-[var(--spotza-deep-forest)]">
            {selectedVehicle ? selectedVehicle.label : 'No vehicle selected'}
          </span>
        </div>

        <div className="flex items-start justify-between gap-3">
          <span className="text-[var(--spotza-text-secondary)]">Entry Schedule</span>
          <span className="text-right font-semibold tabular-nums text-[var(--spotza-deep-forest)]">
            {entryDate} at {entryTime}
          </span>
        </div>

        <div className="flex items-start justify-between gap-3">
          <span className="text-[var(--spotza-text-secondary)]">Duration</span>
          <span className="text-right font-semibold tabular-nums text-[var(--spotza-deep-forest)]">
            {durationText}
          </span>
        </div>

        <Divider spacing="sm" />

        <div className="flex items-center justify-between gap-3">
          <span className="text-[var(--spotza-text-secondary)]">
            Estimated Space Rate ({estimate.rateLabel})
          </span>
          <span className="font-semibold tabular-nums">
            {formatCurrency(estimate.subtotal)}
          </span>
        </div>

        {estimate.cappedApplied && (
          <p className="text-xs font-medium text-[var(--spotza-secondary-green)]">
            Demo daily cap ({formatCurrency(space.dailyCap)}) applied.
          </p>
        )}

        <div className="flex items-center justify-between gap-3">
          <span className="text-[var(--spotza-text-secondary)]">
            Estimated Service Fee (Demo)
          </span>
          <span className="font-semibold tabular-nums">
            {formatCurrency(estimate.serviceEstimate)}
          </span>
        </div>

        <Divider spacing="sm" />

        <div className="flex items-center justify-between gap-3">
          <span className="text-base font-bold text-[var(--spotza-deep-forest)]">
            Estimated Total
          </span>
          <span className="text-xl font-extrabold tabular-nums text-[var(--spotza-deep-forest)]">
            {formatCurrency(estimate.total)}
          </span>
        </div>

        <p className="pt-1 text-xs leading-relaxed text-[var(--spotza-text-secondary)]">
          Preview calculation only. No payment is processed and no live parking
          spot is reserved.
        </p>
      </div>
    </Card>
  );
}
