export type GeolocationPermissionStatus =
  | 'idle'
  | 'requesting'
  | 'granted'
  | 'denied'
  | 'unavailable'
  | 'timeout'
  | 'unsupported';

export type AccuracyQuality = 'high' | 'moderate' | 'low';

export interface Coordinates {
  latitude: number;
  longitude: number;
}

export interface LocationAccuracy {
  meters: number;
  quality: AccuracyQuality;
  capturedAt?: number;
}

export interface Address {
  streetAddress?: string;
  buildingName?: string;
  locality: string;
  landmark?: string;
  city: string;
  pincode?: string;
  state: string;
  country: string;
  entranceDescription?: string;
  formattedAddress?: string;
}

export type MapProviderId = 'none' | 'google-maps' | 'mapbox';

export interface MapProvider {
  id: MapProviderId;
  displayName: string;
  isPaid: boolean;
  isEnabledByAdmin: boolean;
  isKeyConfigured: boolean;
  isActive: boolean;
  statusReason: string;
}

export interface LocationPermissionState {
  status: GeolocationPermissionStatus;
  isSupported: boolean;
  canRetry: boolean;
  explanation: string;
  errorMessage: string | null;
}

export type ParkingLocationSource = 'manual' | 'gps' | 'map_pin';

export interface ParkingMapMarker {
  id: string;
  listingId?: string;
  propertyId?: string;
  title: string;
  locality: string;
  city: string;
  landmark?: string | null;
  entranceDescription?: string | null;
  coordinates: Coordinates;
  hourlyRate?: number;
  currency?: string;
  covered?: boolean;
  availabilityStatus?: 'available' | 'limited' | 'full';
  availabilityLabel?: string;
  distanceMeters?: number | null;
  isConfirmedLocation: boolean;
  isDemoData: boolean;
  categoryLabel?: string;
}

export interface DelhiNcrLocalityPreset {
  id: string;
  name: string;
  locality: string;
  city: string;
  state: string;
  country: string;
  pincode: string;
  landmark: string;
  coordinates: Coordinates;
  isPilotFocus?: boolean;
}

/**
 * Captured browser Geolocation reading.
 * Latitude, longitude, accuracy, and capture timestamp are kept strictly separate.
 */
export interface CapturedGpsLocation {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  capturedAt: number;
}

export interface ReverseGeocodeResult {
  formattedAddress: string;
  locality?: string;
  city?: string;
  state?: string;
  pincode?: string;
  country?: string;
  provider: string;
}

export interface ForwardGeocodeResult {
  formattedAddress: string;
  coordinates: Coordinates;
  locality?: string;
  city?: string;
  state?: string;
  pincode?: string;
  country?: string;
  provider: string;
}

export interface GeocodingServiceAdapter {
  isConfigured: boolean;
  reverseGeocode: (
    latitude: number,
    longitude: number
  ) => Promise<ReverseGeocodeResult | null>;
}

export interface GpsCaptureError {
  status: Exclude<
    GeolocationPermissionStatus,
    'idle' | 'requesting' | 'granted'
  >;
  message: string;
}
