import { useCallback, useMemo, useState } from 'react';
import { NEHRU_PLACE_CENTER } from '@/src/data/ncrLocations';
import {
  isValidCoordinates,
  normalizeCoordinates,
} from '@/src/services/location/distanceService';
import type {
  Address,
  Coordinates,
  ParkingLocationSource,
} from '@/src/types/location';

export interface UseMapLocationInitialState {
  center?: Coordinates;
  zoom?: number;
  selectedCoordinates?: Coordinates | null;
  address?: Partial<Address>;
  locationSource?: ParkingLocationSource;
  isConfirmed?: boolean;
}

export interface UseMapLocationResult {
  center: Coordinates;
  zoom: number;
  selectedCoordinates: Coordinates | null;
  address: Address;
  locationSource: ParkingLocationSource;
  isConfirmed: boolean;
  setCenter: (coords: Coordinates) => void;
  setZoom: (zoom: number) => void;
  zoomIn: () => void;
  zoomOut: () => void;
  recenter: (coords?: Coordinates) => void;
  selectPin: (coords: Coordinates, source?: ParkingLocationSource) => void;
  updateAddress: (patch: Partial<Address>) => void;
  setConfirmed: (confirmed: boolean) => void;
  resetLocation: (next?: UseMapLocationInitialState) => void;
}

const DEFAULT_ADDRESS: Address = {
  country: 'India',
  state: 'Delhi',
  city: 'Delhi',
  locality: '',
  streetAddress: '',
  buildingName: '',
  landmark: '',
  pincode: '',
  entranceDescription: '',
};

const MIN_ZOOM = 10;
const MAX_ZOOM = 18;

export function useMapLocation(
  initial: UseMapLocationInitialState = {}
): UseMapLocationResult {
  const initialCenter = isValidCoordinates(initial.center)
    ? normalizeCoordinates(initial.center)
    : NEHRU_PLACE_CENTER;

  const [center, setCenterState] = useState<Coordinates>(initialCenter);
  const [zoom, setZoomState] = useState<number>(
    Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, initial.zoom ?? 14))
  );
  const [selectedCoordinates, setSelectedCoordinates] =
    useState<Coordinates | null>(
      isValidCoordinates(initial.selectedCoordinates)
        ? normalizeCoordinates(initial.selectedCoordinates)
        : null
    );
  const [address, setAddress] = useState<Address>({
    ...DEFAULT_ADDRESS,
    ...initial.address,
  });
  const [locationSource, setLocationSource] = useState<ParkingLocationSource>(
    initial.locationSource ?? 'manual'
  );
  const [isConfirmed, setIsConfirmed] = useState<boolean>(
    initial.isConfirmed ?? false
  );

  const setCenter = useCallback((coords: Coordinates) => {
    if (!isValidCoordinates(coords)) return;
    setCenterState(normalizeCoordinates(coords));
  }, []);

  const setZoom = useCallback((nextZoom: number) => {
    setZoomState(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(nextZoom))));
  }, []);

  const zoomIn = useCallback(() => {
    setZoomState((prev) => Math.min(MAX_ZOOM, prev + 1));
  }, []);

  const zoomOut = useCallback(() => {
    setZoomState((prev) => Math.max(MIN_ZOOM, prev - 1));
  }, []);

  const recenter = useCallback(
    (coords?: Coordinates) => {
      if (isValidCoordinates(coords)) {
        setCenterState(normalizeCoordinates(coords));
        return;
      }
      if (selectedCoordinates) {
        setCenterState(selectedCoordinates);
        return;
      }
      setCenterState(NEHRU_PLACE_CENTER);
    },
    [selectedCoordinates]
  );

  const selectPin = useCallback(
    (coords: Coordinates, source: ParkingLocationSource = 'map_pin') => {
      if (!isValidCoordinates(coords)) return;
      const normalized = normalizeCoordinates(coords);
      setSelectedCoordinates(normalized);
      setCenterState(normalized);
      setLocationSource(source);
      setIsConfirmed(false);
    },
    []
  );

  const updateAddress = useCallback((patch: Partial<Address>) => {
    setAddress((prev) => ({ ...prev, ...patch }));
    setIsConfirmed(false);
  }, []);

  const resetLocation = useCallback((next: UseMapLocationInitialState = {}) => {
    const nextCenter = isValidCoordinates(next.center)
      ? normalizeCoordinates(next.center)
      : NEHRU_PLACE_CENTER;
    setCenterState(nextCenter);
    setZoomState(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next.zoom ?? 14)));
    setSelectedCoordinates(
      isValidCoordinates(next.selectedCoordinates)
        ? normalizeCoordinates(next.selectedCoordinates)
        : null
    );
    setAddress({ ...DEFAULT_ADDRESS, ...next.address });
    setLocationSource(next.locationSource ?? 'manual');
    setIsConfirmed(next.isConfirmed ?? false);
  }, []);

  return useMemo<UseMapLocationResult>(
    () => ({
      center,
      zoom,
      selectedCoordinates,
      address,
      locationSource,
      isConfirmed,
      setCenter,
      setZoom,
      zoomIn,
      zoomOut,
      recenter,
      selectPin,
      updateAddress,
      setConfirmed: setIsConfirmed,
      resetLocation,
    }),
    [
      address,
      center,
      isConfirmed,
      locationSource,
      recenter,
      resetLocation,
      selectPin,
      selectedCoordinates,
      setCenter,
      setZoom,
      updateAddress,
      zoom,
      zoomIn,
      zoomOut,
    ]
  );
}
