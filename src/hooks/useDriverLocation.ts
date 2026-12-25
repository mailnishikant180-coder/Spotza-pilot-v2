import { useAuth } from '@/src/app/AuthContext';
import {
  useCurrentLocation,
  type UseCurrentLocationResult,
} from './useCurrentLocation';

export type UseDriverLocationResult = UseCurrentLocationResult;

/**
 * Driver-scoped wrapper over `useCurrentLocation` that respects live
 * administrator `feature_flags` for provider-gated reverse geocoding.
 */
export function useDriverLocation(): UseDriverLocationResult {
  const { featureFlags } = useAuth();
  return useCurrentLocation({
    featureFlags,
    allowSessionCache: false,
  });
}
