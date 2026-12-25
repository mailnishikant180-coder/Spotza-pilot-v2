import { useEffect, useState } from 'react';
import { Camera, Cpu, PlugZap, Radio, RefreshCcw } from 'lucide-react';
import { Alert, Badge, Button, Card, Container } from '@/src/components';
import {
  infrastructureService,
  type InfrastructureSnapshot,
} from '@/src/services';

export function AdminConnectPage() {
  const [snapshot, setSnapshot] = useState<InfrastructureSnapshot | null>(null);
  const [loading, setLoading] = useState(false);

  const loadSnapshot = async () => {
    setLoading(true);
    const res = await infrastructureService.getInfrastructureSnapshot();
    setLoading(false);
    if (res.ok) setSnapshot(res.data);
  };

  useEffect(() => {
    void loadSnapshot();
  }, []);

  const iconForChannel = (id: string) => {
    if (id === 'anpr_camera') return Camera;
    if (id === 'boom_barrier') return Cpu;
    if (id === 'ev_ocpp') return PlugZap;
    return Radio;
  };

  return (
    <Container maxWidth="xl" className="space-y-6 py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Badge variant="success">SPOTZA Connect</Badge>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[var(--spotza-deep-forest)]">
            Infrastructure Bridges, Hardware Ports &amp; Partner Webhooks
          </h1>
          <p className="mt-1 text-sm text-[var(--spotza-text-secondary)]">
            Monitor ANPR camera ports, boom-barrier OTP actuation, EV OCPP chargers,
            and signed partner webhook traffic.
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          isLoading={loading}
          leftIcon={<RefreshCcw className="h-4 w-4" />}
          onClick={() => void loadSnapshot()}
        >
          Refresh Telemetry
        </Button>
      </div>

      <Alert variant="info" title="Fail-Closed Integration Posture">
        All hardware bridges default to safe manual verification (4-digit Entry/Exit
        OTPs + Staff Manual Bypass) when site hardware tokens are absent. Payment
        webhooks require HMAC-SHA256 verification before any transition occurs.
      </Alert>

      <div className="grid gap-4 md:grid-cols-2">
        {(snapshot?.channels ?? []).map((ch) => {
          const Icon = iconForChannel(ch.id);
          return (
            <Card
              key={ch.id}
              header={
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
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
              <p className="text-xs text-[var(--spotza-text-secondary)]">{ch.description}</p>
              <p className="mt-2 rounded-lg bg-[var(--spotza-warm-white)] p-2.5 text-xs font-medium text-[var(--spotza-deep-forest)]">
                {ch.detailNote}
              </p>
            </Card>
          );
        })}
      </div>

      <Card
        header={
          <h2 className="text-base font-bold text-[var(--spotza-deep-forest)]">
            Recent Payment Webhook Events ({snapshot?.recentWebhooks.length ?? 0})
          </h2>
        }
      >
        {(snapshot?.recentWebhooks.length ?? 0) === 0 ? (
          <p className="text-xs text-[var(--spotza-text-secondary)]">
            No payment webhook events ingested yet. Events delivered to{' '}
            <code>/api/webhooks/payment/:provider</code> or Supabase Edge Function{' '}
            <code>payment-webhook</code> appear here.
          </p>
        ) : (
          <div className="space-y-2 text-xs">
            {snapshot?.recentWebhooks.map((evt) => (
              <div
                key={evt.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-warm-white)] p-3"
              >
                <div>
                  <p className="font-mono font-bold text-[var(--spotza-deep-forest)]">
                    [{evt.provider}] {evt.event_type} · {evt.event_id}
                  </p>
                  <p className="text-[var(--spotza-text-secondary)]">
                    Order: {evt.order_id ?? 'N/A'} · Sig Verified:{' '}
                    {evt.signature_verified ? 'YES' : 'NO'}
                  </p>
                </div>
                <Badge
                  variant={evt.processing_status === 'processed' ? 'success' : 'warning'}
                  showIcon={false}
                >
                  {evt.processing_status}
                </Badge>
              </div>
            ))}
          </div>
        )}
      </Card>
    </Container>
  );
}
