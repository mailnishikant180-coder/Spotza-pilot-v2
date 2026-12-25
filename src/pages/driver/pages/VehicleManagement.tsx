import { useState, type FormEvent } from 'react';
import {
  Bike,
  Car,
  CarFront,
  Check,
  Edit3,
  Plus,
  Trash2,
  Truck,
} from 'lucide-react';
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  Container,
  EmptyState,
  IconButton,
  Input,
  Modal,
  Select,
  type SelectOption,
} from '@/src/components';
import {
  useDriverState,
  type VehicleFormPayload,
} from '../context/DriverStateContext';
import { VEHICLE_CATEGORY_LABELS } from '../data/demoDriverData';
import type { DemoVehicle, VehicleCategory } from '../types/driver.types';

const CATEGORY_OPTIONS: readonly SelectOption[] = [
  { value: 'two-wheeler', label: VEHICLE_CATEGORY_LABELS['two-wheeler'] },
  { value: 'car', label: VEHICLE_CATEGORY_LABELS.car },
  { value: 'suv', label: VEHICLE_CATEGORY_LABELS.suv },
  { value: 'commercial', label: VEHICLE_CATEGORY_LABELS.commercial },
];

function getCategoryIcon(category: VehicleCategory) {
  switch (category) {
    case 'two-wheeler':
      return Bike;
    case 'suv':
      return CarFront;
    case 'commercial':
      return Truck;
    case 'car':
    default:
      return Car;
  }
}

const EMPTY_FORM: VehicleFormPayload = {
  label: '',
  category: 'car',
  platePlaceholder: '',
  color: '',
  isDefault: false,
};

