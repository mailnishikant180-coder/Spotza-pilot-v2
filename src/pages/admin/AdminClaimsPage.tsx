import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, RefreshCcw, ShieldAlert } from 'lucide-react';
import { useAuth } from '@/src/app/AuthContext';
import { Alert, Badge, Button, Card, Container, EmptyState } from '@/src/components';
import { adminOperationsService } from '@/src/services';
import type {
  FacilityComplaintRow,
  ManualBypassAuditRow,
  RefundRequestRow,
} from '@/src/types/database';

export function AdminClaimsPage() {
  const { isLiveBackend } = useAuth();
  const [complaints, setComplaints] = useState<readonly FacilityComplaintRow[]>([]);
  const [audits, setAudits] = useState<readonly ManualBypassAuditRow[]>([]);
  const [refunds, setRefunds] = useState<readonly RefundRequestRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!isLiveBackend) return;
    setLoading(true);
    const [cRes, aRes, rRes] = await Promise.all([
      adminOperationsService.listComplaints(),
      adminOperationsService.listBypassAudits(),
      adminOperationsService.listRefundRequests(),
    ]);
    setLoading(false);
    if (cRes.ok) setComplaints(cRes.data);
    if (aRes.ok) setAudits(aRes.data);
    if (rRes.ok) setRefunds(rRes.data);
  }, [isLiveBackend]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const claimsOnly = complaints.filter(
    (c) =>
      c.category === 'damage_claim' ||
      c.category === 'overstay_dispute' ||
      c.category === 'billing_dispute'
  );

  const handleResolveComplaint = async (id: string) => {
    const res = await adminOperationsService.updateComplaintStatus({
      complaintId: id,
      status: 'resolved',
      resolutionNotes: 'Claim adjudicated by SPOTZA Central Admin.',
    });
    if (res.ok) {
      setFeedback('Claim status updated to resolved.');
      await loadData();
    }
  };

  const handleResolveBypass = async (auditId: string) => {
    const res = await adminOperationsService.resolveBypassAudit({
      auditId,
      status: 'resolved',
      notes: 'Bypass claim investigated and cleared.',
    });
    if (res.ok) {
      setFeedback('Manual gate bypass audit resolved.');
      await loadData();
    }
  };

  return (
    <Container maxWidth="xl" className="space-y-6 py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Badge variant="info">Claims &amp; Protection</Badge>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[var(--spotza-deep-forest)]">
            Vehicle Protection Claims, Overstay Disputes &amp; Bypass Audits
          </h1>
          <p className="mt-1 text-sm text-[var(--spotza-text-secondary)]">
            Review damage claims, 1.10x overtime disputes, refund requests, and
            flagged manual gate overrides.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          isLoading={loading}
          leftIcon={<RefreshCcw className="h-4 w-4" />}
          onClick={() => void loadData()}
        >
          Refresh Queue
        </Button>
      </div>

      {!isLiveBackend && (
        <Alert variant="warning" title="Live Supabase Connection Required">
          Sign in with an authorized Admin account on a connected Supabase environment
          to adjudicate live protection claims and bypass audits.
        </Alert>
      )}

      {feedback && (
        <Alert variant="success" title="Updated">
          {feedback}
        </Alert>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        <Card padding="md">
          <p className="text-xs font-semibold text-[var(--spotza-text-secondary)]">
            Damage &amp; Overstay Claims
          </p>
          <p className="mt-1 text-2xl font-extrabold text-[var(--spotza-deep-forest)]">
            {claimsOnly.length}
          </p>
        </Card>
        <Card padding="md">
          <p className="text-xs font-semibold text-[var(--spotza-text-secondary)]">
            Flagged Manual Bypass Audits
          </p>
          <p className="mt-1 text-2xl font-extrabold text-amber-700">
            {audits.filter((a) => a.investigation_status === 'pending').length}
          </p>
        </Card>
        <Card padding="md">
          <p className="text-xs font-semibold text-[var(--spotza-text-secondary)]">
            Active Refund Requests
          </p>
          <p className="mt-1 text-2xl font-extrabold text-[var(--spotza-deep-forest)]">
            {refunds.length}
          </p>
        </Card>
      </div>

      <Card
        header={
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-600" />
            <h2 className="text-base font-bold text-[var(--spotza-deep-forest)]">
              Damage, Billing &amp; Overstay Disputes
            </h2>
          </div>
        }
      >
        {claimsOnly.length === 0 ? (
          <EmptyState
            compact
            title="No open damage or billing claims"
            description="Facility damage claims, billing disputes, and overtime disputes appear here."
          />
        ) : (
          <div className="space-y-2.5 text-xs">
            {claimsOnly.map((c) => (
              <div
                key={c.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-warm-white)] p-3"
              >
                <div>
                  <p className="font-bold text-[var(--spotza-deep-forest)]">
                    {c.complaint_reference} · {c.subject}
                  </p>
                  <p className="text-[var(--spotza-text-secondary)]">
                    Category: {c.category} · Status: {c.status}
                  </p>
                </div>
                {c.status !== 'resolved' && c.status !== 'closed' && (
                  <Button
                    variant="outline"
                    size="sm"
                    leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
                    onClick={() => void handleResolveComplaint(c.id)}
                  >
                    Resolve Claim
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card
        header={
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-amber-600" />
            <h2 className="text-base font-bold text-[var(--spotza-deep-forest)]">
              Central Admin Bypass Audit Queue
            </h2>
          </div>
        }
      >
        {audits.length === 0 ? (
          <EmptyState
            compact
            title="No bypass audits recorded"
            description="Staff gate bypass overrides appear here automatically."
          />
        ) : (
          <div className="space-y-2.5 text-xs">
            {audits.map((a) => (
              <div
                key={a.audit_id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-warm-white)] p-3"
              >
                <div>
                  <p className="font-bold text-[var(--spotza-deep-forest)]">
                    {a.coupon_reference} · {a.vehicle_registration} ({a.action_type})
                  </p>
                  <p className="text-[var(--spotza-text-secondary)]">
                    {a.reason_category} · Verification: {a.automated_verification_result}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge
                    variant={a.investigation_status === 'resolved' ? 'success' : 'warning'}
                    showIcon={false}
                  >
                    {a.investigation_status}
                  </Badge>
                  {a.investigation_status !== 'resolved' && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => void handleResolveBypass(a.audit_id)}
                    >
                      Mark Resolved
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </Container>
  );
}
