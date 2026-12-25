import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import { useAuth } from '@/src/app/AuthContext';
import {
  getAuthorizedFacilityPortfolio,
  getBusinessProfilesByOwner,
  type AuthorizedFacilityBundle,
} from '@/src/services';
import type { BusinessProfileRow } from '@/src/types/database';

interface OperatorFacilityContextValue {
  facilities: readonly AuthorizedFacilityBundle[];
  businessProfiles: readonly BusinessProfileRow[];
  activeBusinessProfileId: string | null;
  selectedFacilityId: string | null;
  selectedFacility: AuthorizedFacilityBundle | null;
  isLoading: boolean;
  errorMessage: string | null;
  selectFacility: (listingId: string | null) => void;
  refreshPortfolio: () => Promise<void>;
}

const OperatorFacilityContext =
  createContext<OperatorFacilityContextValue | null>(null);

export function OperatorFacilityProvider({ children }: { children: ReactNode }) {
  const { authUser, isLiveBackend } = useAuth();
  const [facilities, setFacilities] = useState<
    readonly AuthorizedFacilityBundle[]
  >([]);
  const [businessProfiles, setBusinessProfiles] = useState<
    readonly BusinessProfileRow[]
  >([]);
  const [selectedFacilityId, setSelectedFacilityId] = useState<string | null>(
    null
  );
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const refreshPortfolio = useCallback(async () => {
    if (!isLiveBackend || !authUser) {
      setFacilities([]);
      setBusinessProfiles([]);
      setSelectedFacilityId(null);
      setErrorMessage(null);
      return;
    }

    setIsLoading(true);
    setErrorMessage(null);

    const [bpRes, portfolioRes] = await Promise.all([
      getBusinessProfilesByOwner(authUser.id),
      getAuthorizedFacilityPortfolio({
        userId: authUser.id,
        scope: 'operator',
      }),
    ]);

    setIsLoading(false);

    if (bpRes.ok) {
      setBusinessProfiles(bpRes.data);
    }

    if (!portfolioRes.ok) {
      setFacilities([]);
      setErrorMessage(portfolioRes.error.message);
      return;
    }

    setFacilities(portfolioRes.data);
    setSelectedFacilityId((prev) => {
      if (prev && portfolioRes.data.some((f) => f.listing.id === prev)) {
        return prev;
      }
      return portfolioRes.data[0]?.listing.id ?? null;
    });
  }, [authUser, isLiveBackend]);

  useEffect(() => {
    void refreshPortfolio();
  }, [refreshPortfolio]);

  const selectedFacility =
    facilities.find((f) => f.listing.id === selectedFacilityId) ?? null;

  const activeBusinessProfileId =
    businessProfiles[0]?.id ??
    selectedFacility?.property.business_profile_id ??
    null;

  return (
    <OperatorFacilityContext.Provider
      value={{
        facilities,
        businessProfiles,
        activeBusinessProfileId,
        selectedFacilityId,
        selectedFacility,
        isLoading,
        errorMessage,
        selectFacility: setSelectedFacilityId,
        refreshPortfolio,
      }}
    >
      {children}
    </OperatorFacilityContext.Provider>
  );
}

export function useOperatorFacilityContext(): OperatorFacilityContextValue | null {
  return useContext(OperatorFacilityContext);
}
