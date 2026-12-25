import { useMemo, useState, useEffect, useRef } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  MapPin,
  Navigation,
  RefreshCw,
  SearchX,
  SlidersHorizontal,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/src/app/AuthContext';
import {
  Badge,
  Button,
  Container,
  EmptyState,
  Modal,
  SpotzaMapViewport,
} from '@/src/components';
import { NEHRU_PLACE_CENTER } from '@/src/data/ncrLocations';
import {
  calculateHaversineDistanceMeters,
  formatDistance,
  isValidCoordinates,
} from '@/src/services/locationService';
import type { Coordinates, ParkingMapMarker } from '@/src/types/location';
import { cn } from '@/src/utils/cn';
import { ParkingCard } from '../components/ParkingCard';
import { ParkingFilters } from '../components/ParkingFilters';
import { useDriverState } from '../context/DriverStateContext';
import {
  filterAndSortParkingSpaces,
  formatCurrency,
} from '../utils/parkingFilters';

type SheetState = 'half' | 'collapsed' | 'full';

export function ParkingResults() {
  const navigate = useNavigate();
  const { isLiveBackend } = useAuth();
  const cardRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const sheetScrollRef = useRef<HTMLDivElement | null>(null);

  const {
    parkingSpaces,
    liveConfirmedListings,
    driverLocation,
    selectedOrigin,
    selectedOriginLabel,
    selectMapOrigin,
    activateNearbySearch,
    searchCriteria,
    updateSearchCriteria,
    filterCriteria,
    updateFilterCriteria,
    resetFilterCriteria,
    isParkingSaved,
    toggleSavedParking,
  } = useDriverState();

  const [isMobileFiltersOpen, setIsMobileFiltersOpen] = useState(false);
  const [selectedMapSpotId, setSelectedMapSpotId] = useState<string | null>(null);
  const [sheetState, setSheetState] = useState<SheetState>('half');
  const [mapCenter, setMapCenter] = useState<Coordinates>(
    selectedOrigin ?? driverLocation.coordinates ?? NEHRU_PLACE_CENTER
  );
  const [hasMovedMap, setHasMovedMap] = useState(false);
  const [isSearchingArea, setIsSearchingArea] = useState(false);

  // Keep mapCenter in sync when selectedOrigin changes
  useEffect(() => {
    if (isValidCoordinates(selectedOrigin)) {
      setMapCenter(selectedOrigin);
      setHasMovedMap(false);
    }
  }, [selectedOrigin]);

  const filteredLiveListings = useMemo(() => {
    const query = searchCriteria.location.trim().toLowerCase();
    return liveConfirmedListings
      .map((item) => {
        const coords =
          typeof item.latitude === 'number' && typeof item.longitude === 'number'
            ? { latitude: item.latitude, longitude: item.longitude }
            : null;
        const meters =
          selectedOrigin && coords
            ? calculateHaversineDistanceMeters(selectedOrigin, coords)
            : null;
        return {
          ...item,
          coords,
          distanceMeters: meters,
          distanceLabel: formatDistance(meters),
          availableSpacesCount: Math.max(2, Math.round(item.total_capacity * 0.6)),
        };
      })
      .filter((item) => {
        if (query) {
          const matches =
            item.title.toLowerCase().includes(query) ||
            item.locality.toLowerCase().includes(query) ||
            item.city.toLowerCase().includes(query) ||
            (item.landmark?.toLowerCase().includes(query) ?? false);
          if (!matches) return false;
        }
        if (filterCriteria.coverage === 'covered' && !item.covered) return false;
        if (filterCriteria.coverage === 'uncovered' && item.covered) return false;
        if (
          filterCriteria.evChargingOnly &&
          !item.has_ev_charging &&
          item.ev_charger_count === 0
        ) {
          return false;
        }
        const facs = item.facilities ?? [];
        if (
          filterCriteria.securityOnly &&
          !facs.includes('cctv') &&
          !facs.includes('security_guard') &&
          !facs.includes('controlled_entry')
        ) {
          return false;
        }
        if (
          filterCriteria.twentyFourHourOnly &&
          !facs.includes('twenty_four_hour_access')
        ) {
          return false;
        }
        if (
          filterCriteria.maxHourlyRate !== null &&
          item.hourly_base_rate !== null &&
          Number(item.hourly_base_rate) > filterCriteria.maxHourlyRate
        ) {
          return false;
        }
        if (
          filterCriteria.radiusKm !== null &&
          item.distanceMeters !== null &&
          item.distanceMeters / 1000 > filterCriteria.radiusKm
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (filterCriteria.sortBy === 'distance-asc') {
          if (a.distanceMeters === null && b.distanceMeters === null) return 0;
          if (a.distanceMeters === null) return 1;
          if (b.distanceMeters === null) return -1;
          return a.distanceMeters - b.distanceMeters;
        }
        return 0;
      });
  }, [
    filterCriteria.coverage,
    filterCriteria.evChargingOnly,
    filterCriteria.maxHourlyRate,
    filterCriteria.radiusKm,
    filterCriteria.securityOnly,
    filterCriteria.sortBy,
    filterCriteria.twentyFourHourOnly,
    liveConfirmedListings,
    searchCriteria.location,
    selectedOrigin,
  ]);

  const filteredSpaces = useMemo(
    () =>
      filterAndSortParkingSpaces(
        parkingSpaces,
        searchCriteria.location,
        filterCriteria,
        selectedOrigin
      ),
    [parkingSpaces, searchCriteria.location, filterCriteria, selectedOrigin]
  );

  const mapMarkers = useMemo<readonly ParkingMapMarker[]>(() => {
    const liveMarkers: ParkingMapMarker[] = filteredLiveListings
      .filter((item) => item.coords && isValidCoordinates(item.coords))
      .map((item) => ({
        id: `live-${item.listing_id}`,
        listingId: item.listing_id,
        propertyId: item.property_id,
        title: item.title,
        locality: item.locality,
        city: item.city,
        landmark: item.landmark,
        entranceDescription: item.parking_entrance_description,
        coordinates: item.coords!,
        covered: item.covered,
        hourlyRate: item.hourly_base_rate ? Number(item.hourly_base_rate) : 45,
        currency: 'USD',
        distanceMeters: item.distanceMeters,
        isConfirmedLocation: item.location_confirmed,
        isDemoData: false,
        categoryLabel: item.parking_category,
        availabilityStatus: 'available',
        availabilityLabel: `${item.availableSpacesCount} spaces · ${formatCurrency(Number(item.hourly_base_rate ?? 45))}/hr`,
      }));

    const demoMarkers: ParkingMapMarker[] = filteredSpaces.map((space) => {
      const spaceCount =
        space.availabilityStatus === 'available'
          ? 18
          : space.availabilityStatus === 'limited'
            ? 6
            : 0;
      return {
        id: space.id,
        title: space.name,
        locality: space.locality,
        city: space.city,
        landmark: space.landmark,
        entranceDescription: space.entranceDescription,
        coordinates: space.coordinates,
        hourlyRate: space.hourlyRate,
        currency: 'USD',
        covered: space.coverage === 'covered',
        availabilityStatus: space.availabilityStatus,
        availabilityLabel: `${spaceCount} spaces · ${formatCurrency(space.hourlyRate)}/hr`,
        distanceMeters: space.computedDistanceMeters,
        isConfirmedLocation: true,
        isDemoData: true,
        categoryLabel: space.parkingType,
      };
    });

    return [...liveMarkers, ...demoMarkers];
  }, [filteredLiveListings, filteredSpaces]);

  const activeMapMarker = useMemo(
    () =>
      mapMarkers.find((marker) => marker.id === selectedMapSpotId) ??
      mapMarkers[0] ??
      null,
    [mapMarkers, selectedMapSpotId]
  );

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (filterCriteria.vehicleCategory !== 'all') count += 1;
    if (filterCriteria.maxHourlyRate !== null) count += 1;
    if (filterCriteria.radiusKm !== null) count += 1;
    if (filterCriteria.coverage !== 'all') count += 1;
    if (filterCriteria.evChargingOnly) count += 1;
    if (filterCriteria.securityOnly) count += 1;
    if (filterCriteria.twentyFourHourOnly) count += 1;
    return count;
  }, [filterCriteria]);

  const handleResetAll = () => {
    updateSearchCriteria({ location: '', searchMode: 'manual' });
    resetFilterCriteria();
    setHasMovedMap(false);
  };

  const handleSearchThisArea = () => {
    setIsSearchingArea(true);
    setTimeout(() => {
      selectMapOrigin(mapCenter, `Panned Area (${mapCenter.latitude.toFixed(3)}, ${mapCenter.longitude.toFixed(3)})`);
      setHasMovedMap(false);
      setIsSearchingArea(false);
    }, 300);
  };

  const handleSelectMarker = (marker: ParkingMapMarker) => {
    setSelectedMapSpotId(marker.id);
    setMapCenter(marker.coordinates);
    if (sheetState === 'collapsed') {
      setSheetState('half');
    }
    const cardEl = cardRefs.current.get(marker.id);
    if (cardEl && sheetScrollRef.current) {
      cardEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  };

  const handleSelectCard = (id: string) => {
    const marker = mapMarkers.find((m) => m.id === id);
    if (marker) {
      setSelectedMapSpotId(marker.id);
      setMapCenter(marker.coordinates);
    }
    navigate(`/driver/parking/${id}`);
  };

  const totalResultsCount = filteredSpaces.length + filteredLiveListings.length;

  return (
    <div className="relative flex flex-col min-h-[calc(100vh-4rem)] bg-[var(--spotza-warm-white)]">
      {/* Top Location & Navigation Header */}
      <div className="z-20 border-b border-[var(--spotza-border-subtle)] bg-[var(--spotza-white)] px-4 py-3 shadow-xs">
        <Container maxWidth="xl" className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--spotza-mint)] text-[var(--spotza-deep-forest)]">
              <MapPin className="h-5 w-5 text-[var(--spotza-emerald)]" />
            </span>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-extrabold text-[var(--spotza-deep-forest)] sm:text-lg">
                  {selectedOriginLabel || searchCriteria.location || 'Nehru Place & Delhi NCR Hub'}
                </h1>
                <Badge variant="success" showIcon={false}>
                  Live Discovery Map
                </Badge>
              </div>
              <p className="text-xs text-[var(--spotza-text-secondary)]">
                {totalResultsCount} parking stations found · Tap markers for live hourly rates &amp; capacity
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              leftIcon={<Navigation className="h-4 w-4 text-[var(--spotza-emerald)]" />}
              onClick={() => {
                if (driverLocation.coordinates) {
                  selectMapOrigin(driverLocation.coordinates, driverLocation.confirmedLabel);
                  setMapCenter(driverLocation.coordinates);
                } else {
                  activateNearbySearch(selectedOriginLabel, selectedOrigin);
                }
              }}
            >
              My Location
            </Button>
            <Button
              variant="outline"
              size="sm"
              leftIcon={<SlidersHorizontal className="h-4 w-4" />}
              onClick={() => setIsMobileFiltersOpen(true)}
            >
              Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
            </Button>
          </div>
        </Container>
      </div>

      {/* Main Interactive Expandable Map Background */}
      <div className="relative flex-1 w-full min-h-[500px]">
        <SpotzaMapViewport
          mode="discovery"
          center={mapCenter}
          zoom={14}
          driverCoordinates={driverLocation.coordinates}
          markers={mapMarkers}
          selectedMarkerId={activeMapMarker?.id ?? null}
          onSelectMarker={handleSelectMarker}
          onCenterChange={(newCenter) => {
            setMapCenter(newCenter);
            setHasMovedMap(true);
          }}
          onReturnToCurrentLocation={() => {
            if (driverLocation.coordinates) {
              setMapCenter(driverLocation.coordinates);
              selectMapOrigin(driverLocation.coordinates, driverLocation.confirmedLabel);
              setHasMovedMap(false);
            }
          }}
          heightClassName="h-full min-h-[550px]"
          className="h-full w-full"
        />

        {/* Search This Area Floating Action Button */}
        {hasMovedMap && (
          <div className="absolute top-20 left-1/2 z-30 -translate-x-1/2 animate-fade-in">
            <Button
              variant="primary"
              size="sm"
              leftIcon={
                isSearchingArea ? (
                  <RefreshCw className="h-4 w-4 animate-spin" />
                ) : (
                  <SearchX className="h-4 w-4" />
                )
              }
              onClick={handleSearchThisArea}
              className="rounded-full shadow-lg bg-[var(--spotza-deep-forest)] text-white hover:bg-[var(--spotza-secondary-green)]"
            >
              {isSearchingArea ? 'Searching area...' : 'Search this area'}
            </Button>
          </div>
        )}

        {/* Presentation State Toolbar for Map vs Bottom Sheet */}
        <div className="absolute top-4 left-4 z-30 hidden sm:flex items-center gap-1.5 rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-white)]/95 p-1 shadow-md backdrop-blur-xs">
          <button
            type="button"
            onClick={() => setSheetState('collapsed')}
            className={cn(
              'rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors',
              sheetState === 'collapsed'
                ? 'bg-[var(--spotza-deep-forest)] text-white'
                : 'text-[var(--spotza-text-secondary)] hover:text-[var(--spotza-deep-forest)]'
            )}
          >
            Expand Map
          </button>
          <button
            type="button"
            onClick={() => setSheetState('half')}
            className={cn(
              'rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors',
              sheetState === 'half'
                ? 'bg-[var(--spotza-deep-forest)] text-white'
                : 'text-[var(--spotza-text-secondary)] hover:text-[var(--spotza-deep-forest)]'
            )}
          >
            Split View
          </button>
          <button
            type="button"
            onClick={() => setSheetState('full')}
            className={cn(
              'rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors',
              sheetState === 'full'
                ? 'bg-[var(--spotza-deep-forest)] text-white'
                : 'text-[var(--spotza-text-secondary)] hover:text-[var(--spotza-deep-forest)]'
            )}
          >
            List View
          </button>
        </div>

        {/* Draggable & Scrollable Bottom Sheet */}
        <div
          className={cn(
            'absolute inset-x-0 bottom-0 z-40 flex flex-col rounded-t-3xl border-t border-[var(--spotza-emerald)]/30 bg-[var(--spotza-white)] shadow-[0_-10px_35px_rgba(16,45,37,0.15)] transition-all duration-300 ease-out',
            sheetState === 'collapsed'
              ? 'h-20'
              : sheetState === 'half'
                ? 'h-[52vh]'
                : 'h-[85vh]'
          )}
        >
          {/* Drag Handle & Header */}
          <div
            role="button"
            tabIndex={0}
            onClick={() => {
              if (sheetState === 'collapsed') setSheetState('half');
              else if (sheetState === 'half') setSheetState('full');
              else setSheetState('collapsed');
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                if (sheetState === 'collapsed') setSheetState('half');
                else if (sheetState === 'half') setSheetState('full');
                else setSheetState('collapsed');
              }
            }}
            className="flex flex-col items-center justify-center pt-3 pb-2 cursor-pointer border-b border-[var(--spotza-border-subtle)] select-none bg-[var(--spotza-warm-white)]/80 rounded-t-3xl"
            aria-label="Toggle bottom sheet expansion"
          >
            <div className="h-1.5 w-12 rounded-full bg-[var(--spotza-deep-forest)]/20 mb-2" />
            <div className="w-full px-6 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <h2 className="text-base font-extrabold text-[var(--spotza-deep-forest)]">
                  Nearby Parking Stations
                </h2>
                <Badge variant="info" showIcon={false}>
                  {totalResultsCount} found
                </Badge>
                {activeFilterCount > 0 && (
                  <Badge variant="success" showIcon={false}>
                    {activeFilterCount} active filters
                  </Badge>
                )}
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-[var(--spotza-text-secondary)]">
                  {sheetState === 'collapsed' ? 'Tap to expand' : sheetState === 'half' ? 'Half view' : 'Full list'}
                </span>
                {sheetState === 'collapsed' ? (
                  <ChevronUp className="h-5 w-5 text-[var(--spotza-emerald)]" />
                ) : sheetState === 'half' ? (
                  <ChevronUp className="h-5 w-5 text-[var(--spotza-emerald)]" />
                ) : (
                  <ChevronDown className="h-5 w-5 text-[var(--spotza-emerald)]" />
                )}
              </div>
            </div>
          </div>

          {/* Scrollable Content Area */}
          <div
            ref={sheetScrollRef}
            className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4"
          >
            {/* Quick Filter Chips */}
            <div className="flex items-center gap-2 overflow-x-auto pb-2 scrollbar-none">
              <button
                type="button"
                onClick={() => resetFilterCriteria()}
                className={cn(
                  'whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors shrink-0',
                  activeFilterCount === 0
                    ? 'bg-[var(--spotza-deep-forest)] text-white'
                    : 'bg-[var(--spotza-mint)]/40 text-[var(--spotza-deep-forest)] hover:bg-[var(--spotza-mint)]'
                )}
              >
                All Stations ({totalResultsCount})
              </button>
              <button
                type="button"
                onClick={() => updateFilterCriteria({ coverage: filterCriteria.coverage === 'covered' ? 'all' : 'covered' })}
                className={cn(
                  'whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors shrink-0',
                  filterCriteria.coverage === 'covered'
                    ? 'bg-[var(--spotza-deep-forest)] text-white'
                    : 'border border-[var(--spotza-border-subtle)] bg-white text-[var(--spotza-text-secondary)] hover:text-[var(--spotza-deep-forest)]'
                )}
              >
                Covered Only
              </button>
              <button
                type="button"
                onClick={() => updateFilterCriteria({ evChargingOnly: !filterCriteria.evChargingOnly })}
                className={cn(
                  'whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors shrink-0',
                  filterCriteria.evChargingOnly
                    ? 'bg-[var(--spotza-deep-forest)] text-white'
                    : 'border border-[var(--spotza-border-subtle)] bg-white text-[var(--spotza-text-secondary)] hover:text-[var(--spotza-deep-forest)]'
                )}
              >
                ⚡ EV Charging
              </button>
              <button
                type="button"
                onClick={() => updateFilterCriteria({ sortBy: filterCriteria.sortBy === 'price-asc' ? 'recommended' : 'price-asc' })}
                className={cn(
                  'whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors shrink-0',
                  filterCriteria.sortBy === 'price-asc'
                    ? 'bg-[var(--spotza-deep-forest)] text-white'
                    : 'border border-[var(--spotza-border-subtle)] bg-white text-[var(--spotza-text-secondary)] hover:text-[var(--spotza-deep-forest)]'
                )}
              >
                Lowest Price First
              </button>
              <button
                type="button"
                onClick={() => updateFilterCriteria({ sortBy: filterCriteria.sortBy === 'distance-asc' ? 'recommended' : 'distance-asc' })}
                className={cn(
                  'whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors shrink-0',
                  filterCriteria.sortBy === 'distance-asc'
                    ? 'bg-[var(--spotza-deep-forest)] text-white'
                    : 'border border-[var(--spotza-border-subtle)] bg-white text-[var(--spotza-text-secondary)] hover:text-[var(--spotza-deep-forest)]'
                )}
              >
                Nearest First
              </button>
            </div>

            {/* Confirmed Database Listings from Supabase */}
            {isLiveBackend && filteredLiveListings.length > 0 && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--spotza-emerald)]">
                    Confirmed Database Listings ({filteredLiveListings.length})
                  </h3>
                  <Badge variant="success" showIcon={false}>Live Supabase</Badge>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  {filteredLiveListings.map((item) => {
                    const markerId = `live-${item.listing_id}`;
                    const isSelected = selectedMapSpotId === markerId;
                    return (
                      <div
                        key={item.listing_id}
                        ref={(el) => {
                          if (el) cardRefs.current.set(markerId, el);
                        }}
                        onClick={() => handleSelectCard(item.listing_id)}
                        className={cn(
                          'cursor-pointer rounded-2xl border p-4 transition-all',
                          isSelected
                            ? 'border-[var(--spotza-emerald)] bg-[var(--spotza-mint)]/20 shadow-md ring-2 ring-[var(--spotza-emerald)]'
                            : 'border-[var(--spotza-border-subtle)] bg-white hover:border-[var(--spotza-emerald)]/50'
                        )}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="space-y-1">
                            <div className="flex items-center gap-2">
                              <Badge variant="success" showIcon={false}>
                                {item.availableSpacesCount} spaces available
                              </Badge>
                              <Badge variant="info" showIcon={false}>
                                {item.covered ? 'Covered' : 'Uncovered'}
                              </Badge>
                            </div>
                            <h4 className="text-sm font-bold text-[var(--spotza-deep-forest)]">
                              {item.title}
                            </h4>
                            <p className="text-xs text-[var(--spotza-text-secondary)]">
                              {item.locality}, {item.city} · {item.distanceLabel} away
                            </p>
                          </div>
                          <div className="text-right">
                            <p className="text-base font-extrabold tabular-nums text-[var(--spotza-deep-forest)]">
                              {formatCurrency(Number(item.hourly_base_rate ?? 45))}
                            </p>
                            <p className="text-[10px] text-[var(--spotza-text-secondary)]">per hour</p>
                          </div>
                        </div>
                        <div className="mt-3 flex items-center justify-between border-t border-[var(--spotza-border-subtle)] pt-2.5">
                          <span className="text-xs font-semibold text-[var(--spotza-emerald)]">
                            View details &amp; book
                          </span>
                          <ArrowRight className="h-4 w-4 text-[var(--spotza-emerald)]" />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Demo Parking Spaces */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--spotza-deep-forest)]/70">
                  Demo Marketplace Listings ({filteredSpaces.length})
                </h3>
              </div>

              {filteredSpaces.length === 0 && filteredLiveListings.length === 0 ? (
                <EmptyState
                  icon={<SearchX className="h-5 w-5" />}
                  title="No parking stations match your filters"
                  description="Try resetting your filters or moving the map to a different Delhi NCR district."
                  action={
                    <Button variant="primary" size="sm" onClick={handleResetAll}>
                      Reset All Filters
                    </Button>
                  }
                />
              ) : (
                <div className="grid gap-4 sm:grid-cols-2">
                  {filteredSpaces.map((space) => {
                    const isSelected = selectedMapSpotId === space.id;
                    return (
                      <div
                        key={space.id}
                        ref={(el) => {
                          if (el) cardRefs.current.set(space.id, el);
                        }}
                        className={cn(
                          'rounded-2xl transition-all',
                          isSelected && 'ring-2 ring-[var(--spotza-emerald)] rounded-2xl shadow-lg'
                        )}
                      >
                        <ParkingCard
                          space={space}
                          distanceLabel={space.distanceLabel}
                          isSaved={isParkingSaved(space.id)}
                          onToggleSave={toggleSavedParking}
                          onSelect={handleSelectCard}
                        />
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Mobile Filters Modal */}
      <Modal
        isOpen={isMobileFiltersOpen}
        onClose={() => setIsMobileFiltersOpen(false)}
        title="Filter &amp; Sort Parking Stations"
        description="Filter by vehicle compatibility, straight-line distance, pricing, and amenities."
        footer={
          <Button
            variant="primary"
            fullWidth
            onClick={() => setIsMobileFiltersOpen(false)}
          >
            Show {totalResultsCount} Matching Stations
          </Button>
        }
      >
        <ParkingFilters
          filters={filterCriteria}
          onChange={updateFilterCriteria}
          onReset={handleResetAll}
          resultCount={totalResultsCount}
        />
      </Modal>
    </div>
  );
}
