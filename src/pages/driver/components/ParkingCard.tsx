import { useState } from 'react';
import { Bookmark, MapPin, ShieldCheck, Zap } from 'lucide-react';
import { Badge, Button, Card, IconButton } from '@/src/components';
import { cn } from '@/src/utils/cn';
import { FACILITY_LABELS } from '../data/demoDriverData';
import type {
  DemoAvailabilityStatus,
  DemoParkingSpace,
} from '../types/driver.types';
import { formatCurrency } from '../utils/parkingFilters';

export interface ParkingCardProps {
  space: DemoParkingSpace;
  distanceLabel?: string;
  isSaved: boolean;
  onToggleSave: (parkingId: string) => void;
  onSelect: (parkingId: string) => void;
  actionLabel?: string;
}

function getAvailabilityBadgeVariant(status: DemoAvailabilityStatus) {
  switch (status) {
    case 'available':
      return 'success' as const;
    case 'limited':
      return 'warning' as const;
    case 'full':
    default:
      return 'error' as const;
  }
}

export function ParkingCard({
  space,
  distanceLabel,
  isSaved,
  onToggleSave,
  onSelect,
  actionLabel = 'Quick Book & Details',
}: ParkingCardProps) {
  const [imageError, setImageError] = useState(false);

  const facilitySummary = space.facilities
    .slice(0, 3)
    .map((facility) => FACILITY_LABELS[facility]);

  return (
    <Card
      padding="none"
      className="flex h-full flex-col justify-between transition-shadow duration-150 hover:shadow-[0_10px_28px_rgba(16,45,37,0.08)]"
    >
      <div>
        <div className="relative aspect-[4/3] w-full overflow-hidden bg-[var(--spotza-deep-forest)]/10">
          {!imageError ? (
            <img
              src={space.imageUrl}
              alt={`${space.name} demo parking location`}
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              onError={() => setImageError(true)}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-[var(--spotza-deep-forest)] to-[var(--spotza-secondary-green)] p-6 text-center text-[var(--spotza-mint)]">
              <MapPin className="mb-2 h-7 w-7 text-[var(--spotza-emerald)]" />
              <span className="text-sm font-bold">{space.name}</span>
              <span className="mt-1 text-xs opacity-80">{space.parkingType}</span>
            </div>
          )}

          <div className="absolute inset-x-3 top-3 flex items-start justify-between gap-2">
            <Badge
              variant={getAvailabilityBadgeVariant(space.availabilityStatus)}
              className="shadow-sm"
            >
              {space.availabilityLabel}
            </Badge>

            <IconButton
              ariaLabel={isSaved ? `Remove ${space.name} from saved` : `Save ${space.name}`}
              aria-pressed={isSaved}
              variant="default"
              size="sm"
              onClick={() => onToggleSave(space.id)}
              className={cn(
                'bg-[var(--spotza-white)]/95 shadow-sm',
                isSaved && 'bg-[var(--spotza-mint)] text-[var(--spotza-deep-forest)]'
              )}
              icon={
                <Bookmark
                  className={cn(
                    'h-4 w-4',
                    isSaved && 'fill-[var(--spotza-emerald)] text-[var(--spotza-deep-forest)]'
                  )}
                />
              }
            />
          </div>
        </div>

        <div className="space-y-3 p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="truncate text-base font-bold text-[var(--spotza-deep-forest)]">
                {space.name}
              </h3>
              <p className="mt-0.5 flex items-center gap-1.5 text-xs font-medium text-[var(--spotza-text-secondary)]">
                <MapPin className="h-3.5 w-3.5 shrink-0 text-[var(--spotza-emerald)]" aria-hidden="true" />
                <span className="truncate tabular-nums">
                  {space.locality}, {space.city} ·{' '}
                  {distanceLabel
                    ? `${distanceLabel} straight-line`
                    : `${space.distanceKm.toFixed(1)} km (demo)`}
                </span>
              </p>
            </div>

            <div className="shrink-0 text-right">
              <p className="text-lg font-extrabold tabular-nums text-[var(--spotza-deep-forest)]">
                {formatCurrency(space.hourlyRate)}
                <span className="text-xs font-medium text-[var(--spotza-text-secondary)]">
                  /hr
                </span>
              </p>
              {typeof space.monthlyRate === 'number' && (
                <p className="text-[11px] font-semibold tabular-nums text-[var(--spotza-secondary-green)]">
                  {formatCurrency(space.monthlyRate)}/mo
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={space.coverage === 'covered' ? 'success' : 'info'} showIcon={false}>
              {space.coverage === 'covered' ? 'Covered' : 'Uncovered'}
            </Badge>
            <span className="text-xs font-medium text-[var(--spotza-text-secondary)]">
              {space.parkingType}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--spotza-text-secondary)]">
            {space.facilities.includes('ev-charging') && (
              <span className="inline-flex items-center gap-1 font-medium text-[var(--spotza-secondary-green)]">
                <Zap className="h-3.5 w-3.5 text-[var(--spotza-emerald)]" aria-hidden="true" />
                EV Ready
              </span>
            )}
            {space.facilities.includes('cctv-security') && (
              <span className="inline-flex items-center gap-1 font-medium text-[var(--spotza-secondary-green)]">
                <ShieldCheck className="h-3.5 w-3.5 text-[var(--spotza-emerald)]" aria-hidden="true" />
                Secured
              </span>
            )}
            {facilitySummary.map((label, idx) => (
              <span key={label}>
                {(idx > 0 ||
                  space.facilities.includes('ev-charging') ||
                  space.facilities.includes('cctv-security')) && (
                  <span aria-hidden="true" className="mr-2">
                    ·
                  </span>
                )}
                {label}
              </span>
            ))}
          </div>
        </div>
      </div>

      <div className="border-t border-[var(--spotza-border-subtle)] px-5 py-4">
        <Button
          variant="secondary"
          size="sm"
          fullWidth
          onClick={() => onSelect(space.id)}
        >
          {actionLabel}
        </Button>
      </div>
    </Card>
  );
}
