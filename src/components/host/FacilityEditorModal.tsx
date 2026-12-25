import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  Alert,
  Button,
  Checkbox,
  Input,
  Modal,
  OwnerLocationEditor,
  Select,
  type ConfirmedOwnerLocationValue,
} from '@/src/components';
import {
  createParkingListing,
  createParkingProperty,
  createSignedStorageUrl,
  deleteListingImage,
  isSensitiveListingEdit,
  registerListingImage,
  setListingFacilities,
  updateParkingListing,
  updateParkingProperty,
  uploadToBucket,
  upsertListingPricingRate,
  type AuthorizedFacilityBundle,
} from '@/src/services';
import type {
  DbFacilityType,
  DbVehicleType,
} from '@/src/types/database';
import { FacilityStatusBadge } from './FacilityStatusBadge';

export interface FacilityEditorModalProps {
  isOpen: boolean;
  onClose: () => void;
  scope: 'individual_owner' | 'operator';
  userId: string;
  businessProfileId?: string | null;
  editingBundle?: AuthorizedFacilityBundle | null;
  onSaved: (message: string) => void;
}

const PARKING_CATEGORY_OPTIONS = [
  { value: 'private_bay', label: 'Private Bay / Driveway' },
  { value: 'covered_garage', label: 'Covered Garage / Stilt' },
  { value: 'open_lot', label: 'Open Surface Lot' },
  { value: 'commercial_structure', label: 'Multi-Level / Commercial Plaza' },
  { value: 'valet_lot', label: 'Valet Managed Facility' },
];

const VEHICLE_CATEGORY_LABELS: Record<DbVehicleType, string> = {
  two_wheeler: 'Two-Wheeler',
  car: 'Car / Hatchback / Sedan',
  suv: 'SUV / MPV',
  commercial: 'Commercial / Van',
};

const AMENITY_LABELS: Record<DbFacilityType, string> = {
  cctv: 'CCTV Surveillance',
  security_guard: '24/7 Security Guard',
  covered_parking: 'Covered / Weather Shield',
  lighting: 'Night Lighting',
  ev_charging: 'EV Charging Point',
  twenty_four_hour_access: '24-Hour Access',
  accessible_parking: 'Accessible Parking Bay',
  controlled_entry: 'Controlled Entry / Boom Barrier',
};

