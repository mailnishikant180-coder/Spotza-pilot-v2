import { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Info,
  MapPin,
  Navigation,
} from 'lucide-react';
import { Alert, Badge } from '@/src/components';
import { buildDirectionsSummary } from '@/src/services/locationService';
import type { Coordinates } from '@/src/types/location';
import { cn } from '@/src/utils/cn';

export interface ExternalDirectionsControlProps {
  destination: Partial<Coordinates> | null | undefined;
  origin?: Partial<Coordinates> | null | undefined;
  destinationLabel?: string | null;
  entranceDescription?: string | null;
  compact?: boolean;
  className?: string;
}

export function ExternalDirectionsControl({
  destination,
  origin,
  destinationLabel,
  entranceDescription,
  compact = false,
  className,
}: ExternalDirectionsControlProps) {
  const [showAlternatives, setShowAlternatives] = useState(false);

  const summary = useMemo(
    () =>
      buildDirectionsSummary({
        destination,
        origin,
        destinationLabel,
      }),
    [destination, destinationLabel, origin]
  );

  if (!summary.isAvailable || !summary.googleMapsUrl || !summary.destination) {
    if (compact) {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-warm-white)] px-3 py-2 text-xs font-semibold text-[var(--spotza-text-secondary)]">
          <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          Coordinates unavailable for directions
        </span>
      );
    }

    return (
      <Alert variant="warning" title="External Directions Unavailable">
        Valid parking entrance coordinates are not available for this listing, so
        SPOTZA cannot launch external navigation without fabricating a location.
      </Alert>
    );
  }

  if (compact) {
    return (
      <div className={cn('space-y-2', className)}>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href={summary.googleMapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl bg-[var(--spotza-emerald)] px-4 py-2 text-xs font-bold text-[var(--spotza-deep-forest)] shadow-xs transition-colors hover:bg-[#19b372] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--spotza-emerald)]"
          >
            <Navigation className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Get Directions
            <ExternalLink className="h-3 w-3 shrink-0 opacity-80" aria-hidden="true" />
          </a>

          <button
            type="button"
            onClick={() => setShowAlternatives((prev) => !prev)}
            aria-expanded={showAlternatives}
            className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-white)] px-3 py-2 text-xs font-semibold text-[var(--spotza-deep-forest)] transition-colors hover:border-[var(--spotza-emerald)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--spotza-emerald)]"
          >
            Other Apps
            {showAlternatives ? (
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
        </div>

        {showAlternatives && (
          <div className="flex flex-wrap gap-2">
            {summary.alternatives.map((alt) => (
              <a
                key={alt.id}
                href={alt.href}
                target={alt.id === 'geo-uri' ? undefined : '_blank'}
                rel={alt.id === 'geo-uri' ? undefined : 'noopener noreferrer'}
                className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[var(--spotza-border-subtle)] bg-[var(--spotza-warm-white)] px-2.5 py-1 text-[11px] font-semibold text-[var(--spotza-deep-forest)] transition-colors hover:border-[var(--spotza-emerald)]"
              >
                {alt.label}
                <ExternalLink className="h-3 w-3 opacity-70" aria-hidden="true" />
              </a>
            ))}
          </div>
        )}

        <p className="text-[11px] leading-relaxed text-[var(--spotza-text-secondary)]">
          Opens Google Maps externally (app or browser). SPOTZA shows straight-line
          distance{summary.hasOrigin ? ` (${summary.straightLineLabel})` : ''}; actual
          road distance and travel time are provided by Google Maps.
        </p>
      </div>
    );
  }

  return (
    <div
      className={cn(
        'space-y-3 rounded-2xl border border-[var(--spotza-emerald)]/25 bg-[var(--spotza-warm-white)] p-4',
        className
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-bold text-[var(--spotza-deep-forest)]">
              External Driving Directions
            </h3>
            <Badge variant="success" showIcon={false}>
              No Paid API Required
            </Badge>
          </div>
          <p className="font-mono text-xs text-[var(--spotza-text-secondary)] tabular-nums">
            Entrance Destination: {summary.destination.latitude.toFixed(6)},{' '}
            {summary.destination.longitude.toFixed(6)}
          </p>
          {entranceDescription && (
            <p className="text-xs text-[var(--spotza-secondary-green)]">
              {entranceDescription}
            </p>
          )}
        </div>

        {summary.hasOrigin && summary.straightLineMeters !== null && (
          <Badge variant="info" showIcon={false}>
            {summary.straightLineLabel} straight-line
          </Badge>
        )}
      </div>

      <p className="text-xs leading-relaxed text-[var(--spotza-text-secondary)]">
        {summary.originNote}
      </p>

      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
        <a
          href={summary.googleMapsUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-[var(--spotza-emerald)] px-4 py-2.5 text-sm font-bold text-[var(--spotza-deep-forest)] shadow-xs transition-colors hover:bg-[#19b372] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--spotza-emerald)] focus-visible:ring-offset-2"
        >
          <Navigation className="h-4 w-4 shrink-0" aria-hidden="true" />
          Get Directions in Google Maps
          <ExternalLink className="h-3.5 w-3.5 shrink-0 opacity-80" aria-hidden="true" />
        </a>

        <button
          type="button"
          onClick={() => setShowAlternatives((prev) => !prev)}
          aria-expanded={showAlternatives}
          className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[var(--spotza-deep-forest)]/20 bg-[var(--spotza-white)] px-3.5 py-2 text-xs font-bold text-[var(--spotza-deep-forest)] transition-colors hover:border-[var(--spotza-emerald)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--spotza-emerald)]"
        >
          Other Navigation Apps
          {showAlternatives ? (
            <ChevronUp className="h-4 w-4" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
      </div>

      {showAlternatives && (
        <div className="grid gap-2 pt-1 sm:grid-cols-3">
          {summary.alternatives.map((alt) => (
            <a
              key={alt.id}
              href={alt.href}
              target={alt.id === 'geo-uri' ? undefined : '_blank'}
              rel={alt.id === 'geo-uri' ? undefined : 'noopener noreferrer'}
              className="flex flex-col rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-white)] p-2.5 transition-colors hover:border-[var(--spotza-emerald)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--spotza-emerald)]"
            >
              <span className="inline-flex items-center justify-between text-xs font-bold text-[var(--spotza-deep-forest)]">
                {alt.label}
                <ExternalLink className="h-3 w-3 opacity-70" aria-hidden="true" />
              </span>
              <span className="mt-0.5 text-[11px] text-[var(--spotza-text-secondary)]">
                {alt.description}
              </span>
            </a>
          ))}
        </div>
      )}

      <p className="flex items-start gap-1.5 rounded-xl bg-[var(--spotza-white)] px-3 py-2 text-[11px] leading-relaxed text-[var(--spotza-text-secondary)]">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--spotza-emerald)]" aria-hidden="true" />
        <span>
          <strong>Distance vs. Route Notice:</strong> Straight-line distances displayed
          in SPOTZA are Haversine geographic estimates. Actual driving distance,
          turn-by-turn directions, and travel time are calculated externally by Google
          Maps or your chosen navigation app.
        </span>
      </p>
    </div>
  );
}
