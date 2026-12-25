import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useAuth } from '@/src/app/AuthContext';
import { ToastContainer, type ToastData, type ToastVariant } from '@/src/components';
import { NEHRU_PLACE_CENTER } from '@/src/data/ncrLocations';
import {
  useDriverLocation,
  type UseDriverLocationResult,
} from '@/src/hooks/useDriverLocation';
import {
  getPublicParkingListings,
  isValidCoordinates,
} from '@/src/services';
import type { PublicParkingDiscoveryRow } from '@/src/types/database';
import type { Coordinates, DelhiNcrLocalityPreset } from '@/src/types/location';
import {
  DEMO_PARKING_SPACES,
  INITIAL_DEMO_BOOKINGS,
  INITIAL_DEMO_VEHICLES,
  INITIAL_RECENTLY_VIEWED_IDS,
  INITIAL_SAVED_PARKING_IDS,
} from '../data/demoDriverData';
import type {
  DemoBookingItem,
  DemoParkingSpace,
  DemoVehicle,
  DriverSearchCriteria,
  ParkingFilterCriteria,
  VehicleCategory,
} from '../types/driver.types';

export interface VehicleFormPayload {
  label: string;
  category: VehicleCategory;
  platePlaceholder: string;
  color: string;
  isDefault: boolean;
}

export interface DemoBookingPreviewPayload {
  parkingId: string;
  parkingName: string;
  area: string;
  address: string;
  dateLabel: string;
  timeRangeLabel: string;
  durationLabel: string;
  durationHours: number;
  vehicleLabel: string;
  hourlyRate: number;
  estimatedTotal: number;
}

interface DriverStateContextValue {
  parkingSpaces: readonly DemoParkingSpace[];
  liveConfirmedListings: readonly PublicParkingDiscoveryRow[];
  isLoadingLiveListings: boolean;
  liveListingsError: string | null;
  refreshLiveListings: () => Promise<void>;
  driverLocation: UseDriverLocationResult;
  selectedOrigin: Coordinates | null;
  selectedOriginLabel: string;
  selectMapOrigin: (coords: Coordinates, label?: string) => void;
  selectNcrPreset: (preset: DelhiNcrLocalityPreset) => void;
  clearSelectedOrigin: () => void;
  activateNearbySearch: (
    manualAreaOverride?: string,
    overrideCoords?: Coordinates | null
  ) => void;
  searchCriteria: DriverSearchCriteria;
  updateSearchCriteria: (patch: Partial<DriverSearchCriteria>) => void;
  filterCriteria: ParkingFilterCriteria;
  updateFilterCriteria: (patch: Partial<ParkingFilterCriteria>) => void;
  resetFilterCriteria: () => void;
  savedParkingIds: readonly string[];
  isParkingSaved: (parkingId: string) => boolean;
  toggleSavedParking: (parkingId: string) => void;
  removeSavedParking: (parkingId: string) => void;
  restoreDemoSavedParking: () => void;
  recentlyViewedIds: readonly string[];
  recordViewedParking: (parkingId: string) => void;
  vehicles: readonly DemoVehicle[];
  defaultVehicle: DemoVehicle | null;
  addVehicle: (payload: VehicleFormPayload) => void;
  updateVehicle: (vehicleId: string, payload: VehicleFormPayload) => void;
  removeVehicle: (vehicleId: string) => void;
  setDefaultVehicle: (vehicleId: string) => void;
  demoBookings: readonly DemoBookingItem[];
  addDemoPreviewBooking: (payload: DemoBookingPreviewPayload) => DemoBookingItem;
  clearDemoBookings: () => void;
  restoreDemoBookings: () => void;
  notify: (variant: ToastVariant, title: string, message: string) => void;
}

const DEFAULT_FILTERS: ParkingFilterCriteria = {
  vehicleCategory: 'all',
  maxHourlyRate: null,
  radiusKm: null,
  coverage: 'all',
  evChargingOnly: false,
  securityOnly: false,
  twentyFourHourOnly: false,
  sortBy: 'recommended',
};

