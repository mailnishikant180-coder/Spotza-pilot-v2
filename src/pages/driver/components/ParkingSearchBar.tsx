import { useEffect, useMemo, useRef, useState, type FormEvent, type RefObject } from 'react';
import { Globe, MapPin, Search } from 'lucide-react';
import { useAuth } from '@/src/app/AuthContext';
import { Button, Input, Select, type SelectOption } from '@/src/components';
import {
  isPaidGeocodingEnabled,
  searchAddressWithGate,
  searchLocalNcrPresets,
} from '@/src/services/locationService';
import type { DelhiNcrLocalityPreset, ForwardGeocodeResult } from '@/src/types/location';
import { VEHICLE_CATEGORY_LABELS } from '../data/demoDriverData';
import type {
  DriverSearchCriteria,
  VehicleCategory,
} from '../types/driver.types';

const ARRIVAL_TIME_OPTIONS: readonly SelectOption[] = [
  { value: '07:00', label: '07:00 AM' },
  { value: '08:00', label: '08:00 AM' },
  { value: '09:00', label: '09:00 AM' },
  { value: '10:00', label: '10:00 AM' },
  { value: '12:00', label: '12:00 PM' },
  { value: '14:00', label: '02:00 PM' },
  { value: '16:00', label: '04:00 PM' },
  { value: '18:00', label: '06:00 PM' },
  { value: '20:00', label: '08:00 PM' },
];

const VEHICLE_OPTIONS: readonly SelectOption[] = [
  { value: 'all', label: 'All vehicle types' },
  { value: 'two-wheeler', label: VEHICLE_CATEGORY_LABELS['two-wheeler'] },
  { value: 'car', label: VEHICLE_CATEGORY_LABELS.car },
  { value: 'suv', label: VEHICLE_CATEGORY_LABELS.suv },
  { value: 'commercial', label: VEHICLE_CATEGORY_LABELS.commercial },
];

export interface ParkingSearchBarProps {
  criteria: DriverSearchCriteria;
  onChange: (patch: Partial<DriverSearchCriteria>) => void;
  onSubmit: () => void;
  onSelectLocalityPreset?: (preset: DelhiNcrLocalityPreset) => void;
  onSelectGeocodeResult?: (result: ForwardGeocodeResult) => void;
  submitLabel?: string;
  compact?: boolean;
  locationInputRef?: RefObject<HTMLInputElement | null>;
}

