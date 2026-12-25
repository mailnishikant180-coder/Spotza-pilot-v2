import { useEffect, useState } from 'react';
import { Camera, Cpu, PlugZap, Radio, RefreshCcw } from 'lucide-react';
import {
  Alert,
  Badge,
  Button,
  Card,
  Container,
  useOperatorFacilityContext,
} from '@/src/components';
import {
  infrastructureService,
  type InfrastructureSnapshot,
} from '@/src/services';

export function PartnerIntegrationsPage() {
  const operatorCtx = useOperatorFacilityContext();
  const facilities = operatorCtx?.facilities ?? [];
  const listingIds = facilities.map((f) => f.listing.id);

  const [snapshot, setSnapshot] = useState<InfrastructureSnapshot | null>(null);
  const [loading, setLoading] = useState(false);

  const loadSnapshot = async () => {
    setLoading(true);
    const res = await infrastructureService.getInfrastructureSnapshot(
      listingIds.length > 0 ? listingIds : undefined
    );
    setLoading(false);
    if (res.ok) setSnapshot(res.data);
  };

  useEffect(() => {
    void loadSnapshot();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listingIds.join(',')]);

  const iconForChannel = (id: string) => {
    if (id === 'anpr_camera') return Camera;
    if (id === 'boom_barrier') return Cpu;
    if (id === 'ev_ocpp') return PlugZap;
    return Radio;
  };

  return (
    <Container maxWidth="xl" className="space-y-6 py-6 sm:py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Badge variant="info" showIcon={false}>
              SPOTZA Partner Infrastructure
            </Badge>
          </div>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[var(--spotza-deep-forest)]">
            Gate Hardware, EV OCPP &amp; SPOTZA Connect
          </h1>
          <p className="mt-1 text-sm text-[var(--spotza-text-secondary)]">
            Configure ANPR camera bridges, boom-barrier OTP actuation, and EV charger
            telemetry across your facilities.
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          isLoading={loading}
          leftIcon={<RefreshCcw className="h-4 w-4" />}
          onClick={() => void loadSnapshot()}
        >
          Refresh Status
        </Button>
      </div>

      <Alert variant="info" title="Honest Hardware Integration Boundary">
        Unpaired ANPR cameras and boom barriers operate cleanly in{' '}
        <strong>Unconnected (Manual 4-Digit Gate OTP &amp; Audited Bypass)</strong> mode
        until facility edge hardware tokens are provisioned. No telemetry is simulated.
      </Alert>

      <div className="grid gap-4 md:grid-cols-2">
        {(snapshot?.channels ?? []).map((ch) => {
          const Icon = iconForChannel(ch.id);
          return (
            <Card
              key={ch.id}
              header={
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <Icon className="h-5 w-5 text-[var(--spotza-emerald)]" />
                    <h2 className="text-base font-bold text-[var(--spotza-deep-forest)]">
                      {ch.title}
                    </h2>
                  </div>
                  <Badge
                    variant={
                      ch.state === 'connected_live' || ch.state === 'configured_ready'
                        ? 'success'
                        : 'warning'
                    }
                    showIcon={false}
                  >
                    {ch.stateLabel}
                  </Badge>
                </div>
              }
            >
              <div className="space-y-2 text-xs text-[var(--spotza-text-secondary)]">
                <p>{ch.description}</p>
                <p className="rounded-lg bg-[var(--spotza-warm-white)] p-2.5 font-medium text-[var(--spotza-deep-forest)]">
                  {ch.detailNote}
                </p>
              </div>
            </Card>
          );
        })}
      </div>

      <Card
        header={
          <h2 className="text-base font-bold text-[var(--spotza-deep-forest)]">
            Registered EV Chargers ({snapshot?.evChargers.length ?? 0})
          </h2>
        }
      >
        {(snapshot?.evChargers.length ?? 0) === 0 ? (
          <p className="text-xs text-[var(--spotza-text-secondary)]">
            No EV chargers registered for your selected facility scope yet.
          </p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {snapshot?.evChargers.map((ev) => (
              <div
                key={ev.id}
                className="rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-warm-white)] p-3 text-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-[var(--spotza-deep-forest)]">
                    {ev.charger_identifier}
                  </span>
                  <Badge
                    variant={ev.availability_status === 'available' ? 'success' : 'warning'}
                    showIcon={false}
                  >
                    {ev.availability_status}
                  </Badge>
                </div>
                <p className="mt-1 text-[var(--spotza-text-secondary)]">
                  {ev.charger_type.toUpperCase()} · {ev.connector_type} · {ev.max_power_kw} kW
                </p>
                <p className="mt-1 font-mono text-[11px]">
                  Bridge: {ev.hardware_integration_status}
                </p>
              </div>
            ))}
          </div>
        )}
      </Card>
    </Container>
  );
}
