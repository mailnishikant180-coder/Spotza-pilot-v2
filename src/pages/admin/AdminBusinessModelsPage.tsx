import { Layers, ShieldCheck } from 'lucide-react';
import { Alert, Badge, Card, Container } from '@/src/components';

const SPOTZA_ACTIVE_MODELS = [
  {
    code: 'M1',
    name: 'Peer-to-Peer Driveway & Private Bay Marketplace',
    scope: 'Individual Owners -> Drivers',
    settlement: 'Dynamic commission_rules (% fee + GST)',
    status: 'Active in Production Schema',
  },
  {
    code: 'M2',
    name: 'Commercial Operator Parking Marketplace',
    scope: 'Business Partners -> Drivers',
    settlement: 'Per-partner operator_commission_agreements',
    status: 'Active in Production Schema',
  },
  {
    code: 'M3',
    name: 'Gate & Workforce Parking Management Software (SaaS)',
    scope: 'Business Partners & Multi-Site Staff',
    settlement: 'Facility-scoped RBAC, 4-digit Gate OTPs, Audited Bypass',
    status: 'Active in Production Schema',
  },
  {
    code: 'M4',
    name: 'EV Charging Bay Co-Booking & Tariff Integration',
    scope: 'EV Facilities + OCPP / Manual Status',
    settlement: 'ev_chargers + ev_charging_tariffs + attach_ev_charger_to_booking',
    status: 'Active in Production Schema',
  },
  {
    code: 'M5',
    name: 'SPOTZA Connect API & Infrastructure Integrations',
    scope: 'ANPR / Boom Barriers / HMAC Webhooks',
    settlement: 'Fail-closed HMAC-SHA256 webhooks & hardware status adapters',
    status: 'Configured (Hardware Bridges Unpaired)',
  },
  {
    code: 'M6',
    name: 'Pay-at-Facility Cash Ledger Reconciliation',
    scope: 'Gate Attendants -> Partner Settlement',
    settlement: 'confirm_pay_at_facility + mark_cash_payment_collected',
    status: 'Active in Production Schema',
  },
] as const;

export function AdminBusinessModelsPage() {
  return (
    <Container maxWidth="xl" className="space-y-6 py-8">
      <div>
        <Badge variant="success">Architecture Governance</Badge>
        <h1 className="mt-2 text-2xl font-extrabold tracking-tight text-[var(--spotza-deep-forest)]">
          SPOTZA Commercial &amp; Platform Models
        </h1>
        <p className="mt-1 text-sm text-[var(--spotza-text-secondary)]">
          Canonical parking marketplace, SaaS operations, EV co-booking, and
          infrastructure integration models active across the Nehru Place pilot.
        </p>
      </div>

      <Alert variant="info" title="Architectural Boundary Enforced">
        <div className="flex items-start gap-2">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--spotza-emerald)]" />
          <span>
            SPOTZA operates strictly as a <strong>parking discovery marketplace</strong>,{' '}
            <strong>facility management software</strong>, and{' '}
            <strong>infrastructure integration platform</strong>. Direct property leasing
            or facility real-estate tenancy models are intentionally excluded.
          </span>
        </div>
      </Alert>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {SPOTZA_ACTIVE_MODELS.map((m) => (
          <Card
            key={m.code}
            header={
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-sm font-bold text-[var(--spotza-deep-forest)]">
                  <Layers className="h-4 w-4 text-[var(--spotza-emerald)]" />
                  {m.code} · {m.name}
                </span>
              </div>
            }
          >
            <div className="space-y-2 text-xs text-[var(--spotza-text-secondary)]">
              <p>
                <strong className="text-[var(--spotza-deep-forest)]">Scope:</strong> {m.scope}
              </p>
              <p>
                <strong className="text-[var(--spotza-deep-forest)]">Ledger:</strong>{' '}
                {m.settlement}
              </p>
              <Badge variant="success" showIcon={false}>
                {m.status}
              </Badge>
            </div>
          </Card>
        ))}
      </div>
    </Container>
  );
}
