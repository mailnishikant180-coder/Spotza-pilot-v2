import { useEffect, useState } from 'react';
import { Activity, CheckCircle2, RefreshCcw } from 'lucide-react';
import { Badge, Button, Card, Container } from '@/src/components';
import {
  infrastructureService,
  type InfrastructureSnapshot,
} from '@/src/services';

interface HealthPayload {
  ok: boolean;
  serverIamReady?: boolean;
  bootstrapConfigured?: boolean;
  webhookProvidersConfigured?: {
    razorpay: boolean;
    stripe: boolean;
    custom_partner: boolean;
  };
}

export function AdminMonitoringPage() {
  const [health, setHealth] = useState<HealthPayload | null>(null);
  const [infra, setInfra] = useState<InfrastructureSnapshot | null>(null);
  const [loading, setLoading] = useState(false);

  const loadMonitoring = async () => {
    setLoading(true);
    try {
      const [healthRes, infraRes] = await Promise.all([
        fetch('/api/health').then((r) => (r.ok ? (r.json() as Promise<HealthPayload>) : null)),
        infrastructureService.getInfrastructureSnapshot(),
      ]);
      setHealth(healthRes);
      if (infraRes.ok) setInfra(infraRes.data);
    } catch {
      setHealth(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadMonitoring();
  }, []);

  return (
    <Container maxWidth="xl" className="space-y-6 py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Badge variant="success">System &amp; Pilot Monitoring</Badge>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[var(--spotza-deep-forest)]">
            Runtime Health, Webhook Verification &amp; Pilot Readiness
          </h1>
          <p className="mt-1 text-sm text-[var(--spotza-text-secondary)]">
            Real-time server API health, security boundary indicators, and Nehru Place
            15 Jan 2027 pilot readiness checks.
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          isLoading={loading}
          leftIcon={<RefreshCcw className="h-4 w-4" />}
          onClick={() => void loadMonitoring()}
        >
          Probe Runtime Health
        </Button>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Card padding="md">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--spotza-text-secondary)]">
              Express Runtime (/api/health)
            </span>
            <Activity className="h-4 w-4 text-[var(--spotza-emerald)]" />
          </div>
          <p className="mt-2 text-lg font-extrabold text-[var(--spotza-deep-forest)]">
            {health?.ok ? 'Online (Port 3000)' : 'Unreachable'}
          </p>
          <p className="mt-1 text-xs text-[var(--spotza-text-secondary)]">
            Server IAM Ready: {health?.serverIamReady ? 'Yes' : 'Not Configured'}
          </p>
        </Card>

        <Card padding="md">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--spotza-text-secondary)]">
              Payment Webhook Secrets
            </span>
            <CheckCircle2 className="h-4 w-4 text-[var(--spotza-emerald)]" />
          </div>
          <p className="mt-2 text-sm font-bold text-[var(--spotza-deep-forest)]">
            Razorpay: {health?.webhookProvidersConfigured?.razorpay ? 'Configured' : 'Pending'} ·
            Stripe: {health?.webhookProvidersConfigured?.stripe ? 'Configured' : 'Pending'}
          </p>
          <p className="mt-1 text-xs text-[var(--spotza-text-secondary)]">
            Fail-closed HMAC-SHA256 verification active on Express &amp; Edge Functions.
          </p>
        </Card>

        <Card padding="md">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--spotza-text-secondary)]">
              Webhook Ledger Events
            </span>
            <CheckCircle2 className="h-4 w-4 text-[var(--spotza-emerald)]" />
          </div>
          <p className="mt-2 text-lg font-extrabold text-[var(--spotza-deep-forest)]">
            {infra?.recentWebhooks.length ?? 0} Recorded
          </p>
          <p className="mt-1 text-xs text-[var(--spotza-text-secondary)]">
            Idempotent deduplication + exact amount verification enforced.
          </p>
        </Card>
      </div>

      <Card
        header={
          <h2 className="text-base font-bold text-[var(--spotza-deep-forest)]">
            Nehru Place Pilot (15 Jan 2027) → Kalkaji Readiness Checklist
          </h2>
        }
      >
        <ul className="space-y-2 text-xs text-[var(--spotza-text-secondary)]">
          <li>
            <strong className="text-[var(--spotza-deep-forest)]">
              1. Migrations 0019 &amp; 0020 Staging Deployment:
            </strong>{' '}
            Apply SQL security remediation, 4-digit gate OTP RPCs, 10-min grace / 1.10x
            overtime calculation, and manual bypass audit RPCs to staging Supabase.
          </li>
          <li>
            <strong className="text-[var(--spotza-deep-forest)]">
              2. Edge Functions Deployment:
            </strong>{' '}
            Deploy <code>admin-iam</code> and <code>payment-webhook</code> with
            configured <code>SPOTZA_ALLOWED_ORIGINS</code> and gateway secrets.
          </li>
          <li>
            <strong className="text-[var(--spotza-deep-forest)]">
              3. Pay-at-Facility Gate Readiness:
            </strong>{' '}
            Facility attendants and staff receive scoped <code>manage_bookings</code>{' '}
            permissions for Entry/Exit OTP verification and audited cash collection.
          </li>
        </ul>
      </Card>
    </Container>
  );
}