export function FacilityEditorModal({
  isOpen,
  onClose,
  scope,
  userId,
  businessProfileId = null,
  editingBundle = null,
  onSaved,
}: FacilityEditorModalProps) {
  const isEditing = Boolean(editingBundle);
  const canEditProperty =
    !editingBundle || editingBundle.effectivePermissions === 'full_owner';

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [parkingCategory, setParkingCategory] = useState(
    scope === 'operator' ? 'commercial_structure' : 'private_bay'
  );
  const [totalCapacity, setTotalCapacity] = useState(
    scope === 'operator' ? '25' : '1'
  );
  const [covered, setCovered] = useState(true);
  const [selfParkingAvailable, setSelfParkingAvailable] = useState(true);
  const [valetAvailable, setValetAvailable] = useState(false);
  const [bookingConditions, setBookingConditions] = useState('');
  const [vehicleCategories, setVehicleCategories] = useState<DbVehicleType[]>([
    'car',
  ]);
  const [amenities, setAmenities] = useState<DbFacilityType[]>([
    'lighting',
    'cctv',
  ]);
  const [initialHourlyRate, setInitialHourlyRate] = useState(
    scope === 'operator' ? '60' : '40'
  );
  const [locationDraft, setLocationDraft] =
    useState<ConfirmedOwnerLocationValue | null>(null);

  const [existingImages, setExistingImages] = useState<
    Array<{ id: string; storagePath: string; signedUrl: string | null }>
  >([]);
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMessage(null);
    setPendingFiles([]);

    if (editingBundle) {
      const { listing, property, facilities, images } = editingBundle;
      setTitle(listing.title);
      setDescription(listing.description ?? '');
      setParkingCategory(listing.parking_category);
      setTotalCapacity(String(listing.total_capacity));
      setCovered(listing.covered);
      setSelfParkingAvailable(listing.self_parking_available ?? true);
      setValetAvailable(listing.valet_available ?? false);
      setBookingConditions(listing.booking_conditions ?? '');
      setVehicleCategories(
        listing.supported_vehicle_categories?.length
          ? [...listing.supported_vehicle_categories]
          : ['car']
      );
      setAmenities([...facilities]);
      setLocationDraft({
        address: {
          country: property.country,
          state: property.state,
          city: property.city,
          locality: property.locality,
          streetAddress: property.street_address,
          buildingName: property.building_name ?? '',
          landmark: property.landmark ?? '',
          pincode: property.pincode,
          entranceDescription: property.parking_entrance_description ?? '',
        },
        coordinates:
          typeof property.latitude === 'number' &&
          typeof property.longitude === 'number'
            ? { latitude: property.latitude, longitude: property.longitude }
            : null,
        accuracyMeters: property.location_accuracy_meters,
        locationSource: property.location_source,
        locationConfirmed: property.location_confirmed,
      });

      void (async () => {
        const resolved = await Promise.all(
          images.map(async (img) => {
            const urlRes = await createSignedStorageUrl(
              'parking-images',
              img.storage_path,
              600
            );
            return {
              id: img.id,
              storagePath: img.storage_path,
              signedUrl: urlRes.ok ? urlRes.data : img.image_url,
            };
          })
        );
        setExistingImages(resolved);
      })();
    } else {
      setTitle('');
      setDescription('');
      setParkingCategory(
        scope === 'operator' ? 'commercial_structure' : 'private_bay'
      );
      setTotalCapacity(scope === 'operator' ? '25' : '1');
      setCovered(true);
      setSelfParkingAvailable(true);
      setValetAvailable(false);
      setBookingConditions('');
      setVehicleCategories(['car']);
      setAmenities(['lighting', 'cctv']);
      setInitialHourlyRate(scope === 'operator' ? '60' : '40');
      setLocationDraft(null);
      setExistingImages([]);
    }
  }, [editingBundle, isOpen, scope]);

  const handleLocationChange = useCallback(
    (value: ConfirmedOwnerLocationValue) => {
      setLocationDraft(value);
    },
    []
  );

  const toggleVehicleCategory = (cat: DbVehicleType) => {
    setVehicleCategories((prev) =>
      prev.includes(cat) ? prev.filter((item) => item !== cat) : [...prev, cat]
    );
  };

  const toggleAmenity = (fac: DbFacilityType) => {
    setAmenities((prev) =>
      prev.includes(fac) ? prev.filter((item) => item !== fac) : [...prev, fac]
    );
  };

  const parsedCapacity = Number.parseInt(totalCapacity, 10);

  const requiresReapprovalWarning = useMemo(() => {
    if (!editingBundle) return false;
    const { listing, property } = editingBundle;
    if (listing.status !== 'active' && listing.status !== 'paused') {
      return false;
    }

    const listingSensitive = isSensitiveListingEdit(listing, {
      title: title.trim(),
      parking_category: parkingCategory,
      covered,
      total_capacity: Number.isFinite(parsedCapacity) ? parsedCapacity : listing.total_capacity,
      valet_available: valetAvailable,
      supported_vehicle_categories: vehicleCategories,
    });

    const addressSensitive = Boolean(
      locationDraft &&
        (locationDraft.address.city.trim() !== property.city ||
          locationDraft.address.locality.trim() !== property.locality ||
          (locationDraft.address.streetAddress ?? '').trim() !==
            property.street_address ||
          (locationDraft.address.pincode ?? '').trim() !== property.pincode ||
          (locationDraft.coordinates?.latitude ?? null) !== property.latitude ||
          (locationDraft.coordinates?.longitude ?? null) !== property.longitude)
    );

    return listingSensitive || addressSensitive;
  }, [
    covered,
    editingBundle,
    locationDraft,
    parkingCategory,
    parsedCapacity,
    title,
    valetAvailable,
    vehicleCategories,
  ]);

  const handleRemoveExistingImage = async (imageId: string) => {
    const res = await deleteListingImage(imageId);
    if (!res.ok) {
      setErrorMessage(res.error.message);
      return;
    }
    setExistingImages((prev) => prev.filter((img) => img.id !== imageId));
  };

  const handleSave = async (submitMode: 'draft' | 'pending_approval' | 'save_edit') => {
    setErrorMessage(null);

    if (!title.trim()) {
      setErrorMessage('Facility name / title is required.');
      return;
    }
    if (!Number.isInteger(parsedCapacity) || parsedCapacity < 1) {
      setErrorMessage('Total bay capacity must be a positive whole number.');
      return;
    }
    if (vehicleCategories.length === 0) {
      setErrorMessage('Select at least one supported vehicle category.');
      return;
    }
    if (!locationDraft || !locationDraft.locationConfirmed) {
      setErrorMessage(
        'Confirm the parking entrance location & address checkbox before saving.'
      );
      return;
    }

    const parsedRate = Number(initialHourlyRate);
    if (!isEditing && (!Number.isFinite(parsedRate) || parsedRate < 0)) {
      setErrorMessage('Enter a valid non-negative initial hourly rate.');
      return;
    }

    setIsSaving(true);
    try {
      let targetListingId = editingBundle?.listing.id ?? '';

      if (editingBundle) {
        if (canEditProperty) {
          const propRes = await updateParkingProperty(editingBundle.property.id, {
            property_name: title.trim(),
            property_type:
              scope === 'operator' ? 'commercial_garage' : 'private_driveway',
            description: description.trim(),
            country: locationDraft.address.country.trim(),
            state: locationDraft.address.state.trim(),
            city: locationDraft.address.city.trim(),
            locality: locationDraft.address.locality.trim(),
            street_address: (locationDraft.address.streetAddress ?? '').trim(),
            landmark: locationDraft.address.landmark?.trim() || null,
            pincode: (locationDraft.address.pincode ?? '').trim(),
            parking_entrance_description:
              locationDraft.address.entranceDescription?.trim() || null,
            latitude: locationDraft.coordinates?.latitude ?? null,
            longitude: locationDraft.coordinates?.longitude ?? null,
            location_accuracy_meters: locationDraft.accuracyMeters,
            location_source: locationDraft.locationSource,
            location_confirmed: true,
          });
          if (!propRes.ok) {
            setErrorMessage(propRes.error.message);
            setIsSaving(false);
            return;
          }
        }

        const nextStatus =
          submitMode === 'pending_approval'
            ? 'pending_approval'
            : submitMode === 'draft'
              ? 'draft'
              : editingBundle.listing.status;

        const listRes = await updateParkingListing(editingBundle.listing.id, {
          title: title.trim(),
          description: description.trim(),
          parking_category: parkingCategory,
          covered,
          total_capacity: parsedCapacity,
          self_parking_available: selfParkingAvailable,
          valet_available: valetAvailable,
          booking_conditions: bookingConditions.trim(),
          supported_vehicle_categories: vehicleCategories,
          status: nextStatus,
        });

        if (!listRes.ok) {
          setErrorMessage(listRes.error.message);
          setIsSaving(false);
          return;
        }
        targetListingId = listRes.data.id;
      } else {
        const propRes = await createParkingProperty({
          owner_user_id: userId,
          business_profile_id:
            scope === 'operator' ? businessProfileId ?? null : null,
          property_name: title.trim(),
          property_type:
            scope === 'operator' ? 'commercial_garage' : 'private_driveway',
          description: description.trim(),
          country: locationDraft.address.country.trim(),
          state: locationDraft.address.state.trim(),
          city: locationDraft.address.city.trim(),
          locality: locationDraft.address.locality.trim(),
          street_address: (locationDraft.address.streetAddress ?? '').trim(),
          landmark: locationDraft.address.landmark?.trim() || null,
          pincode: (locationDraft.address.pincode ?? '').trim(),
          parking_entrance_description:
            locationDraft.address.entranceDescription?.trim() || null,
          latitude: locationDraft.coordinates?.latitude ?? null,
          longitude: locationDraft.coordinates?.longitude ?? null,
          location_accuracy_meters: locationDraft.accuracyMeters,
          location_source: locationDraft.locationSource,
          location_confirmed: true,
        });

        if (!propRes.ok) {
          setErrorMessage(propRes.error.message);
          setIsSaving(false);
          return;
        }

        const listRes = await createParkingListing({
          property_id: propRes.data.id,
          owner_user_id: userId,
          title: title.trim(),
          description: description.trim(),
          parking_category: parkingCategory,
          covered,
          total_capacity: parsedCapacity,
          status: submitMode === 'pending_approval' ? 'pending_approval' : 'draft',
          self_parking_available: selfParkingAvailable,
          valet_available: valetAvailable,
          booking_conditions: bookingConditions.trim(),
          supported_vehicle_categories: vehicleCategories,
        });

        if (!listRes.ok) {
          setErrorMessage(listRes.error.message);
          setIsSaving(false);
          return;
        }
        targetListingId = listRes.data.id;

        if (parsedRate >= 0) {
          await upsertListingPricingRate({
            listingId: targetListingId,
            vehicleCategory: vehicleCategories[0] ?? 'car',
            pricingUnit: 'hourly',
            amount: parsedRate,
            currency: 'INR',
          });
        }
      }

      const facRes = await setListingFacilities(targetListingId, amenities);
      if (!facRes.ok) {
        setErrorMessage(facRes.error.message);
        setIsSaving(false);
        return;
      }

      for (let i = 0; i < pendingFiles.length; i += 1) {
        const uploadRes = await uploadToBucket({
          bucket: 'parking-images',
          userId,
          resourceId: targetListingId,
          file: pendingFiles[i],
        });
        if (!uploadRes.ok) {
          setErrorMessage(uploadRes.error.message);
          setIsSaving(false);
          return;
        }
        await registerListingImage({
          listing_id: targetListingId,
          storage_path: uploadRes.data.storagePath,
          display_order: existingImages.length + i,
        });
      }

      setIsSaving(false);
      onSaved(
        submitMode === 'pending_approval'
          ? 'Facility saved and submitted for Admin approval.'
          : requiresReapprovalWarning
            ? 'Sensitive facility changes saved. Listing moved back to Pending Admin Approval.'
            : isEditing
              ? 'Facility details updated.'
              : 'Facility saved as draft.'
      );
      onClose();
    } catch (err) {
      setIsSaving(false);
      setErrorMessage(
        err instanceof Error ? err.message : 'Unexpected error saving facility.'
      );
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      size="lg"
      title={
        isEditing
          ? `Edit Facility: ${editingBundle?.listing.title}`
          : scope === 'operator'
            ? 'Add Commercial Parking Facility'
            : 'Add Parking Space'
      }
      description="Configure facility details, operational options, amenities, photos, and confirmed entrance location. New or sensitive edits require Admin approval before public listing."
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button variant="outline" size="sm" onClick={onClose} disabled={isSaving}>
            Cancel
          </Button>
          {(!editingBundle ||
            editingBundle.listing.status === 'draft' ||
            editingBundle.listing.status === 'rejected') && (
            <>
              <Button
                variant="secondary"
                size="sm"
                isLoading={isSaving}
                onClick={() => void handleSave('draft')}
              >
                Save as Draft
              </Button>
              <Button
                variant="primary"
                size="sm"
                isLoading={isSaving}
                onClick={() => void handleSave('pending_approval')}
              >
                Submit for Admin Approval
              </Button>
            </>
          )}
          {editingBundle &&
            editingBundle.listing.status !== 'draft' &&
            editingBundle.listing.status !== 'rejected' && (
              <Button
                variant="primary"
                size="sm"
                isLoading={isSaving}
                onClick={() => void handleSave('save_edit')}
              >
                {requiresReapprovalWarning
                  ? 'Save & Submit for Re-Approval'
                  : 'Save Facility Changes'}
              </Button>
            )}
        </div>
      }
    >
      <div className="space-y-5">
        {editingBundle && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-warm-white)] px-3.5 py-2.5 text-xs">
            <span className="font-semibold text-[var(--spotza-deep-forest)]">
              Current Approval &amp; Publication Status:
            </span>
            <FacilityStatusBadge status={editingBundle.listing.status} />
          </div>
        )}

        {editingBundle?.listing.status === 'rejected' &&
          editingBundle.listing.rejected_reason && (
            <Alert variant="error" title="Admin Rejection Reason">
              {editingBundle.listing.rejected_reason}
            </Alert>
          )}

        {requiresReapprovalWarning && (
          <Alert variant="warning" title="Re-Approval Will Be Triggered">
            <span className="inline-flex items-center gap-1.5">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              You modified sensitive facility details (name, category, capacity,
              valet, vehicle categories, or location). Saving will automatically move
              this facility to Pending Admin Approval.
            </span>
          </Alert>
        )}

        {errorMessage && (
          <Alert variant="error" title="Unable to Save Facility">
            {errorMessage}
          </Alert>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            label="Facility Title *"
            placeholder={
              scope === 'operator'
                ? 'e.g. Emerald Plaza Multi-Level Garage'
                : 'e.g. Shanti Niketan Covered Stilt Bay'
            }
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
          />
          <Select
            label="Parking Category *"
            options={PARKING_CATEGORY_OPTIONS}
            value={parkingCategory}
            onChange={(e) => setParkingCategory(e.target.value)}
          />
          <Input
            label="Total Bay Capacity *"
            type="number"
            min={1}
            value={totalCapacity}
            onChange={(e) => setTotalCapacity(e.target.value)}
            required
          />
          {!isEditing && (
            <Input
              label="Initial Base Hourly Rate (INR) *"
              type="number"
              min={0}
              step="1"
              value={initialHourlyRate}
              onChange={(e) => setInitialHourlyRate(e.target.value)}
              helperText="Full pricing rules can be configured per vehicle category after saving."
              required
            />
          )}
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="facility-description-input"
            className="block text-xs font-bold text-[var(--spotza-deep-forest)]"
          >
            Facility Description
          </label>
          <textarea
            id="facility-description-input"
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Describe access ramp clearance, lighting, nearby landmarks, and security coverage..."
            className="w-full rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-white)] px-3 py-2 text-xs text-[var(--spotza-text-primary)] focus:border-[var(--spotza-emerald)] focus:outline-none"
          />
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="facility-conditions-input"
            className="block text-xs font-bold text-[var(--spotza-deep-forest)]"
          >
            Booking Conditions &amp; Access Notes
          </label>
          <textarea
            id="facility-conditions-input"
            rows={2}
            value={bookingConditions}
            onChange={(e) => setBookingConditions(e.target.value)}
            placeholder="e.g. Gate entry requires 4-digit OTP. Height clearance max 2.1m."
            className="w-full rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-white)] px-3 py-2 text-xs text-[var(--spotza-text-primary)] focus:border-[var(--spotza-emerald)] focus:outline-none"
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2 rounded-xl border border-[var(--spotza-border-subtle)] p-3">
            <p className="text-xs font-bold text-[var(--spotza-deep-forest)]">
              Supported Vehicle Categories *
            </p>
            <div className="grid grid-cols-1 gap-1.5">
              {(Object.keys(VEHICLE_CATEGORY_LABELS) as DbVehicleType[]).map(
                (cat) => (
                  <Checkbox
                    key={cat}
                    checked={vehicleCategories.includes(cat)}
                    onChange={() => toggleVehicleCategory(cat)}
                    label={VEHICLE_CATEGORY_LABELS[cat]}
                  />
                )
              )}
            </div>
          </div>

          <div className="space-y-2 rounded-xl border border-[var(--spotza-border-subtle)] p-3">
            <p className="text-xs font-bold text-[var(--spotza-deep-forest)]">
              Operational Modes
            </p>
            <div className="space-y-1.5">
              <Checkbox
                checked={covered}
                onChange={(e) => setCovered(e.target.checked)}
                label="Covered Parking Structure"
              />
              <Checkbox
                checked={selfParkingAvailable}
                onChange={(e) => setSelfParkingAvailable(e.target.checked)}
                label="Self-Parking Supported"
              />
              <Checkbox
                checked={valetAvailable}
                onChange={(e) => setValetAvailable(e.target.checked)}
                label="Valet Parking Available"
              />
            </div>
          </div>
        </div>

        <div className="space-y-2 rounded-xl border border-[var(--spotza-border-subtle)] p-3">
          <p className="text-xs font-bold text-[var(--spotza-deep-forest)]">
            Amenities &amp; Security Features
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            {(Object.keys(AMENITY_LABELS) as DbFacilityType[]).map((fac) => (
              <Checkbox
                key={fac}
                checked={amenities.includes(fac)}
                onChange={() => toggleAmenity(fac)}
                label={AMENITY_LABELS[fac]}
              />
            ))}
          </div>
        </div>

        {canEditProperty ? (
          <OwnerLocationEditor
            initialValue={locationDraft ?? undefined}
            onChange={handleLocationChange}
            title="Facility Address & Entrance Map Pin"
          />
        ) : (
          <Alert variant="info" title="Address Managed by Organization Owner">
            Location &amp; entrance coordinates ({editingBundle?.property.locality},{' '}
            {editingBundle?.property.city}) are read-only for staff accounts.
          </Alert>
        )}

        <div className="space-y-3 rounded-xl border border-[var(--spotza-border-subtle)] p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Camera className="h-4 w-4 text-[var(--spotza-emerald)]" />
              <p className="text-xs font-bold text-[var(--spotza-deep-forest)]">
                Facility Photos (Max 5 MB JPEG/PNG/WebP)
              </p>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--spotza-border-subtle)] bg-[var(--spotza-warm-white)] px-3 py-1.5 text-xs font-semibold text-[var(--spotza-deep-forest)] hover:border-[var(--spotza-emerald)]">
              <Upload className="h-3.5 w-3.5" />
              Select Photos
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                className="sr-only"
                onChange={(e) => {
                  const files = Array.from(e.target.files ?? []);
                  setPendingFiles((prev) => [...prev, ...files]);
                }}
              />
            </label>
          </div>

          {existingImages.length > 0 && (
            <div className="grid gap-2 sm:grid-cols-3">
              {existingImages.map((img) => (
                <div
                  key={img.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-[var(--spotza-border-subtle)] p-2 text-[11px]"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    {img.signedUrl ? (
                      <img
                        src={img.signedUrl}
                        alt="Facility"
                        className="h-10 w-12 shrink-0 rounded object-cover"
                      />
                    ) : (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--spotza-emerald)]" />
                    )}
                    <span className="truncate font-mono">
                      {img.storagePath.split('/').pop()}
                    </span>
                  </div>
                  <button
                    type="button"
                    aria-label="Delete facility photo"
                    onClick={() => void handleRemoveExistingImage(img.id)}
                    className="rounded p-1 text-rose-600 hover:bg-rose-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {pendingFiles.length > 0 && (
            <div className="flex flex-wrap gap-2 text-xs text-[var(--spotza-text-secondary)]">
              {pendingFiles.map((file, idx) => (
                <span
                  key={`${file.name}-${idx}`}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--spotza-warm-white)] px-2.5 py-1"
                >
                  {file.name}
                  <button
                    type="button"
                    onClick={() =>
                      setPendingFiles((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="text-rose-600 hover:underline"
                  >
                    Remove
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
