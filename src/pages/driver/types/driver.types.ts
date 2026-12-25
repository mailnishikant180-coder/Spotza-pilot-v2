export type VehicleCategory =
  | 'two-wheeler'
  | 'car'
  | 'suv'
  | 'commercial';

export type ParkingCoverageType = 'covered' | 'uncovered';

export type ParkingFacility =
  | 'ev-charging'
  | 'cctv-security'
  | '24-hour-access'
  | 'gated-entry'
  | 'well-lit'
  | 'accessible-bay';

export type ParkingSortOption =
  | 'recommended'
  | 'distance-asc'
  | 'price-asc'
  | 'price-desc'
  | 'availability';

export type DemoAvailabilityStatus = 'available' | 'limited' | 'full';

export type BookingDurationMode =
  | 'hourly'
  | 'daily'
  | 'weekly'
  | 'monthly'
  | 'custom';

export interface DemoVehicle {
  id: string;
  label: string;
  category: VehicleCategory;
  platePlaceholder: string;
  color: string;
  isDefault: boolean;
}

import type { Coordinates } from '@/src/types/location';

export interface DemoParkingSpace {
  id: string;
  name: string;
  area: string;
  locality: string;
  city: string;
  state: string;
  country: string;
  pincode: string;
  landmark?: string;
  entranceDescription?: string;
  address: string;
  coordinates: Coordinates;
  hourlyRate: number;
  dailyCap: number;
  monthlyRate?: number;
  distanceKm: number;
  parkingType: string;
  coverage: ParkingCoverageType;
  availabilityStatus: DemoAvailabilityStatus;
  availabilityLabel: string;
  mapZoneLabel: string;
  compatibleVehicles: readonly VehicleCategory[];
  facilities: readonly ParkingFacility[];
  securityInfo: string;
  operatingHours: string;
  ownerPlaceholderName: string;
  ownerPlaceholderRole: string;
  imageUrl: string;
  description: string;
  isDemoData: boolean;
}

export interface PopularDemoLocation {
  id: string;
  name: string;
  district: string;
  demoCountLabel: string;
}

export type DriverSearchMode = 'manual' | 'nearby';

export interface DriverSearchCriteria {
  location: string;
  date: string;
  arrivalTime: string;
  vehicleCategory: VehicleCategory | 'all';
  searchMode: DriverSearchMode;
}

export interface ParkingFilterCriteria {
  vehicleCategory: VehicleCategory | 'all';
  maxHourlyRate: number | null;
  radiusKm: number | null;
  coverage: ParkingCoverageType | 'all';
  evChargingOnly: boolean;
  securityOnly: boolean;
  twentyFourHourOnly: boolean;
  sortBy: ParkingSortOption;
}

export type DemoBookingStatus =
  | 'upcoming'
  | 'active'
  | 'completed'
  | 'cancelled';

export interface DemoBookingItem {
  id: string;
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
  status: DemoBookingStatus;
  statusLabel: string;
  notes?: string;
  isUserPreviewEntry?: boolean;
}