function getTodayIsoDate(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

const DriverStateContext = createContext<DriverStateContextValue | null>(null);

export function DriverStateProvider({ children }: { children: ReactNode }) {
  const { isLiveBackend } = useAuth();
  const driverLocation = useDriverLocation();

  const [liveConfirmedListings, setLiveConfirmedListings] = useState<
    readonly PublicParkingDiscoveryRow[]
  >([]);
  const [isLoadingLiveListings, setIsLoadingLiveListings] = useState(false);
  const [liveListingsError, setLiveListingsError] = useState<string | null>(
    null
  );

  const [customOrigin, setCustomOrigin] = useState<Coordinates | null>(null);
  const [customOriginLabel, setCustomOriginLabel] = useState('');

  const [vehicles, setVehicles] = useState<DemoVehicle[]>(() => [
    ...INITIAL_DEMO_VEHICLES,
  ]);
  const [savedParkingIds, setSavedParkingIds] = useState<string[]>(() => [
    ...INITIAL_SAVED_PARKING_IDS,
  ]);
  const [recentlyViewedIds, setRecentlyViewedIds] = useState<string[]>(() => [
    ...INITIAL_RECENTLY_VIEWED_IDS,
  ]);
  const [demoBookings, setDemoBookings] = useState<DemoBookingItem[]>(() => [
    ...INITIAL_DEMO_BOOKINGS,
  ]);
  const [toasts, setToasts] = useState<ToastData[]>([]);

  const [searchCriteria, setSearchCriteria] = useState<DriverSearchCriteria>(
    () => ({
      location: '',
      date: getTodayIsoDate(),
      arrivalTime: '09:00',
      vehicleCategory:
        INITIAL_DEMO_VEHICLES.find((v) => v.isDefault)?.category ?? 'car',
      searchMode: 'manual',
    })
  );

  const [filterCriteria, setFilterCriteria] =
    useState<ParkingFilterCriteria>(DEFAULT_FILTERS);

  const refreshLiveListings = useCallback(async () => {
    if (!isLiveBackend) {
      setLiveConfirmedListings([]);
      setLiveListingsError(null);
      return;
    }
    setIsLoadingLiveListings(true);
    setLiveListingsError(null);
    const res = await getPublicParkingListings({ limit: 50 });
    setIsLoadingLiveListings(false);
    if (res.ok) {
      setLiveConfirmedListings(res.data);
    } else {
      setLiveConfirmedListings([]);
      setLiveListingsError(res.error.message);
    }
  }, [isLiveBackend]);

  useEffect(() => {
    void refreshLiveListings();
  }, [refreshLiveListings]);

  const notify = useCallback(
    (variant: ToastVariant, title: string, message: string) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev, { id, variant, title, message }]);
    },
    []
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const selectedOrigin = useMemo<Coordinates | null>(() => {
    if (isValidCoordinates(driverLocation.coordinates)) {
      return driverLocation.coordinates;
    }
    if (isValidCoordinates(customOrigin)) {
      return customOrigin;
    }
    return null;
  }, [customOrigin, driverLocation.coordinates]);

  const selectedOriginLabel = useMemo(() => {
    if (driverLocation.confirmedLabel) return driverLocation.confirmedLabel;
    if (driverLocation.coordinates) {
      return `GPS (${driverLocation.coordinates.latitude.toFixed(4)}, ${driverLocation.coordinates.longitude.toFixed(4)})`;
    }
    if (customOriginLabel) return customOriginLabel;
    return '';
  }, [
    customOriginLabel,
    driverLocation.confirmedLabel,
    driverLocation.coordinates,
  ]);

  const selectMapOrigin = useCallback(
    (coords: Coordinates, label?: string) => {
      if (!isValidCoordinates(coords)) return;
      setCustomOrigin(coords);
      const nextLabel =
        label?.trim() ||
        `Map Point (${coords.latitude.toFixed(4)}, ${coords.longitude.toFixed(4)})`;
      setCustomOriginLabel(nextLabel);
    },
    []
  );

  const selectNcrPreset = useCallback((preset: DelhiNcrLocalityPreset) => {
    setCustomOrigin(preset.coordinates);
    setCustomOriginLabel(preset.name);
    setSearchCriteria((prev) => ({
      ...prev,
      location: preset.locality,
      searchMode: 'manual',
    }));
    setFilterCriteria((prev) => ({
      ...prev,
      sortBy: 'distance-asc',
    }));
  }, []);

  const clearSelectedOrigin = useCallback(() => {
    setCustomOrigin(null);
    setCustomOriginLabel('');
    driverLocation.clearLocation();
  }, [driverLocation]);

  const updateSearchCriteria = useCallback(
    (patch: Partial<DriverSearchCriteria>) => {
      setSearchCriteria((prev) => ({ ...prev, ...patch }));
      if (patch.vehicleCategory !== undefined) {
        setFilterCriteria((prev) => ({
          ...prev,
          vehicleCategory: patch.vehicleCategory ?? prev.vehicleCategory,
        }));
      }
    },
    []
  );

  const activateNearbySearch = useCallback(
    (manualAreaOverride?: string, overrideCoords?: Coordinates | null) => {
      if (isValidCoordinates(overrideCoords)) {
        setCustomOrigin(overrideCoords);
        if (manualAreaOverride?.trim()) {
          setCustomOriginLabel(manualAreaOverride.trim());
        }
      } else if (
        !isValidCoordinates(driverLocation.coordinates) &&
        !isValidCoordinates(customOrigin)
      ) {
        setCustomOrigin(NEHRU_PLACE_CENTER);
        setCustomOriginLabel('Nehru Place (Pilot Hub)');
      }

      const cleanArea =
        manualAreaOverride &&
        !manualAreaOverride.startsWith('GPS (') &&
        !manualAreaOverride.startsWith('Coordinates (') &&
        !manualAreaOverride.startsWith('Map Point (')
          ? manualAreaOverride.trim()
          : '';

      setSearchCriteria((prev) => ({
        ...prev,
        searchMode: 'nearby',
        location: cleanArea,
      }));
      setFilterCriteria((prev) => ({
        ...prev,
        sortBy: 'distance-asc',
        radiusKm: prev.radiusKm ?? 5,
      }));
      notify(
        'success',
        'Nearby Search Ready',
        'Sorted parking listings by straight-line Haversine distance.'
      );
    },
    [customOrigin, driverLocation.coordinates, notify]
  );

  const updateFilterCriteria = useCallback(
    (patch: Partial<ParkingFilterCriteria>) => {
      setFilterCriteria((prev) => ({ ...prev, ...patch }));
    },
    []
  );

  const resetFilterCriteria = useCallback(() => {
    setFilterCriteria(DEFAULT_FILTERS);
  }, []);

  const isParkingSaved = useCallback(
    (parkingId: string) => savedParkingIds.includes(parkingId),
    [savedParkingIds]
  );

  const toggleSavedParking = useCallback(
    (parkingId: string) => {
      const exists = savedParkingIds.includes(parkingId);
      setSavedParkingIds((prev) =>
        exists
          ? prev.filter((id) => id !== parkingId)
          : prev.includes(parkingId)
            ? prev
            : [parkingId, ...prev]
      );
      if (exists) {
        notify(
          'info',
          'Removed from Saved',
          'Demo parking space removed from your local saved list.'
        );
      } else {
        notify(
          'success',
          'Saved Parking Spot',
          'Demo parking space added to your local saved list.'
        );
      }
    },
    [notify, savedParkingIds]
  );

  const removeSavedParking = useCallback(
    (parkingId: string) => {
      setSavedParkingIds((prev) => prev.filter((id) => id !== parkingId));
      notify(
        'info',
        'Removed from Saved',
        'Demo parking space removed from your saved list.'
      );
    },
    [notify]
  );

  const restoreDemoSavedParking = useCallback(() => {
    setSavedParkingIds([...INITIAL_SAVED_PARKING_IDS]);
    notify(
      'success',
      'Demo List Restored',
      'Sample saved parking spaces restored to local state.'
    );
  }, [notify]);

  const recordViewedParking = useCallback((parkingId: string) => {
    setRecentlyViewedIds((prev) => {
      const next = [parkingId, ...prev.filter((id) => id !== parkingId)];
      return next.slice(0, 4);
    });
  }, []);

  const defaultVehicle = useMemo(
    () => vehicles.find((v) => v.isDefault) ?? vehicles[0] ?? null,
    [vehicles]
  );

  const addVehicle = useCallback(
    (payload: VehicleFormPayload) => {
      const newVehicle: DemoVehicle = {
        id: `veh-demo-${Date.now()}`,
        label: payload.label.trim(),
        category: payload.category,
        platePlaceholder: payload.platePlaceholder.trim(),
        color: payload.color.trim() || 'Neutral',
        isDefault: payload.isDefault,
      };

      setVehicles((prev) => {
        const shouldBeDefault = payload.isDefault || prev.length === 0;
        const normalized = shouldBeDefault
          ? prev.map((v) => ({ ...v, isDefault: false }))
          : prev;
        return [{ ...newVehicle, isDefault: shouldBeDefault }, ...normalized];
      });

      notify(
        'success',
        'Demo Vehicle Added',
        `${newVehicle.label} saved in local browser state.`
      );
    },
    [notify]
  );

  const updateVehicle = useCallback(
    (vehicleId: string, payload: VehicleFormPayload) => {
      setVehicles((prev) =>
        prev.map((vehicle) => {
          if (vehicle.id === vehicleId) {
            return {
              ...vehicle,
              label: payload.label.trim(),
              category: payload.category,
              platePlaceholder: payload.platePlaceholder.trim(),
              color: payload.color.trim() || vehicle.color,
              isDefault: payload.isDefault ? true : vehicle.isDefault,
            };
          }
          return payload.isDefault ? { ...vehicle, isDefault: false } : vehicle;
        })
      );

      notify(
        'success',
        'Demo Vehicle Updated',
        `${payload.label.trim()} updated in local state.`
      );
    },
    [notify]
  );

  const removeVehicle = useCallback(
    (vehicleId: string) => {
      setVehicles((prev) => {
        const remaining = prev.filter((v) => v.id !== vehicleId);
        if (remaining.length > 0 && !remaining.some((v) => v.isDefault)) {
          remaining[0] = { ...remaining[0], isDefault: true };
        }
        return remaining;
      });
      notify(
        'info',
        'Demo Vehicle Removed',
        'Vehicle removed from local garage state.'
      );
    },
    [notify]
  );

  const setDefaultVehicle = useCallback(
    (vehicleId: string) => {
      setVehicles((prev) =>
        prev.map((vehicle) => ({
          ...vehicle,
          isDefault: vehicle.id === vehicleId,
        }))
      );
      const target = vehicles.find((v) => v.id === vehicleId);
      if (target) {
        updateSearchCriteria({ vehicleCategory: target.category });
        notify(
          'success',
          'Default Vehicle Updated',
          `${target.label} is now your active demo vehicle.`
        );
      }
    },
    [notify, updateSearchCriteria, vehicles]
  );

  const addDemoPreviewBooking = useCallback(
    (payload: DemoBookingPreviewPayload): DemoBookingItem => {
      const entry: DemoBookingItem = {
        id: `demo-preview-${Date.now()}`,
        parkingId: payload.parkingId,
        parkingName: payload.parkingName,
        area: payload.area,
        address: payload.address,
        dateLabel: payload.dateLabel,
        timeRangeLabel: payload.timeRangeLabel,
        durationLabel: payload.durationLabel,
        durationHours: payload.durationHours,
        vehicleLabel: payload.vehicleLabel,
        hourlyRate: payload.hourlyRate,
        estimatedTotal: payload.estimatedTotal,
        status: 'upcoming',
        statusLabel: 'Demo Preview',
        notes:
          'Frontend booking preview entry only. Live reservation and payment processing are not connected.',
        isUserPreviewEntry: true,
      };
      setDemoBookings((prev) => [entry, ...prev]);
      notify(
        'info',
        'Demo Preview Recorded',
        'Added a frontend preview entry to My Bookings. No real reservation or payment occurred.'
      );
      return entry;
    },
    [notify]
  );

  const clearDemoBookings = useCallback(() => {
    setDemoBookings([]);
    notify('info', 'Demo List Cleared', 'Cleared demo bookings to preview empty state.');
  }, [notify]);

  const restoreDemoBookings = useCallback(() => {
    setDemoBookings([...INITIAL_DEMO_BOOKINGS]);
    notify('success', 'Demo Bookings Restored', 'Sample demo bookings restored.');
  }, [notify]);

  const value = useMemo<DriverStateContextValue>(
    () => ({
      parkingSpaces: DEMO_PARKING_SPACES,
      liveConfirmedListings,
      isLoadingLiveListings,
      liveListingsError,
      refreshLiveListings,
      driverLocation,
      selectedOrigin,
      selectedOriginLabel,
      selectMapOrigin,
      selectNcrPreset,
      clearSelectedOrigin,
      activateNearbySearch,
      searchCriteria,
      updateSearchCriteria,
      filterCriteria,
      updateFilterCriteria,
      resetFilterCriteria,
      savedParkingIds,
      isParkingSaved,
      toggleSavedParking,
      removeSavedParking,
      restoreDemoSavedParking,
      recentlyViewedIds,
      recordViewedParking,
      vehicles,
      defaultVehicle,
      addVehicle,
      updateVehicle,
      removeVehicle,
      setDefaultVehicle,
      demoBookings,
      addDemoPreviewBooking,
      clearDemoBookings,
      restoreDemoBookings,
      notify,
    }),
    [
      activateNearbySearch,
      addDemoPreviewBooking,
      addVehicle,
      clearDemoBookings,
      clearSelectedOrigin,
      defaultVehicle,
      demoBookings,
      driverLocation,
      filterCriteria,
      isLoadingLiveListings,
      isParkingSaved,
      liveConfirmedListings,
      liveListingsError,
      notify,
      recentlyViewedIds,
      recordViewedParking,
      refreshLiveListings,
      removeSavedParking,
      removeVehicle,
      resetFilterCriteria,
      restoreDemoBookings,
      restoreDemoSavedParking,
      savedParkingIds,
      searchCriteria,
      selectMapOrigin,
      selectNcrPreset,
      selectedOrigin,
      selectedOriginLabel,
      setDefaultVehicle,
      toggleSavedParking,
      updateFilterCriteria,
      updateSearchCriteria,
      updateVehicle,
      vehicles,
    ]
  );

  return (
    <DriverStateContext.Provider value={value}>
      {children}
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </DriverStateContext.Provider>
  );
}

export function useDriverState(): DriverStateContextValue {
  const ctx = useContext(DriverStateContext);
  if (!ctx) {
    throw new Error('useDriverState must be used within a DriverStateProvider');
  }
  return ctx;
}