export function ParkingSearchBar({
  criteria,
  onChange,
  onSubmit,
  onSelectLocalityPreset,
  onSelectGeocodeResult,
  submitLabel = 'Search Spots',
  compact = false,
  locationInputRef,
}: ParkingSearchBarProps) {
  const { featureFlags } = useAuth();
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [addressLookupNotice, setAddressLookupNotice] = useState<string | null>(
    null
  );
  const [externalResults, setExternalResults] = useState<
    readonly ForwardGeocodeResult[]
  >([]);
  const [isLookingUpAddress, setIsLookingUpAddress] = useState(false);
  const blurTimeoutRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (blurTimeoutRef.current !== null) {
        window.clearTimeout(blurTimeoutRef.current);
      }
    };
  }, []);

  const localSuggestions = useMemo(
    () => searchLocalNcrPresets(criteria.location).slice(0, 5),
    [criteria.location]
  );

  const geocodingGate = isPaidGeocodingEnabled(featureFlags);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setShowSuggestions(false);
    onSubmit();
  };

  const handleAddressLookup = async () => {
    setAddressLookupNotice(null);
    if (!geocodingGate.allowed) {
      setAddressLookupNotice(geocodingGate.reason);
      return;
    }
    setIsLookingUpAddress(true);
    const outcome = await searchAddressWithGate(criteria.location, {
      featureFlags,
      allowSessionCache: false,
    });
    if (!mountedRef.current) return;
    setIsLookingUpAddress(false);

    if (!outcome.ok) {
      setAddressLookupNotice(
        outcome.message ?? 'Address lookup unavailable. Select a local area or continue manually.'
      );
      setExternalResults([]);
      return;
    }

    setExternalResults(outcome.data ?? []);
    if (!outcome.data || outcome.data.length === 0) {
      setAddressLookupNotice(
        'No external address matches returned. You can still search manually or select a Delhi NCR preset.'
      );
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <div
        className={
          compact
            ? 'grid gap-3 md:grid-cols-2 lg:grid-cols-12 lg:items-end'
            : 'grid gap-4 sm:grid-cols-2'
        }
      >
        <div className={compact ? 'relative lg:col-span-4' : 'relative sm:col-span-2'}>
          <Input
            ref={locationInputRef}
            label={
              criteria.searchMode === 'nearby'
                ? 'Manual Location Override'
                : 'Area, Locality, Landmark or Address'
            }
            placeholder="Nehru Place, Kalkaji, Cyber City, Sector 18, 110019..."
            value={criteria.location}
            onFocus={() => setShowSuggestions(true)}
            onBlur={() => {
              if (blurTimeoutRef.current !== null) {
                window.clearTimeout(blurTimeoutRef.current);
              }
              blurTimeoutRef.current = window.setTimeout(() => {
                setShowSuggestions(false);
                blurTimeoutRef.current = null;
              }, 180);
            }}
            onChange={(e) => {
              setAddressLookupNotice(null);
              setExternalResults([]);
              setShowSuggestions(true);
              onChange({
                location: e.target.value,
                searchMode: e.target.value.trim() ? 'manual' : criteria.searchMode,
              });
            }}
            leftIcon={<MapPin className="h-4 w-4" />}
          />

          {showSuggestions && localSuggestions.length > 0 && (
            <div className="absolute right-0 left-0 z-30 mt-1 rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-white)] p-1.5 shadow-lg">
              <p className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-[var(--spotza-text-secondary)]">
                Delhi NCR Areas &amp; Landmarks
              </p>
              {localSuggestions.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    onChange({
                      location: preset.locality,
                      searchMode: 'manual',
                    });
                    onSelectLocalityPreset?.(preset);
                    setShowSuggestions(false);
                  }}
                  className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors hover:bg-[var(--spotza-mint)]/50"
                >
                  <div>
                    <p className="font-bold text-[var(--spotza-deep-forest)]">
                      {preset.name}
                    </p>
                    <p className="text-[11px] text-[var(--spotza-text-secondary)]">
                      {preset.landmark} · {preset.city} {preset.pincode}
                    </p>
                  </div>
                  <span className="text-[10px] font-semibold text-[var(--spotza-secondary-green)]">
                    Select
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className={compact ? 'lg:col-span-2' : ''}>
          <Input
            label="Entry Date"
            type="date"
            value={criteria.date}
            onChange={(e) => onChange({ date: e.target.value })}
          />
        </div>

        <div className={compact ? 'lg:col-span-2' : ''}>
          <Select
            label="Arrival Time"
            options={ARRIVAL_TIME_OPTIONS}
            value={criteria.arrivalTime}
            onChange={(e) => onChange({ arrivalTime: e.target.value })}
          />
        </div>

        <div className={compact ? 'lg:col-span-2' : 'sm:col-span-2'}>
          <Select
            label="Vehicle Type"
            options={VEHICLE_OPTIONS}
            value={criteria.vehicleCategory}
            onChange={(e) =>
              onChange({
                vehicleCategory: e.target.value as VehicleCategory | 'all',
              })
            }
          />
        </div>

        <div className={compact ? 'lg:col-span-2' : 'sm:col-span-2'}>
          <Button
            type="submit"
            variant="primary"
            fullWidth
            leftIcon={<Search className="h-4 w-4" />}
          >
            {submitLabel}
          </Button>
        </div>
      </div>

      {/* Optional Provider-Gated Address Search */}
      {criteria.location.trim().length >= 3 && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <button
            type="button"
            disabled={isLookingUpAddress}
            onClick={() => void handleAddressLookup()}
            className="inline-flex items-center gap-1.5 font-semibold text-[var(--spotza-secondary-green)] underline-offset-2 hover:underline disabled:opacity-60"
          >
            <Globe className="h-3.5 w-3.5" />
            {isLookingUpAddress
              ? 'Checking address lookup service...'
              : geocodingGate.allowed
                ? `Search full address "${criteria.location.trim()}"`
                : 'External address lookup disabled (manual & NCR area search active)'}
          </button>
          {addressLookupNotice && (
            <span className="text-[11px] text-[var(--spotza-text-secondary)]">
              {addressLookupNotice}
            </span>
          )}
        </div>
      )}

      {externalResults.length > 0 && (
        <div className="rounded-xl border border-[var(--spotza-emerald)]/30 bg-[var(--spotza-warm-white)] p-2.5 space-y-1">
          {externalResults.map((res, idx) => (
            <button
              key={`${res.formattedAddress}-${idx}`}
              type="button"
              onClick={() => {
                onChange({ location: res.locality ?? res.formattedAddress });
                onSelectGeocodeResult?.(res);
                setExternalResults([]);
              }}
              className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-[var(--spotza-mint)]/50"
            >
              <span className="font-semibold text-[var(--spotza-deep-forest)]">
                {res.formattedAddress}
              </span>
              <span className="text-[11px] text-[var(--spotza-secondary-green)]">
                Use Coordinates
              </span>
            </button>
          ))}
        </div>
      )}
    </form>
  );
}