export function VehicleManagement() {
  const {
    vehicles,
    addVehicle,
    updateVehicle,
    removeVehicle,
    setDefaultVehicle,
  } = useDriverState();

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingVehicle, setEditingVehicle] = useState<DemoVehicle | null>(null);
  const [formState, setFormState] = useState<VehicleFormPayload>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);

  const openAddModal = () => {
    setEditingVehicle(null);
    setFormState({
      ...EMPTY_FORM,
      isDefault: vehicles.length === 0,
    });
    setFormError(null);
    setIsModalOpen(true);
  };

  const openEditModal = (vehicle: DemoVehicle) => {
    setEditingVehicle(vehicle);
    setFormState({
      label: vehicle.label,
      category: vehicle.category,
      platePlaceholder: vehicle.platePlaceholder,
      color: vehicle.color,
      isDefault: vehicle.isDefault,
    });
    setFormError(null);
    setIsModalOpen(true);
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!formState.label.trim()) {
      setFormError('Please enter a demo vehicle label.');
      return;
    }
    if (!formState.platePlaceholder.trim()) {
      setFormError('Please enter a demo registration placeholder.');
      return;
    }

    if (editingVehicle) {
      updateVehicle(editingVehicle.id, formState);
    } else {
      addVehicle(formState);
    }

    setIsModalOpen(false);
  };

  return (
    <Container maxWidth="lg" className="space-y-6 py-6 sm:py-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-extrabold tracking-tight text-[var(--spotza-deep-forest)]">
              Vehicle Management
            </h1>
            <Badge variant="info" showIcon={false}>
              Demo Garage
            </Badge>
          </div>
          <p className="mt-1 text-sm text-[var(--spotza-text-secondary)]">
            Add, edit, remove, and select your default demo vehicle across four
            supported categories.
          </p>
        </div>

        <Button
          variant="primary"
          size="sm"
          leftIcon={<Plus className="h-4 w-4" />}
          onClick={openAddModal}
        >
          Add Demo Vehicle
        </Button>
      </div>

      <Alert variant="info" title="Frontend State Only">
        Vehicles added or modified here live only in browser state for this
        session. No database or DMV registry integration is connected.
      </Alert>

      {vehicles.length === 0 ? (
        <EmptyState
          icon={<Car className="h-5 w-5" />}
          title="No demo vehicles added"
          description="Add a demo two-wheeler, car, SUV, or commercial vehicle to personalize parking search and booking previews."
          action={
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Plus className="h-4 w-4" />}
              onClick={openAddModal}
            >
              Add First Demo Vehicle
            </Button>
          }
        />
      ) : (
        <div className="grid gap-5 md:grid-cols-2">
          {vehicles.map((vehicle) => {
            const Icon = getCategoryIcon(vehicle.category);

            return (
              <Card
                key={vehicle.id}
                header={
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <span
                        aria-hidden="true"
                        className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--spotza-mint)] text-[var(--spotza-deep-forest)]"
                      >
                        <Icon className="h-5 w-5 text-[var(--spotza-emerald)]" />
                      </span>
                      <div>
                        <h2 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                          {vehicle.label}
                        </h2>
                        <p className="text-xs text-[var(--spotza-text-secondary)]">
                          {VEHICLE_CATEGORY_LABELS[vehicle.category]}
                        </p>
                      </div>
                    </div>

                    {vehicle.isDefault ? (
                      <Badge variant="success">Default</Badge>
                    ) : (
                      <Badge variant="default" showIcon={false}>
                        Demo
                      </Badge>
                    )}
                  </div>
                }
                footer={
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Button
                      variant={vehicle.isDefault ? 'secondary' : 'outline'}
                      size="sm"
                      disabled={vehicle.isDefault}
                      leftIcon={<Check className="h-4 w-4" />}
                      onClick={() => setDefaultVehicle(vehicle.id)}
                    >
                      {vehicle.isDefault ? 'Active Default' : 'Set as Default'}
                    </Button>

                    <div className="flex items-center gap-1.5">
                      <IconButton
                        ariaLabel={`Edit ${vehicle.label}`}
                        variant="outline"
                        size="sm"
                        icon={<Edit3 className="h-4 w-4" />}
                        onClick={() => openEditModal(vehicle)}
                      />
                      <IconButton
                        ariaLabel={`Remove ${vehicle.label}`}
                        variant="outline"
                        size="sm"
                        icon={<Trash2 className="h-4 w-4 text-[#B91C1C]" />}
                        onClick={() => removeVehicle(vehicle.id)}
                      />
                    </div>
                  </div>
                }
              >
                <div className="space-y-1.5 text-sm">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[var(--spotza-text-secondary)]">
                      Plate Placeholder
                    </span>
                    <span className="font-semibold tabular-nums text-[var(--spotza-deep-forest)]">
                      {vehicle.platePlaceholder}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[var(--spotza-text-secondary)]">
                      Colour Tag
                    </span>
                    <span className="font-medium text-[var(--spotza-text-primary)]">
                      {vehicle.color}
                    </span>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingVehicle ? 'Edit Demo Vehicle' : 'Add Demo Vehicle'}
        description="Supports two-wheelers, cars, SUVs, and commercial vehicles in local state."
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <Input
            label="Vehicle Label"
            placeholder="e.g. City Hatchback (Demo)"
            value={formState.label}
            onChange={(e) => {
              setFormState((prev) => ({ ...prev, label: e.target.value }));
              setFormError(null);
            }}
            required
          />

          <Select
            label="Vehicle Category"
            options={CATEGORY_OPTIONS}
            value={formState.category}
            onChange={(e) =>
              setFormState((prev) => ({
                ...prev,
                category: e.target.value as VehicleCategory,
              }))
            }
            required
          />

          <Input
            label="Registration Placeholder"
            placeholder="e.g. SPZ-9021 (Demo)"
            value={formState.platePlaceholder}
            onChange={(e) => {
              setFormState((prev) => ({
                ...prev,
                platePlaceholder: e.target.value,
              }));
              setFormError(null);
            }}
            required
          />

          <Input
            label="Colour (Optional)"
            placeholder="e.g. Emerald Slate"
            value={formState.color}
            onChange={(e) =>
              setFormState((prev) => ({ ...prev, color: e.target.value }))
            }
          />

          <Checkbox
            label="Set as default vehicle for parking search"
            checked={formState.isDefault}
            onChange={(e) =>
              setFormState((prev) => ({ ...prev, isDefault: e.target.checked }))
            }
          />

          {formError && (
            <Alert variant="error" title="Check Input">
              {formError}
            </Alert>
          )}

          <div className="flex flex-wrap justify-end gap-3 pt-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setIsModalOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm">
              {editingVehicle ? 'Save Changes' : 'Add Demo Vehicle'}
            </Button>
          </div>
        </form>
      </Modal>
    </Container>
  );
}
