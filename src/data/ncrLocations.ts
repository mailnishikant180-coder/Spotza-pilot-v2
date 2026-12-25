import type { Coordinates, DelhiNcrLocalityPreset } from '@/src/types/location';

/**
 * Default map center: Nehru Place, New Delhi (SPOTZA initial pilot hub).
 * Architecture supports Delhi, Gurugram, Noida, Faridabad, Ghaziabad, and wider NCR.
 */
export const NEHRU_PLACE_CENTER: Coordinates = {
  latitude: 28.5494,
  longitude: 77.2519,
};

export const DELHI_NCR_DEFAULT_BOUNDS = {
  minLat: 28.32,
  maxLat: 28.76,
  minLng: 76.96,
  maxLng: 77.48,
} as const;

export const DELHI_NCR_CITIES = [
  'Delhi',
  'Gurugram',
  'Noida',
  'Faridabad',
  'Ghaziabad',
] as const;

export const DELHI_NCR_LOCALITY_PRESETS: readonly DelhiNcrLocalityPreset[] = [
  {
    id: 'ncr-nehru-place',
    name: 'Nehru Place (Pilot Hub)',
    locality: 'Nehru Place',
    city: 'Delhi',
    state: 'Delhi',
    country: 'India',
    pincode: '110019',
    landmark: 'Nehru Place Metro Station & District Centre',
    coordinates: { latitude: 28.5494, longitude: 77.2519 },
    isPilotFocus: true,
  },
  {
    id: 'ncr-kalkaji',
    name: 'Kalkaji / Nehru Enclave',
    locality: 'Kalkaji',
    city: 'Delhi',
    state: 'Delhi',
    country: 'India',
    pincode: '110019',
    landmark: 'Nehru Enclave Metro Gate 2',
    coordinates: { latitude: 28.5438, longitude: 77.2564 },
  },
  {
    id: 'ncr-gk2',
    name: 'Greater Kailash II',
    locality: 'Greater Kailash II',
    city: 'Delhi',
    state: 'Delhi',
    country: 'India',
    pincode: '110048',
    landmark: 'M-Block Market Road',
    coordinates: { latitude: 28.5345, longitude: 77.2414 },
  },
  {
    id: 'ncr-connaught-place',
    name: 'Connaught Place',
    locality: 'Connaught Place',
    city: 'Delhi',
    state: 'Delhi',
    country: 'India',
    pincode: '110001',
    landmark: 'Rajiv Chowk Inner Circle',
    coordinates: { latitude: 28.6315, longitude: 77.2167 },
  },
  {
    id: 'ncr-cyber-city',
    name: 'DLF Cyber City',
    locality: 'DLF Phase II',
    city: 'Gurugram',
    state: 'Haryana',
    country: 'India',
    pincode: '122002',
    landmark: 'CyberHub Tower Complex',
    coordinates: { latitude: 28.495, longitude: 77.0895 },
  },
  {
    id: 'ncr-noida-sec18',
    name: 'Sector 18 Market',
    locality: 'Sector 18',
    city: 'Noida',
    state: 'Uttar Pradesh',
    country: 'India',
    pincode: '201301',
    landmark: 'Sector 18 Metro Plaza',
    coordinates: { latitude: 28.5708, longitude: 77.3261 },
  },
  {
    id: 'ncr-faridabad-sec15',
    name: 'Sector 15 Market',
    locality: 'Sector 15',
    city: 'Faridabad',
    state: 'Haryana',
    country: 'India',
    pincode: '121007',
    landmark: 'Bata Chowk Metro Corridor',
    coordinates: { latitude: 28.3974, longitude: 77.313 },
  },
  {
    id: 'ncr-ghaziabad-indirapuram',
    name: 'Indirapuram / Vaishali',
    locality: 'Indirapuram',
    city: 'Ghaziabad',
    state: 'Uttar Pradesh',
    country: 'India',
    pincode: '201014',
    landmark: 'Vaishali Metro Link Road',
    coordinates: { latitude: 28.6415, longitude: 77.369 },
  },
];
