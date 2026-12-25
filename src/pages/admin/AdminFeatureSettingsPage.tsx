import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  Globe,
  Lock,
  Plus,
  ShieldCheck,
  ToggleLeft,
  ToggleRight,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/src/app/AuthContext';
import { env } from '@/src/app/env';
import {
  Alert,
  Badge,
  Button,
  Card,
  Container,
  Input,
  Select,
  type SelectOption,
} from '@/src/components';
import {
  ADMIN_ROUTES,
} from '@/src/constants/routes';
import {
  PAID_GEOCODING_FLAG_KEY,
  PAID_MAPS_FLAG_KEY,
  resolveMapProviderStatus,
  saveAdminMapProviderSetting,
  setFeatureFlagEnabled,
  upsertFeatureFlag,
} from '@/src/services';
import type { MapProviderId } from '@/src/types/location';

const MAP_PROVIDER_OPTIONS: readonly SelectOption[] = [
  { value: 'none', label: 'Disabled — Offline Spatial Coordinate Fallback' },
  { value: 'google-maps', label: 'Google Maps Platform (Paid Provider)' },
  { value: 'mapbox', label: 'Mapbox GL (Paid Provider)' },
];

export function AdminFeatureSettingsPage() {
  const navigate = useNavigate();
  const {
    authUser,
    featureFlags,
    mapProviderSetting,
    isLiveBackend,
    refreshAccountData,
  } = useAuth();

  const [featureKey, setFeatureKey] = useState('');
  const [featureName, setFeatureName] = useState('');
  const [description, setDescription] = useState('');
  const [selectedProvider, setSelectedProvider] = useState<MapProviderId>(
    mapProviderSetting.active_provider
  );

  useEffect(() => {
    setSelectedProvider(mapProviderSetting.active_provider);
  }, [mapProviderSetting.active_provider]);
  const [isSaving, setIsSaving] = useState(false);
  const [isSavingMapConfig, setIsSavingMapConfig] = useState(false);
  const [togglingKey, setTogglingKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    variant: 'success' | 'error';
    message: string;
  } | null>(null);

  const mapProviderStatus = resolveMapProviderStatus({
    featureFlags,
    requestedProvider: selectedProvider,
  });

  const handleRegisterFeature = async (event: FormEvent) => {
    event.preventDefault();
    setFeedback(null);

    if (!isLiveBackend || !authUser) {
      setFeedback({
        variant: 'error',
        message:
          'Live Supabase connection and admin role authorization are required to register feature flags.',
      });
      return;
    }

    setIsSaving(true);
    const res = await upsertFeatureFlag({
      feature_key: featureKey,
      feature_name: featureName,
      description,
      is_enabled: false,
      updated_by: authUser.id,
    });
    setIsSaving(false);

    if (!res.ok) {
      setFeedback({ variant: 'error', message: res.error.message });
      return;
    }

    setFeatureKey('');
    setFeatureName('');
    setDescription('');
    setFeedback({
      variant: 'success',
      message: `Feature "${res.data.feature_key}" registered in disabled (Coming Soon) state.`,
    });
    await refreshAccountData();
  };

  const handleToggle = async (key: string, nextEnabled: boolean) => {
    setFeedback(null);
    if (!isLiveBackend || !authUser) return;

    setTogglingKey(key);
    const res = await setFeatureFlagEnabled(key, nextEnabled, authUser.id);
    setTogglingKey(null);

    if (!res.ok) {
      setFeedback({ variant: 'error', message: res.error.message });
      return;
    }

    setFeedback({
      variant: 'success',
      message: `Feature "${key}" is now ${nextEnabled ? 'enabled' : 'disabled (Coming Soon)'}.`,
    });
    await refreshAccountData();
  };

  const handleSaveMapProviderSetting = async () => {
    setFeedback(null);
    if (!isLiveBackend || !authUser) {
      setFeedback({
        variant: 'error',
        message:
          'Live Supabase admin session is required to update map provider configuration.',
      });
      return;
    }

    setIsSavingMapConfig(true);
    const res = await saveAdminMapProviderSetting(
      {
        ...mapProviderSetting,
        active_provider: selectedProvider,
      },
      authUser.id
    );
    setIsSavingMapConfig(false);

    if (!res.ok) {
      setFeedback({ variant: 'error', message: res.error.message });
      return;
    }

    setFeedback({
      variant: 'success',
      message: `Map provider setting updated to "${selectedProvider}".`,
    });
    await refreshAccountData();
  };

  return (
    <Container maxWidth="lg" className="space-y-6 py-8">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--spotza-border-subtle)] pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Badge variant="success">Authorized Admin</Badge>
            <Badge variant="info" showIcon={false}>
              Cost &amp; Feature Gating
            </Badge>
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[var(--spotza-deep-forest)]">
            Admin Feature &amp; Map Cost-Control Settings
          </h1>
          <p className="text-sm text-[var(--spotza-text-secondary)]">
            Controlled feature gating for paid map services, geocoding proxies,
            and future infrastructure capabilities. Disabled services never
            trigger external API charges.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          leftIcon={<ArrowLeft className="h-4 w-4" />}
          onClick={() => navigate(ADMIN_ROUTES.DASHBOARD)}
        >
          Back to Control Centre
        </Button>
      </div>

        <Alert variant="info" title="Database-Enforced Authorization">
          Mutations to <code>feature_flags</code> and{' '}
          <code>platform_settings</code> require PostgreSQL{' '}
          <code>public.is_admin()</code> RLS verification. Paid map and
          geocoding flags remain disabled (<code>is_enabled = false</code>)
          until enabled by an authorized administrator.
        </Alert>

        {feedback && (
          <Alert
            variant={feedback.variant}
            title={feedback.variant === 'success' ? 'Updated' : 'Action Blocked'}
          >
            {feedback.message}
          </Alert>
        )}

        {/* Map & Geocoding Cost-Control Panel (Structure 08) */}
        <Card
          padding="lg"
          header={
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 text-base font-bold text-[var(--spotza-deep-forest)]">
                <Globe className="h-4 w-4 text-[var(--spotza-emerald)]" />
                Map Provider &amp; Geocoding Cost Controls
              </span>
              <Badge
                variant={mapProviderStatus.isActive ? 'success' : 'warning'}
                showIcon={false}
              >
                {mapProviderStatus.isActive
                  ? 'Paid Provider Active'
                  : 'Paid APIs Disabled (Manual Fallback)'}
              </Badge>
            </div>
          }
        >
          <div className="grid gap-6 lg:grid-cols-12">
            <div className="space-y-4 lg:col-span-6">
              <Select
                label="Configured Map Provider"
                options={MAP_PROVIDER_OPTIONS}
                value={selectedProvider}
                onChange={(e) =>
                  setSelectedProvider(e.target.value as MapProviderId)
                }
              />
              <Button
                type="button"
                variant="primary"
                size="sm"
                isLoading={isSavingMapConfig}
                disabled={!isLiveBackend}
                onClick={() => void handleSaveMapProviderSetting()}
              >
                Save Active Map Provider
              </Button>
              <p className="text-xs text-[var(--spotza-text-secondary)]">
                {mapProviderStatus.statusReason}
              </p>
            </div>

            <div className="space-y-2.5 rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-warm-white)] p-4 text-xs lg:col-span-6">
              <p className="font-bold text-[var(--spotza-deep-forest)]">
                Public Environment Key Status (Never exposes secrets)
              </p>
              <div className="flex items-center justify-between">
                <span>VITE_GOOGLE_MAPS_API_KEY</span>
                <Badge
                  variant={env.googleMapsApiKey ? 'success' : 'default'}
                  showIcon={false}
                >
                  {env.googleMapsApiKey ? 'Configured' : 'Not Set'}
                </Badge>
              </div>
              <div className="flex items-center justify-between">
                <span>VITE_MAPBOX_ACCESS_TOKEN</span>
                <Badge
                  variant={env.mapboxAccessToken ? 'success' : 'default'}
                  showIcon={false}
                >
                  {env.mapboxAccessToken ? 'Configured' : 'Not Set'}
                </Badge>
              </div>
              <div className="flex items-center justify-between">
                <span>VITE_GEOCODING_ENDPOINT (Proxy)</span>
                <Badge
                  variant={env.geocodingEndpoint ? 'success' : 'default'}
                  showIcon={false}
                >
                  {env.geocodingEndpoint ? 'Configured' : 'Not Set'}
                </Badge>
              </div>
              <p className="pt-1 text-[11px] text-[var(--spotza-text-secondary)]">
                Both <code>{PAID_MAPS_FLAG_KEY}</code> /{' '}
                <code>{PAID_GEOCODING_FLAG_KEY}</code> AND public keys must be
                active before external calls execute.
              </p>
            </div>
          </div>
        </Card>

        <div className="grid gap-6 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <Card
              padding="lg"
              header={
                <span className="inline-flex items-center gap-2 text-base font-bold text-[var(--spotza-deep-forest)]">
                  <Plus className="h-4 w-4 text-[var(--spotza-emerald)]" />
                  Register Feature Identifier
                </span>
              }
            >
              <form onSubmit={handleRegisterFeature} className="space-y-4">
                <Input
                  label="Unique Feature Key"
                  placeholder="e.g. feature_identifier"
                  value={featureKey}
                  onChange={(e) => setFeatureKey(e.target.value)}
                  helperText="Lowercase letters, numbers, and underscores (3–64 chars)."
                  required
                />
                <Input
                  label="Feature Display Name"
                  placeholder="Descriptive feature title"
                  value={featureName}
                  onChange={(e) => setFeatureName(e.target.value)}
                  required
                />
                <Input
                  label="Operational Scope Note"
                  placeholder="Brief description of gated capability"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
                <Button
                  type="submit"
                  variant="primary"
                  size="md"
                  fullWidth
                  isLoading={isSaving}
                  disabled={!isLiveBackend}
                >
                  Register as Disabled (Coming Soon)
                </Button>
              </form>
            </Card>
          </div>

          <div className="lg:col-span-7">
            <Card
              padding="lg"
              header={
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 text-base font-bold text-[var(--spotza-deep-forest)]">
                    <ShieldCheck className="h-4 w-4 text-[var(--spotza-emerald)]" />
                    Registered Features ({featureFlags.length})
                  </span>
                </div>
              }
            >
              {featureFlags.length === 0 ? (
                <div className="flex flex-col items-center gap-2 py-8 text-center">
                  <Lock className="h-8 w-8 text-[var(--spotza-text-secondary)]" />
                  <p className="text-sm font-bold text-[var(--spotza-deep-forest)]">
                    No feature flags loaded
                  </p>
                  <p className="max-w-sm text-xs text-[var(--spotza-text-secondary)]">
                    Connect Supabase and apply migrations 0004 &amp; 0005 to
                    manage <code>paid_maps_provider</code> and{' '}
                    <code>paid_geocoding_api</code>.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {featureFlags.map((flag) => (
                    <div
                      key={flag.feature_key}
                      className="flex flex-col justify-between gap-3 rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-warm-white)] p-4 sm:flex-row sm:items-center"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-bold text-[var(--spotza-deep-forest)]">
                            {flag.feature_name}
                          </p>
                          <Badge
                            variant={flag.is_enabled ? 'success' : 'default'}
                            showIcon={false}
                          >
                            {flag.is_enabled ? 'Enabled' : 'Disabled'}
                          </Badge>
                        </div>
                        <p className="text-xs font-mono text-[var(--spotza-secondary-green)]">
                          {flag.feature_key}
                        </p>
                        {flag.description && (
                          <p className="text-xs text-[var(--spotza-text-secondary)]">
                            {flag.description}
                          </p>
                        )}
                      </div>

                      <Button
                        type="button"
                        variant={flag.is_enabled ? 'outline' : 'primary'}
                        size="sm"
                        isLoading={togglingKey === flag.feature_key}
                        leftIcon={
                          flag.is_enabled ? (
                            <ToggleRight className="h-4 w-4 text-[var(--spotza-emerald)]" />
                          ) : (
                            <ToggleLeft className="h-4 w-4" />
                          )
                        }
                        onClick={() =>
                          void handleToggle(flag.feature_key, !flag.is_enabled)
                        }
                      >
                        {flag.is_enabled ? 'Disable' : 'Enable'}
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>
        </div>
      </Container>
  );
}
