import { useState, type FormEvent } from 'react';
import {
  ArrowRight,
  BarChart3,
  Building2,
  CalendarCheck2,
  CheckCircle2,
  DollarSign,
  Layers,
  ShieldCheck,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/src/app/AuthContext';
import { useRole } from '@/src/app/RoleContext';
import {
  Alert,
  Button,
  Card,
  Container,
  Input,
  Select,
  Textarea,
  type SelectOption,
} from '@/src/components';
import { AUTH_ROUTES, BUSINESS_ROUTES } from '@/src/constants/routes';
import { useDocumentMeta } from '@/src/hooks/useDocumentMeta';
import {
  getBackendConnectionInfo,
  submitBusinessEnquiry,
} from '@/src/services';

const TARGET_PROPERTY_TYPES: readonly string[] = [
  'Office buildings',
  'Shopping malls',
  'Hospitals',
  'Hotels',
  'Commercial property owners',
  'Parking facility operators',
  'Property management organizations',
];

const PROPERTY_TYPE_OPTIONS: readonly SelectOption[] = TARGET_PROPERTY_TYPES.map(
  (label) => ({ value: label, label })
);

interface EnquiryFormState {
  contactPerson: string;
  organizationName: string;
  workEmail: string;
  phoneNumber: string;
  propertyType: string;
  city: string;
  capacity: string;
  message: string;
}

type EnquiryErrors = Partial<Record<keyof EnquiryFormState, string>>;

const INITIAL_FORM: EnquiryFormState = {
  contactPerson: '',
  organizationName: '',
  workEmail: '',
  phoneNumber: '',
  propertyType: TARGET_PROPERTY_TYPES[0],
  city: '',
  capacity: '',
  message: '',
};

export function BusinessPartnersPage() {
  useDocumentMeta({
    title: 'Business Partners — SPOTZA',
    description:
      'Make every parking space work smarter with multi-property management, inventory oversight, and utilization analytics for commercial parking partners.',
  });

  const navigate = useNavigate();
  const { isAuthenticated } = useAuth();
  const { switchRole } = useRole();
  const [imageError, setImageError] = useState(false);

  const [form, setForm] = useState<EnquiryFormState>(INITIAL_FORM);
  const [errors, setErrors] = useState<EnquiryErrors>({});
  const [submittedOrg, setSubmittedOrg] = useState<string | null>(null);
  const [submissionSource, setSubmissionSource] = useState<'demo' | 'supabase'>('demo');
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const backendInfo = getBackendConnectionInfo();

  const handleOpenPartnerWorkspace = () => {
    if (isAuthenticated) {
      switchRole('business-partner');
      navigate(BUSINESS_ROUTES.DASHBOARD);
      return;
    }
    navigate(AUTH_ROUTES.SIGN_IN);
  };

  const validate = (): boolean => {
    const next: EnquiryErrors = {};
    if (!form.contactPerson.trim()) {
      next.contactPerson = 'Please enter a contact person name.';
    }
    if (!form.organizationName.trim()) {
      next.organizationName = 'Please enter your organization name.';
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.workEmail.trim())) {
      next.workEmail = 'Please enter a valid work email address.';
    }
    if (form.phoneNumber.trim().length < 7) {
      next.phoneNumber = 'Please enter a valid contact phone number.';
    }
    if (!form.city.trim()) {
      next.city = 'Please enter your city.';
    }
    const numericCapacity = Number(form.capacity);
    if (!form.capacity.trim() || Number.isNaN(numericCapacity) || numericCapacity < 1) {
      next.capacity = 'Enter an approximate parking capacity of at least 1.';
    }
    if (form.message.trim().length < 10) {
      next.message = 'Please include at least 10 characters describing your properties.';
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitError(null);
    if (!validate()) return;

    const orgName = form.organizationName.trim();

    if (!backendInfo.isConfigured) {
      setSubmissionSource('demo');
      setSubmittedOrg(orgName);
      setForm(INITIAL_FORM);
      setErrors({});
      return;
    }

    setIsSubmitting(true);
    const result = await submitBusinessEnquiry({
      contactName: form.contactPerson.trim(),
      organizationName: orgName,
      workEmail: form.workEmail.trim(),
      phone: form.phoneNumber.trim(),
      propertyType: form.propertyType,
      city: form.city.trim(),
      approximateCapacity: Number(form.capacity),
      message: form.message.trim(),
    });
    setIsSubmitting(false);

    if (!result.ok) {
      setSubmitError(result.error.message);
      return;
    }

    setSubmissionSource('supabase');
    setSubmittedOrg(orgName);
    setForm(INITIAL_FORM);
    setErrors({});
  };

  return (
    <div className="py-12 sm:py-16">
      <Container maxWidth="xl" className="space-y-14">
        <section className="grid items-center gap-10 lg:grid-cols-12">
          <div className="space-y-5 lg:col-span-6">
            <p className="text-xs font-bold tracking-wide text-[var(--spotza-secondary-green)]">
              Commercial &amp; Enterprise Parking Operations
            </p>
            <h1 className="text-3xl font-extrabold tracking-tight text-[var(--spotza-deep-forest)] sm:text-4xl lg:text-5xl [text-wrap:balance]">
              Make Every Parking Space Work Smarter.
            </h1>
            <p className="text-sm leading-relaxed text-[var(--spotza-text-secondary)] sm:text-base">
              Built for commercial operators, hospitals, hotels, office
              campuses, and retail hubs looking for centralized parking
              inventory and booking oversight.
            </p>
            <div className="flex flex-wrap gap-2 text-xs font-medium text-[var(--spotza-text-secondary)]">
              {TARGET_PROPERTY_TYPES.map((type, idx) => (
                <span key={type}>
                  {idx > 0 && <span aria-hidden="true"> · </span>}
                  {type}
                </span>
              ))}
            </div>
            <div className="pt-1">
              <Button
                variant="primary"
                size="lg"
                rightIcon={<ArrowRight className="h-4 w-4" />}
                onClick={handleOpenPartnerWorkspace}
              >
                Open Business Dashboard Preview
              </Button>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="aspect-[4/3] w-full overflow-hidden rounded-2xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-deep-forest)] shadow-[0_14px_34px_rgba(16,45,37,0.08)]">
              {!imageError ? (
                <img
                  src="/src/assets/images/parking_commercial_hub_1797360387193.jpg"
                  alt="Multi-level commercial parking hub integrated with SPOTZA partner management"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  onError={() => setImageError(true)}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-[var(--spotza-deep-forest)] to-[var(--spotza-secondary-green)] p-8 text-center text-[var(--spotza-mint)]">
                  <Building2 className="mb-3 h-9 w-9 text-[var(--spotza-emerald)]" />
                  <p className="text-base font-bold">
                    Commercial Parking Properties
                  </p>
                </div>
              )}
            </div>
          </div>
        </section>

        <section id="property-management" className="space-y-6">
          <div className="space-y-2">
            <h2 className="text-2xl font-extrabold tracking-tight text-[var(--spotza-deep-forest)]">
              Partner Platform Capabilities
            </h2>
            <p className="max-w-2xl text-sm text-[var(--spotza-text-secondary)]">
              Structured to separate commercial property management from
              personal driver sessions while using a single SPOTZA account.
            </p>
          </div>

          <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            <Card padding="md">
              <Building2 className="mb-3 h-5 w-5 text-[var(--spotza-emerald)]" />
              <h3 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                Multi-property management
              </h3>
              <p className="mt-1.5 text-sm text-[var(--spotza-text-secondary)]">
                Organize multiple garages, surface lots, and campus zones under
                one partner profile.
              </p>
            </Card>
            <Card padding="md">
              <Layers className="mb-3 h-5 w-5 text-[var(--spotza-emerald)]" />
              <h3 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                Parking inventory management
              </h3>
              <p className="mt-1.5 text-sm text-[var(--spotza-text-secondary)]">
                Track bay capacity, vehicle clearances, and base pricing across
                each property.
              </p>
            </Card>
            <Card padding="md">
              <ShieldCheck className="mb-3 h-5 w-5 text-[var(--spotza-emerald)]" />
              <h3 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                Occupancy monitoring
              </h3>
              <p className="mt-1.5 text-sm text-[var(--spotza-text-secondary)]">
                Prepare live occupancy tracking feeds once facility telemetry
                and backend structures connect.
              </p>
            </Card>
            <Card padding="md">
              <BarChart3 className="mb-3 h-5 w-5 text-[var(--spotza-emerald)]" />
              <h3 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                Utilization analytics
              </h3>
              <p className="mt-1.5 text-sm text-[var(--spotza-text-secondary)]">
                Evaluate peak demand windows and underutilized capacity across
                districts.
              </p>
            </Card>
            <Card padding="md">
              <CalendarCheck2 className="mb-3 h-5 w-5 text-[var(--spotza-emerald)]" />
              <h3 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                Centralized booking overview
              </h3>
              <p className="mt-1.5 text-sm text-[var(--spotza-text-secondary)]">
                Review active, upcoming, and completed reservations across
                managed facilities.
              </p>
            </Card>
            <Card padding="md">
              <DollarSign className="mb-3 h-5 w-5 text-[var(--spotza-emerald)]" />
              <h3 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                Estimated earnings overview
              </h3>
              <p className="mt-1.5 text-sm text-[var(--spotza-text-secondary)]">
                Inspect modeled monthly projections per property without
                unverified financial guarantees.
              </p>
            </Card>
          </div>
        </section>

        {/* Partnership Enquiry Form */}
        <section aria-labelledby="partner-enquiry-heading" className="grid gap-8 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-5">
            <h2
              id="partner-enquiry-heading"
              className="text-2xl font-extrabold tracking-tight text-[var(--spotza-deep-forest)]"
            >
              Business Partnership Enquiry
            </h2>
            <p className="text-sm leading-relaxed text-[var(--spotza-text-secondary)]">
              Share your property type and approximate parking capacity to test
              the commercial partner intake flow.
            </p>
            <Alert
              variant={backendInfo.isConfigured ? 'info' : 'warning'}
              title={
                backendInfo.isConfigured
                  ? 'Supabase Backend Connected'
                  : 'Demo Mode Active (Backend Not Configured)'
              }
            >
              {backendInfo.isConfigured
                ? 'Submitting sends your enquiry directly to the SPOTZA business_enquiries intake table under write-only RLS.'
                : 'Supabase credentials are not configured. This form validates inputs locally without writing to a live database.'}
            </Alert>
          </div>

          <div className="lg:col-span-7">
            <Card padding="lg">
              {submittedOrg ? (
                <div className="space-y-4 py-4">
                  <div className="flex items-center gap-3 text-[var(--spotza-deep-forest)]">
                    <CheckCircle2 className="h-6 w-6 shrink-0 text-[var(--spotza-emerald)]" />
                    <h3 className="text-lg font-extrabold">
                      {submissionSource === 'supabase'
                        ? `Partnership Enquiry Saved for ${submittedOrg}`
                        : `Demo Enquiry Validated for ${submittedOrg}`}
                    </h3>
                  </div>
                  <p className="text-sm leading-relaxed text-[var(--spotza-text-secondary)]">
                    {submissionSource === 'supabase'
                      ? 'Your partnership enquiry was recorded in Supabase (write-only business_enquiries intake).'
                      : 'Local form validation succeeded in Demo Mode. No record was written to a live database.'}
                  </p>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setSubmittedOrg(null)}
                  >
                    {submissionSource === 'supabase'
                      ? 'Submit Another Enquiry'
                      : 'Submit Another Demo Enquiry'}
                  </Button>
                </div>
              ) : (
                <form onSubmit={handleSubmit} noValidate className="space-y-4">
                  {submitError && (
                    <Alert variant="error" title="Enquiry Submission Failed">
                      {submitError}
                    </Alert>
                  )}
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Input
                      label="Contact Person"
                      placeholder="Full name"
                      value={form.contactPerson}
                      error={errors.contactPerson}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          contactPerson: e.target.value,
                        }))
                      }
                      required
                    />
                    <Input
                      label="Organization Name"
                      placeholder="Company or property group"
                      value={form.organizationName}
                      error={errors.organizationName}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          organizationName: e.target.value,
                        }))
                      }
                      required
                    />
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <Input
                      label="Work Email"
                      type="email"
                      placeholder="name@organization.com"
                      value={form.workEmail}
                      error={errors.workEmail}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          workEmail: e.target.value,
                        }))
                      }
                      required
                    />
                    <Input
                      label="Phone Number"
                      type="tel"
                      placeholder="+1 (555) 000-0000"
                      value={form.phoneNumber}
                      error={errors.phoneNumber}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          phoneNumber: e.target.value,
                        }))
                      }
                      required
                    />
                  </div>

                  <div className="grid gap-4 sm:grid-cols-3">
                    <Select
                      label="Property Type"
                      options={PROPERTY_TYPE_OPTIONS}
                      value={form.propertyType}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          propertyType: e.target.value,
                        }))
                      }
                    />
                    <Input
                      label="City"
                      placeholder="City name"
                      value={form.city}
                      error={errors.city}
                      onChange={(e) =>
                        setForm((prev) => ({ ...prev, city: e.target.value }))
                      }
                      required
                    />
                    <Input
                      label="Approx. Capacity"
                      type="number"
                      min={1}
                      placeholder="e.g. 120"
                      value={form.capacity}
                      error={errors.capacity}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          capacity: e.target.value,
                        }))
                      }
                      required
                    />
                  </div>

                  <Textarea
                    label="Message"
                    placeholder="Describe your parking facilities, operating hours, or goals..."
                    value={form.message}
                    error={errors.message}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, message: e.target.value }))
                    }
                    required
                  />

                  <Button
                    type="submit"
                    variant="primary"
                    size="lg"
                    fullWidth
                    isLoading={isSubmitting}
                  >
                    {backendInfo.isConfigured
                      ? 'Submit Partnership Enquiry'
                      : 'Submit Demo Enquiry'}
                  </Button>
                </form>
              )}
            </Card>
          </div>
        </section>
      </Container>
    </div>
  );
}
