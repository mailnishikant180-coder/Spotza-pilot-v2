import { Bookmark, Trash2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import {
  Alert,
  Badge,
  Button,
  Container,
  EmptyState,
} from '@/src/components';
import { DRIVER_ROUTES } from '@/src/constants/routes';
import { ParkingCard } from '../components/ParkingCard';
import { useDriverState } from '../context/DriverStateContext';

export function SavedParking() {
  const navigate = useNavigate();
  const {
    parkingSpaces,
    savedParkingIds,
    isParkingSaved,
    removeSavedParking,
    restoreDemoSavedParking,
  } = useDriverState();

  const savedSpaces = savedParkingIds
    .map((id) => parkingSpaces.find((space) => space.id === id))
    .filter((space): space is NonNullable<typeof space> => Boolean(space));

  return (
    <Container maxWidth="xl" className="space-y-6 py-6 sm:py-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-extrabold tracking-tight text-[var(--spotza-deep-forest)]">
              Saved Parking
            </h1>
            <Badge variant="success" showIcon={false}>
              {savedSpaces.length} Saved
            </Badge>
          </div>
          <p className="mt-1 text-sm text-[var(--spotza-text-secondary)]">
            Bookmarked demo spaces stored in local frontend session state.
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={() => navigate(DRIVER_ROUTES.SEARCH)}
        >
          Explore More Spaces
        </Button>
      </div>

      <Alert variant="info" title="Local Session Storage Only">
        Saved parking spots are managed in frontend React state for this preview and
        are not synced to a database.
      </Alert>

      {savedSpaces.length === 0 ? (
        <EmptyState
          icon={<Bookmark className="h-5 w-5" />}
          title="No saved demo parking spaces"
          description="Save parking locations from Explore or Search Results to keep quick access here."
          action={
            <div className="flex flex-wrap justify-center gap-3">
              <Button
                variant="primary"
                size="sm"
                onClick={() => navigate(DRIVER_ROUTES.SEARCH)}
              >
                Explore Demo Parking
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={restoreDemoSavedParking}
              >
                Restore Sample Saved Spots
              </Button>
            </div>
          }
        />
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {savedSpaces.map((space) => (
            <div key={space.id} className="flex flex-col gap-2">
              <ParkingCard
                space={space}
                isSaved={isParkingSaved(space.id)}
                onToggleSave={removeSavedParking}
                onSelect={(id) => navigate(`/driver/parking/${id}`)}
              />
              <Button
                variant="ghost"
                size="sm"
                leftIcon={<Trash2 className="h-4 w-4 text-[#B91C1C]" />}
                onClick={() => removeSavedParking(space.id)}
              >
                Remove from Saved
              </Button>
            </div>
          ))}
        </div>
      )}
    </Container>
  );
}
